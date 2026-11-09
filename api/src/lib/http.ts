import functions, { type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { z, ZodError } from 'zod';
import { authenticate } from './auth.js';
import { HttpError, notFound } from './errors.js';
import { portalSessionValid } from './instructor-key.js';
import { ensureUser, type CurrentUser } from './users.js';

// @azure/functions is CommonJS; Node's ESM loader only sees some of its named exports.
const { app, HttpRequest: Request } = functions;

/**
 * Who may call an endpoint:
 * - public: anyone
 * - user: any signed-in account (acting as a student)
 * - instructor: an instructor with an unlocked instructor portal (X-Portal-Session header),
 *   or an admin, who never needs a key (Ken's QA feedback, 2026-10-19)
 * - admin: an admin account
 */
export type Access = 'public' | 'user' | 'instructor' | 'admin';

export interface Ctx {
  req: HttpRequest;
  log: InvocationContext;
  /** Set for every access level except public. */
  user: CurrentUser;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Parses and validates the JSON body. */
  body<S extends z.ZodType>(schema: S): Promise<z.infer<S>>;
}

/** A handler's return value: data (200 JSON), a Reply, or nothing (204). */
export class Reply {
  constructor(
    readonly status: number,
    readonly data?: unknown,
  ) {}
}
export const created = (data: unknown) => new Reply(201, data);

/** A file instead of JSON, e.g. a profile photo. Never cached by shared caches. */
export class FileReply {
  constructor(
    readonly data: Buffer,
    readonly contentType: string,
  ) {}
}

type Handler = (ctx: Ctx) => Promise<unknown>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Endpoint = { access: Access; handler: Handler };
type Endpoints = Partial<Record<Method, Endpoint>>;

export const PORTAL_HEADER = 'x-portal-session';
/** The invite code a brand-new account signs up with. */
export const ACCESS_CODE_HEADER = 'x-access-code';
/** An instructor's invitation token, which also lets a new account sign up (IN1). */
export const INVITE_HEADER = 'x-invite-token';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A route parameter that must be a UUID; anything else is a 404. */
export function id(ctx: Ctx, name = 'id'): string {
  const v = ctx.params[name];
  if (!v || !UUID.test(v)) throw notFound();
  return v;
}

function json(status: number, data: unknown): HttpResponseInit {
  return data === undefined ? { status } : { status, jsonBody: data };
}

function errorResponse(err: unknown, log: InvocationContext): HttpResponseInit {
  if (err instanceof HttpError) {
    return json(err.status, { error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof ZodError) {
    return json(400, { error: { code: 'invalid_request', message: 'The request is not valid', details: err.issues } });
  }
  const pgCode = (err as { code?: string }).code;
  if (pgCode === '23505') return json(409, { error: { code: 'conflict', message: 'That already exists' } });
  if (pgCode === '23503' || pgCode === '23514' || pgCode === '22P02') {
    return json(400, { error: { code: 'invalid_request', message: 'The request refers to something that is not valid' } });
  }
  log.error(err);
  return json(500, { error: { code: 'internal', message: 'Something went wrong' } });
}

async function authorize(access: Access, req: HttpRequest): Promise<CurrentUser | undefined> {
  if (access === 'public') return undefined;
  const user = await ensureUser(await authenticate(req.headers), {
    accessCode: req.headers.get(ACCESS_CODE_HEADER) ?? undefined,
    inviteToken: req.headers.get(INVITE_HEADER) ?? undefined,
  });
  if (user.blockedReason === 'under_18') {
    throw new HttpError(403, 'account_blocked', 'BluGreen AI is for adults 18 and over.');
  }
  if (access === 'admin' && !user.roles.has('admin')) throw new HttpError(403, 'forbidden', 'Admins only');
  if (access === 'instructor' && !user.roles.has('admin')) {
    if (!user.roles.has('instructor')) throw new HttpError(403, 'not_instructor', 'This account is not an instructor');
    if (!(await portalSessionValid(user.id, req.headers.get(PORTAL_HEADER) ?? undefined))) {
      throw new HttpError(403, 'instructor_portal_locked', 'Enter your instructor key to open the instructor portal');
    }
  }
  return user;
}

function dispatch(endpoints: Endpoints) {
  return async (req: HttpRequest, log: InvocationContext): Promise<HttpResponseInit> => {
    const endpoint = endpoints[req.method as Method];
    if (!endpoint) return json(405, { error: { code: 'method_not_allowed', message: 'Method not allowed' } });
    try {
      const user = await authorize(endpoint.access, req);
      const ctx: Ctx = {
        req,
        log,
        user: user as CurrentUser,
        params: req.params,
        query: req.query,
        async body(schema) {
          let raw: unknown = {};
          try {
            const text = await req.text();
            if (text.trim()) raw = JSON.parse(text);
          } catch {
            throw new HttpError(400, 'invalid_json', 'The body must be JSON');
          }
          return schema.parse(raw);
        },
      };
      const result = await endpoint.handler(ctx);
      if (result instanceof Reply) return json(result.status, result.data);
      if (result instanceof FileReply) {
        return {
          status: 200,
          body: result.data,
          headers: { 'Content-Type': result.contentType, 'Cache-Control': 'private, max-age=300' },
        };
      }
      return result === undefined ? { status: 204 } : json(200, result);
    } catch (err) {
      return errorResponse(err, log);
    }
  };
}

interface Registered {
  name: string;
  pattern: RegExp;
  keys: string[];
  handle: ReturnType<typeof dispatch>;
}

/** Every route, for tests to call without the Functions host. */
export const routes: Registered[] = [];

function compile(template: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const source = template.replace(/\{(\w+)(?::[^}]*)?\}/g, (_, k: string) => {
    keys.push(k);
    return '([^/]+)';
  });
  return { pattern: new RegExp(`^${source}$`), keys };
}

/** Registers one route template; each method has its own access level. */
export function route(name: string, template: string, endpoints: Endpoints): void {
  const handle = dispatch(endpoints);
  app.http(name, {
    route: template,
    methods: Object.keys(endpoints) as Method[],
    authLevel: 'anonymous',
    handler: handle,
  });
  routes.push({ name, ...compile(template), handle });
}

/** Test helper: calls the route matching method and path ("me/lessons/…", no /api prefix). */
export async function invoke(
  method: Method,
  path: string,
  opts: { headers?: Record<string, string>; body?: unknown; raw?: { data: Buffer; contentType: string } } = {},
): Promise<{ status: number; body: any; headers?: Record<string, string> }> {
  const [pathname, search = ''] = path.split('?');
  // Literal routes win over parameterized ones, like the Functions host.
  const candidates = [...routes].sort((a, b) => a.keys.length - b.keys.length);
  for (const r of candidates) {
    const m = r.pattern.exec(pathname);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const req = new Request({
      method,
      url: `http://localhost/api/${pathname}${search ? `?${search}` : ''}`,
      headers: { 'content-type': opts.raw?.contentType ?? 'application/json', ...opts.headers },
      params,
      body: opts.raw
        ? { bytes: opts.raw.data }
        : opts.body === undefined
          ? undefined
          : { string: JSON.stringify(opts.body) },
    });
    const res = await r.handle(req, { error: console.error, log: () => {} } as unknown as InvocationContext);
    return {
      status: res.status ?? 200,
      body: 'jsonBody' in res ? res.jsonBody : res.body,
      headers: res.headers as Record<string, string> | undefined,
    };
  }
  return { status: 404, body: undefined };
}
