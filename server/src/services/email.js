const config = require('../config');
const logger = require('../logger');
const { getDb } = require('../db');

const EMAIL_TIMEOUT_MS = 15000;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const emailDomain = (email) => String(email || '').split('@')[1];
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const appUrl = () => config.publicAppUrl.replace(/\/$/, '');

function layout(bodyHtml) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1a1a2e;line-height:1.6"><p style="font-size:20px;font-weight:800;letter-spacing:.08em;color:#2B0F3A;margin:0 0 24px">SHOW<span style="color:#C2185B">UPP</span></p>${bodyHtml}</div>`;
}
const button = (url, label) => `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#C2185B;color:#ffffff;text-decoration:none;padding:12px 20px;font-weight:600;display:inline-block">${escapeHtml(label)}</a></p>`;

// Sends one transactional email through Resend. Returns false when the provider is not configured and throws on a provider error.
// The idempotency key makes a retried request safe: Resend will not deliver the same key twice.
async function sendTransactionalEmail({ kind, to, subject, html, text, idempotencyKey }) {
  if (!config.resendApiKey || !config.emailFrom) {
    logger.warn('email.not_configured', { kind, emailDomain: emailDomain(to) });
    return false;
  }
  const response = await fetch(`${config.resendApiUrl}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
    body: JSON.stringify({ from: config.emailFrom, to: [to], subject, html, text })
  });
  if (!response.ok) {
    logger.error('email.failure', { kind, statusCode: response.status, emailDomain: emailDomain(to) });
    throw new Error(`Email provider returned ${response.status}`);
  }
  logger.info('email.sent', { kind, emailDomain: emailDomain(to) });
  return true;
}

function welcomeEmail({ name }) {
  const greeting = firstName(name) ? `Hi ${firstName(name)},` : 'Hi there,';
  const url = appUrl();
  return {
    subject: 'Welcome to ShowUpp!',
    html: layout(`<p>${escapeHtml(greeting)}</p><p><strong>Welcome to ShowUpp!</strong></p><p>Your account has been created successfully, and we're glad to have you here.</p><p>You can now sign in to ShowUpp and start building and managing your content calendars.</p>${button(url, 'Go to ShowUpp')}<p>We're looking forward to helping you stay organised and show up for your audience every single day.</p><p>Welcome aboard!</p><p>The ShowUpp Team</p>`),
    text: `${greeting}\n\nWelcome to ShowUpp!\n\nYour account has been created successfully, and we're glad to have you here.\n\nYou can now sign in to ShowUpp and start building and managing your content calendars:\n${url}\n\nWe're looking forward to helping you stay organised and show up for your audience every single day.\n\nWelcome aboard!\n\nThe ShowUpp Team`
  };
}

function passwordResetEmail({ name, resetUrl, expiryMinutes }) {
  const greeting = firstName(name) ? `Hi ${firstName(name)},` : 'Hi there,';
  return {
    subject: 'Reset your ShowUpp password',
    html: layout(`<p>${escapeHtml(greeting)}</p><p>We received a request to reset the password for your ShowUpp account.</p>${button(resetUrl, 'Choose a new password')}<p>This link expires in ${expiryMinutes} minutes and can only be used once.</p><p>If you didn't ask for this, you can safely ignore this email - your password will stay the same.</p><p>The ShowUpp Team</p>`),
    text: `${greeting}\n\nWe received a request to reset the password for your ShowUpp account.\n\nChoose a new password here:\n${resetUrl}\n\nThis link expires in ${expiryMinutes} minutes and can only be used once.\n\nIf you didn't ask for this, you can safely ignore this email - your password will stay the same.\n\nThe ShowUpp Team`
  };
}

// Sends the welcome email at most once per account. The user record is claimed atomically first, so a retried or concurrent
// call cannot send a second copy. Never throws: a delivery problem must not turn a successful registration into a failure.
//
// A send that fails is retried once after a short delay, and again the next time the user logs in (retryOnly), up to
// WELCOME_MAX_ATTEMPTS and only while the account is still new. Every attempt reuses the same idempotency key.
const WELCOME_MAX_ATTEMPTS = 5;
const WELCOME_RETRY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const WELCOME_STALE_SENDING_MS = 10 * 60 * 1000;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// True when an earlier welcome email did not go out and it is still worth trying again.
function needsWelcomeRetry(user, now = Date.now()) {
  const stalled = user.welcomeEmailStatus === 'SENDING' && user.welcomeEmailAttemptedAt && now - new Date(user.welcomeEmailAttemptedAt).getTime() > WELCOME_STALE_SENDING_MS;
  if (!['FAILED', 'NOT_CONFIGURED'].includes(user.welcomeEmailStatus) && !stalled) return false;
  if ((user.welcomeEmailAttempts || 0) >= WELCOME_MAX_ATTEMPTS) return false;
  return Boolean(user.createdAt) && now - new Date(user.createdAt).getTime() < WELCOME_RETRY_WINDOW_MS;
}

async function sendWelcomeEmailOnce(user, { retryOnly = false } = {}) {
  try {
    const users = (await getDb()).collection('users');
    const retryable = {
      welcomeEmailAttempts: { $not: { $gte: WELCOME_MAX_ATTEMPTS } },
      $or: [{ welcomeEmailStatus: { $in: ['FAILED', 'NOT_CONFIGURED'] } }, { welcomeEmailStatus: 'SENDING', welcomeEmailAttemptedAt: { $lt: new Date(Date.now() - WELCOME_STALE_SENDING_MS) } }]
    };
    const claim = await users.updateOne(
      { _id: user._id, $or: retryOnly ? [retryable] : [{ welcomeEmailStatus: { $exists: false } }, retryable] },
      { $set: { welcomeEmailStatus: 'SENDING', welcomeEmailAttemptedAt: new Date() }, $inc: { welcomeEmailAttempts: 1 } }
    );
    if (!claim.modifiedCount) return false;
    let status = 'FAILED';
    for (let attempt = 1; attempt <= 2 && status === 'FAILED'; attempt += 1) {
      try {
        if (attempt > 1) await wait(config.welcomeEmailRetryDelayMs);
        const sent = await sendTransactionalEmail({ kind: 'welcome', to: user.email, idempotencyKey: `welcome-${user._id.toString()}`, ...welcomeEmail({ name: user.name }) });
        status = sent ? 'SENT' : 'NOT_CONFIGURED';
      } catch (error) {
        logger.error('email.welcome.failure', { userId: user._id.toString(), attempt, errorName: error.name, errorMessage: error.message });
      }
    }
    await users.updateOne({ _id: user._id }, { $set: { welcomeEmailStatus: status, ...(status === 'SENT' ? { welcomeEmailSentAt: new Date() } : {}) } });
    return status === 'SENT';
  } catch (error) {
    logger.error('email.welcome.failure', { errorName: error.name, errorMessage: error.message });
    return false;
  }
}

async function sendPasswordResetEmail({ user, resetUrl, idempotencyKey }) {
  return sendTransactionalEmail({ kind: 'password_reset', to: user.email, idempotencyKey, ...passwordResetEmail({ name: user.name, resetUrl, expiryMinutes: config.passwordResetExpiryMinutes }) });
}

module.exports = { sendTransactionalEmail, sendWelcomeEmailOnce, needsWelcomeRetry, sendPasswordResetEmail, welcomeEmail, passwordResetEmail, escapeHtml };
