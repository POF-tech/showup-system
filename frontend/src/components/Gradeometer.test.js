import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Gradeometer from './Gradeometer';
import Dashboard from './Dashboard';
import { api } from '../api';

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ token: 'test-token', user: { name: 'Zoe Example' } }) }));
jest.mock('../api', () => ({ api: { profile: jest.fn(), saveProfile: jest.fn(), calendars: jest.fn(), calendarAllowance: jest.fn(), grades: jest.fn(), grade: jest.fn(), gradeAllowance: jest.fn(), gradeFramework: jest.fn(), gradeLeadMagnet: jest.fn() } }));

const profile = { niche: 'Coaching', audience: 'New coaches', product: '1:1 coaching programme', offer: '', pains: '' };
const criteria = [
  { key: 'demand', name: 'Audience demand', weight: 20, level: 3, points: 15, reason: 'Asked often on Reddit.', evidence: ['a1', 'm1'] },
  { key: 'title', name: 'Title and appeal', weight: 10, level: 1, points: 2.5, reason: 'Generic title.', evidence: [] }
];
const savedGrade = (overrides = {}) => ({
  id: 'g2', seriesId: 'g1', created_at: '2026-12-28T10:00:00Z', previousScore: null,
  business: profile, leadMagnet: { title: 'The 7-Day Client Onboarding Checklist', format: 'Checklist', problem: 'Messy onboarding', promise: 'A smooth first week', leadsTo: 'Coaching' },
  grade: { score: 70, confidence: 'medium', summary: 'Strong demand, crowded market.', criteria, answered: [{ id: 'a1', text: 'How do I onboard clients?', source: 'Reddit', url: 'https://www.reddit.com/r/x/1' }], missed: [], gaps: ['Nothing for group programmes'], recommendations: [{ criterion: 'title', text: 'Use the word "welcome pack".' }], alternativeTitles: ['Your Client Welcome Pack'], alternativeFormats: [{ format: 'Template', why: 'Ready to fill in.' }], recommendedContents: ['Welcome email'] },
  research: { phrases: ['client onboarding'], trend: { phrase: 'client onboarding', direction: 'rising' }, sources: [{ name: 'Reddit', status: 'ok', count: 12 }, { name: 'YouTube', status: 'not_connected', count: 0 }], findings: [{ id: 'a1', text: 'How do I onboard clients?', source: 'Reddit', url: 'https://www.reddit.com/r/x/1' }], competitors: [{ id: 'm1', title: 'Onboarding checklist', format: 'Checklist', offeredBy: 'Example Co', url: 'https://example.com/lm' }] },
  ...overrides
});

beforeEach(() => {
  jest.clearAllMocks();
  window.scrollTo = jest.fn();
  window.history.replaceState({}, '', '/gradeometer');
  api.profile.mockResolvedValue({ success: true, profile });
  api.gradeFramework.mockResolvedValue({ formats: ['Checklist', 'Template'], criteria: [{ key: 'demand', levels: ['none', 'few', 'steady', 'clear', 'top'] }] });
  api.gradeAllowance.mockResolvedValue({ allowance: { unlimited: false, limit: 3, used: 0, canGrade: true }, growthAcademyUrl: null });
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade() });
});

async function fillAndSubmit() {
  render(<Gradeometer />);
  expect(await screen.findByText(/Coaching/, { selector: 'b' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The 7-Day Client Onboarding Checklist' } });
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'Checklist' } });
  fireEvent.change(screen.getByLabelText('The problem it solves'), { target: { value: 'Messy onboarding' } });
  fireEvent.change(screen.getByLabelText('The result it promises'), { target: { value: 'A smooth first week' } });
  fireEvent.click(screen.getByText('Grade my lead magnet'));
}

test('the form is prefilled from the profile and needs no calendar', async () => {
  render(<Gradeometer />);
  expect(await screen.findByText(/Coaching/, { selector: 'b' })).toBeInTheDocument();
  expect(screen.getByLabelText('The product or service it leads to')).toHaveValue('1:1 coaching programme');
  expect(screen.getByText('Grade my lead magnet')).toBeDisabled();
});

test('grading shows the score, breakdown, research and recommendations', async () => {
  await fillAndSubmit();
  await waitFor(() => expect(api.gradeLeadMagnet).toHaveBeenCalledTimes(1));
  const payload = api.gradeLeadMagnet.mock.calls[0][1];
  expect(payload.leadMagnet).toMatchObject({ title: 'The 7-Day Client Onboarding Checklist', format: 'Checklist' });
  expect(payload.business.niche).toBe('Coaching');
  expect(payload.previousId).toBeUndefined();
  expect(await screen.findByLabelText('Score 70 out of 100')).toBeInTheDocument();
  expect(screen.getByText('15 / 20 points')).toBeInTheDocument();
  expect(screen.getByText('2.5 / 10 points')).toBeInTheDocument();
  expect(screen.getByText('Level 3 of 4: clear')).toBeInTheDocument();
  expect(screen.getByText(/Medium confidence/)).toBeInTheDocument();
  expect(screen.getAllByText('How do I onboard clients?')[0].closest('a')).toHaveAttribute('href', 'https://www.reddit.com/r/x/1');
  expect(screen.getAllByText('Onboarding checklist')[0].closest('a')).toHaveAttribute('href', 'https://example.com/lm');
  expect(screen.getByText('Use the word "welcome pack".')).toBeInTheDocument();
  expect(screen.getByText('12 found')).toBeInTheDocument();
  expect(screen.queryByText(/not connected/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/did not respond/)).not.toBeInTheDocument();
  expect(window.location.search).toBe('?id=g2');
});

