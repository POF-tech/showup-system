const config = require('../../config');
const { searchJson } = require('../ai');

// Every adapter returns plain findings: { source, text, url, kind } (kind is 'search', 'question' or 'discussion').
// Adapters throw on failure; the research service records the source as unavailable and carries on with the others.
// SOURCE names are shown to members next to each finding.
const SOURCE = {
  autocomplete: 'Google Autocomplete',
  peopleAlsoAsk: 'Google People also ask',
  trends: 'Google Trends',
  reddit: 'Reddit',
  youtube: 'YouTube',
  web: 'Forums and social media',
  market: 'Existing lead magnets'
};

const REQUEST_TIMEOUT_MS = 15000;
const clip = (value, max = 300) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const looksLikeQuestion = (text) => /\?|^(how|what|why|when|where|which|who|can|should|is|are|do|does|will)\b/i.test(text);

async function fetchJson(url, options = {}, fetchImpl = fetch) {
  const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    const error = new Error(`Request failed with status ${response.status}`);
    error.statusCode = response.status;
    throw error;
  }
  return response.json();
}

// Google Autocomplete, People also ask and Trends come from SerpApi, a licensed search-data service.
const serpApi = {
  configured: () => !config.isPlaceholder(config.serpApiKey),
  async search(params, fetchImpl) {
    const url = `https://serpapi.com/search.json?${new URLSearchParams({ ...params, api_key: config.serpApiKey })}`;
    return fetchJson(url, {}, fetchImpl);
  },
  async autocomplete(phrase, fetchImpl) {
    const data = await serpApi.search({ engine: 'google_autocomplete', q: phrase, gl: 'uk', hl: 'en' }, fetchImpl);
    return (data.suggestions || []).map((item) => clip(item.value)).filter(Boolean).slice(0, 10)
      .map((text) => ({ source: SOURCE.autocomplete, text, url: `https://www.google.com/search?${new URLSearchParams({ q: text })}`, kind: 'search' }));
  },
  async peopleAlsoAsk(phrase, fetchImpl) {
    const data = await serpApi.search({ engine: 'google', q: phrase, gl: 'uk', hl: 'en' }, fetchImpl);
    return (data.related_questions || []).map((item) => ({ source: SOURCE.peopleAlsoAsk, text: clip(item.question), url: item.link || `https://www.google.com/search?${new URLSearchParams({ q: item.question || phrase })}`, kind: 'question' }))
      .filter((item) => item.text).slice(0, 8);
  },
  // Relative interest over the last 12 months. The direction compares the latest quarter with the first.
  async trends(phrase, fetchImpl) {
    const data = await serpApi.search({ engine: 'google_trends', q: phrase, data_type: 'TIMESERIES', date: 'today 12-m', geo: 'GB' }, fetchImpl);
    const points = (data.interest_over_time?.timeline_data || []).map((point) => ({ date: point.date, value: Number(point.values?.[0]?.extracted_value ?? point.values?.[0]?.value) || 0 }));
    return { phrase, direction: trendDirection(points.map((point) => point.value)), points };
  }
};

function trendDirection(values) {
  if (values.length < 8 || values.every((value) => value === 0)) return 'unknown';
  const quarter = Math.max(2, Math.floor(values.length / 4));
  const average = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const first = average(values.slice(0, quarter));
  const last = average(values.slice(-quarter));
  if (first === 0) return last > 0 ? 'rising' : 'unknown';
  const change = (last - first) / first;
  if (change > 0.15) return 'rising';
  if (change < -0.15) return 'falling';
  return 'steady';
}

// Reddit's official API with an app-only token. Commercial use needs Reddit to approve the app.
let redditToken = null;
const reddit = {
  configured: () => !config.isPlaceholder(config.redditClientId) && !config.isPlaceholder(config.redditClientSecret),
  async token(fetchImpl) {
    if (redditToken && redditToken.expiresAt > Date.now() + 60000) return redditToken.value;
    const credentials = Buffer.from(`${config.redditClientId}:${config.redditClientSecret}`).toString('base64');
    const data = await fetchJson('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': config.redditUserAgent },
      body: 'grant_type=client_credentials'
    }, fetchImpl);
    redditToken = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
    return redditToken.value;
  },
  async search(phrase, fetchImpl) {
    const token = await reddit.token(fetchImpl);
    const data = await fetchJson(`https://oauth.reddit.com/search?${new URLSearchParams({ q: phrase, sort: 'relevance', t: 'year', limit: '25', type: 'link' })}`, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': config.redditUserAgent }
    }, fetchImpl);
    return (data.data?.children || []).map((child) => child.data || {}).filter((post) => post.title && !post.over_18)
      .sort((a, b) => (b.num_comments || 0) - (a.num_comments || 0)).slice(0, 12)
      .map((post) => ({ source: SOURCE.reddit, text: clip(post.title), url: `https://www.reddit.com${post.permalink}`, kind: looksLikeQuestion(post.title) ? 'question' : 'discussion', meta: { community: post.subreddit_name_prefixed, comments: post.num_comments || 0 } }));
  }
};

