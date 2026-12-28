const test = require('node:test');
const assert = require('node:assert/strict');
const { CRITERIA, FORMATS, validateFramework } = require('../src/services/gradeometer/framework');
const { computeScore, confidenceFor, buildGrade, buildScoringPrompt } = require('../src/services/gradeometer/scoring');
const { sanitizeGradeRequest, gradeLeadMagnet, RESEARCH_UNAVAILABLE_CODE } = require('../src/routes/leadMagnets');

const audience = {
  phrases: ['client onboarding'],
  trend: { phrase: 'client onboarding', direction: 'rising' },
  findings: [
    { id: 'a1', source: 'Reddit', text: 'How do I onboard my first coaching clients?', url: 'https://www.reddit.com/r/x/1' },
    { id: 'a2', source: 'Google People also ask', text: 'What should a client welcome pack include?', url: 'https://www.google.com/search?q=x' }
  ],
  sources: [{ name: 'Reddit', status: 'ok', count: 1 }, { name: 'Google People also ask', status: 'ok', count: 1 }]
};
const market = { leadMagnets: [{ id: 'm1', title: 'Onboarding checklist', format: 'Checklist', url: 'https://example.com/lm' }], source: { name: 'Existing lead magnets', status: 'ok', count: 1 } };
const allLevels = (level) => CRITERIA.map((criterion) => ({ key: criterion.key, level, reason: 'Because.', evidence: ['a1'] }));

test('the framework weights add up to 100 and every criterion has five levels', () => {
  assert.equal(CRITERIA.length, 8);
  assert.equal(CRITERIA.reduce((sum, criterion) => sum + criterion.weight, 0), 100);
  assert.doesNotThrow(() => validateFramework());
  assert.throws(() => validateFramework([{ name: 'Only', weight: 90, levels: [1, 2, 3, 4, 5] }]), /90, not 100/);
  assert.throws(() => validateFramework([{ name: 'Short', weight: 100, levels: [1, 2] }]), /5 level definitions/);
});

test('points are weight x level / 4, calculated by ShowUpp', () => {
  assert.equal(computeScore(Object.fromEntries(CRITERIA.map((c) => [c.key, 4]))).total, 100);
  assert.equal(computeScore(Object.fromEntries(CRITERIA.map((c) => [c.key, 0]))).total, 0);
  const { breakdown } = computeScore({ demand: 3 });
  assert.equal(breakdown.find((item) => item.key === 'demand').points, 15);
  // Out-of-range or nonsense levels are clamped, never trusted.
  const clamped = computeScore({ demand: 9, problem: -2, urgency: 'high', relevance: 2.6 }).breakdown;
  assert.deepEqual(clamped.slice(0, 4).map((item) => item.level), [4, 0, 0, 3]);
});

test('the same levels always give the same score', () => {
  const levels = { demand: 3, problem: 2, urgency: 1, relevance: 4, value: 3, differentiation: 2, title: 2, alignment: 3 };
  const scores = Array.from({ length: 5 }, () => computeScore(levels).total);
  assert.equal(new Set(scores).size, 1);
  assert.equal(scores[0], 64);
});

test('a grade keeps only citations that point at saved research', () => {
  const grade = buildGrade({
    criteria: allLevels(2).map((item, index) => (index === 0 ? { ...item, evidence: ['a1', 'a99', 'm1'] } : item)),
    answered: ['a1', 'nope'], missed: ['a2'],
    recommendations: [{ criterion: 'title', text: 'Use their words.' }, { criterion: 'made-up', text: 'Dropped' }],
    alternativeFormats: [{ format: 'Checklist', why: 'Quick.' }, { format: 'Hologram', why: 'Dropped' }],
    alternativeTitles: ['A', 'B'], recommendedContents: ['Step 1'], summary: 'Promising.'
  }, { audience, market });
  assert.equal(grade.score, 50);
  assert.deepEqual(grade.criteria[0].evidence, ['a1', 'm1']);
  assert.deepEqual(grade.answered.map((item) => item.id), ['a1']);
  assert.equal(grade.answered[0].url, 'https://www.reddit.com/r/x/1');
  assert.equal(grade.recommendations.length, 1);
  assert.deepEqual(grade.alternativeFormats.map((item) => item.format), ['Checklist']);
});

test('an incomplete assessment is rejected, a nearly complete one scores missing criteria as 0', () => {
  assert.throws(() => buildGrade({ criteria: allLevels(4).slice(0, 5) }, { audience, market }), /incomplete/);
  const grade = buildGrade({ criteria: allLevels(4).slice(0, 7) }, { audience, market });
  assert.equal(grade.score, 90);
  assert.equal(grade.criteria[7].level, 0);
});

