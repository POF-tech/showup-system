import { createContext, useContext, useEffect, useState } from 'react';
import { api, SESSION_ENDED_EVENT } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('showup_token'));
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    if (!token) return undefined;
    api.me(token).then(setUser).catch(() => { localStorage.removeItem('showup_token'); setToken(null); }).finally(() => setLoading(false));
    return undefined;
  }, [token]);

  // Return to the log in screen as soon as the server says the session is over, instead of leaving a dead session on screen.
  useEffect(() => { const onEnded = () => { localStorage.removeItem('showup_token'); setToken(null); setUser(null); }; window.addEventListener(SESSION_ENDED_EVENT, onEnded); return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded); }, []);

  const login = async (credentials) => { const result = await api.login(credentials); localStorage.setItem('showup_token', result.token); setToken(result.token); setUser(result); };
  const signup = async (details) => { const result = await api.signup(details); if (!result.token) return login({ email: details.email, password: details.password }); localStorage.setItem('showup_token', result.token); setToken(result.token); setUser(result); };
  const registerInvitation = async (details) => { const result = await api.registerInvitation(details); if (result.existingAccount) throw new Error(result.message); localStorage.setItem('showup_token', result.token); setToken(result.token); setUser(result); };
  const logout = () => { localStorage.removeItem('showup_token'); setToken(null); setUser(null); };

  return <AuthContext.Provider value={{ token, user, loading, login, signup, registerInvitation, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
