import { useState } from 'react';
import './App.css';
import logo from './Assets/Images/showupp-logo.png';
import AuthScreen from './components/AuthScreen';
import Planner from './components/Planner';
import InvitationRegistration from './components/InvitationRegistration';
import ResetPassword from './components/ResetPassword';
import AdminDashboard from './components/AdminDashboard';
import Dashboard from './components/Dashboard';
import Gradeometer from './components/Gradeometer';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Link, useLocation } from './navigation';

// Signed-in pages, chosen from the address. Anything else shows the dashboard.
function MemberPage({ pathname, search }) {
  if (pathname === '/calendar') return <Planner key={search} />;
  if (pathname === '/gradeometer') return <Gradeometer key={search} />;
  return <Dashboard />;
}

function AppContent() {
  const { user, loading, logout } = useAuth();
  const { pathname, search } = useLocation();
  const invitationToken = new URLSearchParams(window.location.search).get('token');
  const [resetToken, setResetToken] = useState(() => (window.location.pathname === '/reset-password' ? new URLSearchParams(window.location.search).get('token') || '' : null));
  const [authNotice, setAuthNotice] = useState('');
  // The reset link works whether or not someone is signed in; after a successful reset they sign in again with the new password.
  if (resetToken !== null) return <ResetPassword token={resetToken} onDone={(notice) => { window.history.replaceState({}, '', '/'); if (notice) logout(); setAuthNotice(notice); setResetToken(null); }} />;
  if (loading) return <div className="loading">Loading your workspace...</div>;
  if (!user && window.location.pathname === '/register' && invitationToken) return <InvitationRegistration token={invitationToken} />;
  if (window.location.pathname === '/admin') { if (!user) return <AuthScreen />; if (user.role !== 'ADMIN') return <div className="auth-page"><section className="auth-card"><h1>Access denied</h1><p className="muted">You do not have permission to access the admin area.</p></section></div>; return <AdminDashboard />; }
  if (!user) return <AuthScreen notice={authNotice} />;
  return <><nav className="top-nav"><Link to="/" className="brand-link" aria-label="ShowUpp dashboard"><img className="brand-logo" src={logo} alt="ShowUpp" /></Link><div className="nav-links"><Link to="/" className={pathname !== '/calendar' && pathname !== '/gradeometer' ? 'active' : ''}>Dashboard</Link><Link to="/calendar" className={pathname === '/calendar' ? 'active' : ''}>Content calendar</Link><Link to="/gradeometer" className={pathname === '/gradeometer' ? 'active' : ''}>Gradeometer</Link></div><div className="nav-user"><span>{user.name || user.email}</span><b>{user.plan || 'Free'} plan</b><button className="text-button" onClick={logout}>Log out</button></div></nav><MemberPage pathname={pathname} search={search} /><footer>Built with The Show Up System methodology</footer></>;
}

function App() { return <AuthProvider><AppContent /></AuthProvider>; }

export default App;
