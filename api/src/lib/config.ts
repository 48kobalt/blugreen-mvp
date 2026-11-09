// Settings the API reads. In Azure they are Function App settings from infra/main.bicep;
// locally they come from local.settings.json or the shell.

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** true/false app settings. Bicep writes string(true) as "True", so case does not matter. */
const flag = (v: string | undefined) => v?.trim().toLowerCase() === 'true';

export function config() {
  const env = process.env.BLUGREEN_ENV ?? 'local';
  return {
    env,
    // Dev and local may load and reset sample data; Prod never can.
    allowsSeed: env === 'dev' || env === 'local',
    database: {
      // Local only: a plain connection string with a password.
      url: process.env.DATABASE_URL,
      host: process.env.POSTGRES_HOST,
      database: process.env.POSTGRES_DATABASE ?? 'blugreen',
      user: process.env.POSTGRES_USER,
      autoMigrate: process.env.DB_AUTO_MIGRATE?.toLowerCase() !== 'false',
    },
    auth: {
      // The External ID authority, https://<subdomain>.ciamlogin.com/<tenant id>.
      authority: process.env.AUTH_AUTHORITY?.replace(/\/+$/, ''),
      // Accepted token audiences: the API app registration's client id and/or App ID URI.
      audiences: list(process.env.AUTH_AUDIENCE),
      // Optional delegated scope every token must carry, e.g. access_as_user.
      requiredScope: process.env.AUTH_REQUIRED_SCOPE || undefined,
      // Local only: trust an X-Dev-User header instead of a token.
      devBypass: env === 'local' && process.env.AUTH_DEV_BYPASS === 'true',
    },
    // External ID object ids that are always admins (Ken's account).
    adminExternalIds: list(process.env.ADMIN_EXTERNAL_IDS),
    // Where instructor applications are announced. Empty means every admin account's email.
    adminNotifyEmails: list(process.env.ADMIN_NOTIFY_EMAIL),
    // The web app, for links in emails.
    appBaseUrl: (process.env.APP_BASE_URL ?? '').replace(/\/+$/, ''),
    email: {
      acsConnectionString: process.env.ACS_CONNECTION_STRING,
      sender: process.env.ACS_EMAIL_SENDER,
    },
    // Dev seed emails, e.g. "you+{name}@example.com", so test logins can claim seed accounts.
    seedEmailTemplate: process.env.SEED_EMAIL_TEMPLATE || '{name}@seed.blugreengolf.com',
    // A new account needs an invite code from the admin (on everywhere except local by default).
    requireAccessCode: process.env.REQUIRE_ACCESS_CODE
      ? flag(process.env.REQUIRE_ACCESS_CODE)
      : env !== 'local',
    // The External ID tenant's Microsoft Graph, for admin account management and Dev test logins.
    graph: {
      tenantId: process.env.GRAPH_TENANT_ID || undefined,
      clientId: process.env.GRAPH_CLIENT_ID || undefined,
      // The tenant's <name>.onmicrosoft.com domain: the issuer of email sign-in identities.
      tenantDomain: process.env.GRAPH_TENANT_DOMAIN || undefined,
      // Only if the app registration uses a secret (a Key Vault reference) instead of trusting
      // the API's managed identity.
      clientSecret: process.env.GRAPH_CLIENT_SECRET || undefined,
    },
    keyVaultUri: process.env.KEY_VAULT_URI || undefined,
    managedIdentityClientId: process.env.AZURE_CLIENT_ID || undefined,
    instructorKey: {
      maxAttempts: 5,
      lockMinutes: 15,
    },
    portalSessionHours: 12,
  };
}

export type Config = ReturnType<typeof config>;
