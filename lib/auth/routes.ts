/**
 * Where a request goes when nobody can be identified, and the proxy's one rule
 * about it (M13 S2 and S3; decisions M13-D6, D7 and D9).
 *
 * Deliberately NOT `server-only`, and free of secrets and of anything that
 * reads the database: `proxy.ts` imports it, and a proxy bundle is not built
 * for React's server environment, where `server-only` resolves to a no-op.
 * Nothing here decides who anyone is.
 *
 * THE DESTINATIONS.
 *   - `/api/user` -- organizational sign-in (S3). In the `iis` and `local`
 *     authentication modes (`./mode.ts`, M15), a page that has no session, or
 *     whose session ran out or was refused, goes here, and comes back signed
 *     in as whoever IIS authenticated -- or, in `local` mode, as the
 *     configured username.
 *   - `/unauthorized` and `/server-error` -- render outside the board's frame
 *     (`app/(board)/layout.tsx`) and never read the session, so reaching them
 *     cannot loop back into a check.
 *
 * PERSONAS. In `personas` mode -- only ever on a development server -- a page
 * with no session goes to `/unauthorized`, which offers the development
 * personas; there is no silent default persona (M13 S3, C1). Since M15 that
 * is decided by the mode, not by `next dev`: a development server in `iis`
 * mode signs in through IIS like any other.
 */

import { hasBasePath } from "../basePath.ts";

export const SESSION_COOKIE = "eb_session";

export const SIGN_IN_PATH = "/api/user";
export const UNAUTHORIZED_PATH = "/unauthorized";
export const SERVER_ERROR_PATH = "/server-error";

/** Where a person lands when there is nowhere better to return to. */
export const DEFAULT_RETURN_PATH = "/events";

/**
 * Why `/unauthorized` was reached; the only values its `reason` may carry.
 *
 *   no_session            personas mode only: no session cookie at all
 *   session_expired       personas mode only: a session that was refused
 *   identity_unavailable  no usable identity from IIS; signing in cannot fix it
 *   not_eligible          sign-in refused: not an active People user with a
 *                         username this application accepts
 *   session_not_stored    sign-in kept happening and the session never came
 *                         back -- the browser is not keeping the cookie
 */
export type UnauthorizedReason =
  | "no_session"
  | "session_expired"
  | "identity_unavailable"
  | "not_eligible"
  | "session_not_stored";

const UNAUTHORIZED_REASONS: ReadonlySet<string> = new Set<UnauthorizedReason>([
  "no_session",
  "session_expired",
  "identity_unavailable",
  "not_eligible",
  "session_not_stored",
]);

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * True only on a development server (`next dev`). Unset, misspelt or anything
 * else counts as production -- the direction that refuses rather than allows.
 * Since M15 it decides only whether the development-only authentication modes
 * may run at all (`./mode.ts`); which mode runs is configuration.
 *
 * Two conditions, because the run-time value alone is not enough: `next start`
 * keeps a `NODE_ENV=development` it finds in its environment (it only warns),
 * so a production build started that way would offer the personas and accept
 * a request with no IIS identity (verified in Next 16.3.1, M13 final review
 * I1). `builtForDevelopment()` is the build's own answer, which that setting
 * cannot change.
 */
export function isDevelopment(env: Environment = process.env): boolean {
  return builtForDevelopment() && env.NODE_ENV === "development";
}

/**
 * False in anything `next build` produced. Next replaces this exact expression,
 * `process.env.NODE_ENV`, with the literal mode of the build -- "production"
 * for `next build`, "development" for `next dev` -- in every bundle, server and
 * proxy included (`next/dist/build/define-env.js`), so in a production build
 * this is `"production" !== "production"`. Outside a Next bundle, in the
 * bare-Node self-checks, it is an ordinary read of the variable.
 */
function builtForDevelopment(): boolean {
  return process.env.NODE_ENV !== "production";
}

/** `/unauthorized?reason=…`: a fixed code, never anything taken from the request. */
export function unauthorizedPath(reason: UnauthorizedReason): string {
  return `${UNAUTHORIZED_PATH}?reason=${reason}`;
}

/** The page's `reason` parameter, if it is one of the known codes. */
export function parseUnauthorizedReason(value: unknown): UnauthorizedReason | null {
  return typeof value === "string" && UNAUTHORIZED_REASONS.has(value) ? (value as UnauthorizedReason) : null;
}

/** Paths that must render with no session at all. */
const OPEN_PAGES = [UNAUTHORIZED_PATH, SERVER_ERROR_PATH];

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Longest `returnTo` accepted; anything longer returns to the board. */
const MAX_RETURN_LENGTH = 1024;

/** A placeholder origin for parsing; never part of a result. */
const PARSE_ORIGIN = "http://events-board.invalid";

/**
 * A path inside the application that sign-in may send the person back to, or
 * `DEFAULT_RETURN_PATH`. Never an absolute URL, a scheme-relative `//host`, a
 * backslash trick, an API route or one of the no-session pages -- so the
 * value, which arrives in a query string anyone can write, cannot redirect
 * anywhere else.
 *
 * It is an app path, without the base path (M13 S6): the sign-in route adds
 * the prefix once, with `withBasePath`. A value that already starts with the
 * prefix (`/MFT_EventsBoard/events/…`) is refused here, at the input boundary, and
 * returns to the board -- never prefixed a second time. The proxy builds the
 * value from Next's own pathname, which never carries the prefix.
 */
