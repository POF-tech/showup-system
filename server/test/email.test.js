const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/config');
const { welcomeEmail, passwordResetEmail, sendTransactionalEmail, needsWelcomeRetry, escapeHtml } = require('../src/services/email');
const { sendInvitationEmail } = require('../src/services/convertKit');
const { rateLimit, memoryStore } = require('../src/rateLimit');

test('welcome email greets by first name, confirms the account and links back to the app', () => {
  const email = welcomeEmail({ name: 'Zoe Smith' });
  assert.equal(email.subject, 'Welcome to ShowUpp!');
  assert.match(email.html, /Hi Zoe,/);
  assert.match(email.text, /Your account has been created successfully/);
  assert.ok(email.html.includes(config.publicAppUrl.replace(/\/$/, '')));
  assert.ok(email.text.includes(config.publicAppUrl.replace(/\/$/, '')));
});

test('welcome email falls back to a generic greeting and escapes the name', () => {
  assert.match(welcomeEmail({ name: '' }).html, /Hi there,/);
  assert.match(welcomeEmail({}).text, /^Hi there,/);
  const hostile = welcomeEmail({ name: '<script>alert(1)</script>' });
  assert.ok(!hostile.html.includes('<script>'));
  assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

test('password reset email contains the link and its expiry', () => {
  const email = passwordResetEmail({ name: 'Zoe', resetUrl: 'https://app.example/reset-password?token=abc', expiryMinutes: 60 });
  assert.ok(email.text.includes('https://app.example/reset-password?token=abc'));
  assert.match(email.text, /expires in 60 minutes and can only be used once/);
  assert.match(email.html, /didn&#39;t ask|didn't ask/);
});

test('sending is skipped, not failed, when the email provider is not configured', async () => {
  const original = { key: config.resendApiKey, from: config.emailFrom, fetch: global.fetch };
  config.resendApiKey = '';
  global.fetch = async () => { throw new Error('must not be called'); };
  try {
    assert.equal(await sendTransactionalEmail({ kind: 'welcome', to: 'user@example.com', subject: 's', html: 'h', text: 't' }), false);
  } finally { config.resendApiKey = original.key; config.emailFrom = original.from; global.fetch = original.fetch; }
});

test('provider credentials go in the Authorization header with an idempotency key, and errors are thrown', async () => {
  const original = { key: config.resendApiKey, from: config.emailFrom, fetch: global.fetch };
  config.resendApiKey = 'unit-test-key'; config.emailFrom = 'ShowUpp <unit@example.com>';
  const calls = [];
  global.fetch = async (url, options) => { calls.push({ url, options }); return { ok: calls.length === 1, status: calls.length === 1 ? 200 : 500 }; };
  try {
    assert.equal(await sendTransactionalEmail({ kind: 'welcome', to: 'user@example.com', subject: 's', html: 'h', text: 't', idempotencyKey: 'welcome-1' }), true);
    assert.equal(calls[0].options.headers.Authorization, 'Bearer unit-test-key');
    assert.equal(calls[0].options.headers['Idempotency-Key'], 'welcome-1');
    assert.equal(JSON.parse(calls[0].options.body).to[0], 'user@example.com');
    await assert.rejects(sendTransactionalEmail({ kind: 'welcome', to: 'user@example.com', subject: 's', html: 'h', text: 't' }), /returned 500/);
  } finally { config.resendApiKey = original.key; config.emailFrom = original.from; global.fetch = original.fetch; }
});

test('rate limiter allows up to the limit per address, then answers 429', async () => {
  const limiter = rateLimit({ name: 'unit', windowMs: 60000, max: 2, store: memoryStore() });
  const run = (ip) => new Promise((resolve) => { limiter({ ip }, { status: (code) => ({ json: () => resolve(code) }) }, () => resolve(200)); });
  assert.deepEqual([await run('1.1.1.1'), await run('1.1.1.1'), await run('1.1.1.1'), await run('2.2.2.2')], [200, 200, 429, 200]);
});

test('rate limiter passes storage errors to the error handler instead of hanging', async () => {
  const limiter = rateLimit({ name: 'unit', windowMs: 60000, max: 2, store: { count: async () => { throw new Error('db down'); }, record: async () => {} } });
  const error = await new Promise((resolve) => { limiter({ ip: '1.1.1.1' }, {}, resolve); });
  assert.match(error.message, /db down/);
});

test('TRUST_PROXY accepts a hop count, a boolean or an address list', () => {
  assert.equal(config.parseTrustProxy('1'), 1);
  assert.equal(config.parseTrustProxy('true'), true);
  assert.equal(config.parseTrustProxy('false'), false);
  assert.equal(config.parseTrustProxy('loopback, 10.0.0.1'), 'loopback, 10.0.0.1');
  assert.equal(config.parseTrustProxy(''), undefined);
  assert.equal(config.parseTrustProxy(undefined), undefined);
});

test('a failed welcome email is retried only for recent accounts and a limited number of times', () => {
  const now = Date.now();
  const recent = new Date(now - 60 * 60 * 1000);
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'FAILED', welcomeEmailAttempts: 1, createdAt: recent }, now), true);
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'NOT_CONFIGURED', welcomeEmailAttempts: 1, createdAt: recent }, now), true);
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'SENT', welcomeEmailAttempts: 1, createdAt: recent }, now), false);
  assert.equal(needsWelcomeRetry({ createdAt: recent }, now), false, 'accounts that predate the feature never get a late welcome');
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'FAILED', welcomeEmailAttempts: 5, createdAt: recent }, now), false);
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'FAILED', welcomeEmailAttempts: 1, createdAt: new Date(now - 15 * 24 * 60 * 60 * 1000) }, now), false);
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'SENDING', welcomeEmailAttempts: 1, welcomeEmailAttemptedAt: new Date(now - 1000), createdAt: recent }, now), false);
  assert.equal(needsWelcomeRetry({ welcomeEmailStatus: 'SENDING', welcomeEmailAttempts: 1, welcomeEmailAttemptedAt: new Date(now - 11 * 60 * 1000), createdAt: recent }, now), true);
});

