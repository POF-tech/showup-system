import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import logo from '../Assets/Images/showupp-logo.png';

const emptySummary = { total: 0, active: 0, pending: 0, expired: 0, revoked: 0 };
const invitationStatuses = ['PENDING', 'REDEEMED', 'REVOKED', 'EXPIRED'];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isHttpUrl = (value) => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname); } catch { return false; } };

const KEY_NAMES = { 'Google Autocomplete': 'SERPAPI_API_KEY', 'Google People also ask': 'SERPAPI_API_KEY', 'Google Trends': 'SERPAPI_API_KEY', Reddit: 'SERPAPI_API_KEY', YouTube: 'YOUTUBE_API_KEY', 'Forums and social media': 'ANTHROPIC_API_KEY', 'Existing lead magnets': 'ANTHROPIC_API_KEY' };
const timeAgo = (iso) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
};

// Setup and latest result of each research source. Members never see this; it is where an admin checks the keys work.
function ResearchPanel({ token }) {
  const [sources, setSources] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setError(''); api.adminResearch(token).then((result) => setSources(result.sources || [])).catch((err) => setError(err.message)); }, [token]);
  useEffect(() => { load(); }, [load]);
  const latest = (source) => {
    if (!source.configured) return <span className="research-state off">Key missing: add {KEY_NAMES[source.name] || 'its key'} on the server</span>;
    if (!source.last) return <span className="research-state">Not used since the server last restarted</span>;
    if (source.last.status === 'ok') return <span className="research-state ok">Worked {timeAgo(source.last.at)} · {source.last.count} found</span>;
    return <span className="research-state off">Failed {timeAgo(source.last.at)}{source.last.error ? `: ${source.last.error}` : ''}</span>;
  };
  return <section className="admin-panel">
    <div className="member-toolbar"><div><h2>Research sources</h2><p className="muted">Where the Gradeometer and calendar research comes from. Members only see the sources that found something, never this list.</p></div><button className="outline" onClick={load}>Refresh</button></div>
    {error && <div className="error">{error}</div>}
    {sources && <div className="member-table">{sources.map((source) => <div className="research-row" key={source.name}><strong>{source.name}</strong>{latest(source)}</div>)}</div>}
  </section>;
}

function MemberActions({ member, onAction }) {
  return <div className="member-crud-actions">
    <select aria-label={`Plan for ${member.email}`} value={member.plan || 'free'} onChange={(event) => onAction('plan', member.id, event.target.value)}>
      <option value="free">Free</option><option value="premium">Premium</option>
    </select>
    <button onClick={() => onAction('account', member.id, member.accountStatus === 'DEACTIVATED' ? 'ACTIVE' : 'DEACTIVATED')}>
      {member.accountStatus === 'DEACTIVATED' ? 'Activate account' : 'Deactivate account'}
    </button>
    <button onClick={() => onAction(member.access === 'ACTIVE' ? 'revoke' : 'restore', member.id)}>
      {member.access === 'ACTIVE' ? 'Revoke access' : 'Restore access'}
    </button>
    {member.invitation && <select aria-label={`Invitation status for ${member.email}`} value={member.invitation.status} onChange={(event) => onAction('invitation-status', member.invitation.id, event.target.value)}>
      {invitationStatuses.map((status) => <option key={status}>{status}</option>)}
    </select>}
    {member.invitation?.status === 'PENDING' && <button onClick={() => onAction('invitation-email', member.invitation.id, member.invitation.email)}>Edit invitation email</button>}
  </div>;
}

