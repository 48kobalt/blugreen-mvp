// The invite code someone enters before creating an account. It is kept for the browser session
// and sent as X-Access-Code until their new account exists, then forgotten.

const KEY = 'bg.accessCode';

export function savedAccessCode(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveAccessCode(code: string | null): void {
  try {
    if (code) sessionStorage.setItem(KEY, code);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Private windows can refuse storage; the code screen then asks again after sign-up.
  }
}

/** Asks the API whether a code would open a sign-up. Needs no sign-in. */
export async function checkAccessCode(code: string): Promise<{ required: boolean; valid: boolean }> {
  const res = await fetch('/api/access-codes/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw new Error('Could not check the code. Try again in a moment.');
  return res.json();
}

export const ACCESS_CODE_ERRORS = ['access_code_required', 'access_code_invalid'];
