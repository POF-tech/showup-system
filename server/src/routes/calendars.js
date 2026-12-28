const express = require('express');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { requireAuth } = require('../auth');
const { FREE_CALENDAR_LIMIT, getCalendarAllowance } = require('../services/entitlements');
const { getGrowthAcademyUrl } = require('../services/settings');

const MAX_SAVED_CALENDARS = 200;
const MAX_POSTS_PER_CALENDAR = 200;
const MAX_NAME_LENGTH = 150;

const isId = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);

const router = express.Router();
router.use(requireAuth);

router.post('/save', async (req, res, next) => {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const { name, data, month, researchId, leadMagnetId } = body || {};
  if (typeof name !== 'string' || !name.trim() || !Array.isArray(data) || data.length === 0) {
    return res.status(400).json({ success: false, error: 'Calendar name and at least one calendar post are required', requestId: req.requestId });
  }
  if (name.length > MAX_NAME_LENGTH || data.length > MAX_POSTS_PER_CALENDAR || data.some((post) => !post || typeof post !== 'object' || Array.isArray(post))) {
    return res.status(400).json({ success: false, error: `A calendar needs a name of up to ${MAX_NAME_LENGTH} characters and up to ${MAX_POSTS_PER_CALENDAR} posts`, requestId: req.requestId });
  }
  try {
    const db = await getDb();
    const userId = new ObjectId(req.auth.sub);
    const user = await db.collection('users').findOne({ _id: userId }, { projection: { plan: 1, calendarCount: 1, accountStatus: 1 } });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    if (user.accountStatus === 'DEACTIVATED') return res.status(403).json({ success: false, error: 'This account is deactivated. Contact support.' });
    // Saving follows the same allowance as generating: free accounts keep one calendar, entitled accounts are only bounded by a safety cap.
    const { unlimited } = await getCalendarAllowance(user);
    const cap = unlimited ? MAX_SAVED_CALENDARS : FREE_CALENDAR_LIMIT;
    const limitReached = async () => res.status(403).json(unlimited
      ? { success: false, error: `You have reached the maximum of ${MAX_SAVED_CALENDARS} saved calendars.`, code: 'SAVED_CALENDAR_MAX_REACHED', requestId: req.requestId }
      : { success: false, error: 'Your free plan includes one saved calendar, and it has already been saved. Join Growth Academy to save more.', code: 'SAVED_CALENDAR_LIMIT_REACHED', growthAcademyUrl: await getGrowthAcademyUrl() || null, requestId: req.requestId });
    const calendars = db.collection('calendars');
    if (await calendars.countDocuments({ userId }) >= cap) return limitReached();
    // The research behind the calendar's questions, and any lead magnet it promotes, are linked by id.
    const calendar = { userId, name, data, ...(typeof month === 'string' && /^\d{4}-\d{2}$/.test(month) ? { month } : {}), ...(isId(researchId) ? { researchId: new ObjectId(researchId) } : {}), ...(isId(leadMagnetId) ? { leadMagnetId: new ObjectId(leadMagnetId) } : {}), createdAt: new Date() };
    const result = await calendars.insertOne(calendar);
    // Re-check after writing: if simultaneous saves slipped past the count above, only the earliest ones are kept.
    const kept = await calendars.find({ userId }, { projection: { _id: 1 } }).sort({ createdAt: 1, _id: 1 }).limit(cap).toArray();
    if (!kept.some((item) => item._id.equals(result.insertedId))) {
      await calendars.deleteOne({ _id: result.insertedId });
      return limitReached();
    }
    return res.json({ success: true, id: result.insertedId.toString(), message: 'Calendar saved successfully' });
  } catch (error) { next(error); }
});

router.get('/', async (req, res, next) => {
  try {
    const calendars = await (await getDb()).collection('calendars').find({ userId: new ObjectId(req.auth.sub) }).sort({ createdAt: -1 }).toArray();
    return res.json({ success: true, calendars: calendars.map(({ _id, name, data, month, leadMagnetId, createdAt }) => ({ id: _id.toString(), name, data, month, leadMagnetId: leadMagnetId?.toString() || null, created_at: createdAt })) });
  } catch (error) { next(error); }
});

// Lets the app check eligibility before a user starts a new calendar. Generation re-checks this on the server.
router.get('/allowance', async (req, res, next) => {
  try {
    const user = await (await getDb()).collection('users').findOne({ _id: new ObjectId(req.auth.sub) }, { projection: { plan: 1, calendarCount: 1, accountStatus: 1 } });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    if (user.accountStatus === 'DEACTIVATED') return res.status(403).json({ success: false, error: 'This account is deactivated. Contact support.' });
    return res.json({ success: true, allowance: await getCalendarAllowance(user), growthAcademyUrl: await getGrowthAcademyUrl() || null });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const calendar = await (await getDb()).collection('calendars').findOne({ _id: new ObjectId(req.params.id), userId: new ObjectId(req.auth.sub) });
    if (!calendar) return res.status(404).json({ success: false, error: 'Calendar not found or unauthorized' });
    return res.json({ success: true, calendar: { ...calendar, id: calendar._id.toString() } });
  } catch (error) { next(error); }
});

module.exports = router;
