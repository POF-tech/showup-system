const crypto = require('node:crypto');
const { ObjectId } = require('mongodb');
const config = require('../../config');
const logger = require('../../logger');
const { getDb } = require('../../db');
const { generateJson } = require('../ai');
const sources = require('./sources');

const { SOURCE } = sources;
const clip = (value, max = 300) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

// The latest result from each source since the server started, for the admin research panel. Members never see it.
const health = new Map();
function recordHealth(name, status, count, error) {
  if (status === 'not_connected') return;
  health.set(name, { status, count, at: new Date().toISOString(), ...(error ? { error: clip(error.message, 160) } : {}) });
}

// Every source with whether its key is set and how it last went, in display order.
function sourceHealth(adapters = sources) {
  const configured = {
    [SOURCE.autocomplete]: adapters.serpApi.configured(), [SOURCE.peopleAlsoAsk]: adapters.serpApi.configured(), [SOURCE.trends]: adapters.serpApi.configured(),
    [SOURCE.reddit]: adapters.serpApi.configured(), [SOURCE.youtube]: adapters.youtube.configured(), [SOURCE.web]: adapters.web.configured(), [SOURCE.market]: adapters.market.configured()
  };
  return Object.values(SOURCE).map((name) => ({ name, configured: Boolean(configured[name]), last: health.get(name) || null }));
}

// Results are cached per source and search phrase, so the same searches are not paid for twice within RESEARCH_CACHE_DAYS.
const mongoCache = {
  async get(key) {
    const entry = await (await getDb()).collection('research_cache').findOne({ key });
    return entry && entry.expiresAt > new Date() ? entry.value : undefined;
  },
  async set(key, value) {
    const now = Date.now();
    await (await getDb()).collection('research_cache').updateOne({ key }, { $set: { key, value, createdAt: new Date(now), expiresAt: new Date(now + config.researchCacheDays * 86400000) } }, { upsert: true });
  }
};

function memoryCache() {
  const entries = new Map();
  return { async get(key) { return entries.get(key); }, async set(key, value) { entries.set(key, value); } };
}

const cacheKey = (name, input) => `${name}:${crypto.createHash('sha256').update(JSON.stringify(input).toLowerCase()).digest('hex').slice(0, 40)}`;

async function cached(cache, name, input, work) {
  const key = cacheKey(name, input);
  try {
    const hit = await cache.get(key);
    if (hit !== undefined) return { value: hit, cached: true };
  } catch (error) { logger.warn('research.cache.read_failure', { errorMessage: error.message }); }
  const value = await work();
  cache.set(key, value).catch((error) => logger.warn('research.cache.write_failure', { errorMessage: error.message }));
  return { value, cached: false };
}

// Short phrases people would actually type, derived from the business or lead magnet, so every source searches well.
async function searchPhrases(business, topic, generate = generateJson) {
  try {
    const result = await generate(`Return valid JSON only, with no commentary. Write 3 short search phrases (2 to 5 words each) that this audience would type into Google or post on Reddit when looking for help with this topic. Use their everyday words, not marketing language.
Niche: ${clip(business.niche, 200)}. Audience: ${clip(business.audience, 300)}. Topic: ${clip(topic, 400)}.
Format: {"phrases":["...","...","..."]}`, 300);
    const phrases = (Array.isArray(result?.phrases) ? result.phrases : []).map((phrase) => clip(phrase, 80)).filter(Boolean).slice(0, 3);
    if (phrases.length) return phrases;
  } catch (error) {
    logger.warn('research.phrases.failure', { errorMessage: error.message });
  }
  return [clip(topic || business.niche, 80)].filter(Boolean);
}

const dedupe = (findings) => {
  const seen = new Set();
  return findings.filter((item) => { const key = item.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); if (!key || seen.has(key)) return false; seen.add(key); return true; });
};

