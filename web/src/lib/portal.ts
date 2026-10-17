// The instructor portal session from POST /api/portal/instructor. It lives in sessionStorage,
// so the key is asked once per browser session (the API ends it after 12 hours).

const KEY = 'bg.portalSession';
export const PORTAL_CHANGED = 'bg:portal-changed';

interface Stored {
  token: string;
  expiresAt: string;
}

export function portalSession(): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    if (new Date(s.expiresAt).getTime() <= Date.now()) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return s.token;
  } catch {
    return null;
  }
}

export function setPortalSession(s: Stored | null): void {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Private windows can refuse storage; the person then enters the key again.
  }
  window.dispatchEvent(new Event(PORTAL_CHANGED));
}
