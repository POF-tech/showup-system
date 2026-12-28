// Calendar prompts are built here from validated form answers, never accepted from the browser, so the AI key can only be
// used for ShowUpp's own steps.
const PLATFORMS = ['Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'Facebook', 'Pinterest'];
const FREQUENCIES = ['3', '4', '5'];
const TEXT_FIELDS = ['niche', 'audience', 'product', 'offer', 'pains'];
const REQUIRED_FIELDS = { niche: 'your niche', audience: 'your ideal client', product: 'what you offer' };
const MAX_TEXT = 2000;
const MAX_SLOTS = 40;
const MAX_QUESTIONS = 40;
const CALENDAR_CHUNK_SIZE = 3;
// Roughly one post in four promotes the member's lead magnet when they tick the box.
const PROMOTION_EVERY = 4;
const SUGGESTION_SOURCE = 'ShowUpp suggestion';

const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function invalid(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function sanitizeForm(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const form = {};
  for (const key of TEXT_FIELDS) {
    if (body[key] !== undefined && typeof body[key] !== 'string') throw invalid(`${key} must be text`);
    if (String(body[key] || '').length > MAX_TEXT) throw invalid(`${key} must be ${MAX_TEXT} characters or fewer`);
    form[key] = String(body[key] || '').trim();
  }
  const missing = Object.keys(REQUIRED_FIELDS).filter((key) => !form[key]);
  if (missing.length) throw invalid(`Please fill in ${missing.map((key) => REQUIRED_FIELDS[key]).join(', ')}.`);
  form.platforms = Array.isArray(body.platforms) ? PLATFORMS.filter((platform) => body.platforms.includes(platform)) : [];
  if (!form.platforms.length) form.platforms = ['Instagram'];
  form.frequency = FREQUENCIES.includes(String(body.frequency)) ? String(body.frequency) : '3';
  return form;
}

const business = (form) => JSON.stringify({ niche: form.niche, idealClient: form.audience, offer: form.product, helpsWith: form.offer, painPoints: form.pains, platforms: form.platforms });

// Questions are written from saved research findings. Each one names the finding it came from, so its source and link are
// real. Only when research is thin are extra questions suggested, and they are labelled as suggestions.
function questionsPrompt(form, findings) {
  return `Return valid JSON only, with no commentary. This business is planning a search-led social media calendar: ${business(form)}.
Below are real findings from audience research: things this audience searched for, asked or posted, with ids.
Findings: ${JSON.stringify(findings.map(({ id, source, text }) => ({ id, source, text })))}
Write 32 audience questions for the calendar, phrased the way this audience would type or post them. Base each question on one finding and give that finding's id in "basedOn". Prefer findings that are questions or struggles, and cover as many different findings as you can.
If the findings support fewer than 32 relevant questions, write the rest yourself from the business details and set "basedOn" to null.
Format: {"questions":[{"question":"...","basedOn":"a3"}]}`;
}

function mapQuestions(result, findings) {
  const byId = new Map(findings.map((item) => [item.id, item]));
  const seen = new Set();
  return (Array.isArray(result?.questions) ? result.questions : []).map((item) => {
    const question = clip(item?.question, 300);
    if (!question || seen.has(question.toLowerCase())) return null;
    seen.add(question.toLowerCase());
    const finding = byId.get(item.basedOn);
    return finding ? { question, source: finding.source, url: finding.url, finding: finding.text } : { question, source: SUGGESTION_SOURCE };
  }).filter(Boolean).slice(0, MAX_QUESTIONS);
}

function sanitizeQuestions(input) {
  const questions = (Array.isArray(input) ? input : []).map((item) => clip(typeof item === 'string' ? item : item?.question, 300)).filter(Boolean).slice(0, MAX_QUESTIONS);
  if (!questions.length) throw invalid('Choose at least one audience question.');
  return questions;
}

function pillarsPrompt(form, questions) {
  return `Return valid JSON only, with no commentary. Create 3 to 5 content pillars for a search-led social media calendar. Business: ${business(form)}. Audience questions to cover: ${JSON.stringify(questions)}.
Format: {"pillars":[{"name":"<short pillar name>","description":"<one sentence on what this pillar covers and why it matters to the audience>"}]}`;
}

function sanitizePillars(input) {
  const pillars = (Array.isArray(input) ? input : []).map((item) => ({ name: clip(item?.name, 120), description: clip(item?.description, 400) })).filter((item) => item.name).slice(0, 6);
  if (!pillars.length) throw invalid('Content pillars are missing. Please go back a step and try again.');
  return pillars;
}

function sanitizeSlots(input) {
  if (!Array.isArray(input) || !input.length) throw invalid('No posting days were found for this month.');
  if (input.length > MAX_SLOTS) throw invalid(`A calendar can have up to ${MAX_SLOTS} posts.`);
  return input.map((slot) => {
    const day = Number(slot?.day);
    if (!Number.isInteger(day) || day < 1 || day > 31 || !/^\d{4}-\d{2}-\d{2}$/.test(String(slot?.date))) throw invalid('The posting schedule is invalid. Please refresh the page and try again.');
    return {
      day, date: String(slot.date), weekday: clip(slot.weekday, 3),
      platform: PLATFORMS.includes(slot.platform) ? slot.platform : 'Instagram',
      search: clip(slot.search, 300), pillar: clip(slot.pillar, 120), keyDate: clip(slot.keyDate, 120)
    };
  });
}

function markPromotions(slots, leadMagnet) {
  if (!leadMagnet) return slots;
  return slots.map((slot, index) => (index % PROMOTION_EVERY === 1 ? { ...slot, promote: true } : slot));
}

function calendarPrompts(form, slots, pillars, leadMagnet) {
  const chunks = [];
  for (let start = 0; start < slots.length; start += CALENDAR_CHUNK_SIZE) chunks.push(slots.slice(start, start + CALENDAR_CHUNK_SIZE));
  return chunks.map((chunk) => {
    const promotes = leadMagnet && chunk.some((slot) => slot.promote);
    return `Return valid JSON only, with no commentary. You are planning search-led social media content for this business: ${business(form)}.
Content pillars: ${JSON.stringify(pillars)}.
Write one post for each slot below. Keep day, date and platform exactly as given, answer the slot's audience question, and use its pillar. If a slot has a keyDate, tie the post to that event. Use a native format for each platform.${promotes ? `
Slots with "promote": true also promote this free lead magnet: ${JSON.stringify(leadMagnet)}. Those posts still give real value on the slot's question, then invite people to get the lead magnet; their call to action asks them to download or sign up for it, and they set "promotesLeadMagnet" to true.` : ''}
Slots: ${JSON.stringify(chunk)}
Format: {"posts":[{"day":1,"date":"YYYY-MM-DD","platform":"...","type":"<native format, e.g. Reel, Carousel, Text post, Short, Pin>","pillar":"...","search":"<the audience question>","topic":"<scroll-stopping post title>","hook":"<opening line or first 3 seconds>","outline":["<key point>","<key point>","<key point>"],"caption":"<ready-to-post caption, 2-4 short sentences>","cta":"<call to action>","visual":"<what to film, design or show>","hashtags":["#tag","#tag","#tag"],"bestTime":"<best posting time for this platform>","formatGuide":"<practical production notes for this platform and format>","why":"<one sentence on why this will get found and engage>"${promotes ? ',"promotesLeadMagnet":false' : ''}}]}`;
  });
}

module.exports = { sanitizeForm, questionsPrompt, mapQuestions, sanitizeQuestions, pillarsPrompt, sanitizePillars, sanitizeSlots, markPromotions, calendarPrompts, SUGGESTION_SOURCE, PROMOTION_EVERY, PLATFORMS };