export function safeReturnPath(value: unknown, basePath?: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_RETURN_LENGTH) return DEFAULT_RETURN_PATH;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return DEFAULT_RETURN_PATH;
  // Control characters, including tabs and newlines browsers strip silently.
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return DEFAULT_RETURN_PATH;
  }
  let url: URL;
  try {
    url = new URL(value, PARSE_ORIGIN);
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  if (url.origin !== PARSE_ORIGIN) return DEFAULT_RETURN_PATH;
  // The result is re-checked after parsing, because it is the normalized path
  // that reaches `Location`: dot segments collapse, so `/.//evil.example`,
  // `/a/..//evil.example` or `/%2e//evil.example` all become `//evil.example`,
  // which a browser reads as another host.
  const result = `${url.pathname}${url.search}`;
  if (!result.startsWith("/") || result.startsWith("//") || result.includes("\\")) return DEFAULT_RETURN_PATH;
  if (isUnder(url.pathname, "/api") || OPEN_PAGES.some((path) => isUnder(url.pathname, path))) return DEFAULT_RETURN_PATH;
  if (hasBasePath(url.pathname, basePath)) return DEFAULT_RETURN_PATH;
  return result;
}

/**
 * The request header in which the proxy tells a page its own path, as an app
 * path with its query: a page cannot read it while it renders, and a refused
 * one needs it to come back after signing in. The proxy always sets it,
 * replacing whatever the client sent, and `safeReturnPath` checks it again
 * like any other `returnTo`: it only ever says where to go, never who asks.
 */
export const REQUEST_PATH_HEADER = "x-request-path";

/**
 * True when the browser is loading a page, as opposed to a script fetching one
 * -- Next's client-side navigation, `router.refresh()` or a prefetch. A browser
 * asks for `text/html` when it loads a page; `fetch` asks for anything. A
 * request that does not say counts as a page load, which is the direction that
 * still reaches sign-in.
 */
export function isPageLoad(accept: string | null): boolean {
  return accept === null || accept.trim() === "" || accept.includes("text/html");
}

/**
 * True when Next's client reached sign-in by navigating or refreshing, which
 * goes on as a page load (`loadAsPage`). A prefetch does not count: it signs in
 * and renews the session, as it always has, so a person who has been filling in
 * a form for longer than the session lasts can often still save it. Only a
 * route handler can ask this; Next hides these headers from the proxy.
 */
export function needsPageLoad(headers: Headers): boolean {
  return headers.get("rsc") === "1" && !headers.has("next-router-prefetch");
}

/**
 * The answer to a script's request that needs sign-in: nothing, instead of a
 * redirect (M13, 2026-12-23).
 *
 * Sign-in is a chain of redirects, and Next's client cannot follow one under
 * the public prefix (`lib/basePath.ts`): Next checks each hop's `_rsc` against
 * its headers, a browser following a redirect loses `_rsc`, and Next's
 * correction has no prefix. Given an answer that is not a page, Next's client
 * loads the address as a document instead, once, and that load signs in and
 * comes back like any other. A prefetch is simply dropped. Only GET and HEAD
 * page requests come here, so nothing that writes is ever repeated.
 *
 * An empty 204 and not a 401: IIS may add its own login challenge to a 401 when
 * it authenticates with Windows, and a browser could answer that with a prompt.
 */
export function loadAsPage(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

/** `/api/user`, carrying where to come back to when that is not the board. */
export function signInPath(returnTo?: string): string {
  const path = safeReturnPath(returnTo);
  return path === DEFAULT_RETURN_PATH ? SIGN_IN_PATH : `${SIGN_IN_PATH}?returnTo=${encodeURIComponent(path)}`;
}

/**
 * Where a page with no session is sent. Personas mode (`personasEnabled()`):
 * the persona choice on `/unauthorized`. Every other mode: sign-in, which
 * returns to `returnTo`.
 */
export function missingSessionTarget(personas: boolean, returnTo?: string): string {
  return personas ? unauthorizedPath("no_session") : signInPath(returnTo);
}

/**
 * The proxy's redirect (M13-D6): a page request that carries no session
 * cookie at all is sent to `missingSessionTarget` before any page code runs.
 * Returns the target, or `null` to let the request through.
 *
 * A convenience, not a check. A cookie that is present is never judged here
 * -- the page verifies it -- and every API path passes untouched, so an API
 * answers `401` itself and never redirects.
 */
export function missingSessionRedirect(request: {
  method: string;
  pathname: string;
  search?: string;
  hasSessionCookie: boolean;
  personas: boolean;
}): string | null {
  if (request.hasSessionCookie) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (isUnder(request.pathname, "/api")) return null;
  if (OPEN_PAGES.some((path) => isUnder(request.pathname, path))) return null;
  return missingSessionTarget(request.personas, `${request.pathname}${request.search ?? ""}`);
}

/**
 * The proxy's other redirect: an app path that ends in `/` is sent to the same
 * path without it. Returns the target, query kept, or `null` to let the request
 * through.
 *
 * This is Next's own rule, with its own redirect turned off
 * (`skipTrailingSlashRedirect` in `next.config.ts`), because Next answers it
 * before the proxy runs and knows no public prefix. As there, it holds for
 * every method and for the API: the caller's 308 keeps method and body.
 *
 * The root is left alone. So is what `withBasePath` refuses -- a doubled slash,
 * a backslash, a path that already has the prefix -- so nothing here can throw,
 * name another host or redirect twice.
 */
export function trailingSlashRedirect(request: { pathname: string; search?: string }, basePath?: string): string | null {
  const { pathname } = request;
  if (pathname === "/" || !pathname.endsWith("/")) return null;
  if (!pathname.startsWith("/") || pathname.includes("//") || pathname.includes("\\")) return null;
  if (hasBasePath(pathname, basePath)) return null;
  // Next encodes a backslash in the query before it calls the proxy, but that is
  // its own business; `withBasePath` refuses a raw one, so this does not rely on it.
  return `${pathname.slice(0, -1)}${(request.search ?? "").replace(/\\/g, "%5C")}`;
}
