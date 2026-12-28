const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Express "trust proxy" value: a hop count ("1"), "true"/"false", or a list of trusted proxy addresses. Unset means the
// server is reached directly. It decides which address counts as the client for rate limiting.
function parseTrustProxy(value) {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  if (/^\d+$/.test(text)) return Number(text);
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  return text;
}

const config = {
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGO_URI || process.env.MONGODB_URI,
  mongoDb: process.env.MONGODB_DB || 'show_up',
  jwtSecret: process.env.JWT_SECRET,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 90000),
  // Research runs Claude's web search tool, which takes longer than a plain request.
  researchTimeoutMs: Number(process.env.RESEARCH_TIMEOUT_MS || 120000),
  // The basic tool: the newer web_search_20260318 filters results by running code between searches, which took over
  // two minutes for one research step and timed out.
  webSearchTool: process.env.ANTHROPIC_WEB_SEARCH_TOOL || 'web_search_20250305',
  // Optional research sources. Each one is skipped, and reported as not connected, until its key is set.
  // SERPAPI_API_KEY also covers Reddit (Google's index of reddit.com).
  serpApiKey: process.env.SERPAPI_API_KEY,
  youtubeApiKey: process.env.YOUTUBE_API_KEY,
  researchCacheDays: Number(process.env.RESEARCH_CACHE_DAYS || 7),
  // Lead magnet grades (re-grades included) a free member may run. Premium and Growth Academy members are unlimited.
  freeGradeLimit: Number(process.env.FREE_GRADE_LIMIT || 3),
  invitationExpiryDays: Number(process.env.INVITATION_EXPIRY_DAYS || 7),
  publicAppUrl: process.env.PUBLIC_APP_URL || 'http://localhost:3000',
  adminEmails: String(process.env.ADMIN_EMAILS || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  welcomeEmailRetryDelayMs: Number(process.env.WELCOME_EMAIL_RETRY_DELAY_MS || 5000),
  resendApiKey: process.env.RESEND_API_KEY,
  resendApiUrl: (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/$/, ''),
  passwordResetExpiryMinutes: Number(process.env.PASSWORD_RESET_EXPIRY_MINUTES || 60),
  // Destination for the "Join Growth Academy" upgrade prompt. Left empty until the real URL is supplied.
  growthAcademyUrl: /^https?:\/\//i.test(String(process.env.GROWTH_ACADEMY_URL || '').trim()) ? String(process.env.GROWTH_ACADEMY_URL).trim() : '',
  emailFrom: process.env.EMAIL_FROM,
  convertKitApiKey: process.env.CONVERTKIT_API_KEY,
  convertKitTagId: process.env.CONVERTKIT_TAG_ID,
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000'
};

function validateConfig({ requireAi = false } = {}) {
  const required = [
    ['mongoUri', 'MONGO_URI'],
    ['jwtSecret', 'JWT_SECRET']
  ];
  if (requireAi) required.push(['anthropicApiKey', 'ANTHROPIC_API_KEY']);
  const missing = required.filter(([key]) => isPlaceholder(config[key]));
  if (missing.length) throw new Error(`Missing environment variables: ${missing.map(([, name]) => name).join(', ')}`);
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }
  if (!Number.isInteger(config.aiTimeoutMs) || config.aiTimeoutMs < 1000 || config.aiTimeoutMs > 120000) {
    throw new Error('AI_TIMEOUT_MS must be between 1000 and 120000 milliseconds');
  }
  if (!Number.isInteger(config.researchTimeoutMs) || config.researchTimeoutMs < 10000 || config.researchTimeoutMs > 300000) {
    throw new Error('RESEARCH_TIMEOUT_MS must be between 10000 and 300000 milliseconds');
  }
  if (!Number.isInteger(config.freeGradeLimit) || config.freeGradeLimit < 0 || config.freeGradeLimit > 100) {
    throw new Error('FREE_GRADE_LIMIT must be a whole number between 0 and 100');
  }
  if (!Number.isInteger(config.researchCacheDays) || config.researchCacheDays < 1 || config.researchCacheDays > 90) {
    throw new Error('RESEARCH_CACHE_DAYS must be between 1 and 90');
  }
  if (!Number.isInteger(config.passwordResetExpiryMinutes) || config.passwordResetExpiryMinutes < 5 || config.passwordResetExpiryMinutes > 1440) {
    throw new Error('PASSWORD_RESET_EXPIRY_MINUTES must be between 5 and 1440');
  }
  if (!Number.isInteger(config.invitationExpiryDays) || config.invitationExpiryDays < 1 || config.invitationExpiryDays > 30) {
    throw new Error('INVITATION_EXPIRY_DAYS must be between 1 and 30');
  }
}

function isPlaceholder(value) {
  return !value || String(value).startsWith('PASTE_') || String(value).includes('your_');
}

module.exports = { ...config, validateConfig, isPlaceholder, parseTrustProxy };
