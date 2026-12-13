import { savedAccessCode } from './access-code';
import { accessToken } from './auth';
import { savedInvite } from './invite';
import { config } from './config';
import { portalSession, setPortalSession } from './portal';

/** An error answer from the API: { error: { code, message, details } }. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function headers(): Promise<Record<string, string>> {
  const h: Record<string, string> = { Accept: 'application/json' };
  if (config.devUser) h['X-Dev-User'] = config.devUser;
  else h.Authorization = `Bearer ${await accessToken()}`;
  const portal = portalSession();
  if (portal) h['X-Portal-Session'] = portal;
  const code = savedAccessCode();
  if (code) h['X-Access-Code'] = code;
  const invite = savedInvite();
  if (invite) h['X-Invite-Token'] = invite;
  return h;
}

/**
 * Calls /api/<path> and returns the JSON body (undefined for 204). timeoutMs gives up waiting
 * (REL-01) with an ApiError whose code is 'timeout'.
 */
export async function request<T>(method: Method, path: string, body?: unknown, opts: { timeoutMs?: number } = {}): Promise<T> {
  const h = await headers();
  if (body !== undefined) h['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError(0, 'timeout', 'This is taking longer than usual. Check your connection and try again.');
    }
    throw new ApiError(0, 'network', 'Cannot reach BluGreen. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => undefined);
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    const err = new ApiError(res.status, e?.code ?? 'http_error', e?.message ?? `Request failed (${res.status})`, e?.details);
    // The instructor session ended (expired, reset or locked elsewhere): ask for the key again.
    if (err.code === 'instructor_portal_locked') setPortalSession(null);
    throw err;
  }
  return data as T;
}

/** A file from the API (e.g. a photo), fetched with the sign-in token. */
export async function fetchBlob(path: string): Promise<Blob> {
  const res = await fetch(`/api/${path}`, { headers: await headers() });
  if (!res.ok) throw new ApiError(res.status, 'http_error', `Request failed (${res.status})`);
  return res.blob();
}

/** Sends a file as the request body (e.g. a profile photo). */
export async function putBlob<T>(path: string, blob: Blob): Promise<T> {
  const h = await headers();
  h['Content-Type'] = blob.type;
  const res = await fetch(`/api/${path}`, { method: 'PUT', headers: h, body: blob });
  const data = await res.json().catch(() => undefined);
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
    throw new ApiError(res.status, e?.code ?? 'http_error', e?.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, opts?: { timeoutMs?: number }) => request<T>('POST', path, body ?? {}, opts),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T = void>(path: string) => request<T>('DELETE', path),
};

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}