// Runs every connected audience source in parallel. A source that fails or is not connected is reported, never fatal.
// Returns { phrases, findings (each with an id such as "a12"), trend, sources: [{ name, status, count }] }.
async function researchAudience({ business, topic }, deps = {}) {
  const { adapters = sources, cache = mongoCache, generate = generateJson, search, fetchImpl } = deps;
  const phrases = await searchPhrases(business, topic, generate);
  const report = [];
  const run = async (name, configured, work) => {
    if (!configured) { report.push({ name, status: 'not_connected', count: 0 }); return []; }
    try {
      const value = await work();
      const count = Array.isArray(value) ? value.length : (value ? 1 : 0);
      report.push({ name, status: 'ok', count });
      recordHealth(name, 'ok', count);
      return value;
    } catch (error) {
      logger.warn('research.source.failure', { source: name, statusCode: error.statusCode, errorMessage: error.message });
      report.push({ name, status: 'unavailable', count: 0 });
      recordHealth(name, 'unavailable', 0, error);
      return null;
    }
  };
  // One phrase failing does not lose the others; the source only counts as unavailable when every phrase fails.
  const perPhrase = (name, method) => async () => {
    const results = await Promise.allSettled(phrases.map((phrase) => cached(cache, name, phrase, () => method(phrase, fetchImpl))));
    const done = results.filter((result) => result.status === 'fulfilled');
    if (!done.length) throw results[0].reason;
    return done.flatMap((result) => result.value.value);
  };
  const serpConnected = adapters.serpApi.configured();
  const [autocomplete, peopleAlsoAsk, trend, reddit, youtube, web] = await Promise.all([
    run(SOURCE.autocomplete, serpConnected, perPhrase('autocomplete', adapters.serpApi.autocomplete)),
    run(SOURCE.peopleAlsoAsk, serpConnected, perPhrase('paa', adapters.serpApi.peopleAlsoAsk)),
    run(SOURCE.trends, serpConnected, async () => (await cached(cache, 'trends', phrases[0], () => adapters.serpApi.trends(phrases[0], fetchImpl))).value),
    run(SOURCE.reddit, serpConnected, perPhrase('reddit', adapters.serpApi.reddit)),
    run(SOURCE.youtube, adapters.youtube.configured(), perPhrase('youtube', adapters.youtube.search)),
    run(SOURCE.web, adapters.web.configured(), async () => (await cached(cache, 'web', { phrases, audience: business.audience }, () => adapters.web.search({ phrases, business }, search))).value)
  ]);
  const findings = dedupe([...(peopleAlsoAsk || []), ...(reddit || []), ...(web || []), ...(youtube || []), ...(autocomplete || [])])
    .slice(0, 80).map((item, index) => ({ id: `a${index + 1}`, ...item }));
  const order = Object.values(SOURCE);
  report.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return { phrases, findings, trend: trend && trend.direction !== 'unknown' ? { phrase: trend.phrase, direction: trend.direction } : null, sources: report };
}

// Competitor research for a lead magnet. Returns { leadMagnets (each with an id such as "m3"), source: { name, status, count } }.
async function researchMarket({ business, leadMagnet }, deps = {}) {
  const { adapters = sources, cache = mongoCache, search } = deps;
  if (!adapters.market.configured()) return { leadMagnets: [], source: { name: SOURCE.market, status: 'not_connected', count: 0 } };
  try {
    const { value } = await cached(cache, 'market', { niche: business.niche, audience: business.audience, title: leadMagnet.title, format: leadMagnet.format, problem: leadMagnet.problem }, () => adapters.market.search({ business, leadMagnet }, search));
    recordHealth(SOURCE.market, 'ok', value.length);
    return { leadMagnets: value.map((item, index) => ({ id: `m${index + 1}`, ...item })), source: { name: SOURCE.market, status: 'ok', count: value.length } };
  } catch (error) {
    logger.warn('research.source.failure', { source: SOURCE.market, statusCode: error.statusCode, errorMessage: error.message });
    recordHealth(SOURCE.market, 'unavailable', 0, error);
    return { leadMagnets: [], source: { name: SOURCE.market, status: 'unavailable', count: 0 } };
  }
}

// Research is saved on its own record so a calendar or a grade can always show where its findings came from.
async function saveResearch(userId, kind, research) {
  const result = await (await getDb()).collection('research').insertOne({ userId: new ObjectId(String(userId)), kind, ...research, createdAt: new Date() });
  return result.insertedId.toString();
}

async function loadResearch(userId, researchId) {
  if (!ObjectId.isValid(researchId)) return null;
  return (await getDb()).collection('research').findOne({ _id: new ObjectId(researchId), userId: new ObjectId(String(userId)) });
}

module.exports = { researchAudience, researchMarket, saveResearch, loadResearch, searchPhrases, memoryCache, sourceHealth, SOURCE };
