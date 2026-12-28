import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { Link, navigate } from '../navigation';
import { chosenLeadMagnet } from '../calendarUtils';

const PROFILE_FIELDS = [
  ['niche', 'Your niche', true],
  ['audience', 'Your ideal client', true],
  ['product', 'What you offer - your product or service', true],
  ['offer', 'What you help them with', false],
  ['pains', 'Their biggest pain points', false]
];

const when = (value) => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// First-time members fill in their business profile here, so both tools start prefilled.
function ProfileStep({ onSaved }) {
  const { token } = useAuth();
  const [values, setValues] = useState({ niche: '', audience: '', product: '', offer: '', pains: '' });
  const [state, setState] = useState('');
  const complete = ['niche', 'audience', 'product'].every((key) => values[key].trim());
  const save = async (event) => {
    event.preventDefault();
    setState('saving');
    try { const result = await api.saveProfile(token, values); onSaved(result.profile); } catch (err) { setState(err.message); }
  };
  return <section className="form-card profile-step">
    <p className="eyebrow">START HERE</p>
    <h2>Tell us about your business</h2>
    <p className="muted">Your answers fill in the content calendar and the Gradeometer for you. You can change them any time.</p>
    <form onSubmit={save}>
      {PROFILE_FIELDS.map(([key, label, required]) => <label key={key}>{label}{key === 'offer' || key === 'pains' ? <textarea value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /> : <input value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} required={required} />}</label>)}
      {state && state !== 'saving' && <div className="error">{state}</div>}
      <button className="primary" type="submit" disabled={!complete || state === 'saving'}>{state === 'saving' ? 'Saving...' : 'Save and continue'}</button>
    </form>
  </section>;
}

function allowanceNote(allowance, noun) {
  if (!allowance) return '';
  if (allowance.unlimited) return `Unlimited ${noun}s on your plan`;
  const left = Math.max(0, allowance.limit - allowance.used);
  return left ? `${left} free ${noun}${left === 1 ? '' : 's'} left` : `Free ${noun}${allowance.limit === 1 ? '' : 's'} used`;
}

export default function Dashboard() {
  const { token, user } = useAuth();
  const [profile, setProfile] = useState(undefined);
  const [calendars, setCalendars] = useState(null);
  const [grades, setGrades] = useState(null);
  const [calendarAllowance, setCalendarAllowance] = useState(null);
  const [gradeAllowance, setGradeAllowance] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const keep = (setter) => (value) => active && setter(value);
    api.profile(token).then((result) => keep(setProfile)(result.profile || null)).catch(() => keep(setProfile)('error'));
    api.calendars(token).then((result) => keep(setCalendars)(result.calendars || [])).catch((err) => { keep(setCalendars)([]); keep(setError)(err.message); });
    api.grades(token).then((result) => keep(setGrades)(result.grades || [])).catch((err) => { keep(setGrades)([]); keep(setError)(err.message); });
    api.calendarAllowance(token).then((result) => keep(setCalendarAllowance)(result.allowance)).catch(() => {});
    api.gradeAllowance(token).then((result) => keep(setGradeAllowance)(result.allowance)).catch(() => {});
    return () => { active = false; };
  }, [token]);

  const items = [
    ...(calendars || []).map((calendar) => ({ key: `c-${calendar.id}`, type: 'Content calendar', title: calendar.name, detail: `${calendar.data?.length || 0} posts`, date: calendar.created_at, to: `/calendar?id=${encodeURIComponent(calendar.id)}` })),
    ...(grades || []).map((grade) => ({ key: `g-${grade.id}`, type: 'Lead magnet grade', title: grade.title, detail: `${grade.score}/100${grade.previousScore !== null && grade.previousScore !== undefined ? ` · re-grade, was ${grade.previousScore}` : ''}`, date: grade.created_at, to: `/gradeometer?id=${encodeURIComponent(grade.id)}` }))
  ].sort((a, b) => new Date(b.date) - new Date(a.date));
  const loadingList = calendars === null || grades === null;
  const chosen = profile && profile !== 'error' ? chosenLeadMagnet(grades, profile.leadMagnetId) : null;
  const firstName = String(user?.name || '').trim().split(/\s+/)[0];

  return <main className="planner dashboard">
    <div className="planner-head"><div><p className="eyebrow">YOUR DASHBOARD</p><h1>{firstName ? <>Welcome, {firstName}. </> : null}<em>What will you work on today?</em></h1><p className="muted">Plan a month of content around what your audience is searching for, or check a lead magnet idea before you spend time creating it.</p></div></div>
    {error && <div className="error global-error">{error}</div>}
    {profile === null && <ProfileStep onSaved={setProfile} />}
    <div className="tool-grid">
      <article className="tool-card">
        <p className="eyebrow">TOOL 1</p>
        <h2>Content calendar</h2>
        <p className="muted">A month of search-led posts built from real audience questions, ready to copy, save or download.</p>
        <p className="tool-note">{allowanceNote(calendarAllowance, 'calendar')}</p>
        <button className="primary" onClick={() => navigate('/calendar')}>Build a content calendar</button>
      </article>
      <article className="tool-card">
        <p className="eyebrow">TOOL 2</p>
        <h2>Lead Magnet Gradeometer</h2>
        <p className="muted">Score a lead magnet idea out of 100 against audience and market research, with the breakdown and how to improve it.</p>
        <p className="tool-note">{allowanceNote(gradeAllowance, 'grade')}</p>
        {chosen && <p className="chosen-note">Your lead magnet: <Link to={`/gradeometer?id=${encodeURIComponent(chosen.id)}`}>{chosen.title}</Link> ({chosen.score}/100). Your calendars promote it by default.</p>}
        <button className="primary" onClick={() => navigate('/gradeometer')}>Grade a lead magnet</button>
      </article>
    </div>
    <section className="saved-work">
      <h2>Your saved work</h2>
      {loadingList ? <p className="muted">Loading your saved work...</p> : items.length ? <ul className="work-list">{items.map((item) => <li key={item.key}><Link to={item.to}><span className={`work-type ${item.type === 'Content calendar' ? 'calendar' : 'grade'}`}>{item.type}</span><strong>{item.title}</strong><small>{item.detail} · {when(item.date)}</small></Link></li>)}</ul> : <p className="empty-state">Nothing saved yet. Calendars you save and lead magnets you grade will appear here.</p>}
    </section>
  </main>;
}
