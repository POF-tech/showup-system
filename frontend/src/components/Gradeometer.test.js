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
  fireEvent.click((await screen.findAllByText('Edit and regrade'))[0]);
  expect(screen.getByText(/regrading an earlier idea/i)).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue('The 7-Day Client Onboarding Checklist');
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade({ id: 'g3', previousScore: 70, grade: { ...savedGrade().grade, score: 78 } }) });
  fireEvent.click(screen.getByText('Regrade my lead magnet'));
  await waitFor(() => expect(api.gradeLeadMagnet).toHaveBeenCalledTimes(2));
  expect(api.gradeLeadMagnet.mock.calls[1][1].previousId).toBe('g2');
  expect(await screen.findByText(/Previous score 70 · this score 78 \(\+8\)/)).toBeInTheDocument();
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

const concept = { title: 'Your First 10 Clients Onboarding Kit', format: 'Template', benefit: 'Onboard every new client in a week.', contents: ['Welcome email', 'Intake form'], why: 'Coaches keep asking how to onboard.' };

test('the results open with a dashboard, each criterion expands, and the concept can be graded and compared', async () => {
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade({ grade: { ...savedGrade().grade, concept } }) });
  await fillAndSubmit();
  expect(await screen.findByText('Your next steps')).toBeInTheDocument();
  expect(screen.getByText('Score breakdown')).toBeInTheDocument();
  expect(screen.getByText('Audience demand', { selector: '.criterion-name' }).closest('details')).not.toHaveAttribute('open');
  expect(screen.getByRole('navigation', { name: 'Sections of this grade' })).toBeInTheDocument();
  expect(screen.getByText('Recommended lead magnet')).toBeInTheDocument();
  expect(screen.getByText(concept.title)).toBeInTheDocument();
  expect(screen.getByText('Where yours can stand out')).toBeInTheDocument();

  fireEvent.click(screen.getAllByText('Grade this concept')[0]);
  expect(screen.getByText(/This is the recommended concept/)).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue(concept.title);
  expect(screen.getByLabelText('Format')).toHaveValue('Template');
  expect(screen.getByLabelText('What it will include (optional)')).toHaveValue('Welcome email\nIntake form');

  const previous = { title: 'The 7-Day Client Onboarding Checklist', score: 70, criteria: criteria.map(({ key, name, weight, level, points }) => ({ key, name, weight, level, points })) };
  const better = criteria.map((item) => (item.key === 'title' ? { ...item, level: 4, points: 10 } : item));
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade({ id: 'g3', previousScore: 70, previous, leadMagnet: { ...savedGrade().leadMagnet, title: concept.title }, grade: { ...savedGrade().grade, score: 78, criteria: better } }) });
  fireEvent.click(screen.getByText('Regrade my lead magnet'));
  await waitFor(() => expect(api.gradeLeadMagnet).toHaveBeenCalledTimes(2));
  expect(api.gradeLeadMagnet.mock.calls[1][1]).toEqual(expect.objectContaining({ previousId: 'g2', leadMagnet: expect.objectContaining({ title: concept.title, contents: 'Welcome email\nIntake form' }) }));
  expect(await screen.findByRole('heading', { name: 'What changed' })).toBeInTheDocument();
  expect(screen.getByText('Improved: Title and appeal.')).toBeInTheDocument();
  expect(screen.getByText('+7.5')).toBeInTheDocument();
});

test('an older grade without a concept gets one built from its alternatives', async () => {
  api.gradeLeadMagnet.mockResolvedValue({ grade: savedGrade({ grade: { ...savedGrade().grade, concept: undefined, alternativeTitles: ['Onboard Your First Clients'] } }) });
  await fillAndSubmit();
  expect(await screen.findByText('Recommended lead magnet')).toBeInTheDocument();
  expect(screen.getAllByText('Onboard Your First Clients').length).toBeGreaterThan(0);
});

test('a member can save a grade as their lead magnet', async () => {
  api.saveProfile.mockResolvedValue({ success: true, profile: { ...profile, leadMagnetId: 'g2' } });
  await fillAndSubmit();
  fireEvent.click(await screen.findByText('Make this my lead magnet'));
  await waitFor(() => expect(api.saveProfile).toHaveBeenCalledWith('test-token', { leadMagnetId: 'g2' }));
  expect((await screen.findAllByText('Saved as your lead magnet')).length).toBe(2);
});

test('the report explains itself in plain words, with a simple question for each area', async () => {
  await fillAndSubmit();
  expect(await screen.findByText('YOUR OVERALL SCORE')).toBeInTheDocument();
  expect(screen.getByText('See how much potential your lead magnet has based on our research.')).toBeInTheDocument();
  expect(screen.getByText('Here are three things you can do to improve your lead magnet.')).toBeInTheDocument();
  expect(screen.getByText('Are people looking for this information?')).toBeInTheDocument();
  expect(screen.getByText('Would the title make someone want to download it?')).toBeInTheDocument();
  expect(screen.getByText(/Find out what your audience is searching for, asking about and struggling with\. .*have been going up/)).toBeInTheDocument();
  expect(screen.getByText(/See what other businesses are offering to your audience\./)).toBeInTheDocument();
  expect(screen.getByText('Save this idea and start promoting it through ShowUpp.')).toBeInTheDocument();
  expect(screen.getByText('Make changes to your idea and see if your score improves.')).toBeInTheDocument();
});

test('download your report opens every section and the print dialog, then closes them again', async () => {
  window.print = jest.fn();
  await fillAndSubmit();
  fireEvent.click(await screen.findByText('Download your report'));
  expect(window.print).toHaveBeenCalledTimes(1);
  const details = screen.getByText('Audience demand', { selector: '.criterion-name' }).closest('details');
  expect(details).toHaveAttribute('open');
  expect(document.title).toBe('ShowUpp report - The 7-Day Client Onboarding Checklist');
  window.dispatchEvent(new Event('afterprint'));
  expect(details).not.toHaveAttribute('open');
});
