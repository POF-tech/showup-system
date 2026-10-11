const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { ObjectId } = require('mongodb');
const config = require('./config');
const { getDb } = require('./db');

function assertJwtConfigured() {
  if (!config.jwtSecret) throw new Error('JWT_SECRET is not configured');
}

async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function createToken(user) {
  assertJwtConfigured();
  // sv ties the token to the account's session version. A password reset bumps the version, which ends every earlier session.
  return jwt.sign({ sub: user._id.toString(), sv: user.sessionVersion || 0 }, config.jwtSecret, { expiresIn: '7d' });
}

const SESSION_ENDED = 'Your session has ended. Please log in again.';

async function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token || !config.jwtSecret) return res.status(401).json({ success: false, error: 'Unauthorized' });
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid or expired token' });
  }
  try {
    if (!ObjectId.isValid(payload.sub)) return res.status(401).json({ success: false, error: 'Invalid or expired token' });
    // Tokens issued before the account's current session version (i.e. before a password reset) are no longer accepted.
    const user = await (await getDb()).collection('users').findOne({ _id: new ObjectId(payload.sub) }, { projection: { sessionVersion: 1 } });
    if (!user || (user.sessionVersion || 0) !== (payload.sv || 0)) return res.status(401).json({ success: false, error: SESSION_ENDED, code: 'SESSION_ENDED' });
    req.auth = payload;
    next();
  } catch (error) { next(error); }
}

async function requireAdmin(req, res, next) {
  try {
    const user = await (await getDb()).collection('users').findOne({ _id: new ObjectId(req.auth.sub) }, { projection: { role: 1, email: 1 } });
    if (!user || user.role !== 'ADMIN') return res.status(403).json({ success: false, error: 'Admin access required' });
    req.adminUser = user;
    next();
  } catch (error) { next(error); }
}

module.exports = { hashPassword, verifyPassword, createToken, requireAuth, requireAdmin };