test('confidence reflects how much research was found', () => {
  assert.equal(confidenceFor(audience, market), 'low');
  const rich = { findings: Array.from({ length: 30 }, (_, index) => ({ id: `a${index}` })), sources: [1, 2, 3].map((n) => ({ name: `s${n}`, status: 'ok', count: 5 })) };
  assert.equal(confidenceFor(rich, { leadMagnets: [1, 2, 3] }), 'high');
  assert.equal(confidenceFor({ ...rich, findings: rich.findings.slice(0, 12) }, { leadMagnets: [] }), 'medium');
});

test('the scoring prompt carries the framework, the idea and the research ids', () => {
  const prompt = buildScoringPrompt({ business: { niche: 'Coaching', audience: 'New coaches' }, leadMagnet: { title: 'The 7-Day Client Onboarding Checklist' }, audience, market });
  assert.match(prompt, /7-Day Client Onboarding Checklist/);
  assert.match(prompt, /"id":"a1"/);
  assert.match(prompt, /"id":"m1"/);
  for (const criterion of CRITERIA) assert.ok(prompt.includes(criterion.levels[4]), `${criterion.name} levels missing`);
  assert.match(prompt, /Do not calculate a score/);
});

test('grade requests need the key fields and a listed format', () => {
  const business = { niche: 'Coaching', audience: 'New coaches', product: '1:1 coaching' };
  const leadMagnet = { title: 'Checklist', format: FORMATS[0], problem: 'Messy onboarding', promise: 'Smooth first week' };
  assert.equal(sanitizeGradeRequest({ business, leadMagnet }).error, undefined);
  assert.match(sanitizeGradeRequest({ business: {}, leadMagnet }).error, /your niche/);
  assert.match(sanitizeGradeRequest({ business, leadMagnet: { ...leadMagnet, format: 'Hologram' } }).error, /format/);
  assert.match(sanitizeGradeRequest({ business, leadMagnet: { ...leadMagnet, title: 'x'.repeat(201) } }).error, /200/);
  assert.match(sanitizeGradeRequest({ business, leadMagnet, previousId: 'bad' }).error, /earlier grade/);
});

test('a niche saved on the profile is accepted at the same length the profile allows', () => {
  const leadMagnet = { title: 'Checklist', format: FORMATS[0], problem: 'Messy onboarding', promise: 'Smooth first week' };
  const business = { niche: 'n'.repeat(1500), audience: 'New coaches', product: '1:1 coaching' };
  assert.equal(sanitizeGradeRequest({ business, leadMagnet }).error, undefined);
  assert.equal(sanitizeGradeRequest({ business: { ...business, niche: 'n'.repeat(2001) }, leadMagnet }).error, 'Your niche is too long. Please keep it to 2,000 characters or fewer.');
});

test('grading runs audience and market research, then scores with them', async () => {
  const seen = {};
  const result = await gradeLeadMagnet({ business: { niche: 'Coaching', audience: 'New coaches' }, leadMagnet: { title: 'Checklist', problem: 'Messy onboarding' } }, {
    research: async (input) => { seen.topic = input.topic; return audience; },
    market: async () => market,
    generate: async (prompt) => { seen.prompt = prompt; return { criteria: allLevels(3) }; }
  });
  assert.equal(seen.topic, 'Checklist. Messy onboarding');
  assert.match(seen.prompt, /Onboarding checklist/);
  assert.equal(result.grade.score, 75);
  assert.equal(result.competitors, market);
});

test('an idea is not scored when no research came back', async () => {
  let scored = false;
  const empty = { phrases: ['x'], findings: [], trend: null, sources: [{ name: 'YouTube', status: 'unavailable', count: 0 }] };
  await assert.rejects(gradeLeadMagnet({ business: { niche: 'Coaching', audience: 'New coaches' }, leadMagnet: { title: 'Checklist', problem: 'Messy onboarding' } }, {
    research: async () => empty,
    market: async () => ({ leadMagnets: [], source: { name: 'Existing lead magnets', status: 'unavailable', count: 0 } }),
    generate: async () => { scored = true; return { criteria: allLevels(3) }; }
  }), (error) => error.code === RESEARCH_UNAVAILABLE_CODE && error.statusCode === 503 && /did not use up a grade/.test(error.message));
  assert.equal(scored, false, 'no AI scoring call is made');
});

test('the recommended concept is kept when it has a title, with an allowed format', () => {
  const concept = { title: 'Your First 10 Clients Onboarding Kit', format: 'Hologram', benefit: 'Onboard every new client in a week.', contents: ['Welcome email', 'Intake form'], why: 'People asked how to onboard.' };
  const grade = buildGrade({ criteria: allLevels(3), concept }, { audience, market, leadMagnet: { format: 'Checklist' } });
  assert.deepEqual(grade.concept, { ...concept, format: 'Checklist' }, 'an unknown format falls back to the idea\'s own format');
  assert.equal(buildGrade({ criteria: allLevels(3), concept: { benefit: 'No title' } }, { audience, market }).concept, null);
  assert.match(buildScoringPrompt({ business: {}, leadMagnet: {}, audience, market }), /"concept"/);
});
