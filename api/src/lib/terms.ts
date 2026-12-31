import { config } from './config.js';
import { db } from './db.js';
import { HttpError } from './errors.js';

// LGL-01: the Disclaimer and terms every account accepts before using BluGreen. The wording is in
// the web app (web/src/pages/TermsPage.tsx). Each environment has its own version, so Dev testers
// accept the Dev wording (with the test-site notice) and Prod users the final wording.
//
// PLACEHOLDER: "2026-12-draft-2" (adds "No guarantee of results") is draft wording pending review by
// BluGreen's attorney. When the final wording arrives, change TERMS_BASE (and the web page) and
// everyone is asked again.
// Deploy the web app before the API, so nobody accepts a new version while seeing the old wording.
export const TERMS_BASE = '2026-12-draft-2';

export function currentTermsVersion(): string {
  const env = config().env;
  return env === 'prod' ? TERMS_BASE : `${TERMS_BASE}-${env}`;
}

export async function termsStatus(userId: string): Promise<{ current: string; accepted: string | null; acceptedAt: Date | null }> {
  const r = await (await db()).query<{ terms_version: string | null; terms_accepted_at: Date | null }>(
    'select terms_version, terms_accepted_at from users where id = $1',
    [userId],
  );
  return { current: currentTermsVersion(), accepted: r.rows[0]?.terms_version ?? null, acceptedAt: r.rows[0]?.terms_accepted_at ?? null };
}

/** Records acceptance of the version the person saw; it must be the current one. */
export async function acceptTerms(userId: string, version: string) {
  const current = currentTermsVersion();
  if (version !== current) {
    throw new HttpError(409, 'terms_changed', 'The terms have changed since this page loaded. Reload and read the new version.', { current });
  }
  const r = await (await db()).query<{ terms_accepted_at: Date }>(
    'update users set terms_version = $2, terms_accepted_at = now() where id = $1 returning terms_accepted_at',
    [userId, current],
  );
  return { version: current, acceptedAt: r.rows[0].terms_accepted_at };
}
