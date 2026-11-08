import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { PORTAL_CHANGED, portalSession, setPortalSession } from './portal';
import type { Me, Role } from './types';

interface Session {
  me: Me;
  reloadMe: () => Promise<void>;
  has: (role: Role) => boolean;
  /** This browser holds an unexpired instructor portal session, or this is an admin (no key needed). */
  portalOpen: boolean;
  /** False for admins. */
  keyRequired: boolean;
  /** Opens the instructor portal with the 6-digit key. Throws ApiError on a wrong or locked key. */
  unlockInstructor: (key: string) => Promise<void>;
  /** Ends the instructor portal session everywhere; the key is needed again. */
  lockInstructor: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ me: initial, children }: { me: Me; children: ReactNode }) {
  const [me, setMe] = useState(initial);
  const [portalOpen, setPortalOpen] = useState(() => !!portalSession());

  useEffect(() => {
    const sync = () => setPortalOpen(!!portalSession());
    window.addEventListener(PORTAL_CHANGED, sync);
    return () => window.removeEventListener(PORTAL_CHANGED, sync);
  }, []);

  const reloadMe = useCallback(async () => setMe(await api.get<Me>('me')), []);

  const unlockInstructor = useCallback(async (key: string) => {
    const s = await api.post<{ portalSession: string; expiresAt: string }>('portal/instructor', { key });
    setPortalSession({ token: s.portalSession, expiresAt: s.expiresAt });
  }, []);

  const lockInstructor = useCallback(async () => {
    try {
      await api.del('portal/instructor');
    } finally {
      setPortalSession(null);
    }
  }, []);

  const value = useMemo<Session>(
    () => ({
      me,
      reloadMe,
      has: (role) => me.roles.includes(role),
      portalOpen: me.roles.includes('admin') || (portalOpen && me.roles.includes('instructor')),
      keyRequired: !me.roles.includes('admin'),
      unlockInstructor,
      lockInstructor,
    }),
    [me, reloadMe, portalOpen, unlockInstructor, lockInstructor],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
