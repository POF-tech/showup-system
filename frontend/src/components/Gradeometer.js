import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { Link, navigate, queryParam } from '../navigation';

const FALLBACK_FORMATS = ['Checklist', 'Guide or ebook', 'Cheat sheet', 'Template', 'Workbook', 'Swipe file', 'Quiz or assessment', 'Calculator or tool', 'Mini course', 'Email course', 'Challenge', 'Webinar or masterclass', 'Video training', 'Other'];
const BUSINESS_FIELDS = [['niche', 'Your niche', 'input'], ['audience', 'Your ideal client', 'input'], ['product', 'What you offer - your product or service', 'input'], ['offer', 'What you help them with', 'textarea'], ['pains', 'Their biggest pain points', 'textarea']];
const emptyBusiness = () => ({ niche: '', audience: '', product: '', offer: '', pains: '' });
const emptyLeadMagnet = () => ({ title: '', format: '', problem: '', promise: '', contents: '', leadsTo: '' });
const CONFIDENCE = {
  high: 'High confidence: we found lots of research for this, so you can rely on this score.',
  medium: 'Medium confidence: we found a fair amount of research, so this score is a good guide.',
  low: 'Low confidence: we found only a little research, so treat this score as a rough guide.'
};
// Zoe's plain questions for each grading area. The framework sends them too; these cover grades opened before it loads.
const QUESTIONS = {
  demand: 'Are people looking for this information?', problem: 'Does it help your audience solve a problem?', urgency: 'Is this something your audience needs help with now?',
  relevance: 'Is it right for the people you want to attract?', value: 'Does it offer enough value for someone to give you their email address?',
  differentiation: "Is it different from what's already out there?", title: 'Would the title make someone want to download it?', alignment: 'Could it help you attract people who might buy from you?'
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

const points = (value) => Number(Number(value || 0).toFixed(2));
const TREND = { rising: 'going up', falling: 'going down', steady: 'steady' };
const signed = (value) => (value > 0 ? `+${points(value)}` : `${points(value)}`);

// One recommended lead magnet. Older grades have no concept, so one is put together from their alternatives.
export function conceptFor(grade, leadMagnet) {
  if (grade.concept?.title) return grade.concept;
  if (!grade.alternativeTitles?.length) return null;
  return { title: grade.alternativeTitles[0], format: grade.alternativeFormats?.[0]?.format || leadMagnet.format, benefit: leadMagnet.promise, contents: grade.recommendedContents || [], why: '' };
}

function Box({ id, title, intro, className = '', children }) {
  return <section id={id} className={`result-box ${className}`}>
    {title && <h3 className="box-title">{title}</h3>}
    {intro && <p className="muted small box-intro">{intro}</p>}
    {children}
  </section>;
}

function Evidence({ ids, findings, competitors }) {
  const items = ids.map((id) => {
    const finding = findings.get(id); const offer = competitors.get(id);
    if (finding) return <li key={id}><SourceLink url={finding.url}>{finding.text}</SourceLink><small>{finding.source}</small></li>;
    if (offer) return <li key={id}><SourceLink url={offer.url}>{offer.title}</SourceLink><small>Existing lead magnet{offer.offeredBy ? ` by ${offer.offeredBy}` : ''}</small></li>;
    return null;
  }).filter(Boolean);
  return items.length ? <><h4>Research behind this level</h4><ul className="evidence">{items}</ul></> : <p className="muted small">No specific research was cited for this criterion.</p>;
}

// Criterion by criterion: what the earlier version scored and what this one scores.
function Comparison({ previous, grade }) {
  const before = new Map((previous.criteria || []).map((item) => [item.key, item]));
  const rows = grade.criteria.map((item) => ({ ...item, before: before.get(item.key) })).filter((item) => item.before);
  const improved = rows.filter((item) => item.points > item.before.points);
  const change = grade.score - previous.score;
  return <Box id="comparison" title="What changed" className="comparison-box" intro="See how this version compares with the one before.">
    <div className="compare-scores">
      <div><small>Before</small><strong>{previous.score}</strong><span>{previous.title}</span></div>
      <b className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? `+${change}` : change}</b>
      <div><small>Now</small><strong>{grade.score}</strong><span>This version</span></div>
    </div>
    {improved.length > 0 && <p className="compare-summary">Improved: {improved.map((item) => item.name).join(', ')}.</p>}
    {rows.length > 0 && <p className="muted small">Points before → points now, out of the most each area can earn.</p>}
    {rows.length > 0 && <div className="compare-table">{rows.map((item) => { const delta = item.points - item.before.points; return <div key={item.key}><span>{item.name}</span><span>{points(item.before.points)} → {points(item.points)} / {item.weight}</span><b className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''}>{delta === 0 ? 'No change' : signed(delta)}</b></div>; })}</div>}
  </Box>;
}

