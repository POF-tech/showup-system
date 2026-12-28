import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminDashboard from './AdminDashboard';
import { api } from '../api';

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ token: 'admin-token', logout: jest.fn() }) }));
jest.mock('../api', () => ({ api: { adminMembers: jest.fn(), adminSettings: jest.fn(), adminSaveSettings: jest.fn(), adminResearch: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  api.adminMembers.mockResolvedValue({ members: [], summary: { total: 0, active: 0, pending: 0, expired: 0, revoked: 0 }, pagination: { pages: 1 } });
  api.adminSettings.mockResolvedValue({ success: true, settings: { growthAcademyUrl: 'https://example.com/old' } });
  api.adminSaveSettings.mockImplementation(async (token, payload) => ({ success: true, settings: payload }));
  api.adminResearch.mockResolvedValue({ success: true, sources: [] });
});

test('shows the saved Growth Academy URL and saves a new one', async () => {
  render(<AdminDashboard />);
  const input = await screen.findByDisplayValue('https://example.com/old');
  expect(screen.getByLabelText('Growth Academy URL')).toBe(input);
  expect(input).toHaveAttribute('placeholder', 'Enter the Growth Academy website URL');
  expect(screen.getByText(/free users who have used their one free calendar/i)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: '  https://example.com/new  ' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.adminSaveSettings).toHaveBeenCalledWith('admin-token', { growthAcademyUrl: 'https://example.com/new' }));
  expect(await screen.findByText('Growth Academy URL saved.')).toBeInTheDocument();
  expect(screen.getByDisplayValue('https://example.com/new')).toBeInTheDocument();
});

test('rejects an invalid URL in the browser without calling the server', async () => {
  render(<AdminDashboard />);
  const input = await screen.findByDisplayValue('https://example.com/old');
  for (const bad of ['javascript:alert(1)', 'example.com', 'ftp://example.com']) {
    fireEvent.change(input, { target: { value: bad } });
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText(/enter a valid website address starting with http/i)).toBeInTheDocument();
  }
  expect(api.adminSaveSettings).not.toHaveBeenCalled();
});

test('shows the server error when saving is refused, and allows clearing the URL', async () => {
  render(<AdminDashboard />);
  const input = await screen.findByDisplayValue('https://example.com/old');
  api.adminSaveSettings.mockRejectedValueOnce(new Error('Admin access required'));
  fireEvent.click(screen.getByText('Save'));
  expect(await screen.findByText('Admin access required')).toBeInTheDocument();
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.adminSaveSettings).toHaveBeenLastCalledWith('admin-token', { growthAcademyUrl: '' }));
  expect(await screen.findByText(/growth academy url cleared/i)).toBeInTheDocument();
});

test('admins see each research source, whether its key is set, and how it last went', async () => {
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60000).toISOString();
  api.adminResearch.mockResolvedValue({ success: true, sources: [
    { name: 'Google Autocomplete', configured: true, last: { status: 'ok', count: 10, at: fiveMinutesAgo } },
    { name: 'YouTube', configured: false, last: null },
    { name: 'Existing lead magnets', configured: true, last: { status: 'unavailable', count: 0, at: fiveMinutesAgo, error: 'AI provider timed out after 120000ms.' } },
    { name: 'Google Trends', configured: true, last: null }
  ] });
  render(<AdminDashboard />);
  expect(await screen.findByText('Research sources')).toBeInTheDocument();
  expect(await screen.findByText('Worked 5 min ago · 10 found')).toBeInTheDocument();
  expect(screen.getByText('Key missing: add YOUTUBE_API_KEY on the server')).toBeInTheDocument();
  expect(screen.getByText('Failed 5 min ago: AI provider timed out after 120000ms.')).toBeInTheDocument();
  expect(screen.getByText('Not used since the server last restarted')).toBeInTheDocument();
});
