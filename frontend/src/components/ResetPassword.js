import { useEffect, useState } from 'react';
import { api } from '../api';
import logo from '../Assets/Images/showupp-logo.png';

export default function ResetPassword({ token, onDone }) {
  const [status, setStatus] = useState('checking');
  const [form, setForm] = useState({ password: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let active = true; api.validatePasswordReset(token).then((result) => active && setStatus(result.valid ? 'ready' : 'invalid')).catch(() => active && setStatus('invalid')); return () => { active = false; }; }, [token]);
  const submit = async (event) => {
    event.preventDefault();
    if (form.password !== form.confirmPassword) return setError('Passwords do not match');
    setBusy(true); setError('');
    try { await api.resetPassword({ token, password: form.password }); setStatus('done'); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const shell = (content) => <div className="auth-page"><div className="auth-intro"><img className="auth-logo" src={logo} alt="ShowUpp" /><p>Search-led content that helps your business show up every single day.</p></div>{content}</div>;
  if (status === 'checking') return <div className="loading">Checking your reset link...</div>;
  if (status === 'invalid') return shell(<section className="auth-card"><p className="eyebrow">SHOW UP SYSTEM</p><h1>This link has expired</h1><p className="muted">This password reset link is invalid, has already been used, or has expired. Request a new one from the log in page.</p><button className="primary wide" onClick={() => onDone('')}>Back to log in</button></section>);
  if (status === 'done') return shell(<section className="auth-card"><p className="eyebrow">SHOW UP SYSTEM</p><h1>Password updated</h1><p className="muted">Your password has been changed. You can now log in with your new password.</p><button className="primary wide" onClick={() => onDone('Your password has been updated. Log in with your new password.')}>Log in</button></section>);
  return shell(<form className="auth-card" onSubmit={submit}><p className="eyebrow">SHOW UP SYSTEM</p><h1>Choose a new password</h1><p className="muted">Enter a new password for your account. It must be at least 8 characters.</p><label>New password<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength="8" autoComplete="new-password" /></label><label>Confirm new password<input type="password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} required minLength="8" autoComplete="new-password" /></label>{error && <div className="error">{error}</div>}<button className="primary wide" disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true" />Updating password...</> : 'Update password'}</button></form>);
}
