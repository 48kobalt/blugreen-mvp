// Build-time settings from web/.env.<mode>. None of them are secret.
export const config = {
  clientId: import.meta.env.VITE_AUTH_CLIENT_ID ?? '',
  authority: import.meta.env.VITE_AUTH_AUTHORITY ?? '',
  apiScope: import.meta.env.VITE_API_SCOPE ?? '',
  envLabel: import.meta.env.VITE_ENV_LABEL ?? '',
  /**
   * Local only (npm run dev): "<id>|<email>|<name>", sent as X-Dev-User to an API running with
   * AUTH_DEV_BYPASS instead of signing in. localStorage "bg.devUser" overrides it, to switch people.
   */
  devUser: import.meta.env.DEV ? (localDevUser() ?? import.meta.env.VITE_DEV_USER ?? '') : '',
};

export const authConfigured = !!(config.clientId && config.authority && config.apiScope);

function localDevUser(): string | null {
  try {
    return localStorage.getItem('bg.devUser');
  } catch {
    return null;
  }
}
