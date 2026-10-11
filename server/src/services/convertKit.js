const config = require('../config');
const logger = require('../logger');

class EmailProviderError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'EmailProviderError';
    this.statusCode = statusCode;
  }
}

const PROVIDER_TIMEOUT_MS = 15000;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

async function subscribeUser(email, name) {
  if (!config.convertKitApiKey || !config.convertKitTagId) return;
  const response = await fetch(`https://api.convertkit.com/v3/tags/${config.convertKitTagId}/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    body: JSON.stringify({ api_key: config.convertKitApiKey, email, first_name: name || '' })
  });
  if (!response.ok) throw new Error(`ConvertKit returned ${response.status}`);
}

async function sendInvitationEmail({ email, name, invitationUrl, expiresAt }) {
  // The Kit list sync is a nice-to-have: if Kit is down or misconfigured the invitation email must still go out.
  try {
    await subscribeUser(email, name);
  } catch (error) {
    logger.warn('invitation.kit_sync.failure', { emailDomain: email.split('@')[1], errorName: error.name, errorMessage: error.message });
  }
  if (!config.resendApiKey || !config.emailFrom) {
    logger.warn('invitation.email.not_configured', { emailDomain: email.split('@')[1] });
    return false;
  }
  let response;
  try {
    response = await fetch(`${config.resendApiUrl}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      body: JSON.stringify({ from: config.emailFrom, to: [email], subject: 'Your ShowUpp access is ready', html: `<p>${name ? `Hi ${escapeHtml(name)},` : 'Hi,'}</p><p>Your ShowUpp System access is ready.</p><p><a href="${escapeHtml(invitationUrl)}">Create your account</a></p><p>This invitation expires on ${new Date(expiresAt).toLocaleDateString()}.</p>` })
    });
  } catch (error) {
    if (error.name !== 'TimeoutError' && error.name !== 'AbortError') throw error;
    logger.error('invitation.email.timeout', { emailDomain: email.split('@')[1] });
    throw new EmailProviderError('Invitation email provider did not respond in time. The invitation is saved - resend it to try again.', 504);
  }
  if (!response.ok) {
    // Resend explains rejections in a "message" field (e.g. an unverified sending domain); pass that on to the admin.
    const detail = await response.json().then((body) => (typeof body?.message === 'string' ? body.message.slice(0, 300) : '')).catch(() => '');
    logger.error('invitation.email.failure', { statusCode: response.status, emailDomain: email.split('@')[1], providerMessage: detail || undefined });
    const message = response.status === 401 || response.status === 403
      ? 'Invitation email provider rejected the credentials or sender address. Verify RESEND_API_KEY and EMAIL_FROM.'
      : `Invitation email provider returned ${response.status}`;
    throw new EmailProviderError(detail ? `${message} Provider message: ${detail}` : message, 502);
  }
  logger.info('invitation.email.sent', { emailDomain: email.split('@')[1] });
  return true;
}

module.exports = { subscribeUser, sendInvitationEmail, EmailProviderError };
