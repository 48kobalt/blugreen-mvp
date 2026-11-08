import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { setDisplayTimeZone } from './format';
import { PORTAL_CHANGED, portalSession, setPortalSession } from './portal';
import { applyTheme } from './theme';
import type { Me, Role, Settings } from './types';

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
  /** Site settings, the same on every device (S1). */
  settings: Settings;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ me: initial, settings: initialSettings, children }: { me: Me; settings: Settings; children: ReactNode }) {
  const [me, setMe] = useState(initial);
  const [settings, setSettings] = useState(initialSettings);
  const [portalOpen, setPortalOpen] = useState(() => !!portalSession());

  useEffect(() => {
    const sync = () => setPortalOpen(!!portalSession());
    window.addEventListener(PORTAL_CHANGED, sync);
    return () => window.removeEventListener(PORTAL_CHANGED, sync);
  }, []);

  // Theme and time zone apply everywhere as soon as they change.
  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  // Set during render, so the first paint already uses the chosen zone.
  setDisplayTimeZone(settings.timeZone);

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

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await api.patch<Settings>('me/settings', patch));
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
      settings,
      saveSettings,
    }),
    [me, reloadMe, portalOpen, unlockInstructor, lockInstructor, settings, saveSettings],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
