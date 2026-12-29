const express = require('express');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { requireAuth } = require('../auth');
const logger = require('../logger');
const { generateJson } = require('../services/ai');
const { GRADE_LIMIT_CODE, getGradeAllowance, reserveFreeGrade, releaseFreeGrade } = require('../services/entitlements');
const { getGrowthAcademyUrl } = require('../services/settings');
const { researchAudience, researchMarket } = require('../services/research');
const { FORMATS, CRITERIA } = require('../services/gradeometer/framework');
const { buildScoringPrompt, buildGrade } = require('../services/gradeometer/scoring');

const MAX_SAVED_GRADES = 500;
const RESEARCH_UNAVAILABLE_CODE = 'RESEARCH_UNAVAILABLE';
// Business details come prefilled from the saved profile, so they share the profile's 2000-character limit.
const BUSINESS_FIELDS = { niche: 2000, audience: 2000, product: 2000, offer: 2000, pains: 2000 };
const LEAD_MAGNET_FIELDS = { title: 200, format: 60, problem: 1000, promise: 1000, contents: 2000, leadsTo: 1000 };
const FIELD_LABELS = { niche: 'Your niche', audience: 'Your ideal client', product: 'What you offer', offer: 'What you help them with', pains: 'Their biggest pain points', title: 'The title', format: 'The format', problem: 'The problem it solves', promise: 'The result it promises', contents: 'What it will include', leadsTo: 'The product or service it leads to' };
const REQUIRED = { 'business.niche': 'your niche', 'business.audience': 'your ideal client', 'business.product': 'what you offer', 'leadMagnet.title': 'the lead magnet title', 'leadMagnet.problem': 'the problem it solves', 'leadMagnet.promise': 'the result it promises' };

function readFields(input, limits) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const values = {};
  for (const [key, max] of Object.entries(limits)) {
    if (source[key] !== undefined && typeof source[key] !== 'string') return { error: `${FIELD_LABELS[key] || key} must be text.` };
    const value = String(source[key] || '').trim();
    if (value.length > max) return { error: `${FIELD_LABELS[key] || key} is too long. Please keep it to ${max.toLocaleString('en-GB')} characters or fewer.` };
    values[key] = value;
  }
  return { values };
}

function sanitizeGradeRequest(body) {
  const business = readFields(body?.business, BUSINESS_FIELDS);
  if (business.error) return { error: business.error };
  const leadMagnet = readFields(body?.leadMagnet, LEAD_MAGNET_FIELDS);
  if (leadMagnet.error) return { error: leadMagnet.error };
  const values = { business: business.values, leadMagnet: leadMagnet.values };
  const missing = Object.entries(REQUIRED).filter(([path]) => { const [group, key] = path.split('.'); return !values[group][key]; }).map(([, label]) => label);
  if (missing.length) return { error: `Please fill in ${missing.join(', ')}.` };
  if (!FORMATS.includes(values.leadMagnet.format)) return { error: 'Choose a format from the list.' };
  if (body.previousId !== undefined && body.previousId !== null && !ObjectId.isValid(body.previousId)) return { error: 'The earlier grade could not be found.' };
  return { ...values, previousId: body.previousId || null };
}

// A summary row for the dashboard list.
const summarize = (doc) => ({ id: doc._id.toString(), seriesId: doc.seriesId?.toString(), title: doc.leadMagnet?.title, format: doc.leadMagnet?.format, score: doc.grade?.score, previousScore: doc.previousScore ?? null, confidence: doc.grade?.confidence, created_at: doc.createdAt });
const full = (doc) => ({ ...summarize(doc), leadMagnet: doc.leadMagnet, business: doc.business, grade: doc.grade, research: doc.research, previousId: doc.previousId?.toString() || null, previous: doc.previous || null });

const router = express.Router();
router.use(requireAuth);

async function loadUser(req, res) {
  const user = await (await getDb()).collection('users').findOne({ _id: new ObjectId(req.auth.sub) }, { projection: { plan: 1, gradeCount: 1, accountStatus: 1 } });
  if (!user) { res.status(404).json({ success: false, error: 'User not found' }); return null; }
  if (user.accountStatus === 'DEACTIVATED') { res.status(403).json({ success: false, error: 'This account is deactivated. Contact support.' }); return null; }
  return user;
}

router.get('/allowance', async (req, res, next) => {
  try {
    const user = await loadUser(req, res);
    if (!user) return undefined;
    return res.json({ success: true, allowance: await getGradeAllowance(user), growthAcademyUrl: await getGrowthAcademyUrl() || null });
  } catch (error) { next(error); }
});

// The framework is public to members so the results page can show what each level means.
router.get('/framework', (req, res) => res.json({ success: true, formats: FORMATS, criteria: CRITERIA.map(({ key, name, question, weight, measures, levels }) => ({ key, name, question, weight, measures, levels })) }));

router.get('/', async (req, res, next) => {
  try {
    const docs = await (await getDb()).collection('lead_magnets').find({ userId: new ObjectId(req.auth.sub) }, { projection: { leadMagnet: 1, 'grade.score': 1, 'grade.confidence': 1, previousScore: 1, seriesId: 1, createdAt: 1 } })
      .sort({ createdAt: -1 }).limit(MAX_SAVED_GRADES).toArray();
    return res.json({ success: true, grades: docs.map(summarize) });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return res.status(404).json({ success: false, error: 'Grade not found' });
    const doc = await (await getDb()).collection('lead_magnets').findOne({ _id: new ObjectId(req.params.id), userId: new ObjectId(req.auth.sub) });
    if (!doc) return res.status(404).json({ success: false, error: 'Grade not found' });
    return res.json({ success: true, grade: full(doc) });
  } catch (error) { next(error); }
});

