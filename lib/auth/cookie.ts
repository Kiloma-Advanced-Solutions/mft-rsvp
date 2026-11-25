/**
 * The session cookie: its name and attributes (M13 S2, decisions M13-D5 and
 * D7). SERVER ONLY.
 *
 *   HttpOnly   the browser's JavaScript cannot read it, so a script injected
 *              into a page cannot steal the token.
 *   SameSite   `Lax`: sent when a person follows a link to the board, not on a
 *              form or `fetch` another site sends to it.
 *   Path       `/` until S6 serves the board under `/MFT_Events`; this
 *              constant is the one place that changes.
 *   Max-Age    3600, the token's own lifetime, so cookie and token expire
 *              together.
 *   Secure     only when `EVENTS_APP_BASE_URL` is `https`: the board is served
 *              over HTTP for now, and a `Secure` cookie would never come back.
 *
 * The cookie this replaced, `eb_persona`, held a bare user id that anyone
 * could edit. It is ignored, and deleted whenever a session is issued.
 */

import "server-only";

import { SESSION_TTL_SECONDS } from "./token.ts";

/** The cookie's name; defined beside the proxy's rule in `./routes.ts`. */
export { SESSION_COOKIE } from "./routes.ts";

/** The unsigned persona cookie from before M13. Read by nothing. */
export const LEGACY_PERSONA_COOKIE = "eb_persona";

const SESSION_COOKIE_PATH = "/";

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

/** The attributes the session cookie is set with. */
export function sessionCookieOptions(env: Environment = process.env) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: SESSION_COOKIE_PATH,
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
 * It holds a small count and nothing else. Deliberately simpler than the
 * session cookie: `Path=/` and never `Secure`, so that the very
 * misconfigurations that make a browser drop the session cookie -- `Secure`
 * over plain HTTP, a path that does not match -- do not make it drop this one
 * too.
 */
export const SIGN_IN_ATTEMPTS_COOKIE = "eb_signin";

/** Sessions issued in a row, each within a minute of the last, before sign-in stops trying. */
export const MAX_SIGN_IN_ATTEMPTS = 3;

/** The attributes the loop guard is set with. */
export function signInAttemptsCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60,
    secure: false,
  } as const;
}
