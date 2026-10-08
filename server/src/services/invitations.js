const crypto = require('node:crypto');
const { getDb } = require('../db');
const config = require('../config');
const { sendInvitationEmail } = require('./convertKit');

const INVITATION_STATUSES = Object.freeze({ PENDING: 'PENDING', REDEEMED: 'REDEEMED', REVOKED: 'REVOKED', EXPIRED: 'EXPIRED' });

function normalizeEmail(email) { return String(email || '').trim().toLowerCase(); }
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function createRawToken() { return crypto.randomBytes(32).toString('base64url'); }
function expiryDate() { return new Date(Date.now() + config.invitationExpiryDays * 24 * 60 * 60 * 1000); }

async function createInvitation(email, name = '') {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !normalizedEmail.includes('@')) throw new Error('A valid email is required');
  const db = await getDb();
  const existing = await db.collection('invitations').findOne({ email: normalizedEmail, status: INVITATION_STATUSES.PENDING });
  const rawToken = createRawToken();
  const invitation = { email: normalizedEmail, name, tokenHash: hashToken(rawToken), status: INVITATION_STATUSES.PENDING, expiresAt: expiryDate(), createdAt: new Date() };
  if (existing) {
    await db.collection('invitations').updateOne({ _id: existing._id }, { $set: { ...invitation, resentAt: new Date() } });
    invitation.id = existing._id;
  } else {
    const result = await db.collection('invitations').insertOne(invitation);
    invitation.id = result.insertedId;
  }
  const invitationUrl = `${config.publicAppUrl.replace(/\/$/, '')}/register?token=${encodeURIComponent(rawToken)}`;
  try {
    const emailSent = await sendInvitationEmail({ email: normalizedEmail, name, invitationUrl, expiresAt: invitation.expiresAt });
    return { invitation, invitationUrl, emailSent, emailError: null };
  } catch (error) {
    return { invitation, invitationUrl, emailSent: false, emailError: error.message };
  }
}

async function findValidInvitation(token) {
  if (!token || typeof token !== 'string') return { invitation: null, reason: 'invalid' };
  const db = await getDb();
  const invitation = await db.collection('invitations').findOne({ tokenHash: hashToken(token) });
  if (!invitation) return { invitation: null, reason: 'invalid' };
  if (invitation.status !== INVITATION_STATUSES.PENDING) return { invitation: null, reason: invitation.status.toLowerCase() };
  if (new Date(invitation.expiresAt) <= new Date()) {
    await db.collection('invitations').updateOne({ _id: invitation._id, status: INVITATION_STATUSES.PENDING }, { $set: { status: INVITATION_STATUSES.EXPIRED, expiredAt: new Date() } });
    return { invitation: null, reason: 'expired' };
  }
  return { invitation, reason: null };
}

async function redeemInvitation(token, userId, session) {
  const db = await getDb();
  const result = await db.collection('invitations').findOneAndUpdate(
    { tokenHash: hashToken(token), status: INVITATION_STATUSES.PENDING, expiresAt: { $gt: new Date() } },
    { $set: { status: INVITATION_STATUSES.REDEEMED, redeemedAt: new Date(), redeemedUserId: userId } },
    { returnDocument: 'after', ...(session ? { session } : {}) }
  );
  return result.value || result;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
class InvitationEditError extends Error {
  constructor(message, statusCode) { super(message); this.name = 'InvitationEditError'; this.statusCode = statusCode; }
}

// Corrects the address on a pending invitation. The original link was sent to the old address, so a fresh token and expiry
// are issued (invalidating the old link) and the invitation is emailed to the corrected address.
async function changeInvitationEmail(id, email, { hasActiveGrowthAccess } = {}) {
  const normalizedEmail = normalizeEmail(email);
  if (!EMAIL_PATTERN.test(normalizedEmail)) throw new InvitationEditError('Enter a valid email address', 400);
  const db = await getDb();
  const current = await db.collection('invitations').findOne({ _id: id });
  if (!current) throw new InvitationEditError('Invitation not found', 404);
  if (current.status === INVITATION_STATUSES.REDEEMED) throw new InvitationEditError('This invitation has already been redeemed. The member\'s login email belongs to their account and cannot be changed here.', 409);
  if (current.status !== INVITATION_STATUSES.PENDING) throw new InvitationEditError(`Only pending invitations can be edited. This invitation is ${current.status.toLowerCase()} - send a new invitation to the correct address instead.`, 409);
  if (new Date(current.expiresAt) <= new Date()) {
    await db.collection('invitations').updateOne({ _id: current._id, status: INVITATION_STATUSES.PENDING }, { $set: { status: INVITATION_STATUSES.EXPIRED, expiredAt: new Date() } });
    throw new InvitationEditError('This invitation has expired. Send a new invitation to the correct address instead.', 409);
  }
  if (normalizedEmail === current.email) throw new InvitationEditError('The new email address is the same as the current one', 400);
  const duplicate = await db.collection('invitations').findOne({ email: normalizedEmail, status: INVITATION_STATUSES.PENDING, _id: { $ne: current._id } });
  if (duplicate) throw new InvitationEditError('A pending invitation already exists for this email address', 409);
  if (hasActiveGrowthAccess) {
    const existingUser = await db.collection('users').findOne({ email: normalizedEmail }, { projection: { _id: 1 } });
    if (existingUser && await hasActiveGrowthAccess(existingUser._id)) throw new InvitationEditError('This user already has active Growth Academy access.', 409);
  }
  const rawToken = createRawToken();
  const now = new Date();
  // Conditional on the invitation still being pending with the old address, so a concurrent redeem or edit cannot be overwritten.
  const result = await db.collection('invitations').findOneAndUpdate(
    { _id: current._id, status: INVITATION_STATUSES.PENDING, email: current.email },
    { $set: { email: normalizedEmail, tokenHash: hashToken(rawToken), expiresAt: expiryDate(), emailChangedAt: now, updatedAt: now }, $push: { previousEmails: { email: current.email, changedAt: now } } },
    { returnDocument: 'after' }
  );
  const invitation = result?.value !== undefined ? result.value : result;
  if (!invitation) throw new InvitationEditError('This invitation changed while you were editing it. Refresh and try again.', 409);
  const invitationUrl = `${config.publicAppUrl.replace(/\/$/, '')}/register?token=${encodeURIComponent(rawToken)}`;
  try {
    const emailSent = await sendInvitationEmail({ email: normalizedEmail, name: invitation.name || '', invitationUrl, expiresAt: invitation.expiresAt });
    return { invitation, invitationUrl, emailSent, emailError: null };
  } catch (error) {
    return { invitation, invitationUrl, emailSent: false, emailError: error.message };
  }
}

function publicInvitation(invitation) { return { id: (invitation._id || invitation.id).toString(), email: invitation.email, status: invitation.status, expiresAt: invitation.expiresAt, createdAt: invitation.createdAt, redeemedAt: invitation.redeemedAt || null }; }

module.exports = { INVITATION_STATUSES, EMAIL_PATTERN, InvitationEditError, normalizeEmail, hashToken, createInvitation, changeInvitationEmail, findValidInvitation, redeemInvitation, publicInvitation };