import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Planner from './Planner';
import { api } from '../api';

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ token: 'test-token' }) }));
jest.mock('../api', () => ({ api: { profile: jest.fn(), saveProfile: jest.fn(), calendars: jest.fn(), calendarAllowance: jest.fn(), generate: jest.fn(), saveCalendar: jest.fn(), grades: jest.fn() } }));

const savedProfile = { niche: 'Fitness coaching', audience: 'Busy mums', product: 'Online programme', offer: 'Home workouts', pains: 'No time', platforms: ['Instagram', 'TikTok'], frequency: '4' };
const savedCalendar = { id: 'c1', name: 'November 2026 content calendar', month: '2026-11', created_at: '2026-10-01T00:00:00Z', data: [{ day: 2, date: '2026-11-02', platform: 'Instagram', type: 'Reel', topic: 'Full post', hook: 'Hook', caption: 'Caption', cta: 'Follow', outline: ['a'], hashtags: ['#a'] }] };

beforeEach(() => {
  jest.clearAllMocks();
  api.grades.mockResolvedValue({ grades: [] });
  api.calendars.mockResolvedValue({ calendars: [savedCalendar] });
  api.calendarAllowance.mockResolvedValue({ success: true, allowance: { unlimited: false, limit: 1, used: 0, canCreate: true }, growthAcademyUrl: null });
  api.saveProfile.mockImplementation(async (token, profile) => ({ success: true, profile }));
});

test('prefills the onboarding form from the saved profile and only saves when something changed', async () => {
  api.profile.mockResolvedValue({ success: true, profile: savedProfile });
  render(<Planner />);
  expect(await screen.findByDisplayValue('Fitness coaching')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Busy mums')).toBeInTheDocument();
  expect(screen.getByText(/filled this in from your saved details/i)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  expect(await screen.findByText('TikTok')).toHaveClass('selected');
  expect(screen.getByDisplayValue('4 times a week')).toBeInTheDocument();
  expect(api.saveProfile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Back'));
  fireEvent.change(await screen.findByDisplayValue('Fitness coaching'), { target: { value: 'Postnatal fitness' } });
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  await waitFor(() => expect(api.saveProfile).toHaveBeenCalledWith('test-token', { ...savedProfile, niche: 'Postnatal fitness' }));
  expect(await screen.findByText(/saved for next time/i)).toBeInTheDocument();
});

test('a new user starts with an empty form and the first save stores their answers', async () => {
  api.profile.mockResolvedValue({ success: true, profile: null });
  render(<Planner />);
  await waitFor(() => expect(screen.queryByText(/loading your saved details/i)).not.toBeInTheDocument());
  const inputs = screen.getAllByRole('textbox');
  fireEvent.change(inputs[0], { target: { value: 'Yoga' } });
  fireEvent.change(inputs[1], { target: { value: 'Office workers' } });
  fireEvent.change(inputs[2], { target: { value: 'Classes' } });
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  await waitFor(() => expect(api.saveProfile).toHaveBeenCalledWith('test-token', expect.objectContaining({ niche: 'Yoga', audience: 'Office workers', product: 'Classes', platforms: ['Instagram'], frequency: '3' })));
});

test('a failed profile load or save never blocks the user', async () => {
  api.profile.mockRejectedValue(new Error('Network down'));
  api.saveProfile.mockRejectedValue(new Error('Server error'));
  render(<Planner />);
  expect(await screen.findByText(/couldn't load your saved details/i)).toBeInTheDocument();
  const inputs = screen.getAllByRole('textbox');
  fireEvent.change(inputs[0], { target: { value: 'Yoga' } });
  fireEvent.change(inputs[1], { target: { value: 'Office workers' } });
  fireEvent.change(inputs[2], { target: { value: 'Classes' } });
  fireEvent.click(screen.getByText('Next: choose your platforms'));
  expect(await screen.findByText(/couldn't be saved \(Server error\)/i)).toBeInTheDocument();
  expect(await screen.findByText('Find audience questions')).toBeEnabled();
});

describe('calendar scroll hint', () => {
  const setWidths = (scrollWidth, clientWidth) => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return this.classList.contains('calendar-grid') ? scrollWidth : 0; } });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.classList.contains('calendar-grid') ? clientWidth : 0; } });
  };
  // jsdom defines these on Element.prototype; removing the HTMLElement overrides restores the defaults.
  afterEach(() => { delete HTMLElement.prototype.scrollWidth; delete HTMLElement.prototype.clientWidth; });
  const openSavedCalendar = async () => {
    api.profile.mockResolvedValue({ success: true, profile: null });
    render(<Planner />);
    fireEvent.click(await screen.findByText('My saved calendars', { selector: 'button' }));
    fireEvent.click(await screen.findByText('November 2026 content calendar'));
    expect(await screen.findByText('Full post')).toBeInTheDocument();
  };

  test('shows the hint above the grid when the calendar is wider than the screen', async () => {
    setWidths(680, 360);
    await openSavedCalendar();
    expect(screen.getByText('Scroll left or right to view your full calendar.')).toBeInTheDocument();
    expect(document.querySelector('.calendar-grid')).toBeInTheDocument();
  });

  test('hides the hint when the whole calendar fits, and reacts to resizing', async () => {
    setWidths(884, 884);
    await openSavedCalendar();
    expect(screen.queryByText('Scroll left or right to view your full calendar.')).not.toBeInTheDocument();
    setWidths(680, 360);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(screen.getByText('Scroll left or right to view your full calendar.')).toBeInTheDocument();
  });
});
