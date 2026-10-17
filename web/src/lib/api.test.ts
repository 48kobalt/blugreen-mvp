import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ accessToken: vi.fn(async () => 'token-123') }));

const { api, ApiError, qs } = await import('./api');
const { portalSession, setPortalSession } = await import('./portal');

function reply(status: number, body?: unknown) {
  return vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));
}

describe('api', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('sends the access token and the instructor portal session', async () => {
    setPortalSession({ token: 'portal-1', expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const fetch = reply(200, { ok: true });
    vi.stubGlobal('fetch', fetch);
    await expect(api.get('instructor/students')).resolves.toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/instructor/students');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer token-123', 'X-Portal-Session': 'portal-1' });
  });

  it('turns error bodies into ApiError', async () => {
    vi.stubGlobal('fetch', reply(403, { error: { code: 'wrong_instructor_key', message: 'That key is not right.', details: { attemptsRemaining: 4 } } }));
    const err = await api.post('portal/instructor', { key: '000000' }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, code: 'wrong_instructor_key', details: { attemptsRemaining: 4 } });
  });

  it('forgets the portal session when the API says it ended', async () => {
    setPortalSession({ token: 'portal-1', expiresAt: new Date(Date.now() + 60_000).toISOString() });
    vi.stubGlobal('fetch', reply(403, { error: { code: 'instructor_portal_locked', message: 'Enter your key' } }));
    await expect(api.get('instructor/profile')).rejects.toBeInstanceOf(ApiError);
    expect(portalSession()).toBeNull();
  });

  it('ignores an expired portal session', () => {
    setPortalSession({ token: 'old', expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(portalSession()).toBeNull();
  });

  it('returns undefined for 204', async () => {
    vi.stubGlobal('fetch', reply(204));
    await expect(api.del('portal/instructor')).resolves.toBeUndefined();
  });

  it('builds query strings without empty values', () => {
    expect(qs({ q: 'mi ke', status: '' })).toBe('?q=mi+ke');
    expect(qs({})).toBe('');
  });
});
