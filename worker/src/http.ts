export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'TEXT_TOO_LONG'
  | 'ORIGIN_NOT_ALLOWED'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'RATE_LIMITED'
  | 'AI_QUOTA_EXCEEDED'
  | 'AI_TIMEOUT'
  | 'AI_BLOCKED'
  | 'AI_INVALID_OUTPUT'
  | 'AI_UPSTREAM_ERROR'
  | 'SERVER_MISCONFIGURED'
  | 'INTERNAL_ERROR';

/** Błąd z kodem HTTP i komunikatem po polsku, bezpiecznym do pokazania użytkownikowi. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ErrorBody {
  error: { code: ErrorCode; message: string };
}

export function jsonResponse(body: unknown, status: number, headers: HeadersInit = {}): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
  responseHeaders.set('Cache-Control', 'no-store');
  responseHeaders.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

export function errorResponse(error: ApiError, headers: HeadersInit = {}): Response {
  const body: ErrorBody = { error: { code: error.code, message: error.message } };
  return jsonResponse(body, error.status, headers);
}