// YouTube Data API: popular video titles, plus questions left in the comments of the top videos.
const youtube = {
  configured: () => !config.isPlaceholder(config.youtubeApiKey),
  async search(phrase, fetchImpl) {
    const videos = await fetchJson(`https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({ part: 'snippet', type: 'video', q: phrase, maxResults: '8', relevanceLanguage: 'en', order: 'relevance', key: config.youtubeApiKey })}`, {}, fetchImpl);
    const items = (videos.items || []).filter((item) => item.id?.videoId);
    const findings = items.map((item) => ({ source: SOURCE.youtube, text: clip(decodeEntities(item.snippet?.title)), url: `https://www.youtube.com/watch?v=${item.id.videoId}`, kind: 'search' }));
    const comments = await Promise.allSettled(items.slice(0, 3).map((item) => fetchJson(`https://www.googleapis.com/youtube/v3/commentThreads?${new URLSearchParams({ part: 'snippet', videoId: item.id.videoId, maxResults: '40', order: 'relevance', textFormat: 'plainText', key: config.youtubeApiKey })}`, {}, fetchImpl)
      .then((data) => (data.items || []).map((thread) => clip(thread.snippet?.topLevelComment?.snippet?.textOriginal, 240)).filter((text) => text.includes('?') && text.length > 15).slice(0, 4)
        .map((text) => ({ source: SOURCE.youtube, text, url: `https://www.youtube.com/watch?v=${item.id.videoId}`, kind: 'question' })))));
    return findings.concat(comments.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])));
  }
};

function decodeEntities(text) {
  return String(text || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

const keepUrl = (value) => (/^https?:\/\//i.test(String(value || '')) ? String(value).slice(0, 500) : '');

// Forums, Quora and public social pages have no open API, so Claude's web search finds public pages and reports what
// people there are asking. Only findings with a page address are kept.
const web = {
  configured: () => !config.isPlaceholder(config.anthropicApiKey),
  async search({ phrases, business }, search = searchJson) {
    const result = await search(`Search the web for public forum threads, Quora questions, Facebook group posts, and public TikTok, Instagram or YouTube pages where this audience talks about this topic.
Audience: ${clip(business.audience, 400)}. Niche: ${clip(business.niche, 200)}. Topic phrases: ${JSON.stringify(phrases)}.
Report up to 12 real questions or struggles people posted, in their own words, each with the exact address of the page you found it on. Do not invent anything: leave out a finding if you did not see it on a page.
Return valid JSON only, with no commentary: {"findings":[{"text":"<the question or struggle>","url":"<page address>","site":"<site name>"}]}`, { maxTokens: 3000, maxUses: 4 });
    return (Array.isArray(result?.findings) ? result.findings : []).map((item) => ({ source: SOURCE.web, text: clip(item.text), url: keepUrl(item.url), kind: looksLikeQuestion(item.text) ? 'question' : 'discussion', meta: { site: clip(item.site, 60) } }))
      .filter((item) => item.text && item.url).slice(0, 12);
  }
};

// Competitor research: free lead magnets already offered in the niche, found with Claude's web search.
const market = {
  configured: () => !config.isPlaceholder(config.anthropicApiKey),
  async search({ business, leadMagnet }, search = searchJson) {
    const result = await search(`Search the web for free lead magnets (checklists, guides, templates, quizzes, mini courses, webinars, challenges and similar opt-in offers) that businesses already offer to this audience.
Niche: ${clip(business.niche, 200)}. Audience: ${clip(business.audience, 400)}. The idea being researched: "${clip(leadMagnet.title, 200)}", a ${clip(leadMagnet.format, 60)} that solves: ${clip(leadMagnet.problem, 400)}.
Find up to 10 similar offers, looking at their landing or opt-in pages. Do not invent anything: leave out an offer if you did not see its page.
Return valid JSON only, with no commentary: {"leadMagnets":[{"title":"...","format":"...","offeredBy":"<business or person>","url":"<landing page address>","problem":"<the problem it promises to solve>","positioning":"<how it is pitched, in one sentence>"}]}`, { maxTokens: 3500, maxUses: 5 });
    return (Array.isArray(result?.leadMagnets) ? result.leadMagnets : []).map((item) => ({
      title: clip(item.title, 200), format: clip(item.format, 60), offeredBy: clip(item.offeredBy, 120), url: keepUrl(item.url), problem: clip(item.problem), positioning: clip(item.positioning)
    })).filter((item) => item.title && item.url).slice(0, 10);
  }
};

module.exports = { SOURCE, serpApi, reddit, youtube, web, market, trendDirection, looksLikeQuestion, resetRedditToken: () => { redditToken = null; } };
