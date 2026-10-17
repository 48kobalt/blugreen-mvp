import {
  BrowserCacheLocation,
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from '@azure/msal-browser';
import { config } from './config';

// Sign-in is the Entra External ID tenant's signup-signin user flow. Tokens stay in
// sessionStorage, so closing the browser signs the person out of this site.
export const msal = new PublicClientApplication({
  auth: {
    clientId: config.clientId,
    authority: config.authority,
    knownAuthorities: config.authority ? [new URL(config.authority).host] : [],
    redirectUri: window.location.origin,
    postLogoutRedirectUri: window.location.origin,
  },
  cache: { cacheLocation: BrowserCacheLocation.SessionStorage },
});

const scopes = () => [config.apiScope];

export function currentAccount(): AccountInfo | null {
  return msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null;
}

/** signUp opens the create-account page; reauth asks for the password again (with "Forgot password?"). */
export function signIn(opts: { signUp?: boolean; reauth?: boolean; loginHint?: string } = {}): Promise<void> {
  return msal.loginRedirect({
    scopes: scopes(),
    prompt: opts.signUp ? 'create' : opts.reauth ? 'login' : 'select_account',
    loginHint: opts.loginHint,
  });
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
