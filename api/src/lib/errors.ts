/** An error the API returns as { error: { code, message } } with this status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Not found') => new HttpError(404, 'not_found', what);
export const forbidden = (why = 'Not allowed') => new HttpError(403, 'forbidden', why);
export const conflict = (why: string) => new HttpError(409, 'conflict', why);
