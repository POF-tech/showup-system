const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:4000/api';

export const SESSION_ENDED_EVENT = 'showup:session-ended';

async function request(path, options = {}) {
  const url = `${API_URL}${path}`;
  const requestHeaders = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (process.env.NODE_ENV !== 'production') console.debug('[Show Up API] request', { url, method: options.method || 'GET', hasBody: Boolean(options.body), bodyLength: options.body?.length || 0 });
  const response = await fetch(url, {
    ...options,
    headers: requestHeaders,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const requestId = response.headers.get('x-request-id');
    const suffix = requestId ? ` (Request ID: ${requestId})` : '';
    const error = new Error(`${body.error || 'Something went wrong'}${suffix}`);
    // Machine-readable details (e.g. code: 'CALENDAR_LIMIT_REACHED') so callers can react without parsing the message.
    error.code = body.code;
    error.status = response.status;
    error.data = body;
    // A signed-in request rejected as unauthorised means the session is over (expired, or ended by a password reset).
    if (response.status === 401 && requestHeaders.Authorization) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    throw error;
  }
  return body;
}

export const api = {
  // Wakes the server and opens its database connection while the user is still typing, so signup/login respond quickly.
  warmUp: () => fetch(`${API_URL.replace(/\/api\/?$/, '')}/health`).catch(() => {}),
  signup: (payload) => request('/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload) => request('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  forgotPassword: (email) => request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  validatePasswordReset: (token) => request(`/auth/reset-password/validate?token=${encodeURIComponent(token)}`),
  resetPassword: (payload) => request('/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),
  validateInvitation: (token) => request(`/invitations/validate?token=${encodeURIComponent(token)}`),
  registerInvitation: (payload) => request('/auth/invitation-register', { method: 'POST', body: JSON.stringify(payload) }),
  me: (token) => request('/auth/me', { headers: { Authorization: `Bearer ${token}` } }),
  // The server builds every AI prompt from these answers; the app only sends the form, the chosen questions and the schedule.
  generate: (token, payload) => {
    if (!payload?.stage || !payload?.form) throw new Error('Please complete the form and try again.');
    return request('/generate', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) });
  },
  gradeAllowance: (token) => request('/lead-magnets/allowance', { headers: { Authorization: `Bearer ${token}` } }),
  gradeFramework: (token) => request('/lead-magnets/framework', { headers: { Authorization: `Bearer ${token}` } }),
  grades: (token) => request('/lead-magnets', { headers: { Authorization: `Bearer ${token}` } }),
  grade: (token, id) => request(`/lead-magnets/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } }),
  gradeLeadMagnet: (token, payload) => request('/lead-magnets/grade', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) }),
  profile: (token) => request('/profile', { headers: { Authorization: `Bearer ${token}` } }),
  saveProfile: (token, payload) => request('/profile', { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) }),
  saveCalendar: (token, payload) => request('/calendar/save', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) }),
  calendarAllowance: (token) => request('/calendars/allowance', { headers: { Authorization: `Bearer ${token}` } }),
  calendars: (token) => request('/calendars', { headers: { Authorization: `Bearer ${token}` } }),
  calendar: (token, id) => request(`/calendar/${id}`, { headers: { Authorization: `Bearer ${token}` } }),
  adminSettings: (token) => request('/admin/settings', { headers: { Authorization: `Bearer ${token}` } }),
  adminResearch: (token) => request('/admin/settings/research', { headers: { Authorization: `Bearer ${token}` } }),
  adminSaveSettings: (token, payload) => request('/admin/settings', { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) }),
  adminMembers: (token, params = {}) => request(`/admin/invitations/members?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } }),
  adminMember: (token, id) => request(`/admin/invitations/members/${id}`, { headers: { Authorization: `Bearer ${token}` } }),
  adminUpdateMember: (token, id, payload) => request(`/admin/invitations/members/${id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) }),
  adminInvite: (token, payload) => request('/admin/invitations', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) }),
  adminResend: (token, id) => request(`/admin/invitations/${id}/resend`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }),
  adminRevoke: (token, id) => request(`/admin/invitations/members/${id}/revoke`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }),
  adminRestore: (token, id) => request(`/admin/invitations/members/${id}/restore`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }),
  adminUpdateInvitationEmail: (token, id, email) => request(`/admin/invitations/${id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ email }) }),
  adminInvitationStatus: (token, id, status) => request(`/admin/invitations/${id}/status`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ status }) }),
};
