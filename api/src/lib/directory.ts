import { ClientAssertionCredential, ClientSecretCredential, ManagedIdentityCredential, type TokenCredential } from '@azure/identity';
import { config } from './config.js';
import { HttpError } from './errors.js';

// Sign-in accounts in the External ID tenant, through Microsoft Graph. The admin screen uses
// this to create, rename and remove people, and Dev uses it for the sample people's test logins.
//
// The API signs in to Graph as an app registration that trusts the API's managed identity
// (a federated credential), so no secret is needed. GRAPH_CLIENT_SECRET, a Key Vault reference,
// is the fallback if that trust cannot be set up.

export interface DirectoryUser {
  /** Object id: the oid claim in that person's tokens. */
  id: string;
  displayName: string;
  /** The email they sign in with. */
  email: string | null;
}

export interface Directory {
  findByEmail(email: string): Promise<DirectoryUser | null>;
  /** Creates an email-and-password login. */
  create(u: { email: string; displayName: string; password: string }): Promise<DirectoryUser>;
  update(id: string, u: { displayName?: string; email?: string }): Promise<void>;
  setPassword(id: string, password: string): Promise<void>;
  /** Removes the login. Missing is fine. */
  remove(id: string): Promise<void>;
}

export function directoryConfigured(): boolean {
  const g = config().graph;
  return !!(g.tenantId && g.clientId && g.tenantDomain);
}

function notConfigured(): never {
  throw new HttpError(
    503,
    'directory_not_configured',
    'Account management is not set up yet (GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_TENANT_DOMAIN). See api/README.md.',
  );
}

let credential: TokenCredential | undefined;

function graphCredential(): TokenCredential {
  if (credential) return credential;
  const g = config().graph;
  if (!g.tenantId || !g.clientId) notConfigured();
  if (g.clientSecret) {
    credential = new ClientSecretCredential(g.tenantId, g.clientId, g.clientSecret);
  } else {
    // The managed identity's token is the app registration's client assertion.
    const mi = new ManagedIdentityCredential({ clientId: config().managedIdentityClientId });
    credential = new ClientAssertionCredential(g.tenantId, g.clientId, async () => {
      const t = await mi.getToken('api://AzureADTokenExchange/.default');
      if (!t) throw new Error('No managed identity token for the Graph app registration');
      return t.token;
    });
  }
  return credential;
}

const GRAPH = 'https://graph.microsoft.com/v1.0';

async function graph<T>(method: string, path: string, body?: unknown): Promise<T | undefined> {
  const token = await graphCredential().getToken('https://graph.microsoft.com/.default');
  if (!token) throw new HttpError(502, 'directory_error', 'Could not sign in to the account directory');
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token.token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined;
  const data = (await res.json().catch(() => undefined)) as { error?: { message?: string } } | undefined;
  if (!res.ok) {
    if (res.status === 404) throw new HttpError(404, 'not_found', 'No such account in the directory');
    const message = data?.error?.message ?? `Directory returned ${res.status}`;
    if (res.status === 400 && /already exists|ObjectConflict|another object/i.test(message)) {
      throw new HttpError(409, 'conflict', 'An account with that email already exists');
    }
    if (res.status === 400 && /password/i.test(message)) {
      throw new HttpError(400, 'invalid_password', message);
    }
    throw new HttpError(502, 'directory_error', message);
  }
  return data as T;
}

interface GraphUser {
  id: string;
  displayName: string | null;
  mail: string | null;
  identities?: { signInType: string; issuer: string; issuerAssignedId: string }[];
}

const SELECT = '$select=id,displayName,mail,identities';

function toUser(u: GraphUser): DirectoryUser {
  const email = u.identities?.find((i) => i.signInType === 'emailAddress')?.issuerAssignedId ?? u.mail;
  return { id: u.id, displayName: u.displayName ?? '', email: email?.toLowerCase() ?? null };
}

const quote = (s: string) => s.replace(/'/g, "''");

export const graphDirectory: Directory = {
  async findByEmail(email) {
    const domain = config().graph.tenantDomain ?? notConfigured();
    const filter = `identities/any(c:c/issuerAssignedId eq '${quote(email)}' and c/issuer eq '${quote(domain)}')`;
    const r = await graph<{ value: GraphUser[] }>('GET', `/users?$filter=${encodeURIComponent(filter)}&${SELECT}`);
    const u = r?.value?.[0];
    return u ? toUser(u) : null;
  },

  async create({ email, displayName, password }) {
    const domain = config().graph.tenantDomain ?? notConfigured();
    const u = await graph<GraphUser>('POST', '/users', {
      displayName,
      mail: email,
      identities: [{ signInType: 'emailAddress', issuer: domain, issuerAssignedId: email }],
      passwordProfile: { password, forceChangePasswordNextSignIn: false },
      passwordPolicies: 'DisablePasswordExpiration',
    });
    return toUser(u!);
  },

  async update(id, { displayName, email }) {
    const patch: Record<string, unknown> = {};
    if (displayName !== undefined) patch.displayName = displayName;
    if (email !== undefined) {
      // Identities are replaced as a whole: keep every identity but the email one.
      const domain = config().graph.tenantDomain ?? notConfigured();
      const cur = await graph<GraphUser>('GET', `/users/${encodeURIComponent(id)}?${SELECT}`);
      const others = (cur?.identities ?? []).filter((i) => i.signInType !== 'emailAddress');
      patch.mail = email;
      patch.identities = [...others, { signInType: 'emailAddress', issuer: domain, issuerAssignedId: email }];
    }
    if (Object.keys(patch).length) await graph('PATCH', `/users/${encodeURIComponent(id)}`, patch);
  },

  async setPassword(id, password) {
    await graph('PATCH', `/users/${encodeURIComponent(id)}`, {
      passwordProfile: { password, forceChangePasswordNextSignIn: false },
    });
  },

  async remove(id) {
    try {
      await graph('DELETE', `/users/${encodeURIComponent(id)}`);
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404)) throw err;
    }
  },
};

let current: Directory | undefined;

/** The account directory; 503 until Graph is configured. */
export function directory(): Directory {
  if (current) return current;
  if (!directoryConfigured()) notConfigured();
  return graphDirectory;
}

/** Tests use an in-memory directory. */
export function setDirectoryForTests(d: Directory | undefined): void {
  current = d;
}

/** True when directory() will work (configured, or replaced in tests). */
export function hasDirectory(): boolean {
  return !!current || directoryConfigured();
}

/** A password External ID accepts: 16 characters with upper, lower, digits and a symbol. */
export function generatePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  const all = upper + lower + digits;
  const group = () => pick(upper) + pick(lower) + pick(digits) + pick(all);
  return `${group()}-${group()}-${group()}-${group()}`.slice(0, 19);
}
