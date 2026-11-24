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
