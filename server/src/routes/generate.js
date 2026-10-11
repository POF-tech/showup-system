const express = require('express');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { requireAuth } = require('../auth');
const { generateJson } = require('../services/ai');
const logger = require('../logger');
const { CALENDAR_LIMIT_CODE, getCalendarAllowance, reserveFreeCalendar, releaseFreeCalendar } = require('../services/entitlements');
const { getGrowthAcademyUrl } = require('../services/settings');

const router = express.Router();
const MAX_CALENDAR_PARTS = 12;
const CALENDAR_CONCURRENCY = 6;

// A calendar is generated as several smaller prompts so a full month fits within token and time limits.
// Each part must return a posts array; a failed part is retried once so a transient error does not leave days empty.
async function generateCalendarParts(prompts, maxTokens, generate = generateJson, requestId) {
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
  const results = new Array(prompts.length);
  let next = 0;
  const worker = async () => {
    while (next < prompts.length) {
      const index = next; next += 1;
      results[index] = await runPart(prompts[index], index).then((posts) => ({ status: 'fulfilled', posts }), (reason) => ({ status: 'rejected', reason }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CALENDAR_CONCURRENCY, prompts.length) }, worker));
  const fulfilled = results.filter((result) => result.status === 'fulfilled');
  if (!fulfilled.length) throw results[0].reason;
  return { posts: fulfilled.flatMap((result) => result.posts), failedParts: results.length - fulfilled.length };
}
router.post('/', requireAuth, async (req, res, next) => {
  let parsedBody = req.body;
  if (typeof parsedBody === 'string') {
    try { parsedBody = JSON.parse(parsedBody); } catch { parsedBody = {}; }
  }
  const body = parsedBody && typeof parsedBody === 'object' ? parsedBody : {};
  const partPrompts = body.stage === 'calendar' && Array.isArray(body.prompts)
    ? body.prompts.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()).slice(0, MAX_CALENDAR_PARTS)
    : [];
  const prompt = partPrompts.length ? partPrompts[0] : (typeof body.prompt === 'string' ? body.prompt.trim() : '');
  logger.debug('generate.request.received', {
    requestId: req.requestId,
    contentType: req.get('content-type'),
    bodyType: typeof req.body,
    bodyKeys: Object.keys(body),
    hasPrompt: prompt.length > 0
  });
  if (!prompt) {
    logger.warn('generate.request.invalid', { requestId: req.requestId, reason: 'missing_prompt', contentType: req.get('content-type'), bodyType: typeof req.body, bodyKeys: Object.keys(body) });
    const response = { success: false, error: 'Missing prompt', requestId: req.requestId };
    if (process.env.NODE_ENV !== 'production') response.debug = { contentType: req.get('content-type') || null, bodyType: typeof req.body, bodyKeys: Object.keys(body) };
    return res.status(400).json(response);
  }
  let phase = 'database.connect';
  try {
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
    if (!isCalendarGeneration && !unlimited && user.plan === 'free' && user.usageCount >= 25) return res.status(403).json({ success: false, error: 'Usage limit reached' });
    // Free users take their calendar slot before the (slow) generation starts, so simultaneous requests cannot both get through.
    const reserved = isCalendarGeneration && !unlimited;
    if (reserved) {
      phase = 'database.calendar_reserve';
      if (!await reserveFreeCalendar(user._id)) return limitReached();
    }
    let result;
    try {
      phase = 'ai.generate';
      const maxTokens = Math.min(Number(body.max_tokens) || 1500, 8000);
      result = partPrompts.length ? await generateCalendarParts(partPrompts, maxTokens, generateJson, req.requestId) : await generateJson(prompt, maxTokens);
    } catch (error) {
      if (reserved) await releaseFreeCalendar(user._id).catch((releaseError) => logger.error('generate.calendar_release.failure', { requestId: req.requestId, errorMessage: releaseError.message }));
      throw error;
    }
    phase = 'database.usage_update';
    await db.collection('users').updateOne({ _id: user._id }, { $inc: { usageCount: 1, ...(isCalendarGeneration && !reserved ? { calendarCount: 1 } : {}) } });
    return res.json(result);
  } catch (error) {
    logger.error('generate.request.failure', { requestId: req.requestId, phase, errorName: error.name, errorMessage: error.message, statusCode: error.statusCode || 500 });
    next(error);
  }
});
module.exports = router;
module.exports.generateCalendarParts = generateCalendarParts;
