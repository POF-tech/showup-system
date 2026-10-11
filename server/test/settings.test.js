const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeGrowthAcademyUrl } = require('../src/services/settings');

test('accepts http and https URLs and trims them', () => {
  assert.deepEqual(normalizeGrowthAcademyUrl('  https://example.com/growth-academy?ref=showupp  '), { url: 'https://example.com/growth-academy?ref=showupp' });
  assert.deepEqual(normalizeGrowthAcademyUrl('http://example.com'), { url: 'http://example.com/' });
});

test('an empty value clears the setting', () => {
  assert.deepEqual(normalizeGrowthAcademyUrl(''), { url: '' });
  assert.deepEqual(normalizeGrowthAcademyUrl('   '), { url: '' });
});

test('rejects anything that is not an absolute http(s) URL', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'ftp://example.com', 'example.com', 'www.example.com/page', '/relative/path', 'https://', 'not a url', 'mailto:zoe@example.com', 'file:///etc/passwd']) {
    assert.ok(normalizeGrowthAcademyUrl(bad).error, bad);
  }
  assert.ok(normalizeGrowthAcademyUrl(undefined).error);
  assert.ok(normalizeGrowthAcademyUrl(42).error);
  assert.ok(normalizeGrowthAcademyUrl({ href: 'https://example.com' }).error);
  assert.ok(normalizeGrowthAcademyUrl(`https://example.com/${'a'.repeat(2000)}`).error);
});
