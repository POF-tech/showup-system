const { getDb } = require('../db');
const config = require('../config');
const logger = require('../logger');

const GROWTH_ACADEMY_URL_KEY = 'growthAcademyUrl';
const MAX_URL_LENGTH = 2000;

// Accepts only absolute http(s) URLs. An empty value is allowed and clears the setting.
function normalizeGrowthAcademyUrl(value) {
  if (typeof value !== 'string') return { error: 'Growth Academy URL must be text' };
  const text = value.trim();
  if (!text) return { url: '' };
  if (text.length > MAX_URL_LENGTH) return { error: `Growth Academy URL must be ${MAX_URL_LENGTH} characters or fewer` };
  let parsed;
  try { parsed = new URL(text); } catch { return { error: 'Enter a valid website address starting with http:// or https://' }; }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return { error: 'Enter a valid website address starting with http:// or https://' };
  return { url: parsed.href };
}

// The value saved from the admin page is the source of truth. GROWTH_ACADEMY_URL in the environment is only used until an
// admin has saved the setting for the first time. Never throws: the upgrade prompt simply shows no link if this fails.
async function getGrowthAcademyUrl() {
  try {
    const saved = await (await getDb()).collection('settings').findOne({ _id: GROWTH_ACADEMY_URL_KEY });
    if (saved) return normalizeGrowthAcademyUrl(saved.value).url || '';
  } catch (error) {
    logger.error('settings.growth_academy_url.read_failure', { errorName: error.name, errorMessage: error.message });
  }
  return config.growthAcademyUrl || '';
}

async function saveGrowthAcademyUrl(url, adminUserId) {
  await (await getDb()).collection('settings').updateOne(
    { _id: GROWTH_ACADEMY_URL_KEY },
    { $set: { value: url, updatedAt: new Date(), updatedBy: adminUserId } },
    { upsert: true }
  );
}

module.exports = { normalizeGrowthAcademyUrl, getGrowthAcademyUrl, saveGrowthAcademyUrl };