// Similar lead magnets grouped by format, so a crowded format and the openings stand out.
function Market({ competitors, gaps, format }) {
  const byFormat = competitors.reduce((counts, item) => { const key = item.format || 'Other'; counts.set(key, (counts.get(key) || 0) + 1); return counts; }, new Map());
  const sameFormat = byFormat.get(format) || 0;
  const found = competitors.length ? `We found ${competitors.length} similar lead magnet${competitors.length === 1 ? '' : 's'}. ${sameFormat ? `${sameFormat === 1 ? 'One is a' : `${sameFormat} of them are`} ${format.toLowerCase()}${sameFormat === 1 ? '' : 's'}, like yours.` : `None of them is a ${format.toLowerCase()}, like yours.`}` : 'We did not find any similar lead magnets. That can mean there is room for yours, or that this topic is hard to search for.';
  return <Box id="market" title="Similar lead magnets already out there" intro={`See what other businesses are offering to your audience. ${found}`}>
    {byFormat.size > 0 && <div className="format-chips">{[...byFormat].sort((a, b) => b[1] - a[1]).map(([name, count]) => <span key={name} className={name === format ? 'yours' : ''}>{name} <b>{count}</b>{name === format ? <i>Your format</i> : null}</span>)}</div>}
    {competitors.length > 0 && <div className="competitor-grid">{competitors.map((item) => <article key={item.id} className="competitor-card">
      <span className="format-tag">{item.format || 'Lead magnet'}</span>
      <strong><SourceLink url={item.url}>{item.title}</SourceLink></strong>
      {item.offeredBy && <small>by {item.offeredBy}</small>}
      {(item.positioning || item.problem) && <p>{item.positioning || item.problem}</p>}
    </article>)}</div>}
    {gaps.length > 0 && <div className="opportunity"><h4>Where yours can stand out</h4><p className="small">Find out how you can make your lead magnet different from others.</p><ul className="plain-list">{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul></div>}
  </Box>;
}

// Opens every section, then the browser's print dialog, where "Save as PDF" downloads the full report.
export function downloadReport(title) {
  const closed = [...document.querySelectorAll('.grade-results details:not([open])')];
  closed.forEach((item) => { item.open = true; });
  const pageTitle = document.title;
  document.title = `ShowUpp report - ${title}`;
  const restore = () => { closed.forEach((item) => { item.open = false; }); document.title = pageTitle; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore);
  window.print();
}

function Results({ saved, framework, onRegrade, onNew, onGradeConcept, chosenId, onChoose }) {
  const question = (key) => framework?.criteria?.find((criterion) => criterion.key === key)?.question || QUESTIONS[key] || '';
  const onDownload = () => downloadReport(saved.leadMagnet.title);
  const { grade, research, leadMagnet } = saved;
  const findings = new Map((research?.findings || []).map((item) => [item.id, item]));
  const competitors = new Map((research?.competitors || []).map((item) => [item.id, item]));
  const levelText = (key, level) => framework?.criteria?.find((criterion) => criterion.key === key)?.levels?.[level];
  const criterionName = (key) => grade.criteria.find((item) => item.key === key)?.name || key;
  const concept = conceptFor(grade, leadMagnet);
  const previous = saved.previous || (saved.previousScore !== null && saved.previousScore !== undefined ? { score: saved.previousScore, title: 'Earlier version', criteria: [] } : null);
  const weakest = [...grade.criteria].sort((a, b) => a.points / a.weight - b.points / b.weight)[0]?.key;
  const chosen = chosenId === saved.id;
  const jump = (id) => (event) => { event.preventDefault(); document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); };
  const sections = [previous?.criteria?.length > 0 && ['comparison', 'What changed'], ['criteria', 'Criteria'], concept && ['concept', 'Recommended concept'], ['audience', 'Audience'], ['market', 'Similar lead magnets'], ['ideas', 'More ideas'], ['research', 'Research']].filter(Boolean);
  return <div className="grade-results">
    <section className="result-box dashboard-box">
      <div className="grade-head">
        <div>
          <p className="eyebrow">{String(leadMagnet.format || '').toUpperCase()} · GRADED {new Date(saved.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}</p>
          <h2>{leadMagnet.title}</h2>
          {grade.summary && <p className="muted">{grade.summary}</p>}
          <p className={`confidence ${grade.confidence}`}>{CONFIDENCE[grade.confidence]}</p>
          {chosen && <p className="chosen-badge">Saved as your lead magnet</p>}
        </div>
        <div className="score-block"><p className="eyebrow">YOUR OVERALL SCORE</p><div className="score-ring" style={{ '--score': grade.score }} aria-label={`Score ${grade.score} out of 100`}><strong>{grade.score}</strong><span>out of 100</span></div><p className="muted small">See how much potential your lead magnet has based on our research.</p></div>
      </div>
      {previous && <p className="score-change">Previous score {previous.score} · this score {grade.score} ({grade.score - previous.score > 0 ? `+${grade.score - previous.score}` : grade.score - previous.score}). <a href="#comparison" onClick={jump('comparison')}>See what changed</a></p>}
      <div className="dash-grid">
        <div>
          <h4>Score breakdown</h4>
          <p className="muted small">How many points each area earned. The pink one has the most room to improve.</p>
          <ul className="mini-bars">{grade.criteria.map((item) => <li key={item.key} className={item.key === weakest ? 'weakest' : ''} title={question(item.key)}><span>{item.name}</span><i aria-hidden="true"><em style={{ width: `${(item.points / item.weight) * 100}%` }} /></i><b>{points(item.points)}/{item.weight}</b></li>)}</ul>
        </div>
        <div>
          <h4>Your next steps</h4>
          <p className="muted small">Here are three things you can do to improve your lead magnet.</p>
          <ol className="next-steps">{grade.recommendations.map((item) => <li key={item.text}><b>{criterionName(item.criterion)}</b>{item.text}</li>)}</ol>
          <div className="dash-actions">
            {concept && <button className="primary" onClick={() => onGradeConcept(concept)}>Grade the recommended concept</button>}
            <button className="outline" onClick={onRegrade}>Edit and regrade</button>
          </div>
        </div>
      </div>
    </section>

    <nav className="result-nav" aria-label="Sections of this grade">{sections.map(([id, label]) => <a key={id} href={`#${id}`} onClick={jump(id)}>{label}</a>)}</nav>

    {previous && previous.criteria?.length > 0 && <Comparison previous={previous} grade={grade} />}

    <Box id="criteria" title="How each criterion scored" intro="Find out what is working well and what you could improve. We give each area a level from 0 to 4 based on our research. The higher the level, the more points it earns, and the points add up to your score. Click an area to see why it got its level.">
      <div className="criteria-list">{grade.criteria.map((item) => <details key={item.key} className="criterion">
        <summary>
          <span className="criterion-name">{item.name}<small>{question(item.key)}</small></span>
          <span className="bar" aria-hidden="true"><i style={{ width: `${item.level * 25}%` }} /></span>
          <span className="criterion-points">{points(item.points)} / {item.weight} points</span>
        </summary>
        <div className="criterion-body">
          <p className="level">Level {item.level} of 4{levelText(item.key, item.level) ? `: ${levelText(item.key, item.level)}` : ''}</p>
          <p>{item.reason}</p>
          <Evidence ids={item.evidence} findings={findings} competitors={competitors} />
        </div>
      </details>)}</div>
    </Box>

    {concept && <Box id="concept" title="Recommended lead magnet" className="concept-box" intro="Here's a lead magnet idea we've put together for you based on our research.">
      <span className="format-tag">{concept.format}</span>
      <h3 className="concept-title">{concept.title}</h3>
      {concept.benefit && <p className="concept-benefit"><b>Key benefit</b>{concept.benefit}</p>}
      {concept.contents.length > 0 && <><h4>Recommended contents</h4><ol className="plain-list">{concept.contents.map((item) => <li key={item}>{item}</li>)}</ol></>}
      {concept.why && <p className="muted small">Why we suggest it: {concept.why}</p>}
      <div className="dash-actions"><button className="primary" onClick={() => onGradeConcept(concept)}>Grade this concept</button><span className="muted small">See how this new idea scores. Your idea scored {grade.score}, and grading the new one uses one of your grades.</span></div>
    </Box>}

    <Box id="audience" title="Audience research" intro={`Find out what your audience is searching for, asking about and struggling with.${research?.trend ? ` Over the last 12 months, Google searches for "${research.trend.phrase}" have been ${TREND[research.trend.direction] || research.trend.direction}.` : ''}`}>
      <div className="two-col">
        <div><h4>Questions this idea answers</h4>{grade.answered.length ? <ul className="finding-list">{grade.answered.map((item) => <li key={item.id}><SourceLink url={item.url}>{item.text}</SourceLink><small>{item.source}</small></li>)}</ul> : <p className="muted small">None of the questions found are clearly answered.</p>}</div>
        <div><h4>Questions it misses</h4>{grade.missed.length ? <ul className="finding-list">{grade.missed.map((item) => <li key={item.id}><SourceLink url={item.url}>{item.text}</SourceLink><small>{item.source}</small></li>)}</ul> : <p className="muted small">No closely related questions are left out.</p>}</div>
      </div>
    </Box>

    <Market competitors={research?.competitors || []} gaps={grade.gaps} format={leadMagnet.format || ''} />

    <Box id="ideas" title="More ideas" intro="Here are some more titles, formats and content ideas you could use.">
      <div className="two-col">
        <div>
          <h4>Alternative titles</h4><ul className="plain-list">{grade.alternativeTitles.map((title) => <li key={title}>{title}</li>)}</ul>
          {grade.alternativeFormats.length > 0 && <><h4>Alternative formats</h4><ul className="plain-list">{grade.alternativeFormats.map((item) => <li key={item.format}><b>{item.format}</b>: {item.why}</li>)}</ul></>}
        </div>
        <div><h4>Contents for your current idea</h4><ol className="plain-list">{grade.recommendedContents.map((item) => <li key={item}>{item}</li>)}</ol></div>
      </div>
    </Box>

    <Box id="research" title="Research behind this grade" intro="See where we've looked to find the information used in your report.">
      <ResearchSources sources={research?.sources || []} />
      {research?.phrases?.length > 0 && <p className="muted small">Searched for: {research.phrases.map((phrase) => `"${phrase}"`).join(', ')}.</p>}
      <p className="profile-note">Your score shows how much potential the idea has before you make it: whether people want it, whether it is right for them and whether it stands out. It cannot tell you exactly how many people will sign up, because that also depends on your sign-up page and how you share it.</p>
    </Box>

    <section className="result-box action-box" aria-label="What to do next">
      <h3 className="box-title">What would you like to do next?</h3>
      <div className="action-cards">
        {concept && <div><button className="primary" onClick={() => onGradeConcept(concept)}>Grade this concept</button><p>See how this new idea scores.</p></div>}
        <div><button className="outline" onClick={onChoose} disabled={chosen}>{chosen ? 'Saved as your lead magnet' : 'Make this my lead magnet'}</button><p>Save this idea and start promoting it through ShowUpp.</p></div>
        <div><button className="outline" onClick={onRegrade}>Edit and regrade</button><p>Make changes to your idea and see if your score improves.</p></div>
        <div><button className="outline" onClick={onDownload}>Download your report</button><p>Keep a copy of your research and recommendations.</p></div>
      </div>
      <div className="actions grade-actions">
        <button className="text-button" onClick={onNew}>Grade another idea</button>
        <button className="text-button" onClick={() => navigate(`/calendar?promote=${encodeURIComponent(saved.id)}`)}>Create a calendar that promotes this</button>
      </div>
    </section>
  </div>;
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
  const [chosenId, setChosenId] = useState('');
  const [notice, setNotice] = useState('');
  const touched = useRef(false);

  useEffect(() => {
    let active = true;
    api.gradeFramework(token).then((result) => active && setFramework(result)).catch(() => {});
    api.profile(token).then((result) => {
      if (active && result.profile?.leadMagnetId) setChosenId(result.profile.leadMagnetId);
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
      setSaved(result.grade); setNotice('');
      window.history.replaceState({}, '', `/gradeometer?id=${encodeURIComponent(result.grade.id)}`);
      if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.code === 'GRADE_LIMIT_REACHED') setLimit({ url: err.data?.growthAcademyUrl, limit: null });
      else setError(err.message);
    } finally { setBusy(false); }
  };

  // The recommended concept goes into the form as a regrade of this idea, so the two scores can be compared.
  const gradeConcept = (concept) => {
    setBusiness({ ...emptyBusiness(), ...saved.business });
    setLeadMagnet({ ...emptyLeadMagnet(), ...saved.leadMagnet, title: concept.title, format: formats.includes(concept.format) ? concept.format : saved.leadMagnet.format, promise: concept.benefit || saved.leadMagnet.promise, contents: concept.contents.join('\n') });
    setPreviousId(saved.id); setNotice(`This is the recommended concept. Check it, then grade it to compare with your original score of ${saved.grade.score}.`);
    touched.current = true; setSaved(null); window.history.replaceState({}, '', '/gradeometer');
    if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const choose = async () => {
    setError('');
    try { await api.saveProfile(token, { leadMagnetId: saved.id }); setChosenId(saved.id); } catch (err) { setError(err.message); }
  };
  const regrade = () => { setNotice(''); setBusiness({ ...emptyBusiness(), ...saved.business }); setLeadMagnet({ ...emptyLeadMagnet(), ...saved.leadMagnet }); setPreviousId(saved.id); touched.current = true; setSaved(null); window.history.replaceState({}, '', '/gradeometer'); };
  const startNew = () => { setNotice(''); setLeadMagnet({ ...emptyLeadMagnet(), leadsTo: business.product || saved?.business?.product || '' }); if (saved?.business) setBusiness({ ...emptyBusiness(), ...saved.business }); setPreviousId(null); setSaved(null); window.history.replaceState({}, '', '/gradeometer'); };

  return <main className="planner gradeometer">
    <Link to="/" className="back-link">Back to dashboard</Link>
    <div className="planner-head"><div><p className="eyebrow">LEAD MAGNET GRADEOMETER</p><h1>Is this lead magnet <em>worth making?</em></h1><p className="muted">Get a research-led score out of 100 before you spend time creating it. ShowUpp researches what your audience searches for and the lead magnets already out there, then scores your idea against 8 criteria.</p></div></div>
    {error && <div className="error global-error">{error}</div>}
    {loading ? <p className="muted">Loading your grade...</p> : saved ? <Results saved={saved} framework={framework} onRegrade={regrade} onNew={startNew} onGradeConcept={gradeConcept} chosenId={chosenId} onChoose={choose} /> : <form className="form-card" onSubmit={submit}>
      {previousId && <p className="profile-note">{notice || "You're regrading an earlier idea. Change anything below, then grade it again to compare the scores."}</p>}
      <h2>About your business</h2>
      {businessReady && !editingBusiness ? <div className="business-summary"><p><b>{business.niche}</b> for {business.audience}. You offer {business.product}.</p><button type="button" className="text-button" onClick={() => setEditingBusiness(true)}>Edit business details</button></div>
        : BUSINESS_FIELDS.map(([key, label, kind]) => <label key={key}>{label}{kind === 'textarea' ? <textarea value={business[key]} onChange={businessField(key)} maxLength={2000} /> : <input value={business[key]} onChange={businessField(key)} maxLength={2000} required={['niche', 'audience', 'product'].includes(key)} />}</label>)}
      <h2 className="form-section">Your lead magnet idea</h2>
      <label>Title<input value={leadMagnet.title} onChange={leadField('title')} maxLength={200} placeholder="e.g. The 7-Day Client Onboarding Checklist" required /></label>
      <label>Format<select value={leadMagnet.format} onChange={leadField('format')} required><option value="">Choose a format</option>{formats.map((format) => <option key={format} value={format}>{format}</option>)}</select></label>
      <label>The problem it solves<textarea value={leadMagnet.problem} onChange={leadField('problem')} maxLength={1000} placeholder="What is your audience struggling with?" required /></label>
      <label>The result it promises<textarea value={leadMagnet.promise} onChange={leadField('promise')} maxLength={1000} placeholder="What will they have or be able to do after using it?" required /></label>
      <label>What it will include (optional)<textarea value={leadMagnet.contents} onChange={leadField('contents')} maxLength={2000} placeholder="The sections, steps or tools inside it, one per line" /></label>
      <label>The product or service it leads to<input value={leadMagnet.leadsTo} onChange={leadField('leadsTo')} maxLength={1000} /></label>
      {busy && <Progress />}
      {!ready && <p className="button-note left">Fill in your business details, the title, format, problem and promised result to continue.</p>}
      <div className="actions"><Link to="/" className="outline">Cancel</Link><button className="primary" type="submit" disabled={!ready || busy}>{busy ? 'Researching and scoring...' : previousId ? 'Regrade my lead magnet' : 'Grade my lead magnet'}</button></div>
    </form>}
    {limit && <GradeLimit url={limit.url} limit={limit.limit} onClose={() => setLimit(null)} />}
  </main>;
}
