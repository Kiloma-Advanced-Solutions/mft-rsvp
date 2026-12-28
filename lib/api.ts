/**
 * House style for Route Handlers.
 *
 * Every API route in this project returns one of two shapes:
 *
 *   success  ->  the payload, as-is
 *   failure  ->  { error: { message, code?, details? } }
 *
 * Keeping that consistent is what lets the client have a single `fetchJson`
 * helper instead of bespoke error handling at every call site. See
 * `app/api/session/route.ts` for a worked example of the whole pattern.
 *
 * Shared with Client Components, so it must stay free of server-only code.
 * The wrapper that catches a handler's errors and logs them,
 * `withErrorHandling`, is in `lib/apiHandler.ts` for that reason.
 *
 * `./labels.ts` carries its extension so that module can be loaded by the
 * bare-Node self-check through `lib/apiHandler.ts`.
 */

import { withBasePath } from "./basePath.ts";
import { API_ERRORS, requestFailedLabel } from "./labels.ts";

/**
 * Throw this anywhere inside a handler wrapped in `withErrorHandling`.
 *
 * `reason` is for the audit log only: a machine-readable code saying *why*
 * (`full`, `stale`, `closed:draft`, ...) where `code` only says what kind of
 * refusal it was. It is never part of the response -- `withErrorHandling`
 * passes `code` and `details` to `jsonError` and nothing else -- so adding one
 * changes nothing a client sees. Without one, the audit row falls back to
 * `code`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
  readonly reason?: string;

  constructor(
    status: number,
    message: string,
    options?: { code?: string; details?: unknown; reason?: string },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = options?.code;
    this.details = options?.details;
    this.reason = options?.reason;
  }

  static badRequest(message: string, details?: unknown, reason?: string) {
    return new ApiError(400, message, { code: "bad_request", details, reason });
  }

  /**
   * 401: who is asking could not be established (M13-D6, D8). `code` tells the
   * client what to do -- `session_expired` means a new session will fix it,
   * `identity_unavailable` means it will not -- and `reason` says why, for the
   * audit row and never the response. A 403 is different: the person is known
   * and is not allowed.
   */
  static unauthorized(code: "session_expired" | "identity_unavailable", reason: string) {
    const message = code === "session_expired" ? API_ERRORS.sessionExpired : API_ERRORS.identityUnavailable;
    return new ApiError(401, message, { code, reason });
  }

  static forbidden(message = API_ERRORS.forbidden, reason?: string) {
    return new ApiError(403, message, { code: "forbidden", reason });
  }

  static notFound(message = API_ERRORS.notFound, reason?: string) {
    return new ApiError(404, message, { code: "not_found", reason });
  }

  /** The request made sense but conflicts with the current state. */
  static conflict(message: string, reason?: string) {
    return new ApiError(409, message, { code: "conflict", reason });
  }

  /** 415: a POST that did not say it is JSON. See `requireJsonPost` in `lib/apiHandler.ts`. */
  static unsupportedMediaType() {
    return new ApiError(415, API_ERRORS.unsupportedMediaType, { code: "unsupported_media_type" });
  }
}

export function jsonOk<T>(data: T, status = 200): Response {
  return Response.json(data, { status });
}

export function jsonError(
  status: number,
  message: string,
  options?: { code?: string; details?: unknown },
): Response {
  return Response.json(
    { error: { message, code: options?.code, details: options?.details } },
    { status },
  );
}

/** Parses a JSON body, turning malformed input into a 400 rather than a 500. */
export async function readJson<T = unknown>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw ApiError.badRequest(API_ERRORS.invalidJson, undefined, "invalid_json");
  }
}

/**
 * What `fetchJson` throws for a non-2xx response: an ordinary `Error` carrying
 * the server's message, plus the HTTP status. Callers that only show the
 * message need nothing else; one that has to tell "the page was stale" (4xx)
 * from "a service behind the route failed" (5xx) reads `status`.
 *
 * `details` is the failure's `details` exactly as the server sent it -- for the
 * event form, its field errors. It is untrusted shape, so a caller that reads
 * it checks it first; `undefined` when the response carried none. `code` is
 * the failure's `code` (`forbidden`, `identity_unavailable`, ...), so a 401
 * can be told from a 403 without parsing the message.
 */
export class RequestError extends Error {
  readonly status: number;
  readonly details?: unknown;
  readonly code?: string;

  constructor(status: number, message: string, details?: unknown, code?: string) {
    super(message);
    this.name = "RequestError";
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

/** What `fetchJson` needs from the browser for an expired session; replaced in the self-check. */
export type SessionExpiryHandler = () => void;

/** Reloads the page: it then asks for a session the way any page does. */
const reloadPage: SessionExpiryHandler = () => {
  window.location.reload();
};

/**
 * Client-side counterpart. Unwraps the success payload, or throws a
 * `RequestError` carrying the server's message so a component can show it
 * directly.
 *
 * An expired session (401 `session_expired`, M13-D8) is the one failure it
 * handles itself: it reloads the page, and the promise it returned never
 * settles, so the caller shows no error and stays "pending" until the page
 * goes away. It never sends the request again -- the server refused before
 * writing anything, and after the reload the person repeats the action if
 * they still want it. Every other failure, including a 401
 * `identity_unavailable` (a new session would not fix it) and a 403 (the
 * person is known and not allowed), is thrown as before.
 *
 * `path` is an app path -- `/api/events/…` -- never a full URL or one that
 * already carries the base path. A browser `fetch` is not prefixed by Next, so
 * this is where the board's base path is added, once (M13 S6,
 * `lib/basePath.ts`).
 */
export async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  onSessionExpired: SessionExpiryHandler = reloadPage,
): Promise<T> {
  const response = await fetch(withBasePath(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error = (
      payload as { error?: { message?: string; details?: unknown; code?: string } } | null
    )?.error;
    const code = typeof error?.code === "string" ? error.code : undefined;
    if (response.status === 401 && code === "session_expired") {
      onSessionExpired();
      return new Promise<never>(() => {});
    }
    const message = error?.message ?? requestFailedLabel(response.status);
    throw new RequestError(response.status, message, error?.details, code);
  }

  return payload as T;
}