export default function AdminDashboard() {
  const { token, logout } = useAuth();
  const [members, setMembers] = useState([]);
  const [summary, setSummary] = useState(emptySummary);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ pages: 1 });
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [growthUrl, setGrowthUrl] = useState('');
  const [savingUrl, setSavingUrl] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const result = await api.adminMembers(token, { search, status: filter, page, limit: 25 });
      setMembers(result.members); setSummary(result.summary); setPagination(result.pagination);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }, [token, search, filter, page]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => { api.adminSettings(token).then((result) => setGrowthUrl(result.settings?.growthAcademyUrl || '')).catch((err) => setError(err.message)); }, [token]);

  const saveGrowthUrl = async (event) => {
    event.preventDefault(); setError(''); setMessage('');
    const value = growthUrl.trim();
    if (value && !isHttpUrl(value)) { setError('Enter a valid website address starting with http:// or https://'); return; }
    setSavingUrl(true);
    try {
      const result = await api.adminSaveSettings(token, { growthAcademyUrl: value });
      setGrowthUrl(result.settings.growthAcademyUrl || '');
      setMessage(result.settings.growthAcademyUrl ? 'Growth Academy URL saved.' : 'Growth Academy URL cleared. The upgrade prompt will show without a link.');
    } catch (err) { setError(err.message); } finally { setSavingUrl(false); }
  };

  const invite = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await api.adminInvite(token, { email, name });
      setMessage(result.emailSent ? 'Invitation sent.' : `Invitation created, but email delivery failed: ${result.emailError || 'email provider is not configured.'}`);
      setEmail(''); setName(''); load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const action = async (kind, id, value) => {
    if (kind === 'revoke' && !window.confirm('Revoke Growth Academy access? The account and saved calendars will remain intact.')) return;
    if (kind === 'account' && value === 'DEACTIVATED' && !window.confirm('Deactivate this account? The user will be unable to log in or generate calendars.')) return;
    let newEmail = '';
    if (kind === 'invitation-email') {
      const entered = window.prompt(`Correct the invited email address. A new invitation link will be sent to the new address and the old link will stop working.\n\nCurrent: ${value}`, value);
      if (entered === null) return;
      newEmail = entered.trim().toLowerCase();
      if (!emailPattern.test(newEmail)) { setMessage(''); setError('Enter a valid email address.'); return; }
      if (newEmail === String(value).toLowerCase()) { setMessage(''); setError('The new email address is the same as the current one.'); return; }
    }
    setBusy(true); setError(''); setMessage('');
    try {
      if (kind === 'revoke') await api.adminRevoke(token, id);
      if (kind === 'restore') await api.adminRestore(token, id);
      if (kind === 'plan' || kind === 'account') await api.adminUpdateMember(token, id, kind === 'plan' ? { plan: value } : { accountStatus: value });
      if (kind === 'invitation-status') await api.adminInvitationStatus(token, id, value);
      if (kind === 'resend') await api.adminResend(token, id);
      if (kind === 'invitation-email') {
        const result = await api.adminUpdateInvitationEmail(token, id, newEmail);
        setMessage(result.emailSent ? `Invitation email updated to ${newEmail} and a new invitation was sent.` : `Invitation email updated to ${newEmail}, but the invitation email could not be sent: ${result.emailError || 'email provider is not configured.'}`);
        load();
        return;
      }
      setMessage(kind === 'revoke' ? 'Access revoked.' : kind === 'restore' ? 'Access restored.' : kind === 'plan' ? 'Plan updated.' : kind === 'account' ? 'Account status updated.' : kind === 'resend' ? 'Invitation resent.' : 'Invitation status updated.');
      load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return <main className="admin-page">
    <header className="admin-header"><img src={logo} alt="ShowUpp" className="brand-logo" /><div><span className="eyebrow">ADMINISTRATION</span><button className="text-button" onClick={logout}>Log out</button></div></header>
    <div className="admin-title"><p className="eyebrow">GROWTH ACADEMY ACCESS</p><h1>Member management</h1><p className="muted">Manage plans, accounts, invitations, and server-side access.</p></div>
    {message && <div className="success">{message}</div>}{error && <div className="error global-error">{error}</div>}
    <section className="admin-grid">{[['Total members', summary.total], ['Active access', summary.active], ['Pending invitations', summary.pending], ['Revoked access', summary.revoked]].map(([label, value]) => <article className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    <section className="admin-panel"><h2>Add Growth Academy member</h2><form className="invite-form" onSubmit={invite}><label>Member email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Name (optional)<input value={name} onChange={(event) => setName(event.target.value)} /></label><button className="primary" disabled={busy}>Send invitation</button></form></section>
    <section className="admin-panel"><h2>Growth Academy URL</h2><p className="muted">Free users who have used their one free calendar see a "Join Growth Academy" button. This is the page that button opens. Leave it empty to show the prompt without a button.</p><form className="invite-form settings-form" onSubmit={saveGrowthUrl} noValidate><label>Growth Academy URL<input type="url" inputMode="url" value={growthUrl} onChange={(event) => setGrowthUrl(event.target.value)} placeholder="Enter the Growth Academy website URL" /></label><button className="primary" disabled={savingUrl}>{savingUrl ? 'Saving...' : 'Save'}</button></form></section>
    <ResearchPanel token={token} />
    <section className="admin-panel"><div className="member-toolbar"><div><h2>Growth Academy members</h2><p className="muted">Account status, plan, invitation, and access are managed independently.</p></div><div className="member-controls"><input placeholder="Search email or name" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && (setPage(1), load())} /><select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}>{['ALL', 'ACTIVE', 'PENDING', 'EXPIRED', 'REVOKED', 'DEACTIVATED'].map((item) => <option key={item}>{item}</option>)}</select></div></div>
      <div className="member-table"><div className="member-row member-heading"><span>Member</span><span>Account / plan</span><span>Invitation / access</span><span>Actions</span></div>{members.length ? members.map((member) => <div className="member-row" key={member.id}><span><strong>{member.name || 'Unnamed member'}</strong><small>{member.email}</small></span><span className="status">{member.accountStatus || 'ACTIVE'}<small>{member.plan || 'free'}</small></span><span className="status">{member.invitation?.status || 'NONE'}<small>{member.access || 'NONE'}</small></span><span><MemberActions member={member} onAction={action} />{member.invitation && member.invitation.status !== 'REDEEMED' && <button onClick={() => action('resend', member.invitation.id)}>Resend invitation</button>}</span></div>) : <p className="empty-state">{busy ? 'Loading members...' : 'No members found.'}</p>}</div>
      {pagination.pages > 1 && <div className="pagination"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pagination.pages}</span><button disabled={page >= pagination.pages} onClick={() => setPage(page + 1)}>Next</button></div>}
    </section>
  </main>;
}
