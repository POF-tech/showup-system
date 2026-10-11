import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AuthScreen from './AuthScreen';
import ResetPassword from './ResetPassword';
import { api } from '../api';

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ login: jest.fn(), signup: jest.fn() }) }));
jest.mock('../api', () => ({ api: { warmUp: jest.fn(), forgotPassword: jest.fn(), validatePasswordReset: jest.fn(), resetPassword: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

test('the log in screen has a Forgot password link that requests a reset', async () => {
  api.forgotPassword.mockResolvedValue({ success: true, message: 'If an account exists for that email address, we have sent a link to reset the password.' });
  render(<AuthScreen />);
  fireEvent.click(screen.getByText('Forgot password?'));
  expect(screen.getByText('Reset your password')).toBeInTheDocument();
  expect(screen.queryByText('Password')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'user@example.com' } });
  fireEvent.click(screen.getByText('Send reset link'));
  await waitFor(() => expect(api.forgotPassword).toHaveBeenCalledWith('user@example.com'));
  expect(await screen.findByText(/if an account exists/i)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Back to log in'));
  expect(screen.getByText('Welcome back')).toBeInTheDocument();
});

test('a valid reset link lets the user set a new password', async () => {
  api.validatePasswordReset.mockResolvedValue({ valid: true });
  api.resetPassword.mockResolvedValue({ success: true });
  const onDone = jest.fn();
  render(<ResetPassword token="tok123" onDone={onDone} />);
  const password = await screen.findByLabelText('New password');
  fireEvent.change(password, { target: { value: 'new-password-1' } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'different-one' } });
  fireEvent.click(screen.getByText('Update password'));
  expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
  expect(api.resetPassword).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password-1' } });
  fireEvent.click(screen.getByText('Update password'));
  await waitFor(() => expect(api.resetPassword).toHaveBeenCalledWith({ token: 'tok123', password: 'new-password-1' }));
  expect(await screen.findByText('Password updated')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Log in'));
  expect(onDone).toHaveBeenCalledWith(expect.stringMatching(/password has been updated/i));
});

test('an invalid or expired reset link shows a clear message and no password form', async () => {
  api.validatePasswordReset.mockResolvedValue({ valid: false });
  render(<ResetPassword token="bad" onDone={jest.fn()} />);
  expect(await screen.findByText('This link has expired')).toBeInTheDocument();
  expect(screen.queryByText('Update password')).not.toBeInTheDocument();
});

test('a server rejection during reset is shown to the user', async () => {
  api.validatePasswordReset.mockResolvedValue({ valid: true });
  api.resetPassword.mockRejectedValue(new Error('This password reset link is invalid or has expired. Please request a new one.'));
  render(<ResetPassword token="used" onDone={jest.fn()} />);
  fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'new-password-1' } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password-1' } });
  fireEvent.click(screen.getByText('Update password'));
  expect(await screen.findByText(/invalid or has expired/i)).toBeInTheDocument();
});
