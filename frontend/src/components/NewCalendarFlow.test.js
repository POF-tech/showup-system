import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Planner from './Planner';
import { api } from '../api';

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ token: 'test-token' }) }));
jest.mock('../api', () => ({ api: { profile: jest.fn(), saveProfile: jest.fn(), calendars: jest.fn(), calendarAllowance: jest.fn(), generate: jest.fn(), saveCalendar: jest.fn(), grades: jest.fn() } }));

const REMINDER = /make sure you've saved your existing calendar so you don't lose any important information/i;
const UPGRADE = /you've used your free calendar on showupp/i;
const profile = { niche: 'Fitness coaching', audience: 'Busy mums', product: 'Online programme', offer: '', pains: '', platforms: ['Instagram'], frequency: '3' };
const savedCalendar = { id: 'c1', name: 'November 2026 content calendar', month: '2026-11', created_at: '2026-10-01T00:00:00Z', data: [{ day: 2, date: '2026-11-02', platform: 'Instagram', type: 'Reel', topic: 'Saved post', cta: 'Follow' }] };
const allowance = (canCreate, growthAcademyUrl = null) => ({ success: true, allowance: { unlimited: false, limit: 1, used: canCreate ? 0 : 1, canCreate }, growthAcademyUrl });
const limitError = (growthAcademyUrl = null) => Object.assign(new Error('Your free calendar has already been used.'), { code: 'CALENDAR_LIMIT_REACHED', status: 403, data: { growthAcademyUrl } });

beforeEach(() => {
  jest.clearAllMocks();
  api.grades.mockResolvedValue({ grades: [] });
  window.scrollTo = jest.fn();
  api.profile.mockResolvedValue({ success: true, profile });
  api.saveProfile.mockImplementation(async (token, value) => ({ success: true, profile: value }));
  api.calendars.mockResolvedValue({ calendars: [savedCalendar] });
  api.calendarAllowance.mockResolvedValue(allowance(true));
  api.saveCalendar.mockResolvedValue({ success: true, id: 'new' });
  api.generate.mockImplementation(async (token, payload) => {
    if (payload.stage === 'questions') return { questions: [{ question: 'How do I start?', source: 'Reddit' }] };
    if (payload.stage === 'pillars') return { pillars: [{ name: 'Basics', description: 'Start here' }] };
    // One post on the first scheduled day, whichever month "next month" is when the test runs.
    return { posts: [{ day: payload.slots[0].day, topic: 'Generated post', hook: 'Hook', caption: 'Caption', cta: 'Follow', outline: ['a'], hashtags: ['#a'] }], failedParts: 0, promotedDays: [] };
  });
});

