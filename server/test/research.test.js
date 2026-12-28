const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/config');
const sources = require('../src/services/research/sources');
const { researchAudience, researchMarket, memoryCache, sourceHealth } = require('../src/services/research');

const business = { niche: 'Fitness for new mums', audience: 'First-time mums', offer: 'Home workouts' };
const phrases = async () => ({ phrases: ['postnatal workout', 'lose baby weight'] });

function fakeAdapters(overrides = {}) {
  const calls = { autocomplete: 0 };
  const adapters = {
    serpApi: {
      configured: () => true,
      autocomplete: async (phrase) => { calls.autocomplete += 1; return [{ source: 'Google Autocomplete', text: `${phrase} at home`, url: 'https://g/1', kind: 'search' }, { source: 'Google Autocomplete', text: 'How soon can I exercise after birth?', url: 'https://g/3', kind: 'search' }]; },
      peopleAlsoAsk: async () => [{ source: 'Google People also ask', text: 'How soon can I exercise after birth?', url: 'https://g/2', kind: 'question' }],
      trends: async (phrase) => ({ phrase, direction: 'rising', points: [] }),
      reddit: async () => [{ source: 'Reddit', text: 'How did you get back into exercise?', url: 'https://www.reddit.com/r/x/comments/1/', kind: 'question' }]
    },
    youtube: { configured: () => false, search: async () => { throw new Error('should not run'); } },
    web: { configured: () => true, search: async () => { throw new Error('search down'); } },
    market: { configured: () => true, search: async () => [{ title: 'Free 7-day plan', url: 'https://m/1' }] },
    ...overrides
  };
  return { adapters, calls };
}

test('audience research combines sources, removes duplicates and reports each source', async () => {
  const { adapters } = fakeAdapters();
  const result = await researchAudience({ business, topic: 'fitness' }, { adapters, cache: memoryCache(), generate: phrases });
  assert.deepEqual(result.phrases, ['postnatal workout', 'lose baby weight']);
  // The duplicate question (People also ask and Autocomplete both return it) is dropped; ids are assigned in order.
  assert.equal(result.findings.filter((item) => item.text === 'How soon can I exercise after birth?').length, 1);
  assert.deepEqual(result.findings.map((item) => item.id), result.findings.map((_, index) => `a${index + 1}`));
  assert.deepEqual(result.trend, { phrase: 'postnatal workout', direction: 'rising' });
  const status = Object.fromEntries(result.sources.map((source) => [source.name, source.status]));
  assert.equal(status.YouTube, 'not_connected');
  assert.equal(status['Forums and social media'], 'unavailable');
  assert.equal(status.Reddit, 'ok', 'Reddit runs on the SerpApi key');
  assert.equal(status['Google Autocomplete'], 'ok');
});

test('cached research is reused instead of searching again', async () => {
  const { adapters, calls } = fakeAdapters();
  const cache = memoryCache();
  await researchAudience({ business, topic: 'fitness' }, { adapters, cache, generate: phrases });
  await researchAudience({ business, topic: 'fitness' }, { adapters, cache, generate: phrases });
  assert.equal(calls.autocomplete, 2, 'one call per phrase, on the first run only');
});

test('one failing phrase does not lose the other phrases', async () => {
  const { adapters } = fakeAdapters();
  adapters.serpApi.autocomplete = async (phrase) => { if (phrase === 'lose baby weight') throw new Error('quota'); return [{ source: 'Google Autocomplete', text: 'postnatal workout plan', url: 'https://g/9', kind: 'search' }]; };
  const result = await researchAudience({ business, topic: 'fitness' }, { adapters, cache: memoryCache(), generate: phrases });
  assert.ok(result.findings.some((item) => item.text === 'postnatal workout plan'));
  assert.equal(result.sources.find((source) => source.name === 'Google Autocomplete').status, 'ok');
});

test('phrases fall back to the topic when the phrase step fails', async () => {
  const { adapters } = fakeAdapters();
  const result = await researchAudience({ business, topic: 'Home workouts' }, { adapters, cache: memoryCache(), generate: async () => { throw new Error('ai down'); } });
  assert.deepEqual(result.phrases, ['Home workouts']);
});

test('market research gives competitor offers ids and reports failures', async () => {
  const { adapters } = fakeAdapters();
  const ok = await researchMarket({ business, leadMagnet: { title: 'Plan' } }, { adapters, cache: memoryCache() });
  assert.deepEqual(ok.leadMagnets.map((item) => item.id), ['m1']);
  assert.equal(ok.source.status, 'ok');
  adapters.market.search = async () => { throw new Error('down'); };
  const failed = await researchMarket({ business, leadMagnet: { title: 'Other' } }, { adapters, cache: memoryCache() });
  assert.deepEqual(failed.leadMagnets, []);
  assert.equal(failed.source.status, 'unavailable');
});

