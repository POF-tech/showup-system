const crypto = require('node:crypto');
const express = require('express');
const { getDb } = require('../db');
const { hashPassword } = require('../auth');
const config = require('../config');
const logger = require('../logger');
const { EMAIL_PATTERN, normalizeEmail, hashToken } = require('../services/invitations');
const { sendPasswordResetEmail } = require('../services/email');
const { rateLimit } = require('../rateLimit');

const GENERIC_MESSAGE = 'If an account exists for that email address, we have sent a link to reset the password.';
const INVALID_LINK_MESSAGE = 'This password reset link is invalid or has expired. Please request a new one.';
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;
const MAX_REQUESTS_PER_ACCOUNT_PER_HOUR = 3;

const usable = (now) => ({ usedAt: { $exists: false }, invalidatedAt: { $exists: false }, expiresAt: { $gt: now } });

// Creates a single-use reset token and emails it. Returns a reason string so the caller can log the outcome; it never
// tells the requester whether the account exists.
async function requestPasswordReset(email) {
  const db = await getDb();
  const user = await db.collection('users').findOne({ email }, { projection: { email: 1, name: 1, accountStatus: 1 } });
  if (!user) return 'no_account';
  if (user.accountStatus === 'DEACTIVATED') return 'deactivated';
  const now = new Date();
  const resets = db.collection('password_resets');
  const recent = await resets.countDocuments({ userId: user._id, createdAt: { $gt: new Date(now.getTime() - 60 * 60 * 1000) } });
  if (recent >= MAX_REQUESTS_PER_ACCOUNT_PER_HOUR) return 'rate_limited';
  // Only the newest link works, so an older email cannot be used after a new one is requested.
  await resets.updateMany({ userId: user._id, ...usable(now) }, { $set: { invalidatedAt: now } });
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  await resets.insertOne({ userId: user._id, tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + config.passwordResetExpiryMinutes * 60 * 1000) });
  const resetUrl = `${config.publicAppUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(rawToken)}`;
  const sent = await sendPasswordResetEmail({ user, resetUrl, idempotencyKey: `password-reset-${tokenHash.slice(0, 32)}` });
  return sent ? 'sent' : 'email_not_configured';
}

const router = express.Router();

router.post('/forgot-password', rateLimit({ name: 'forgot-password', windowMs: 15 * 60 * 1000, max: 20 }), (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ success: false, error: 'Enter a valid email address', requestId: req.requestId });
  // Respond before doing any account work so the response and its timing are identical whether or not the account exists.
  res.json({ success: true, message: GENERIC_MESSAGE });
  requestPasswordReset(email)
    .then((outcome) => logger.info('password_reset.requested', { requestId: req.requestId, outcome }))
    .catch((error) => logger.error('password_reset.request.failure', { requestId: req.requestId, errorName: error.name, errorMessage: error.message }));
});

router.get('/reset-password/validate', rateLimit({ name: 'reset-validate', windowMs: 15 * 60 * 1000, max: 60 }), async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) return res.json({ valid: false });
    const reset = await (await getDb()).collection('password_resets').findOne({ tokenHash: hashToken(token), ...usable(new Date()) }, { projection: { _id: 1 } });
    return res.json({ valid: Boolean(reset) });
  } catch (error) { next(error); }
});

router.post('/reset-password', rateLimit({ name: 'reset-password', windowMs: 15 * 60 * 1000, max: 20 }), async (req, res, next) => {
  const { token, password } = req.body || {};
  if (typeof token !== 'string' || !token) return res.status(400).json({ success: false, error: INVALID_LINK_MESSAGE, requestId: req.requestId });
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ success: false, error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`, requestId: req.requestId });
  }
  try {
    const db = await getDb();
    const resets = db.collection('password_resets');
    const tokenHash = hashToken(token);
    const now = new Date();
    // Check first so an invalid link is rejected without paying for a password hash.
    if (!await resets.findOne({ tokenHash, ...usable(now) }, { projection: { _id: 1 } })) return res.status(400).json({ success: false, error: INVALID_LINK_MESSAGE, requestId: req.requestId });
    const passwordHash = await hashPassword(password);
    // Claim the token atomically: of two simultaneous submissions only one can succeed, and it can never be reused.
    const claimed = await resets.findOneAndUpdate({ tokenHash, ...usable(new Date()) }, { $set: { usedAt: new Date() } }, { returnDocument: 'after' });
    const reset = claimed?.value !== undefined ? claimed.value : claimed;
    if (!reset) return res.status(400).json({ success: false, error: INVALID_LINK_MESSAGE, requestId: req.requestId });
    // The account is identified only by the token record, never by anything the browser sends. Bumping sessionVersion
    // signs the account out everywhere, so anyone who knew the old password loses access immediately.
    const updated = await db.collection('users').updateOne({ _id: reset.userId, accountStatus: { $ne: 'DEACTIVATED' } }, { $set: { password: passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() }, $inc: { sessionVersion: 1 } });
    if (!updated.matchedCount) return res.status(400).json({ success: false, error: INVALID_LINK_MESSAGE, requestId: req.requestId });
    await resets.updateMany({ userId: reset.userId, ...usable(new Date()) }, { $set: { invalidatedAt: new Date() } });
    logger.info('password_reset.completed', { requestId: req.requestId, userId: reset.userId.toString() });
    return res.json({ success: true, message: 'Your password has been updated. You can now log in with your new password.' });
  } catch (error) { next(error); }
});

module.exports = router;
module.exports.requestPasswordReset = requestPasswordReset;
