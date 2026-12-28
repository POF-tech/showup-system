const test = require('node:test');
const assert = require('node:assert/strict');
const prompts = require('../src/services/prompts');
const { parseJsonFromContent } = require('../src/services/ai');

const form = { niche: 'Fitness', audience: 'New mums', product: 'Coaching', offer: '', pains: '', platforms: ['Instagram', 'MySpace'], frequency: '4' };
const slot = (day) => ({ day, date: `2027-01-${String(day).padStart(2, '0')}`, weekday: 'Mon', platform: 'Instagram', search: 'Q?', pillar: 'P', keyDate: '' });

test('forms are validated on the server', () => {
  const clean = prompts.sanitizeForm(form);
  assert.deepEqual(clean.platforms, ['Instagram']);
  assert.equal(clean.frequency, '4');
  assert.throws(() => prompts.sanitizeForm({ ...form, niche: ' ' }), /your niche/);
  assert.throws(() => prompts.sanitizeForm({ ...form, pains: 'x'.repeat(2001) }), /2000/);
  assert.throws(() => prompts.sanitizeForm({ ...form, audience: 42 }), /must be text/);
});

test('questions link back to the research finding they came from', () => {
  const findings = [{ id: 'a1', source: 'Reddit', text: 'how do I start?', url: 'https://www.reddit.com/1' }];
  const prompt = prompts.questionsPrompt(prompts.sanitizeForm(form), findings);
  assert.match(prompt, /"id":"a1"/);
  const mapped = prompts.mapQuestions({ questions: [{ question: 'How do I start exercising again?', basedOn: 'a1' }, { question: 'Made up?', basedOn: 'a9' }, { question: 'how do I start exercising again?', basedOn: 'a1' }] }, findings);
  assert.equal(mapped.length, 2, 'duplicates are removed');
  assert.deepEqual(mapped[0], { question: 'How do I start exercising again?', source: 'Reddit', url: 'https://www.reddit.com/1', finding: 'how do I start?' });
  assert.deepEqual(mapped[1], { question: 'Made up?', source: prompts.SUGGESTION_SOURCE });
});

test('slots and pillars are checked before any prompt is built', () => {
  assert.throws(() => prompts.sanitizeSlots([]), /No posting days/);
  assert.throws(() => prompts.sanitizeSlots([{ day: 40, date: '2027-01-40' }]), /invalid/);
  assert.throws(() => prompts.sanitizeSlots(Array.from({ length: 41 }, (_, i) => slot((i % 28) + 1))), /up to 40/);
  assert.equal(prompts.sanitizeSlots([{ ...slot(4), platform: 'MySpace' }])[0].platform, 'Instagram');
  assert.throws(() => prompts.sanitizePillars([]), /pillars are missing/);
  assert.throws(() => prompts.sanitizeQuestions([' ']), /at least one/);
});

test('ticking the lead magnet box marks one post in four for promotion', () => {
  const slots = prompts.sanitizeSlots([4, 5, 6, 7, 8, 11, 12, 13].map(slot));
  assert.deepEqual(prompts.markPromotions(slots, null).filter((item) => item.promote), []);
  const marked = prompts.markPromotions(slots, { title: 'Checklist' });
  assert.deepEqual(marked.filter((item) => item.promote).map((item) => item.day), [5, 11]);
  const parts = prompts.calendarPrompts(prompts.sanitizeForm(form), marked, [{ name: 'P', description: '' }], { title: 'The 7-Day Checklist' });
  assert.equal(parts.length, 3);
  assert.match(parts[0], /The 7-Day Checklist/);
  assert.match(parts[0], /promotesLeadMagnet/);
  assert.doesNotMatch(parts[2], /The 7-Day Checklist/, 'a part with no promoted slot does not mention it');
});

test('JSON is read from the final text block after web searches', () => {
  const content = [
    { type: 'text', text: "I'll search for that {first}." },
    { type: 'server_tool_use', id: 'x', name: 'web_search', input: { query: 'q' } },
    { type: 'web_search_tool_result', tool_use_id: 'x', content: [] },
    { type: 'text', text: '{"findings":[{"text":"Q?","url":"https://a"}]}' }
  ];
  assert.deepEqual(parseJsonFromContent(content), { findings: [{ text: 'Q?', url: 'https://a' }] });
});

test('a paused web search turn is continued, and the search tool is sent', async () => {
  const config = require('../src/config');
  const { searchJson } = require('../src/services/ai');
  const originalFetch = global.fetch;
  const originalKey = config.anthropicApiKey;
  config.anthropicApiKey = 'test-key';
  const bodies = [];
  global.fetch = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    const paused = bodies.length === 1;
    return { ok: true, headers: { get: () => null }, json: async () => (paused ? { stop_reason: 'pause_turn', content: [{ type: 'text', text: 'Searching' }] } : { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] }) };
  };
  try {
    assert.deepEqual(await searchJson('find things', { maxUses: 2 }), { ok: true });
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].tools[0].name, 'web_search');
    assert.equal(bodies[0].tools[0].max_uses, 2);
    assert.equal(bodies[1].messages[1].role, 'assistant');
  } finally {
    global.fetch = originalFetch;
    config.anthropicApiKey = originalKey;
  }
});
