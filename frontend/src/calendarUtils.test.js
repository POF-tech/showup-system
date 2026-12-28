import { buildSchedule, groupQuestions, latestGrades, monthForSaved, normalizeCalendar, parseKeyDates, toCsv } from './calendarUtils';

const form = { month: '2026-10', niche: 'Fitness', audience: 'Busy mums', product: 'Coaching', offer: '', pains: '', dates: '12 - course launch, 18th: webinar', platforms: ['Instagram', 'LinkedIn'], frequency: '3' };
const questions = [{ question: 'How do I start?', source: 'Reddit' }, { question: 'Is it worth it?', source: 'Google People also ask' }];

test('schedules posts across the whole month, including important dates', () => {
  const slots = buildSchedule(form, questions, [{ name: 'Basics' }]);
  // October 2026: 13 Mon/Wed/Fri days plus Sun 18th (Mon 12th is already a posting day).
  expect(slots).toHaveLength(14);
  expect(slots[0]).toMatchObject({ day: 2, date: '2026-10-02', platform: 'Instagram', search: 'How do I start?', pillar: 'Basics' });
  expect(slots[1].platform).toBe('LinkedIn');
  expect(slots[slots.length - 1].day).toBe(30);
  expect(slots.find((slot) => slot.day === 12).keyDate).toBe('course launch');
  expect(slots.find((slot) => slot.day === 18).keyDate).toBe('webinar');
});

test('marks the posts the server chose to promote the lead magnet', () => {
  const slots = buildSchedule(form, questions, []);
  const rows = normalizeCalendar([{ day: 2, topic: 'Real post' }], slots, [2, slots[3].day]);
  expect(rows[0].promotesLeadMagnet).toBe(true);
  expect(rows[1].promotesLeadMagnet).toBe(false);
  expect(rows[3]).toMatchObject({ placeholder: true, promotesLeadMagnet: true });
  expect(toCsv(rows.slice(0, 1), '2026-10')).toContain('"Yes"');
});

test('keeps only the newest grade of each lead magnet', () => {
  const grades = [{ id: 'g3', seriesId: 'g1', title: 'Re-graded' }, { id: 'g2', seriesId: 'g2', title: 'Other' }, { id: 'g1', seriesId: 'g1', title: 'First' }];
  expect(latestGrades(grades).map((grade) => grade.id)).toEqual(['g3', 'g2']);
});

test('fills every slot even when the AI returns only some posts', () => {
  const slots = buildSchedule(form, questions, []);
  const rows = normalizeCalendar([{ day: 2, platform: 'TikTok', topic: 'Real post', hashtags: ['#a'] }], slots);
  expect(rows).toHaveLength(slots.length);
  expect(rows[0]).toMatchObject({ topic: 'Real post', platform: 'Instagram', placeholder: false });
  expect(rows[1].placeholder).toBe(true);
});

test('groups questions by research source in a fixed order', () => {
  expect(groupQuestions([...questions, { question: 'Mine', source: 'ShowUpp suggestion' }]).map((group) => group.source)).toEqual(['Google People also ask', 'Reddit', 'ShowUpp suggestion']);
});

test('builds a CSV with escaped values', () => {
  const csv = toCsv([{ day: 1, date: '2026-10-01', platform: 'Instagram', topic: 'Say "hi", friends', outline: ['a', 'b'], hashtags: ['#x', '#y'] }], '2026-10');
  expect(csv.startsWith('﻿"Date"')).toBe(true);
  expect(csv).toContain('"Say ""hi"", friends"');
  expect(csv).toContain('"a | b"');
  expect(csv).toContain('"#x #y"');
});

test('ignores key dates outside the month and finds a saved calendar month', () => {
  expect(parseKeyDates('31 - launch', '2026-09')).toEqual([]);
  expect(monthForSaved({ name: '2026-10 content calendar', data: [] })).toBe('2026-10');
  expect(monthForSaved({ month: '2026-11', name: 'x' })).toBe('2026-11');
});
