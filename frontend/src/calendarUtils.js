// Research sources in the order they are shown. Names match the server's research service.
export const QUESTION_SOURCES = ['Google People also ask', 'Google Autocomplete', 'Reddit', 'Forums and social media', 'YouTube', 'ShowUpp suggestion'];
export const SUGGESTION_SOURCE = 'ShowUpp suggestion';
export const PLATFORM_COLOURS = { Instagram: '#C2185B', LinkedIn: '#378ADD', TikTok: '#1a1a2e', YouTube: '#E02424', Facebook: '#1877F2', Pinterest: '#BD081C' };
const DEFAULT_TYPES = { Instagram: 'Reel', LinkedIn: 'Text post', TikTok: 'Short video', YouTube: 'Short', Facebook: 'Post', Pinterest: 'Pin' };
// Posting weekdays per weekly frequency (0 = Sunday, 1 = Monday ...).
const POSTING_WEEKDAYS = { 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5] };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const slug = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
const pad = (value) => String(value).padStart(2, '0');

export function parseMonth(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(month || '');
  if (!match) { const now = new Date(); return { year: now.getFullYear(), monthIndex: now.getMonth() }; }
  return { year: Number(match[1]), monthIndex: Number(match[2]) - 1 };
}
export const daysInMonth = (month) => { const { year, monthIndex } = parseMonth(month); return new Date(year, monthIndex + 1, 0).getDate(); };
export const monthLabel = (month) => { const { year, monthIndex } = parseMonth(month); return new Date(year, monthIndex, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
export const dateLabel = (month, day) => { const { year, monthIndex } = parseMonth(month); return new Date(year, monthIndex, day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };

// Parses free text such as "12 - course launch, 20th: webinar" into [{ day: 12, label: 'course launch' }, ...].
export function parseKeyDates(text, month) {
  const lastDay = daysInMonth(month);
  return String(text || '').split(/[,;\n]/).map((part) => /^\s*(\d{1,2})(?:st|nd|rd|th)?\b\s*[-–:]?\s*(.*)$/i.exec(part)).filter(Boolean)
    .map((match) => ({ day: Number(match[1]), label: match[2].trim() || 'Important date' })).filter((item) => item.day >= 1 && item.day <= lastDay);
}

// Lays out posting slots across the whole selected month, rotating platforms, questions and pillars so nothing repeats back to back.
export function buildSchedule(form, questions = [], pillars = []) {
  const { year, monthIndex } = parseMonth(form.month);
  const weekdays = POSTING_WEEKDAYS[form.frequency] || POSTING_WEEKDAYS[3];
  const keyDates = parseKeyDates(form.dates, form.month);
  const platforms = form.platforms?.length ? form.platforms : ['Instagram'];
  const days = [];
  for (let day = 1; day <= daysInMonth(form.month); day += 1) {
    if (weekdays.includes(new Date(year, monthIndex, day).getDay()) || keyDates.some((item) => item.day === day)) days.push(day);
  }
  return days.map((day, index) => ({
    day,
    date: `${year}-${pad(monthIndex + 1)}-${pad(day)}`,
    weekday: WEEKDAYS[new Date(year, monthIndex, day).getDay()],
    platform: platforms[index % platforms.length],
    search: questions.length ? questions[index % questions.length].question : '',
    pillar: pillars.length ? pillars[index % pillars.length].name : '',
    keyDate: keyDates.find((item) => item.day === day)?.label || ''
  }));
}

const starterPost = (slot) => ({
  ...slot,
  type: DEFAULT_TYPES[slot.platform] || 'Post',
  topic: slot.search || 'Answer a question your audience is asking',
  hook: '', outline: [], caption: '', visual: '', hashtags: [], why: '',
  cta: 'Save this post for later',
  bestTime: '9:00 AM',
  formatGuide: `Create a ${slot.platform} post with a clear hook, one useful insight and a simple call to action.`,
  placeholder: true
});

// Merges AI posts onto the schedule. The schedule stays authoritative for day, date and platform, so every slot is filled.
// promotedDays (from the server) marks the posts that promote the member's lead magnet.
export function normalizeCalendar(aiPosts, slots, promotedDays = []) {
  const source = Array.isArray(aiPosts) ? aiPosts : [];
  return slots.map((slot) => {
    const promotes = promotedDays.includes(slot.day);
    const post = source.find((item) => Number(item?.day) === slot.day);
    if (!post) return { ...starterPost(slot), promotesLeadMagnet: promotes };
    return { ...starterPost(slot), ...post, day: slot.day, date: slot.date, weekday: slot.weekday, platform: slot.platform, keyDate: slot.keyDate, placeholder: false, promotesLeadMagnet: promotes,
      outline: Array.isArray(post.outline) ? post.outline : [], hashtags: Array.isArray(post.hashtags) ? post.hashtags : [] };
  });
}

// The newest grade of each lead magnet. Re-grades share a seriesId with the first grade.
export function latestGrades(grades) {
  const seen = new Set();
  return (Array.isArray(grades) ? grades : []).filter((grade) => { const key = grade.seriesId || grade.id; if (seen.has(key)) return false; seen.add(key); return true; });
}

// The member's chosen lead magnet (saved on their profile), as the newest grade in its series, so a re-grade counts.
export function chosenLeadMagnet(grades, chosenId) {
  const list = Array.isArray(grades) ? grades : [];
  const chosen = chosenId && list.find((grade) => grade.id === chosenId);
  if (!chosen) return null;
  return latestGrades(list).find((grade) => (grade.seriesId || grade.id) === (chosen.seriesId || chosen.id)) || chosen;
}

// Saved calendars created before dates were stored only carry a name such as "2026-10 content calendar".
export function monthForSaved(calendar) {
  if (/^\d{4}-\d{2}$/.test(calendar.month || '')) return calendar.month;
  const fromName = /(\d{4}-\d{2})/.exec(calendar.name || '');
  if (fromName) return fromName[1];
  const fromDate = /^(\d{4}-\d{2})/.exec(calendar.data?.find((post) => post.date)?.date || '');
  return fromDate ? fromDate[1] : '';
}

export function groupQuestions(questions) {
  const groups = new Map(QUESTION_SOURCES.map((source) => [source, []]));
  questions.forEach((item, index) => { const source = item.source || 'Other searches'; if (!groups.has(source)) groups.set(source, []); groups.get(source).push({ ...item, index }); });
  return [...groups].filter(([, items]) => items.length).map(([source, items]) => ({ source, items }));
}

const list = (value) => (Array.isArray(value) ? value.join(value[0]?.startsWith?.('#') ? ' ' : ' | ') : value || '');

export function toCsv(rows, month) {
  const headers = ['Date', 'Day', 'Platform', 'Format', 'Pillar', 'Title', 'Hook', 'Key points', 'Caption', 'Call to action', 'Visual', 'Hashtags', 'Best time', 'Production notes', 'Audience question', 'Why it works', 'Important date', 'Promotes lead magnet'];
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((post) => [post.date || dateLabel(month, Number(post.day)), post.day, post.platform, post.type, post.pillar, post.topic, post.hook, list(post.outline), post.caption, post.cta, post.visual, list(post.hashtags), post.bestTime, post.formatGuide, post.search, post.why, post.keyDate, post.promotesLeadMagnet ? 'Yes' : '']);
  // Leading BOM so Excel opens the file as UTF-8.
  return `﻿${[headers, ...lines].map((row) => row.map(escape).join(',')).join('\r\n')}`;
}

export function postToText(post, month) {
  return [
    `${dateLabel(month, Number(post.day))} - ${post.platform} ${post.type || ''}`.trim(),
    post.topic,
    post.hook && `Hook: ${post.hook}`,
    post.outline?.length && `Key points:\n${post.outline.map((point) => `- ${point}`).join('\n')}`,
    post.caption && `Caption: ${post.caption}`,
    post.cta && `Call to action: ${post.cta}`,
    post.visual && `Visual: ${post.visual}`,
    post.hashtags?.length && `Hashtags: ${post.hashtags.join(' ')}`,
    post.bestTime && `Best time to post: ${post.bestTime}`,
    post.promotesLeadMagnet && 'Promotes your lead magnet'
  ].filter(Boolean).join('\n');
}