// Walks the real five-step flow so the calendar on screen is a freshly generated, unsaved one.
async function buildCalendar() {
  render(<Planner />);
  expect(await screen.findByDisplayValue('Fitness coaching')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  fireEvent.click(await screen.findByText('Find audience questions'));
  fireEvent.click(await screen.findByText('Build my content pillars'));
  fireEvent.click(await screen.findByText(/^Build my .* calendar$/));
  expect(await screen.findByText('Start a new calendar')).toBeInTheDocument();
}

test('starting a new calendar shows the save reminder, and Cancel keeps the current calendar', async () => {
  await buildCalendar();
  fireEvent.click(screen.getByText('Start a new calendar'));
  expect(await screen.findByText(REMINDER)).toBeInTheDocument();
  expect(screen.getByText(/has not been saved yet/i)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument();
  expect(screen.getByText('Start a new calendar')).toBeInTheDocument();
  expect(screen.getAllByText('Generated post').length).toBeGreaterThan(0);
});

test('the reminder offers the existing save and download options, then Continue starts a new calendar', async () => {
  await buildCalendar();
  fireEvent.click(screen.getByText('Start a new calendar'));
  const dialog = await screen.findByRole('dialog', { name: 'Save your calendar' });
  expect(dialog).toHaveTextContent('Download CSV');
  fireEvent.click([...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Save to account'));
  await waitFor(() => expect(api.saveCalendar).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/this calendar is saved to your account/i)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Continue to new calendar'));
  // Back at step 1 with the saved profile prefilled, and the reminder gone.
  expect(await screen.findByText('Next: choose your platforms')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Fitness coaching')).toBeInTheDocument();
  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument();
});

test('repeated clicks open only one reminder', async () => {
  await buildCalendar();
  const start = screen.getByText('Start a new calendar');
  fireEvent.click(start); fireEvent.click(start); fireEvent.click(start);
  expect(await screen.findByText(REMINDER)).toBeInTheDocument();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
});

test('leaving the calendar through the step tabs also shows the reminder', async () => {
  await buildCalendar();
  fireEvent.click(screen.getByText('About you'));
  expect(await screen.findByText(REMINDER)).toBeInTheDocument();
});

test('opening a saved calendar over an unsaved one shows the reminder first', async () => {
  await buildCalendar();
  fireEvent.click(screen.getByText('My saved calendars', { selector: 'button' }));
  fireEvent.click(await screen.findByText('November 2026 content calendar'));
  expect(await screen.findByText(REMINDER)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Continue'));
  expect(await screen.findByText('Saved post')).toBeInTheDocument();
});

test('a free user at the limit sees the Growth Academy prompt instead of the reminder, and keeps their calendar', async () => {
  await buildCalendar();
  api.calendarAllowance.mockResolvedValue(allowance(false, 'https://example.test/growth-academy'));
  fireEvent.click(screen.getByText('Start a new calendar'));
  expect(await screen.findByText(UPGRADE)).toBeInTheDocument();
  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument();
  const link = screen.getByText('Join Growth Academy');
  expect(link).toHaveAttribute('href', 'https://example.test/growth-academy');
  expect(link).toHaveAttribute('target', '_blank');
  fireEvent.click(screen.getByText('Close'));
  expect(screen.queryByText(UPGRADE)).not.toBeInTheDocument();
  expect(screen.getAllByText('Generated post').length).toBeGreaterThan(0);
});

test('a returning free user at the limit is told before they redo the whole form', async () => {
  api.calendarAllowance.mockResolvedValue(allowance(false));
  render(<Planner />);
  expect(await screen.findByDisplayValue('Fitness coaching')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  expect(await screen.findByText(UPGRADE)).toBeInTheDocument();
  // No URL configured yet: no broken link is shown.
  expect(screen.queryByText('Join Growth Academy')).not.toBeInTheDocument();
  expect(screen.getByText(/link will be available here soon/i)).toBeInTheDocument();
  expect(api.generate).not.toHaveBeenCalled();
});

test('when the server rejects generation at the limit, the prompt is shown and no calendar is created', async () => {
  render(<Planner />);
  expect(await screen.findByDisplayValue('Fitness coaching')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  fireEvent.click(await screen.findByText('Find audience questions'));
  fireEvent.click(await screen.findByText('Build my content pillars'));
  api.generate.mockRejectedValueOnce(limitError('https://example.test/growth-academy'));
  fireEvent.click(await screen.findByText(/^Build my .* calendar$/));
  expect(await screen.findByText(UPGRADE)).toBeInTheDocument();
  expect(screen.getByText('Join Growth Academy')).toHaveAttribute('href', 'https://example.test/growth-academy');
  expect(screen.queryByText('Start a new calendar')).not.toBeInTheDocument();
  expect(screen.queryByText(/free calendar has already been used/i)).not.toBeInTheDocument();
});

test('an entitled user goes straight to the reminder and on to a new calendar', async () => {
  api.calendarAllowance.mockResolvedValue({ success: true, allowance: { unlimited: true, limit: null, used: 4, canCreate: true }, growthAcademyUrl: null });
  await buildCalendar();
  fireEvent.click(screen.getByText('Start a new calendar'));
  expect(await screen.findByText(REMINDER)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Continue to new calendar'));
  expect(await screen.findByText('Next: choose your platforms')).toBeInTheDocument();
  expect(screen.queryByText(UPGRADE)).not.toBeInTheDocument();
});

test('ticking the box sends the chosen lead magnet and marks the promoted posts', async () => {
  api.grades.mockResolvedValue({ grades: [{ id: 'g3', seriesId: 'g1', title: 'Re-graded checklist', score: 78 }, { id: 'g1', seriesId: 'g1', title: 'First checklist', score: 70 }] });
  api.generate.mockImplementation(async (token, payload) => {
    if (payload.stage === 'questions') return { questions: [{ question: 'How do I start?', source: 'Reddit', url: 'https://www.reddit.com/r/x/1' }], researchId: 'r1', sources: [{ name: 'Reddit', status: 'ok', count: 4 }, { name: 'YouTube', status: 'not_connected', count: 0 }, { name: 'Google Trends', status: 'unavailable', count: 0 }] };
    if (payload.stage === 'pillars') return { pillars: [{ name: 'Basics', description: 'Start here' }] };
    return { posts: [{ day: payload.slots[0].day, topic: 'Generated post', cta: 'Get the checklist' }], failedParts: 0, promotedDays: [payload.slots[0].day] };
  });
  render(<Planner />);
  expect(await screen.findByDisplayValue('Fitness coaching')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  fireEvent.click(await screen.findByText('Find audience questions'));
  expect(await screen.findByText('View source')).toHaveAttribute('href', 'https://www.reddit.com/r/x/1');
  expect(screen.getByText(/Reddit \(4\)/)).toBeInTheDocument();
  // Setup status is for admins: members never see sources that are not connected or failed.
  expect(screen.queryByText(/not connected|unavailable|Not used this time/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Build my content pillars'));
  const box = await screen.findByLabelText('Include posts that promote my lead magnet');
  expect(box).not.toBeChecked();
  fireEvent.click(box);
  // Only the newest grade of each lead magnet is offered.
  expect(screen.getByRole('option', { name: 'Re-graded checklist (78/100)' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /First checklist/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText(/^Build my .* calendar$/));
  expect(await screen.findByText('Start a new calendar')).toBeInTheDocument();
  const calendarCall = api.generate.mock.calls.find(([, payload]) => payload.stage === 'calendar')[1];
  expect(calendarCall.leadMagnetId).toBe('g3');
  expect(calendarCall.prompts).toBeUndefined();
  expect(calendarCall.form.niche).toBe('Fitness coaching');
  expect(screen.getAllByText('Promotes your lead magnet').length).toBeGreaterThan(0);
  fireEvent.click(screen.getAllByText('Save to account')[0]);
  await waitFor(() => expect(api.saveCalendar).toHaveBeenCalledWith('test-token', expect.objectContaining({ researchId: 'r1', leadMagnetId: 'g3' })));
});

test('without the box ticked, no lead magnet is sent', async () => {
  api.grades.mockResolvedValue({ grades: [{ id: 'g1', seriesId: 'g1', title: 'Checklist', score: 70 }] });
  await buildCalendar();
  const calendarCall = api.generate.mock.calls.find(([, payload]) => payload.stage === 'calendar')[1];
  expect(calendarCall.leadMagnetId).toBeUndefined();
});

test('the lead magnet saved on the profile is ticked and chosen by default', async () => {
  api.profile.mockResolvedValue({ success: true, profile: { ...profile, leadMagnetId: 'g1' } });
  api.grades.mockResolvedValue({ grades: [{ id: 'g3', seriesId: 'g1', title: 'Re-graded checklist', score: 78 }, { id: 'g1', seriesId: 'g1', title: 'First checklist', score: 70 }, { id: 'g5', seriesId: 'g5', title: 'Quiz', score: 60 }] });
  await buildCalendar();
  const calendarCall = api.generate.mock.calls.find(([, payload]) => payload.stage === 'calendar')[1];
  expect(calendarCall.leadMagnetId).toBe('g3');
});
