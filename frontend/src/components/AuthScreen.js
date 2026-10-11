import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import logo from '../Assets/Images/showupp-logo.png';

const signupStages = ['Creating your account...', 'Securing your details...', 'Setting up your workspace...'];
const headings = { login: ['Welcome back', 'Log in to manage your content calendars.'], signup: ['Create your account', 'Start generating your search-led content.'], forgot: ['Reset your password', 'Enter the email address for your account and we will send you a link to choose a new password.'] };

export default function AuthScreen({ notice = '' }) {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(0);
  useEffect(() => { api.warmUp(); }, []);
  useEffect(() => { if (!busy) return undefined; setStage(0); const timer = setInterval(() => setStage((current) => Math.min(current + 1, signupStages.length - 1)), 1500); return () => clearInterval(timer); }, [busy]);
  const switchMode = (next) => { setMode(next); setError(''); setMessage(''); };
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      if (mode === 'forgot') { const result = await api.forgotPassword(form.email); setMessage(result.message); } else await (mode === 'login' ? login(form) : signup(form));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const busyLabel = mode === 'login' ? 'Logging you in...' : mode === 'forgot' ? 'Sending reset link...' : signupStages[stage];
  const submitLabel = mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset link' : 'Create account';
  return <div className="auth-page"><div className="auth-intro"><img className="auth-logo" src={logo} alt="ShowUpp" /><p>Search-led content that helps your business show up every single day.</p></div><form className="auth-card" onSubmit={submit}><p className="eyebrow">SHOW UP SYSTEM</p><h1>{headings[mode][0]}</h1><p className="muted">{headings[mode][1]}</p>{mode === 'signup' && <label>Your name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>}<label>Email address<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>{mode !== 'forgot' && <label>Password<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength="8" /></label>}{error && <div className="error">{error}</div>}{message && <div className="auth-note" role="status">{message}</div>}<button className="primary wide" disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true" />{busyLabel}</> : submitLabel}</button>{busy && mode === 'signup' && <p className="progress-note">This only takes a few seconds - please keep this page open.</p>}<div className="auth-links">{mode === 'forgot' ? <button type="button" className="text-button" onClick={() => switchMode('login')}>Back to log in</button> : <button type="button" className="text-button" onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Log in'}</button>}{mode === 'login' && <button type="button" className="text-button" onClick={() => switchMode('forgot')}>Forgot password?</button>}</div></form></div>;
}
