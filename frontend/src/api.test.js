import { api, SESSION_ENDED_EVENT } from './api';

beforeEach(() => { global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ posts: [] }), headers: { get: () => null } })); });

test('accepts a calendar request made of chunked prompts', async () => {
  await expect(api.generate('token', { stage: 'calendar', prompts: ['part one', 'part two'] })).resolves.toEqual({ posts: [] });
  expect(JSON.parse(global.fetch.mock.calls[0][1].body).prompts).toHaveLength(2);
});

test('rejects a request with no prompt at all', () => {
  expect(() => api.generate('token', { stage: 'calendar', prompts: ['  '] })).toThrow(/prompt is empty/);
  expect(() => api.generate('token', { stage: 'questions', prompt: '' })).toThrow(/prompt is empty/);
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
