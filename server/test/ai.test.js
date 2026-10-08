const test = require('node:test');
const assert = require('node:assert/strict');
const { extractJsonValue } = require('../src/services/ai');

test('extracts JSON wrapped in Markdown and trailing text', () => {
  const result = extractJsonValue('Here is the result:\n```json\n{"questions":[{"question":"What do people need?"}]}\n```\nLet me know if you need anything else.');
  assert.deepEqual(result, { questions: [{ question: 'What do people need?' }] });
});

test('preserves braces and brackets inside JSON strings', () => {
  const result = extractJsonValue('{"topic":"Use { braces } and [brackets] safely"} trailing');
  assert.equal(result.topic, 'Use { braces } and [brackets] safely');
});

test('rejects responses without a complete JSON value', () => {
  assert.throws(() => extractJsonValue('The provider did not return structured data.'), /No complete JSON/);
});
test('rejects a response that was cut off at max_tokens instead of returning a fragment', async () => {
  const config = require('../src/config');
  const { generateJson } = require('../src/services/ai');
  const originalFetch = global.fetch;
  const originalKey = config.anthropicApiKey;
  config.anthropicApiKey = 'test-key';
  global.fetch = async () => ({ ok: true, headers: { get: () => null }, json: async () => ({ stop_reason: 'max_tokens', usage: { output_tokens: 4000 }, content: [{ type: 'text', text: '{"posts":[{"day":1,"topic":"complete"},{"day":2,"topic":"cut of' }] }) });
  try {
    await assert.rejects(generateJson('prompt', 4000), /cut off/);
  } finally {
    global.fetch = originalFetch;
    config.anthropicApiKey = originalKey;
  }
});