test('trend direction compares the latest quarter with the first', () => {
  assert.equal(sources.trendDirection([10, 10, 10, 10, 12, 14, 18, 20, 20, 22, 24, 26]), 'rising');
  assert.equal(sources.trendDirection([30, 30, 28, 30, 25, 22, 20, 18, 16, 15, 14, 12]), 'falling');
  assert.equal(sources.trendDirection([20, 21, 19, 20, 20, 22, 21, 20, 19, 20, 21, 20]), 'steady');
  assert.equal(sources.trendDirection([1, 2]), 'unknown');
});

test('source adapters read each provider response into findings', async () => {
  const saved = { serp: config.serpApiKey, yt: config.youtubeApiKey };
  Object.assign(config, { serpApiKey: 'k', youtubeApiKey: 'k' });
  const respond = (body) => ({ ok: true, json: async () => body });
  const fetchImpl = async (url) => {
    if (url.includes('google_autocomplete')) return respond({ suggestions: [{ value: 'postnatal workout at home' }] });
    if (url.includes('site%3Areddit.com')) return respond({ organic_results: [{ title: 'How did you get back into exercise? : r/beyondthebump', link: 'https://www.reddit.com/r/beyondthebump/comments/abc/how_did_you/' }, { title: 'r/beyondthebump', link: 'https://www.reddit.com/r/beyondthebump/' }] });
    if (url.includes('engine=google&')) return respond({ related_questions: [{ question: 'When can I start running after birth?', link: 'https://nhs.uk/x' }] });
    if (url.includes('youtube/v3/search')) return respond({ items: [{ id: { videoId: 'v1' }, snippet: { title: 'Postnatal workout &amp; core' } }] });
    if (url.includes('commentThreads')) return respond({ items: [{ snippet: { topLevelComment: { snippet: { textOriginal: 'Is this safe 6 weeks after a c-section?' } } } }, { snippet: { topLevelComment: { snippet: { textOriginal: 'Great video' } } } }] });
    return { ok: false, status: 500 };
  };
  try {
    assert.deepEqual((await sources.serpApi.autocomplete('postnatal', fetchImpl)).map((item) => item.text), ['postnatal workout at home']);
    const paa = await sources.serpApi.peopleAlsoAsk('postnatal', fetchImpl);
    assert.equal(paa[0].url, 'https://nhs.uk/x');
    const reddit = await sources.serpApi.reddit('postnatal', fetchImpl);
    assert.deepEqual(reddit.map((item) => [item.text, item.kind, item.meta.subreddit]), [['How did you get back into exercise?', 'question', 'r/beyondthebump']], 'only threads are kept, with the subreddit suffix removed');
    const youtube = await sources.youtube.search('postnatal', fetchImpl);
    assert.deepEqual(youtube.map((item) => item.text), ['Postnatal workout & core', 'Is this safe 6 weeks after a c-section?']);
    await assert.rejects(sources.serpApi.trends('x', async () => ({ ok: false, status: 429 })), /429/);
  } finally {
    Object.assign(config, { serpApiKey: saved.serp, youtubeApiKey: saved.yt });
  }
});

test('web and market findings without a page address are dropped', async () => {
  const web = await sources.web.search({ phrases: ['x'], business }, async () => ({ findings: [{ text: 'Real question?', url: 'https://forum.example/1' }, { text: 'Invented', url: '' }] }));
  assert.deepEqual(web.map((item) => item.text), ['Real question?']);
  const offers = await sources.market.search({ business, leadMagnet: { title: 'x' } }, async () => ({ leadMagnets: [{ title: 'Seen', url: 'https://a.example' }, { title: 'Unseen', url: 'not a url' }] }));
  assert.deepEqual(offers.map((item) => item.title), ['Seen']);
});

test('admins can see each source\'s setup and its latest result', async () => {
  const { adapters } = fakeAdapters();
  await researchAudience({ business, topic: 'fitness' }, { adapters, cache: memoryCache(), generate: phrases });
  await researchMarket({ business, leadMagnet: { title: 'Plan', format: 'Guide', problem: 'Time' } }, { adapters, cache: memoryCache() });
  const report = Object.fromEntries(sourceHealth(adapters).map((source) => [source.name, source]));
  assert.equal(report['Google Autocomplete'].configured, true);
  assert.equal(report['Google Autocomplete'].last.status, 'ok');
  assert.equal(report.YouTube.configured, false);
  assert.equal(report['Forums and social media'].last.status, 'unavailable');
  assert.match(report['Forums and social media'].last.error, /search down/);
  assert.equal(report.Reddit.configured, true);
  assert.equal(report['Existing lead magnets'].last.count, 1);
});
