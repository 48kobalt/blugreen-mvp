import {
  BrowserCacheLocation,
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from '@azure/msal-browser';
import { config } from './config';

// Sign-in is the Entra External ID tenant's signup-signin user flow. Tokens are kept in
// localStorage, so people stay signed in when they close the browser, as phone apps do (A6);
// Sign out ends it on this device, and the sign-in tenant's session lifetime ends it after
// inactivity.
export const msal = new PublicClientApplication({
  auth: {
    clientId: config.clientId,
    authority: config.authority,
    knownAuthorities: config.authority ? [new URL(config.authority).host] : [],
    redirectUri: window.location.origin,
    postLogoutRedirectUri: window.location.origin,
  },
  cache: { cacheLocation: BrowserCacheLocation.LocalStorage },
});

const scopes = () => [config.apiScope];

export function currentAccount(): AccountInfo | null {
  return msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null;
}

const REAUTH_FOR = 'bg.reauthFor';
const REAUTH_AT = 'bg.reauthAt';

/**
 * signUp opens the create-account page; reauth asks for the password again (with "Forgot
 * password?"). reauthFor names what the fresh sign-in is for, and returnTo where to land after.
 */
export function signIn(
  opts: { signUp?: boolean; reauth?: boolean; loginHint?: string; reauthFor?: string; returnTo?: string } = {},
): Promise<void> {
  try {
    if (opts.reauthFor) sessionStorage.setItem(REAUTH_FOR, opts.reauthFor);
  } catch {
    // Then the person is simply asked again.
  }
  return msal.loginRedirect({
    scopes: scopes(),
    prompt: opts.signUp ? 'create' : opts.reauth ? 'login' : 'select_account',
    loginHint: opts.loginHint,
    redirectStartPage: opts.returnTo ? new URL(opts.returnTo, window.location.origin).href : undefined,
  });
}

/** After a sign-in redirect: remembers when a password re-entry for a purpose finished. */
export function noteReauth(): void {
  try {
    const what = sessionStorage.getItem(REAUTH_FOR);
    if (what) {
      sessionStorage.setItem(REAUTH_AT, JSON.stringify({ what, at: Date.now() }));
      sessionStorage.removeItem(REAUTH_FOR);
    }
  } catch {
    // Not important enough to report.
  }
}

/** Whether the person re-entered their password for this purpose in the last 10 minutes. */
export function recentlyReauthed(what: string): boolean {
  try {
    const r = JSON.parse(sessionStorage.getItem(REAUTH_AT) ?? 'null') as { what: string; at: number } | null;
    return !!r && r.what === what && Date.now() - r.at < 10 * 60_000;
  } catch {
    return false;
  }
}

export function signOut(): Promise<void> {
  return msal.logoutRedirect({ account: currentAccount() });
}

/** An access token for the API; sends the person to sign in again when it cannot be renewed. */
export async function accessToken(): Promise<string> {
  const account = currentAccount();
  if (!account) {
    await signIn();
    throw new Error('Signing in');
  }
  try {
    return (await msal.acquireTokenSilent({ account, scopes: scopes() })).accessToken;
  } catch (err) {
    if (err instanceof InteractionRequiredAuthError) {
      await msal.acquireTokenRedirect({ account, scopes: scopes() });
      throw new Error('Signing in');
    }
    throw err;
  }
}
