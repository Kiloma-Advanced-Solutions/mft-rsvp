/**
 * The session cookie: its name and attributes (M13 S2, decisions M13-D5 and
 * D7). SERVER ONLY.
 *
 *   HttpOnly   the browser's JavaScript cannot read it, so a script injected
 *              into a page cannot steal the token.
 *   SameSite   `Lax`: sent when a person follows a link to the board, not on a
 *              form or `fetch` another site sends to it.
 *   Path       the base path (`/MFT_EventsBoard` in the organization), or `/`
 *              without one (M13 S6, `cookiePath` in `lib/basePath.ts`), so
 *              the cookie is never sent to another application on the
 *              same host.
 *   Max-Age    3600, the token's own lifetime, so cookie and token expire
 *              together.
 *   Secure     only when `EVENTS_APP_BASE_URL` is `https`: the board is served
 *              over HTTP for now, and a `Secure` cookie would never come back.
 *
 * The cookie this replaced, `eb_persona`, held a bare user id that anyone
 * could edit. It is ignored, and deleted whenever a session is issued.
 */

import "server-only";

import { cookiePath } from "../basePath.ts";
import { SESSION_TTL_SECONDS } from "./token.ts";

/** The cookie's name; defined beside the proxy's rule in `./routes.ts`. */
export { SESSION_COOKIE } from "./routes.ts";

/** The unsigned persona cookie from before M13. Read by nothing. */
export const LEGACY_PERSONA_COOKIE = "eb_persona";

type Environment = Readonly<Record<string, string | undefined>>;

/** True when the application's configured address is `https`. */
function servedOverHttps(env: Environment): boolean {
  const raw = env.EVENTS_APP_BASE_URL?.trim();
  if (!raw) return false;
  try {
    return new URL(raw).protocol === "https:";
  } catch {
    return false;
  }
}

/** The attributes the session cookie is set with; `basePath` is the build's. */
export function sessionCookieOptions(env: Environment = process.env, basePath?: string) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: cookiePath(basePath),
    maxAge: SESSION_TTL_SECONDS,
    secure: servedOverHttps(env),
  } as const;
}

/**
 * The redirect-loop guard of organizational sign-in (M13 S3). `/api/user`
 * counts here the sessions it has issued to this browser, each within a
 * minute of the one before -- every sign-in renews the cookie's 60 seconds, so
 * the count lapses a minute after the last one. A fourth in such a run means
 * the session is not coming back --
 * a browser refusing the cookie, or instances that do not share the secret --
 * and the person is shown `/unauthorized?reason=session_not_stored` instead of
 * being bounced back to sign-in forever.
 *
 * It holds a small count and nothing else. Deliberately never `Secure`, so
 * that the misconfiguration that makes a browser drop the session cookie over
 * plain HTTP -- `Secure` -- does not make it drop this one too.
 *
 * Its path is the session cookie's: the base path, or `/` without one (M13
 * S6, a change from S3's `Path=/`, approved so that none of the board's
 * cookies reaches other applications on the same host). Both paths come from
 * the one build-time setting that also decides where Next serves the app, and
 * the start-up guard keeps that setting the same at build and start, so the
 * browser is sent both cookies on every board request or neither. What the
 * guard cannot catch, before and after this change: a browser that keeps no
 * cookies at all -- it then loops until the browser's own redirect limit.
 */
export const SIGN_IN_ATTEMPTS_COOKIE = "eb_signin";

/** Sessions issued in a row, each within a minute of the last, before sign-in stops trying. */
export const MAX_SIGN_IN_ATTEMPTS = 3;

/** The attributes the loop guard is set with; `basePath` is the build's. */
export function signInAttemptsCookieOptions(basePath?: string) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: cookiePath(basePath),
    maxAge: 60,
    secure: false,
  } as const;
}
