import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { Link, navigate, queryParam } from '../navigation';

const FALLBACK_FORMATS = ['Checklist', 'Guide or ebook', 'Cheat sheet', 'Template', 'Workbook', 'Swipe file', 'Quiz or assessment', 'Calculator or tool', 'Mini course', 'Email course', 'Challenge', 'Webinar or masterclass', 'Video training', 'Other'];
const BUSINESS_FIELDS = [['niche', 'Your niche', 'input'], ['audience', 'Your ideal client', 'input'], ['product', 'What you offer - your product or service', 'input'], ['offer', 'What you help them with', 'textarea'], ['pains', 'Their biggest pain points', 'textarea']];
const emptyBusiness = () => ({ niche: '', audience: '', product: '', offer: '', pains: '' });
const emptyLeadMagnet = () => ({ title: '', format: '', problem: '', promise: '', leadsTo: '' });
const CONFIDENCE = {
  high: 'High confidence: plenty of research behind this score.',
  medium: 'Medium confidence: a fair amount of research behind this score.',
  low: 'Low confidence: little research was found, so treat this score as a rough guide.'
};
const STEPS = ['Choosing search phrases for this topic...', 'Checking Google searches and People also ask...', 'Reading Reddit threads and YouTube comments...', 'Searching forums and social media...', 'Finding similar lead magnets already offered...', 'Scoring the idea against the 8 criteria...', 'Writing your recommendations...'];

function Progress() {
  const [tick, setTick] = useState(0);
  useEffect(() => { const timer = setInterval(() => setTick((value) => value + 1), 1000); return () => clearInterval(timer); }, []);
  const minutes = Math.floor(tick / 60); const seconds = String(tick % 60).padStart(2, '0');
  return <div className="progress-panel" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" /><div><strong>{STEPS[Math.min(Math.floor(tick / 12), STEPS.length - 1)]}</strong><small>This usually takes one to three minutes - {minutes}:{seconds} elapsed. Please keep this page open.</small></div></div>;
}

function GradeLimit({ url, limit, onClose }) {
  useEffect(() => { const onKey = (event) => event.key === 'Escape' && onClose(); document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey); }, [onClose]);
  return <div className="modal-backdrop" onClick={onClose}><div className="detail-panel dialog" role="dialog" aria-modal="true" aria-label="Free grades used" onClick={(event) => event.stopPropagation()}>
    <p className="eyebrow">GROWTH ACADEMY</p>
    <strong>You've used your free lead magnet grades.</strong>
    <p className="dialog-text">Your free plan includes {limit || 'a few'} grades. Join Growth Academy to keep grading and improving your lead magnets.</p>
    <p className="dialog-text">Nothing has been removed - every grade you have run is still on your dashboard.</p>
    {url ? <a className="primary dialog-link" href={url} target="_blank" rel="noopener noreferrer">Join Growth Academy</a> : <p className="profile-note">The Growth Academy link will be available here soon.</p>}
    <div className="actions"><button className="outline" onClick={onClose}>Close</button></div>
  </div></div>;
}

const SourceLink = ({ url, children }) => (url ? <a href={url} target="_blank" rel="noopener noreferrer">{children}</a> : children);

// Members only see the sources that found something. Setup status (keys, outages) is for admins, on the admin page.
function ResearchSources({ sources }) {
  const found = sources.filter((source) => source.status === 'ok' && source.count > 0);
  const failed = sources.some((source) => source.status === 'unavailable');
  return <>
    {found.length > 0 && <div className="source-table">{found.map((source) => <div key={source.name} className="ok"><span>{source.name}</span><span>{source.count} found</span></div>)}</div>}
    {failed && <p className="muted small">Some research sources did not respond this time, so this grade is based on less research than usual. Re-grading later may give a fuller picture.</p>}
  </>;
}