test('edit and re-grade sends the earlier grade so the scores can be compared', async () => {
  await fillAndSubmit();
  fireEvent.click(await screen.findByText('Edit and re-grade'));
  expect(screen.getByText(/re-grading an earlier idea/i)).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue('The 7-Day Client Onboarding Checklist');
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade({ id: 'g3', previousScore: 70, grade: { ...savedGrade().grade, score: 78 } }) });
  fireEvent.click(screen.getByText('Re-grade my lead magnet'));
  await waitFor(() => expect(api.gradeLeadMagnet).toHaveBeenCalledTimes(2));
  expect(api.gradeLeadMagnet.mock.calls[1][1].previousId).toBe('g2');
  expect(await screen.findByText('Previous score 70 · this score 78 (+8)')).toBeInTheDocument();
});

test('a free member with no grades left sees the Growth Academy prompt and nothing is graded', async () => {
  api.gradeAllowance.mockResolvedValue({ allowance: { unlimited: false, limit: 3, used: 3, canGrade: false }, growthAcademyUrl: 'https://example.test/ga' });
  await fillAndSubmit();
  expect(await screen.findByText(/used your free lead magnet grades/i)).toBeInTheDocument();
  expect(screen.getByText('Join Growth Academy')).toHaveAttribute('href', 'https://example.test/ga');
  expect(api.gradeLeadMagnet).not.toHaveBeenCalled();
});

test('a saved grade opens from its link', async () => {
  window.history.replaceState({}, '', '/gradeometer?id=g2');
  api.grade.mockResolvedValue({ grade: savedGrade() });
  render(<Gradeometer />);
  expect(await screen.findByLabelText('Score 70 out of 100')).toBeInTheDocument();
  expect(api.grade).toHaveBeenCalledWith('test-token', 'g2');
});

describe('dashboard', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    api.calendars.mockResolvedValue({ calendars: [{ id: 'c1', name: 'January 2027 content calendar', data: [{}, {}], created_at: '2026-12-01T00:00:00Z' }] });
    api.grades.mockResolvedValue({ grades: [{ id: 'g2', seriesId: 'g1', title: 'The 7-Day Client Onboarding Checklist', score: 70, previousScore: 58, created_at: '2026-12-20T00:00:00Z' }] });
    api.calendarAllowance.mockResolvedValue({ allowance: { unlimited: false, limit: 1, used: 1, canCreate: false } });
  });

  test('shows both tools and the saved work in one list, newest first', async () => {
    render(<Dashboard />);
    expect(screen.getByText('Build a content calendar')).toBeInTheDocument();
    expect(screen.getByText('Grade a lead magnet')).toBeInTheDocument();
    expect(await screen.findByText('Free calendar used')).toBeInTheDocument();
    expect(await screen.findByText('3 free grades left')).toBeInTheDocument();
    const items = await screen.findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Lead magnet grade');
    expect(items[0]).toHaveTextContent('70/100 · re-grade, was 58');
    expect(items[0].querySelector('a')).toHaveAttribute('href', '/gradeometer?id=g2');
    expect(items[1]).toHaveTextContent('Content calendar');
    expect(items[1].querySelector('a')).toHaveAttribute('href', '/calendar?id=c1');
  });

  test('a first-time member is asked for their business profile', async () => {
    api.profile.mockResolvedValue({ success: true, profile: null });
    api.saveProfile.mockResolvedValue({ success: true, profile });
    render(<Dashboard />);
    expect(await screen.findByText('Tell us about your business')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your niche'), { target: { value: 'Coaching' } });
    fireEvent.change(screen.getByLabelText('Your ideal client'), { target: { value: 'New coaches' } });
    fireEvent.change(screen.getByLabelText('What you offer - your product or service'), { target: { value: 'Coaching' } });
    fireEvent.click(screen.getByText('Save and continue'));
    await waitFor(() => expect(api.saveProfile).toHaveBeenCalledWith('test-token', expect.objectContaining({ niche: 'Coaching', audience: 'New coaches' })));
    await waitFor(() => expect(screen.queryByText('Tell us about your business')).not.toBeInTheDocument());
  });
});

test('when a source failed, members get a plain note instead of a list of failures', async () => {
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade({ research: { ...savedGrade().research, sources: [{ name: 'YouTube', status: 'ok', count: 5 }, { name: 'Google Trends', status: 'unavailable', count: 0 }] } }) });
  await fillAndSubmit();
  expect(await screen.findByText(/did not respond this time/)).toBeInTheDocument();
  expect(screen.queryByText('Google Trends')).not.toBeInTheDocument();
});

test('when no research came back, no score is shown and the member is told to try again', async () => {
  api.gradeLeadMagnet.mockRejectedValue(Object.assign(new Error('We could not gather any research for this idea just now, so it has not been scored. Please try again in a few minutes. This did not use up a grade.'), { code: 'RESEARCH_UNAVAILABLE' }));
  await fillAndSubmit();
  expect(await screen.findByText(/has not been scored/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Score \d+ out of 100$/)).not.toBeInTheDocument();
  expect(screen.getByText('Grade my lead magnet')).toBeInTheDocument();
});
