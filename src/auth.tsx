import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setUnauthorizedHandler, token } from './api';
import type { Meta, User } from './types';

interface AuthState {
  user: User | null; meta: Meta | null; ready: boolean;
  signIn: (email: string, password: string) => Promise<void>; signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    const [me, m] = await Promise.all([api<{ user: User }>('/me'), api<Meta>('/meta')]);
    setUser(me.user);
    setMeta(m);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { setUser(null); setMeta(null); });
    if (!token.get()) { setReady(true); return; }
    load().catch(() => token.clear()).finally(() => setReady(true));
  }, [load]);

  const signIn = async (email: string, password: string) => {
    const res = await api<{ token: string; user: User }>('/login', { method: 'POST', body: { email, password } });
    token.set(res.token);
    await load();
  };

  const signOut = async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* token already invalid */ }
    token.clear();
    setUser(null);
    setMeta(null);
  };

  return <AuthContext.Provider value={{ user, meta, ready, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
