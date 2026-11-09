// IN1: an instructor's invitation link, /join/<token>. The token is kept for the browser session
// and sent as X-Invite-Token, so a new person can sign up without an invite code, then used to
// connect them to the instructor.

const KEY = 'bg.invite';

export function savedInvite(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveInvite(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(KEY, token);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Then the person is asked to open the link again.
  }
}

/** The token in the address bar, if this is a /join/ link. Remembers it. */
export function inviteFromPath(): string | null {
  const m = window.location.pathname.match(/^\/join\/([2-9A-HJ-NP-Za-hj-np-z]{10})\/?$/);
  if (m) saveInvite(m[1].toUpperCase());
  return m ? m[1].toUpperCase() : null;
}

/** Who sent it (no sign-in needed). */
export async function inviteInfo(token: string): Promise<{ instructor: { id: string; displayName: string }; valid: boolean }> {
  const res = await fetch(`/api/invitations/${token}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('This invitation link is not valid.');
  return res.json();
}
