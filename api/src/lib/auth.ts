import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { config } from './config.js';
import { HttpError } from './errors.js';

/** Who the caller is, according to their External ID access token. */
export interface Identity {
  externalId: string;
  email?: string;
  name?: string;
}

interface Verifier {
  issuer: string;
  keys: JWTVerifyGetKey;
}

let verifier: Promise<Verifier> | undefined;

async function discover(authority: string): Promise<Verifier> {
  // External ID publishes its issuer and signing keys in the OpenID configuration.
  const res = await fetch(`${authority}/v2.0/.well-known/openid-configuration`);
  if (!res.ok) throw new Error(`OpenID configuration returned ${res.status}`);
  const meta = (await res.json()) as { issuer: string; jwks_uri: string };
  return { issuer: meta.issuer, keys: createRemoteJWKSet(new URL(meta.jwks_uri)) };
}

function getVerifier(): Promise<Verifier> {
  if (verifier) return verifier;
  const { authority } = config().auth;
  if (!authority) throw new HttpError(503, 'auth_not_configured', 'Sign-in is not configured yet (AUTH_AUTHORITY)');
  verifier = discover(authority).catch((err) => {
    verifier = undefined;
    throw err;
  });
  return verifier;
}

/** Tests sign their own tokens. */
export function setVerifierForTests(v: Verifier | undefined): void {
  verifier = v ? Promise.resolve(v) : undefined;
}

function header(headers: Headers, name: string): string | undefined {
  return headers.get(name) ?? undefined;
}

/** Reads and verifies the bearer token. Throws 401 when it is missing or invalid. */
export async function authenticate(headers: Headers): Promise<Identity> {
  const c = config().auth;

  if (c.devBypass) {
    // Local only: "X-Dev-User: <id>|<email>|<name>".
    const dev = header(headers, 'x-dev-user');
    if (dev) {
      const [externalId, email, name] = dev.split('|');
      if (externalId) return { externalId, email: email || undefined, name: name || undefined };
    }
  }

  const auth = header(headers, 'authorization');
  const token = auth?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in first');
  if (c.audiences.length === 0) {
    throw new HttpError(503, 'auth_not_configured', 'Sign-in is not configured yet (AUTH_AUDIENCE)');
  }

  const v = await getVerifier();
  let payload;
  try {
    ({ payload } = await jwtVerify(token, v.keys, {
      issuer: v.issuer,
      audience: c.audiences,
      algorithms: ['RS256'],
      clockTolerance: 60,
    }));
  } catch {
    throw new HttpError(401, 'invalid_token', 'Your sign-in has expired or is not valid');
  }

  if (c.requiredScope) {
    const scopes = String(payload.scp ?? '').split(' ');
    if (!scopes.includes(c.requiredScope)) throw new HttpError(403, 'missing_scope', 'Token lacks the API scope');
  }

  const externalId = (payload.oid ?? payload.sub) as string | undefined;
  if (!externalId) throw new HttpError(401, 'invalid_token', 'Token has no subject');

  const emails = payload.emails as string[] | undefined;
  const preferred = payload.preferred_username as string | undefined;
  const email =
    (payload.email as string | undefined) ?? emails?.[0] ?? (preferred?.includes('@') ? preferred : undefined);

  return { externalId, email: email?.toLowerCase(), name: payload.name as string | undefined };
}
