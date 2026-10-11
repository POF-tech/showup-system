const crypto = require('node:crypto');
const { getDb } = require('./db');

// Counts are kept in MongoDB so the limit holds across server instances and restarts. Entries remove themselves through
// a TTL index on expiresAt. Client addresses are stored as hashes, never in the clear.
const mongoStore = {
  async count(key, windowMs) {
    return (await getDb()).collection('rate_limits').countDocuments({ key, createdAt: { $gt: new Date(Date.now() - windowMs) } });
  },
  async record(key, windowMs) {
    const now = Date.now();
    await (await getDb()).collection('rate_limits').insertOne({ key, createdAt: new Date(now), expiresAt: new Date(now + windowMs) });
  }
};

function memoryStore() {
  const hits = new Map();
  return {
    async count(key, windowMs) { return (hits.get(key) || []).filter((time) => Date.now() - time < windowMs).length; },
    async record(key) { hits.set(key, [...(hits.get(key) || []), Date.now()]); }
  };
}

// Limits requests per client address. req.ip is the real client address only when TRUST_PROXY is set correctly for the host.
function rateLimit({ name, windowMs, max, store = mongoStore }) {
  return async (req, res, next) => {
    try {
      const key = `${name}:${crypto.createHash('sha256').update(String(req.ip || 'unknown')).digest('hex').slice(0, 32)}`;
      if (await store.count(key, windowMs) >= max) {
        return res.status(429).json({ success: false, error: 'Too many attempts. Please wait a few minutes and try again.', requestId: req.requestId });
      }
      await store.record(key, windowMs);
      next();
    } catch (error) { next(error); }
  };
}

module.exports = { rateLimit, memoryStore };