// Researches the audience and the market, scores the idea against the framework, and saves the grade with its research.
async function gradeLeadMagnet({ business, leadMagnet }, deps = {}) {
  const { research = researchAudience, market = researchMarket, generate = generateJson } = deps;
  const [audience, competitors] = await Promise.all([
    research({ business, topic: `${leadMagnet.title}. ${leadMagnet.problem}` }),
    market({ business, leadMagnet })
  ]);
  // A score with no research behind it would only be the AI's opinion, so the grade is refused instead.
  if (!audience.findings.length && !competitors.leadMagnets.length) {
    const error = new Error('We could not gather any research for this idea just now, so it has not been scored. Please try again in a few minutes. This did not use up a grade.');
    error.statusCode = 503;
    error.code = RESEARCH_UNAVAILABLE_CODE;
    error.sources = [...audience.sources, competitors.source].map((source) => `${source.name}: ${source.status}`);
    throw error;
  }
  const aiResult = await generate(buildScoringPrompt({ business, leadMagnet, audience, market: competitors }), 6000);
  const grade = buildGrade(aiResult, { audience, market: competitors, leadMagnet });
  return { grade, audience, competitors };
}

router.post('/grade', async (req, res, next) => {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const input = sanitizeGradeRequest(body || {});
  if (input.error) return res.status(400).json({ success: false, error: input.error, requestId: req.requestId });
  let phase = 'database.user_lookup';
  try {
    const db = await getDb();
    const user = await loadUser(req, res);
    if (!user) return undefined;
    let previous = null;
    if (input.previousId) {
      previous = await db.collection('lead_magnets').findOne({ _id: new ObjectId(input.previousId), userId: user._id }, { projection: { seriesId: 1, 'grade.score': 1, 'grade.criteria': 1, 'leadMagnet.title': 1, 'leadMagnet.format': 1 } });
      if (!previous) return res.status(404).json({ success: false, error: 'The earlier grade could not be found.', requestId: req.requestId });
    }
    const allowance = await getGradeAllowance(user);
    const limitReached = async () => res.status(403).json({ success: false, error: `Your free plan includes ${allowance.limit} lead magnet grades, and they have been used.`, code: GRADE_LIMIT_CODE, growthAcademyUrl: await getGrowthAcademyUrl() || null, requestId: req.requestId });
    if (!allowance.canGrade) return limitReached();
    if (await db.collection('lead_magnets').countDocuments({ userId: user._id }) >= MAX_SAVED_GRADES) {
      return res.status(403).json({ success: false, error: `You have reached the maximum of ${MAX_SAVED_GRADES} saved grades.`, requestId: req.requestId });
    }
    const reserved = !allowance.unlimited;
    if (reserved) {
      phase = 'database.grade_reserve';
      if (!await reserveFreeGrade(user._id)) return limitReached();
    }
    let outcome;
    try {
      phase = 'grade.research_and_score';
      outcome = await gradeLeadMagnet(input);
    } catch (error) {
      if (reserved) await releaseFreeGrade(user._id).catch((releaseError) => logger.error('grade.release.failure', { requestId: req.requestId, errorMessage: releaseError.message }));
      if (error.code === RESEARCH_UNAVAILABLE_CODE) {
        logger.warn('grade.research_unavailable', { requestId: req.requestId, sources: error.sources });
        return res.status(503).json({ success: false, error: error.message, code: RESEARCH_UNAVAILABLE_CODE, requestId: req.requestId });
      }
      throw error;
    }
    phase = 'database.grade_save';
    const { grade, audience, competitors } = outcome;
    const id = new ObjectId();
    const doc = {
      _id: id, userId: user._id, seriesId: previous?.seriesId || id, previousId: previous?._id || null, previousScore: previous?.grade?.score ?? null,
      // Enough of the earlier grade to show, criterion by criterion, what changed.
      previous: previous ? { title: previous.leadMagnet?.title || '', format: previous.leadMagnet?.format || '', score: previous.grade?.score ?? null, criteria: (previous.grade?.criteria || []).map(({ key, name, weight, level, points }) => ({ key, name, weight, level, points })) } : null,
      business: input.business, leadMagnet: input.leadMagnet, grade,
      // The research is saved with the grade, so a score can always be explained and a re-grade compared fairly.
      research: { phrases: audience.phrases, trend: audience.trend, sources: [...audience.sources, competitors.source], findings: audience.findings, competitors: competitors.leadMagnets },
      createdAt: new Date()
    };
    await db.collection('lead_magnets').insertOne(doc);
    if (!reserved) await db.collection('users').updateOne({ _id: user._id }, { $inc: { gradeCount: 1 } });
    logger.info('grade.created', { requestId: req.requestId, score: grade.score, confidence: grade.confidence, findings: audience.findings.length, competitors: competitors.leadMagnets.length });
    return res.json({ success: true, grade: full(doc) });
  } catch (error) {
    logger.error('grade.request.failure', { requestId: req.requestId, phase, errorName: error.name, errorMessage: error.message, statusCode: error.statusCode || 500 });
    next(error);
  }
});

module.exports = router;
module.exports.sanitizeGradeRequest = sanitizeGradeRequest;
module.exports.gradeLeadMagnet = gradeLeadMagnet;
module.exports.RESEARCH_UNAVAILABLE_CODE = RESEARCH_UNAVAILABLE_CODE;
