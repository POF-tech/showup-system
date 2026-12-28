const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeProfile } = require('../src/routes/profile');

test('keeps only known onboarding fields and trims text', () => {
  const { profile, error } = sanitizeProfile({ niche: '  Fitness ', audience: 'Mums', platforms: ['Instagram', 'MySpace'], frequency: 4, month: '2026-10', dates: '12 - launch', role: 'ADMIN' });
  assert.equal(error, undefined);
  assert.deepEqual(profile, { niche: 'Fitness', audience: 'Mums', platforms: ['Instagram'], frequency: '4' });
});

test('rejects invalid values and empty payloads', () => {
  assert.match(sanitizeProfile({ niche: 42 }).error, /niche must be text/);
  assert.match(sanitizeProfile({ frequency: '7' }).error, /frequency/);
  assert.match(sanitizeProfile({ platforms: 'Instagram' }).error, /platforms/);
  assert.match(sanitizeProfile({ pains: 'x'.repeat(2001) }).error, /2000/);
  assert.match(sanitizeProfile({}).error, /No profile fields/);
});

test('a chosen lead magnet can be saved to the profile or cleared', () => {
  assert.equal(sanitizeProfile({ leadMagnetId: '507f1f77bcf86cd799439011' }).profile.leadMagnetId, '507f1f77bcf86cd799439011');
  assert.equal(sanitizeProfile({ leadMagnetId: null }).profile.leadMagnetId, null);
  assert.match(sanitizeProfile({ leadMagnetId: 'not-an-id' }).error, /could not be found/);
});
