const express = require('express');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { requireAuth } = require('../auth');
const { generateJson } = require('../services/ai');
const logger = require('../logger');
const { CALENDAR_LIMIT_CODE, getCalendarAllowance, reserveFreeCalendar, releaseFreeCalendar } = require('../services/entitlements');
const { getGrowthAcademyUrl } = require('../services/settings');
const { researchAudience, saveResearch } = require('../services/research');
const prompts = require('../services/prompts');

const router = express.Router();
const CALENDAR_CONCURRENCY = 6;
const FREE_USAGE_LIMIT = 25;
const STAGES = ['questions', 'pillars', 'calendar'];

// A calendar is generated as several smaller prompts so a full month fits within token and time limits.
// Each part must return a posts array; a failed part is retried once so a transient error does not leave days empty.
async function generateCalendarParts(partPrompts, maxTokens, generate = generateJson, requestId) {
  const runPart = async (prompt, index) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const value = await generate(prompt, maxTokens);
        if (!Array.isArray(value?.posts)) throw new Error('AI response did not include a posts array');
        return value.posts;
      } catch (error) {
        logger.warn('generate.calendar_part.failure', { requestId, part: index, attempt, errorName: error.name, errorMessage: error.message, statusCode: error.statusCode });
        if (attempt >= 2) throw error;
      }
    }
  };
  const results = new Array(partPrompts.length);
  let next = 0;
  const worker = async () => {
    while (next < partPrompts.length) {
      const index = next; next += 1;
      results[index] = await runPart(partPrompts[index], index).then((posts) => ({ status: 'fulfilled', posts }), (reason) => ({ status: 'rejected', reason }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CALENDAR_CONCURRENCY, partPrompts.length) }, worker));
  const fulfilled = results.filter((result) => result.status === 'fulfilled');
  if (!fulfilled.length) throw results[0].reason;
  return { posts: fulfilled.flatMap((result) => result.posts), failedParts: results.length - fulfilled.length };
}

// The lead magnet a calendar promotes must be one of the member's own saved grades.
async function loadLeadMagnetForPromotion(db, userId, leadMagnetId) {
  if (!leadMagnetId) return null;
  if (!ObjectId.isValid(leadMagnetId)) throw Object.assign(new Error('That lead magnet could not be found.'), { statusCode: 400 });
  const saved = await db.collection('lead_magnets').findOne({ _id: new ObjectId(leadMagnetId), userId }, { projection: { leadMagnet: 1 } });
  if (!saved) throw Object.assign(new Error('That lead magnet could not be found.'), { statusCode: 404 });
  const { title, format, problem, promise } = saved.leadMagnet || {};
  return { title, format, problem, promise };
}

router.post('/', requireAuth, async (req, res, next) => {
  let parsedBody = req.body;
  if (typeof parsedBody === 'string') {
    try { parsedBody = JSON.parse(parsedBody); } catch { parsedBody = {}; }
  }
  const body = parsedBody && typeof parsedBody === 'object' ? parsedBody : {};
  if (!STAGES.includes(body.stage)) {
    // Pages loaded before prompts moved to the server still send raw prompts; ask them to reload instead of running them.
    const outdated = typeof body.prompt === 'string' || Array.isArray(body.prompts);
    logger.warn('generate.request.invalid', { requestId: req.requestId, reason: outdated ? 'outdated_client' : 'unknown_stage', bodyKeys: Object.keys(body) });
    return res.status(400).json(outdated
      ? { success: false, error: 'ShowUpp has been updated. Please refresh the page and try again.', code: 'APP_UPDATED', requestId: req.requestId }
      : { success: false, error: 'Unknown generation step', requestId: req.requestId });
  }
  let phase = 'request.validate';
  try {
    const form = prompts.sanitizeForm(body.form);
    phase = 'database.connect';
    const db = await getDb();
    phase = 'database.user_lookup';
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.auth.sub) });
    if (!user) return res.status(401).json({ success: false, error: 'User not found' });
    if (user.accountStatus === 'DEACTIVATED') return res.status(403).json({ success: false, error: 'This account is deactivated.' });
    const isCalendarGeneration = body.stage === 'calendar';
    const allowance = await getCalendarAllowance(user);
    const unlimited = allowance.unlimited;
    const limitReached = async () => res.status(403).json({ success: false, error: 'Your free calendar has already been used.', code: CALENDAR_LIMIT_CODE, growthAcademyUrl: await getGrowthAcademyUrl() || null, requestId: req.requestId });
    if (isCalendarGeneration && !allowance.canCreate) return limitReached();
    if (!isCalendarGeneration && !unlimited && user.plan === 'free' && user.usageCount >= FREE_USAGE_LIMIT) return res.status(403).json({ success: false, error: 'Usage limit reached' });

    let result;
    if (body.stage === 'questions') {
      phase = 'research.audience';
      const research = await researchAudience({ business: form, topic: [form.niche, form.offer, form.pains].filter(Boolean).join('. ') });
      phase = 'ai.generate';
      const generated = await generateJson(prompts.questionsPrompt(form, research.findings), 4000);
      phase = 'database.research_save';
      const researchId = await saveResearch(user._id, 'calendar', research);
      result = { questions: prompts.mapQuestions(generated, research.findings), researchId, sources: research.sources, trend: research.trend };
    } else if (body.stage === 'pillars') {
      phase = 'ai.generate';
      const generated = await generateJson(prompts.pillarsPrompt(form, prompts.sanitizeQuestions(body.questions)), 1200);
      result = { pillars: Array.isArray(generated?.pillars) ? prompts.sanitizePillars(generated.pillars) : [] };
    } else {
      const slots = prompts.sanitizeSlots(body.slots);
      const pillars = prompts.sanitizePillars(body.pillars);
      phase = 'database.lead_magnet_lookup';
      const leadMagnet = await loadLeadMagnetForPromotion(db, user._id, body.leadMagnetId);
      const marked = prompts.markPromotions(slots, leadMagnet);
      // Free users take their calendar slot before the (slow) generation starts, so simultaneous requests cannot both get through.
      const reserved = !unlimited;
      if (reserved) {
        phase = 'database.calendar_reserve';
        if (!await reserveFreeCalendar(user._id)) return limitReached();
      }
      try {
        phase = 'ai.generate';
        const generated = await generateCalendarParts(prompts.calendarPrompts(form, marked, pillars, leadMagnet), 4000, generateJson, req.requestId);
        result = { ...generated, promotedDays: marked.filter((slot) => slot.promote).map((slot) => slot.day) };
      } catch (error) {
        if (reserved) await releaseFreeCalendar(user._id).catch((releaseError) => logger.error('generate.calendar_release.failure', { requestId: req.requestId, errorMessage: releaseError.message }));
        throw error;
      }
      phase = 'database.usage_update';
      await db.collection('users').updateOne({ _id: user._id }, { $inc: { usageCount: 1, ...(!reserved ? { calendarCount: 1 } : {}) } });
      return res.json(result);
    }
    phase = 'database.usage_update';
    await db.collection('users').updateOne({ _id: user._id }, { $inc: { usageCount: 1 } });
    return res.json(result);
  } catch (error) {
    if (error.statusCode === 400 || error.statusCode === 404) return res.status(error.statusCode).json({ success: false, error: error.message, requestId: req.requestId });
    logger.error('generate.request.failure', { requestId: req.requestId, phase, errorName: error.name, errorMessage: error.message, statusCode: error.statusCode || 500 });
    next(error);
  }
});
module.exports = router;
module.exports.generateCalendarParts = generateCalendarParts;