function Results({ saved, framework, onRegrade, onNew }) {
  const { grade, research, leadMagnet } = saved;
  const findings = new Map((research?.findings || []).map((item) => [item.id, item]));
  const competitors = new Map((research?.competitors || []).map((item) => [item.id, item]));
  const levelText = (key, level) => framework?.criteria?.find((criterion) => criterion.key === key)?.levels?.[level];
  const criterionName = (key) => grade.criteria.find((item) => item.key === key)?.name || key;
  const change = saved.previousScore !== null && saved.previousScore !== undefined ? grade.score - saved.previousScore : null;
  return <section className="calendar-card grade-results">
    <div className="grade-head">
      <div>
        <p className="eyebrow">{String(leadMagnet.format || "").toUpperCase()} · GRADED {new Date(saved.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}</p>
        <h2>{leadMagnet.title}</h2>
        {grade.summary && <p className="muted">{grade.summary}</p>}
        <p className={`confidence ${grade.confidence}`}>{CONFIDENCE[grade.confidence]}</p>
      </div>
      <div className="score-ring" style={{ '--score': grade.score }} aria-label={`Score ${grade.score} out of 100`}><strong>{grade.score}</strong><span>out of 100</span></div>
    </div>
    {change !== null && <p className="score-change">Previous score {saved.previousScore} · this score {grade.score} ({change > 0 ? `+${change}` : change})</p>}

    <h3 className="section-title">How the score was calculated</h3>
    <p className="muted small">Each criterion is placed on a level from 0 to 4 using the research. Its points are its weight multiplied by the level out of 4, and ShowUpp adds them up.</p>
    <div className="criteria-list">{grade.criteria.map((item) => <article key={item.key} className="criterion">
      <div className="criterion-head"><strong>{item.name}</strong><span>{Number(item.points.toFixed(2))} / {item.weight} points</span></div>
      <div className="bar" aria-hidden="true"><i style={{ width: `${item.level * 25}%` }} /></div>
      <p className="level">Level {item.level} of 4{levelText(item.key, item.level) ? `: ${levelText(item.key, item.level)}` : ''}</p>
      <p>{item.reason}</p>
      {item.evidence.length > 0 && <ul className="evidence">{item.evidence.map((id) => { const finding = findings.get(id); const offer = competitors.get(id); if (finding) return <li key={id}><SourceLink url={finding.url}>{finding.text}</SourceLink><small>{finding.source}</small></li>; if (offer) return <li key={id}><SourceLink url={offer.url}>{offer.title}</SourceLink><small>Existing lead magnet{offer.offeredBy ? ` by ${offer.offeredBy}` : ''}</small></li>; return null; })}</ul>}
    </article>)}</div>

    <div className="two-col">
      <div>
        <h3 className="section-title">Audience research</h3>
        {research?.trend && <p className="muted small">Search interest in "{research.trend.phrase}" is <b>{research.trend.direction}</b> over the last 12 months.</p>}
        <h4>Questions this idea answers</h4>
        {grade.answered.length ? <ul className="finding-list">{grade.answered.map((item) => <li key={item.id}><SourceLink url={item.url}>{item.text}</SourceLink><small>{item.source}</small></li>)}</ul> : <p className="muted small">None of the questions found are clearly answered.</p>}
        <h4>Questions it misses</h4>
        {grade.missed.length ? <ul className="finding-list">{grade.missed.map((item) => <li key={item.id}><SourceLink url={item.url}>{item.text}</SourceLink><small>{item.source}</small></li>)}</ul> : <p className="muted small">No closely related questions are left out.</p>}
      </div>
      <div>
        <h3 className="section-title">Market research</h3>
        {research?.competitors?.length ? <ul className="finding-list">{research.competitors.map((item) => <li key={item.id}><SourceLink url={item.url}>{item.title}</SourceLink><small>{[item.format, item.offeredBy].filter(Boolean).join(' · ')}</small></li>)}</ul> : <p className="muted small">No similar lead magnets were found.</p>}
        {grade.gaps.length > 0 && <><h4>Gaps none of them fill</h4><ul className="plain-list">{grade.gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul></>}
      </div>
    </div>

    <h3 className="section-title">Recommendations</h3>
    <ol className="recommendations">{grade.recommendations.map((item) => <li key={item.text}><b>{criterionName(item.criterion)}</b>{item.text}</li>)}</ol>

    <div className="two-col">
      <div>
        <h3 className="section-title">Alternative titles</h3>
        <ul className="plain-list">{grade.alternativeTitles.map((title) => <li key={title}>{title}</li>)}</ul>
        {grade.alternativeFormats.length > 0 && <><h3 className="section-title">Alternative formats</h3><ul className="plain-list">{grade.alternativeFormats.map((item) => <li key={item.format}><b>{item.format}</b>: {item.why}</li>)}</ul></>}
      </div>
      <div>
        <h3 className="section-title">Recommended contents</h3>
        <ol className="plain-list">{grade.recommendedContents.map((item) => <li key={item}>{item}</li>)}</ol>
      </div>
    </div>

    <h3 className="section-title">Research behind this grade</h3>
    <ResearchSources sources={research?.sources || []} />
    {research?.phrases?.length > 0 && <p className="muted small">Searched for: {research.phrases.map((phrase) => `"${phrase}"`).join(', ')}.</p>}
    <p className="profile-note">The score measures demand, fit and positioning before the lead magnet is made. It does not predict exact sign-up numbers, which also depend on your landing page, traffic and promotion.</p>

    <div className="actions grade-actions">
      <button className="outline" onClick={onNew}>Grade another idea</button>
      <button className="outline" onClick={() => navigate(`/calendar?promote=${encodeURIComponent(saved.id)}`)}>Create a calendar that promotes this</button>
      <button className="primary" onClick={onRegrade}>Edit and re-grade</button>
    </div>
  </section>;
}

export default function Gradeometer() {
  const { token } = useAuth();
  const [business, setBusiness] = useState(emptyBusiness);
  const [leadMagnet, setLeadMagnet] = useState(emptyLeadMagnet);
  const [editingBusiness, setEditingBusiness] = useState(false);
  const [framework, setFramework] = useState(null);
  const [saved, setSaved] = useState(null);
  const [previousId, setPreviousId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(() => Boolean(queryParam(window.location.search, 'id')));
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(null);
  const touched = useRef(false);

  useEffect(() => {
    let active = true;
    api.gradeFramework(token).then((result) => active && setFramework(result)).catch(() => {});
    api.profile(token).then((result) => {
      if (!active || touched.current || !result.profile) return;
      const fromProfile = { ...emptyBusiness(), ...Object.fromEntries(Object.keys(emptyBusiness()).map((key) => [key, result.profile[key] || ''])) };
      setBusiness(fromProfile);
      setLeadMagnet((current) => ({ ...current, leadsTo: current.leadsTo || fromProfile.product }));
    }).catch(() => {});
    const id = queryParam(window.location.search, 'id');
    if (id) api.grade(token, id).then((result) => active && setSaved(result.grade)).catch((err) => active && setError(err.message)).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [token]);

  const formats = framework?.formats || FALLBACK_FORMATS;
  const businessReady = ['niche', 'audience', 'product'].every((key) => business[key].trim());
  const ready = businessReady && leadMagnet.title.trim() && leadMagnet.format && leadMagnet.problem.trim() && leadMagnet.promise.trim();
  const setField = (setter, values) => (key) => (event) => { touched.current = true; setter({ ...values, [key]: event.target.value }); };
  const businessField = setField(setBusiness, business);
  const leadField = setField(setLeadMagnet, leadMagnet);

  const submit = async (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    setError('');
    try {
      const { allowance, growthAcademyUrl } = await api.gradeAllowance(token);
      if (!allowance.canGrade) { setLimit({ url: growthAcademyUrl, limit: allowance.limit }); return; }
    } catch { /* the server checks the allowance again when grading */ }
    setBusy(true);
    try {
      const result = await api.gradeLeadMagnet(token, { business, leadMagnet, ...(previousId ? { previousId } : {}) });
      setSaved(result.grade);
      window.history.replaceState({}, '', `/gradeometer?id=${encodeURIComponent(result.grade.id)}`);
      if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.code === 'GRADE_LIMIT_REACHED') setLimit({ url: err.data?.growthAcademyUrl, limit: null });
      else setError(err.message);
    } finally { setBusy(false); }
  };

  const regrade = () => { setBusiness({ ...emptyBusiness(), ...saved.business }); setLeadMagnet({ ...emptyLeadMagnet(), ...saved.leadMagnet }); setPreviousId(saved.id); touched.current = true; setSaved(null); window.history.replaceState({}, '', '/gradeometer'); };
  const startNew = () => { setLeadMagnet({ ...emptyLeadMagnet(), leadsTo: business.product || saved?.business?.product || '' }); if (saved?.business) setBusiness({ ...emptyBusiness(), ...saved.business }); setPreviousId(null); setSaved(null); window.history.replaceState({}, '', '/gradeometer'); };

  return <main className="planner gradeometer">
    <Link to="/" className="back-link">Back to dashboard</Link>
    <div className="planner-head"><div><p className="eyebrow">LEAD MAGNET GRADEOMETER</p><h1>Is this lead magnet <em>worth making?</em></h1><p className="muted">Get a research-led score out of 100 before you spend time creating it. ShowUpp researches what your audience searches for and the lead magnets already out there, then scores your idea against 8 criteria.</p></div></div>
    {error && <div className="error global-error">{error}</div>}
    {loading ? <p className="muted">Loading your grade...</p> : saved ? <Results saved={saved} framework={framework} onRegrade={regrade} onNew={startNew} /> : <form className="form-card" onSubmit={submit}>
      {previousId && <p className="profile-note">You're re-grading an earlier idea. Change anything below, then grade it again to compare the scores.</p>}
      <h2>About your business</h2>
      {businessReady && !editingBusiness ? <div className="business-summary"><p><b>{business.niche}</b> for {business.audience}. You offer {business.product}.</p><button type="button" className="text-button" onClick={() => setEditingBusiness(true)}>Edit business details</button></div>
        : BUSINESS_FIELDS.map(([key, label, kind]) => <label key={key}>{label}{kind === 'textarea' ? <textarea value={business[key]} onChange={businessField(key)} maxLength={2000} /> : <input value={business[key]} onChange={businessField(key)} maxLength={2000} required={['niche', 'audience', 'product'].includes(key)} />}</label>)}
      <h2 className="form-section">Your lead magnet idea</h2>
      <label>Title<input value={leadMagnet.title} onChange={leadField('title')} maxLength={200} placeholder="e.g. The 7-Day Client Onboarding Checklist" required /></label>
      <label>Format<select value={leadMagnet.format} onChange={leadField('format')} required><option value="">Choose a format</option>{formats.map((format) => <option key={format} value={format}>{format}</option>)}</select></label>
      <label>The problem it solves<textarea value={leadMagnet.problem} onChange={leadField('problem')} maxLength={1000} placeholder="What is your audience struggling with?" required /></label>
      <label>The result it promises<textarea value={leadMagnet.promise} onChange={leadField('promise')} maxLength={1000} placeholder="What will they have or be able to do after using it?" required /></label>
      <label>The product or service it leads to<input value={leadMagnet.leadsTo} onChange={leadField('leadsTo')} maxLength={1000} /></label>
      {busy && <Progress />}
      {!ready && <p className="button-note left">Fill in your business details, the title, format, problem and promised result to continue.</p>}
      <div className="actions"><Link to="/" className="outline">Cancel</Link><button className="primary" type="submit" disabled={!ready || busy}>{busy ? 'Researching and scoring...' : previousId ? 'Re-grade my lead magnet' : 'Grade my lead magnet'}</button></div>
    </form>}
    {limit && <GradeLimit url={limit.url} limit={limit.limit} onClose={() => setLimit(null)} />}
  </main>;
}
