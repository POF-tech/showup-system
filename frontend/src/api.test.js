import { api, SESSION_ENDED_EVENT } from './api';

beforeEach(() => { global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ posts: [] }), headers: { get: () => null } })); });

test('sends the form answers, never a prompt, for the server to build from', async () => {
  await expect(api.generate('token', { stage: 'calendar', form: { niche: 'Fitness' }, slots: [{ day: 1 }] })).resolves.toEqual({ posts: [] });
  const body = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(body.form.niche).toBe('Fitness');
  expect(body.prompt).toBeUndefined();
});

test('rejects a request without a step or form answers', () => {
  expect(() => api.generate('token', { stage: 'calendar' })).toThrow(/complete the form/);
  expect(() => api.generate('token', { form: {} })).toThrow(/complete the form/);
});

test('grades a lead magnet through the Gradeometer route', async () => {
  await api.gradeLeadMagnet('token', { leadMagnet: { title: 'x' } });
  expect(global.fetch.mock.calls[0][0]).toMatch(/\/lead-magnets\/grade$/);
  expect(global.fetch.mock.calls[0][1].method).toBe('POST');
});

test('a signed-in request rejected as unauthorised announces that the session ended', async () => {
  const listener = jest.fn();
  window.addEventListener(SESSION_ENDED_EVENT, listener);
  global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: 'Your session has ended. Please log in again.', code: 'SESSION_ENDED' }), headers: { get: () => null } }));
  await expect(api.calendars('old-token')).rejects.toMatchObject({ code: 'SESSION_ENDED', status: 401 });
  expect(listener).toHaveBeenCalledTimes(1);
  // A wrong password at log in is also a 401, but there is no session to end.
  await expect(api.login({ email: 'a@b.co', password: 'wrong' })).rejects.toThrow();
  expect(listener).toHaveBeenCalledTimes(1);
  window.removeEventListener(SESSION_ENDED_EVENT, listener);
});
