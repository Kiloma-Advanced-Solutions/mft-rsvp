/**
 * What a page does when the session check refuses (M13 S2 and S3; decisions
 * M13-D6, D7 and D8). SERVER ONLY.
 *
 * A route handler answers a refusal itself: `withErrorHandling` turns the
 * 401 into the response. A page cannot answer with a JSON 401, so the same
 * refusal becomes a redirect to somewhere that needs no session:
 *
 *   401 session_expired       `iis` and `local` modes: `/api/user`, which
 *                             signs in whoever IIS authenticated (or the
 *                             configured username) and returns to the page.
 *                             Personas mode: `/unauthorized?reason=no_session`
 *                             when there was no cookie at all, else
 *                             `?reason=session_expired` -- both offer the
 *                             personas. Never a silent default persona.
 *   401 identity_unavailable  `/unauthorized?reason=identity_unavailable`:
 *                             signing in again could not fix it.
 *   500 session_misconfigured `/server-error`.
 *
 * Anything else is not a session refusal and is left to fail as it would
 * have -- a database that is down still renders the error page.
 *
 * A page does not know its own path while it renders, so the proxy, which does,
 * passes it on in a request header (`REQUEST_PATH_HEADER`). Without a usable
 * one the person returns to the board.
 */

import "server-only";

import { ApiError } from "../api.ts";
import { SERVER_ERROR_PATH, signInPath, unauthorizedPath } from "./routes.ts";

export type PageRefusal = {
  /** Where the page redirects to. */
  target: string;
  /** For the page's audit row: 401 for "who are you?", 500 for misconfiguration. */
  status: 401 | 500;
  /** The refusal's reason code, for the audit row. */
  reason: string;
};

/** The redirect a page makes for `error`, or `null` when `error` is not a session refusal. */
export function pageRefusalFor(error: unknown, options: { personas: boolean; returnTo?: string }): PageRefusal | null {
  if (!(error instanceof ApiError)) return null;

  if (error.status === 401 && error.code === "identity_unavailable") {
    return { target: unauthorizedPath("identity_unavailable"), status: 401, reason: error.reason ?? error.code };
  }

  if (error.status === 401 && error.code === "session_expired") {
    const reason = error.reason ?? error.code;
    const target = options.personas
      ? unauthorizedPath(reason === "missing" ? "no_session" : "session_expired")
      : signInPath(options.returnTo);
    return { target, status: 401, reason };
  }

  if (error.status === 500 && error.reason === "session_misconfigured") {
    return { target: SERVER_ERROR_PATH, status: 500, reason: error.reason };
  }

  return null;
}
