/**
 * Where a page goes when nobody can be identified, and the proxy's one rule
 * about it (M13 S2, decisions M13-D6 and D9).
 *
 * Deliberately NOT `server-only`, and free of secrets and of anything that
 * reads the database: `proxy.ts` imports it, and a proxy bundle is not built
 * for React's server environment, where `server-only` resolves to a no-op.
 * Nothing here decides who anyone is.
 *
 * THE TWO PAGES. `/unauthorized` and `/server-error` render outside the
 * board's frame (`app/(board)/layout.tsx`) and never read the session, so
 * sending someone there cannot loop back here.
 *
 * UNTIL S3. There is no sign-in yet: S3 adds `/api/user`, which starts a
 * session for whoever IIS authenticated. Until then a page that finds no
 * valid session goes to `/unauthorized`, and `MISSING_SESSION_TARGET` is the
 * one constant S3 changes to send it to sign-in instead.
 */

export const SESSION_COOKIE = "eb_session";

export const UNAUTHORIZED_PATH = "/unauthorized";
export const SERVER_ERROR_PATH = "/server-error";

/** Why `/unauthorized` was reached; the only values its `reason` may carry. */
export type UnauthorizedReason = "session_expired" | "identity_unavailable";

const UNAUTHORIZED_REASONS: ReadonlySet<string> = new Set<UnauthorizedReason>([
  "session_expired",
  "identity_unavailable",
]);

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * True only on a development server (`next dev`). Unset, misspelt or anything
 * else counts as production -- the direction that refuses rather than allows.
 */
export function isDevelopment(env: Environment = process.env): boolean {
  return env.NODE_ENV === "development";
}

/** `/unauthorized?reason=…`: a fixed code, never anything taken from the request. */
export function unauthorizedPath(reason: UnauthorizedReason): string {
  return `${UNAUTHORIZED_PATH}?reason=${reason}`;
}

/** The page's `reason` parameter, if it is one of the known codes. */
export function parseUnauthorizedReason(value: unknown): UnauthorizedReason | null {
  return typeof value === "string" && UNAUTHORIZED_REASONS.has(value) ? (value as UnauthorizedReason) : null;
}

/** Where a page request with no session is sent. S3: the sign-in route. */
export const MISSING_SESSION_TARGET = unauthorizedPath("session_expired");

/** Paths that must render with no session at all. */
const OPEN_PAGES = [UNAUTHORIZED_PATH, SERVER_ERROR_PATH];

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * The proxy's redirect (M13-D6): in production, a page request that carries
 * no session cookie at all is sent to `MISSING_SESSION_TARGET` before any
 * page code runs. Returns the target, or `null` to let the request through.
 *
 * A convenience, not a check. A cookie that is present is never judged here
 * -- the page verifies it -- and every API path passes untouched, so an API
 * answers `401` itself and never redirects. Development has its no-cookie
 * fallback (M13-D-S2-1), so it is never redirected.
 */
export function missingSessionRedirect(request: {
  method: string;
  pathname: string;
  hasSessionCookie: boolean;
  development: boolean;
}): string | null {
  if (request.development || request.hasSessionCookie) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (isUnder(request.pathname, "/api")) return null;
  if (OPEN_PAGES.some((path) => isUnder(request.pathname, path))) return null;
  return MISSING_SESSION_TARGET;
}
