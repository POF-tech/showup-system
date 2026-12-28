const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const config = require('../config');

const GROWTH_ACADEMY = 'GROWTH_ACADEMY';
const FREE_CALENDAR_LIMIT = 1;
const CALENDAR_LIMIT_CODE = 'CALENDAR_LIMIT_REACHED';

async function hasActiveGrowthAccess(userId) {
  const db = await getDb();
  const userObjectId = typeof userId === 'string' ? new ObjectId(userId) : userId;
  const entitlement = await db.collection('entitlements').findOne({ userId: userObjectId, type: GROWTH_ACADEMY, status: 'ACTIVE' });
  return Boolean(entitlement);
}

async function grantGrowthAccess(userId, source = 'invitation', session) {
  const db = await getDb();
  const userObjectId = typeof userId === 'string' ? new ObjectId(userId) : userId;
  await db.collection('entitlements').updateOne(
    { userId: userObjectId, type: GROWTH_ACADEMY },
    { $set: { status: 'ACTIVE', source, updatedAt: new Date() }, $setOnInsert: { userId: userObjectId, type: GROWTH_ACADEMY, createdAt: new Date() } },
    { upsert: true, ...(session ? { session } : {}) }
  );
}

// The single source of truth for how many calendars a user may generate. Premium plans and active Growth Academy
// entitlements are unlimited; everyone else gets FREE_CALENDAR_LIMIT. Accounts created before calendarCount was tracked
// fall back to counting their saved calendars.
async function getCalendarAllowance(user) {
  const unlimited = user.plan === 'premium' || await hasActiveGrowthAccess(user._id);
  if (unlimited) return { unlimited: true, limit: null, used: user.calendarCount || 0, canCreate: true };
  const used = user.calendarCount || await (await getDb()).collection('calendars').countDocuments({ userId: user._id });
  return { unlimited: false, limit: FREE_CALENDAR_LIMIT, used, canCreate: used < FREE_CALENDAR_LIMIT };
}

// Atomically takes a free user's calendar slot. Only one of several simultaneous requests can match the filter.
async function reserveFreeCalendar(userId) {
  const result = await (await getDb()).collection('users').updateOne(
    { _id: userId, $or: [{ calendarCount: { $exists: false } }, { calendarCount: null }, { calendarCount: { $lt: FREE_CALENDAR_LIMIT } }] },
    { $inc: { calendarCount: 1 } }
  );
  return result.modifiedCount === 1;
}

// Gives the slot back when generation fails, so a failed attempt does not use up the allowance.
async function releaseFreeCalendar(userId) {
  await (await getDb()).collection('users').updateOne({ _id: userId, calendarCount: { $gt: 0 } }, { $inc: { calendarCount: -1 } });
}

// Lead magnet grades follow the same pattern as calendars, counted in gradeCount. Re-grades count as grades, because each
// one runs fresh research. Grading never uses up a free member's calendar.
const GRADE_LIMIT_CODE = 'GRADE_LIMIT_REACHED';

async function getGradeAllowance(user) {
  const unlimited = user.plan === 'premium' || await hasActiveGrowthAccess(user._id);
  const used = user.gradeCount || 0;
  if (unlimited) return { unlimited: true, limit: null, used, canGrade: true };
  return { unlimited: false, limit: config.freeGradeLimit, used, canGrade: used < config.freeGradeLimit };
}

async function reserveFreeGrade(userId) {
  const result = await (await getDb()).collection('users').updateOne(
    { _id: userId, $or: [{ gradeCount: { $exists: false } }, { gradeCount: null }, { gradeCount: { $lt: config.freeGradeLimit } }] },
    { $inc: { gradeCount: 1 } }
  );
  return result.modifiedCount === 1;
}

async function releaseFreeGrade(userId) {
  await (await getDb()).collection('users').updateOne({ _id: userId, gradeCount: { $gt: 0 } }, { $inc: { gradeCount: -1 } });
}

module.exports = { GRADE_LIMIT_CODE, getGradeAllowance, reserveFreeGrade, releaseFreeGrade, GROWTH_ACADEMY, FREE_CALENDAR_LIMIT, CALENDAR_LIMIT_CODE, hasActiveGrowthAccess, grantGrowthAccess, getCalendarAllowance, reserveFreeCalendar, releaseFreeCalendar };