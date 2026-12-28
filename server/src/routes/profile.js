const express = require('express');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const { requireAuth } = require('../auth');

// Reusable onboarding answers. The planning month and important dates are calendar-specific, so they are not stored here.
const TEXT_FIELDS = ['niche', 'audience', 'product', 'offer', 'pains'];
const PLATFORMS = ['Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'Facebook', 'Pinterest'];
const FREQUENCIES = ['3', '4', '5'];
const MAX_TEXT_LENGTH = 2000;

function sanitizeProfile(input) {
  const body = input && typeof input === 'object' ? input : {};
  const profile = {};
  for (const key of TEXT_FIELDS) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'string') return { error: `${key} must be text` };
    if (body[key].length > MAX_TEXT_LENGTH) return { error: `${key} must be ${MAX_TEXT_LENGTH} characters or fewer` };
    profile[key] = body[key].trim();
  }
  if (body.platforms !== undefined) {
    if (!Array.isArray(body.platforms)) return { error: 'platforms must be a list' };
    profile.platforms = PLATFORMS.filter((platform) => body.platforms.includes(platform));
  }
  if (body.frequency !== undefined) {
    if (!FREQUENCIES.includes(String(body.frequency))) return { error: 'frequency must be 3, 4 or 5' };
    profile.frequency = String(body.frequency);
  }
  // The member's chosen lead magnet (a grade id), for the calendar and later content tools. null clears it.
  if (body.leadMagnetId !== undefined) {
    if (body.leadMagnetId !== null && !(typeof body.leadMagnetId === 'string' && ObjectId.isValid(body.leadMagnetId))) return { error: 'That lead magnet could not be found.' };
    profile.leadMagnetId = body.leadMagnetId;
  }
  if (!Object.keys(profile).length) return { error: 'No profile fields supplied' };
  return { profile };
}

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const user = await (await getDb()).collection('users').findOne({ _id: new ObjectId(req.auth.sub) }, { projection: { profile: 1, profileUpdatedAt: 1, accountStatus: 1 } });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    if (user.accountStatus === 'DEACTIVATED') return res.status(403).json({ success: false, error: 'This account is deactivated. Contact support.' });
    return res.json({ success: true, profile: user.profile || null, updatedAt: user.profileUpdatedAt || null });
  } catch (error) { next(error); }
});

router.put('/', async (req, res, next) => {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const { profile, error } = sanitizeProfile(body);
  if (error) return res.status(400).json({ success: false, error, requestId: req.requestId });
  try {
    if (profile.leadMagnetId) {
      const owned = await (await getDb()).collection('lead_magnets').findOne({ _id: new ObjectId(profile.leadMagnetId), userId: new ObjectId(req.auth.sub) }, { projection: { _id: 1 } });
      if (!owned) return res.status(404).json({ success: false, error: 'That lead magnet could not be found.', requestId: req.requestId });
    }
    const now = new Date();
    // Dotted paths merge into any existing profile so a partial save never wipes other saved fields.
    const updates = Object.fromEntries(Object.entries(profile).map(([key, value]) => [`profile.${key}`, value]));
    const result = await (await getDb()).collection('users').findOneAndUpdate(
      { _id: new ObjectId(req.auth.sub), accountStatus: { $ne: 'DEACTIVATED' } },
      { $set: { ...updates, profileUpdatedAt: now } },
      { projection: { profile: 1 }, returnDocument: 'after' }
    );
    const user = result?.value !== undefined ? result.value : result;
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    return res.json({ success: true, profile: user.profile, updatedAt: now });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.sanitizeProfile = sanitizeProfile;