async function withProviders(responder, run) {
  const original = { key: config.resendApiKey, from: config.emailFrom, kitKey: config.convertKitApiKey, kitTag: config.convertKitTagId, fetch: global.fetch };
  Object.assign(config, { resendApiKey: 'unit-test-key', emailFrom: 'ShowUpp <unit@example.com>', convertKitApiKey: 'kit-key', convertKitTagId: '123' });
  const calls = [];
  global.fetch = async (url, options) => { calls.push({ url: String(url), options }); return responder(String(url)); };
  try { return await run(calls); } finally { Object.assign(config, { resendApiKey: original.key, emailFrom: original.from, convertKitApiKey: original.kitKey, convertKitTagId: original.kitTag }); global.fetch = original.fetch; }
}
const invitation = { email: 'invitee@example.com', name: '<b>Ann</b>', invitationUrl: 'https://app.example/register?token=abc', expiresAt: new Date() };

test('invitation email is still sent when Kit is down', async () => {
  await withProviders((url) => (url.includes('convertkit') ? { ok: false, status: 500 } : { ok: true, status: 200 }), async (calls) => {
    assert.equal(await sendInvitationEmail(invitation), true);
    const resend = calls.find((call) => call.url.endsWith('/emails'));
    assert.ok(resend, 'Resend was called after the Kit failure');
    assert.ok(!JSON.parse(resend.options.body).html.includes('<b>Ann</b>'), 'invitee name is escaped');
    assert.ok(calls.every((call) => call.options.signal), 'every provider call has a timeout');
  });
});

test('invitation email is still sent when Kit cannot be reached at all', async () => {
  await withProviders((url) => { if (url.includes('convertkit')) throw new Error('network unreachable'); return { ok: true, status: 200 }; }, async () => {
    assert.equal(await sendInvitationEmail(invitation), true);
  });
});

test('a Resend rejection reports the reason given by the provider', async () => {
  await withProviders((url) => (url.includes('convertkit') ? { ok: true, status: 200 } : { ok: false, status: 403, json: async () => ({ message: 'The example.com domain is not verified.' }) }), async () => {
    await assert.rejects(sendInvitationEmail(invitation), /Verify RESEND_API_KEY and EMAIL_FROM\. Provider message: The example\.com domain is not verified\./);
  });
});

test('a Resend timeout becomes a clear message instead of hanging', async () => {
  await withProviders((url) => { if (url.includes('convertkit')) return { ok: true, status: 200 }; const error = new Error('timed out'); error.name = 'TimeoutError'; throw error; }, async () => {
    await assert.rejects(sendInvitationEmail(invitation), /did not respond in time/);
  });
});
