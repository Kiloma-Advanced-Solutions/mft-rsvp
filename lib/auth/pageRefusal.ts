/**
 * What a page does when the session check refuses (M13 S2, decisions M13-D6
 * and D8). SERVER ONLY.
 *
 * A route handler answers a refusal itself: `withErrorHandling` turns the
 * 401 into the response. A page cannot answer with a JSON 401, so the same
 * refusal becomes a redirect to a page that needs no session:
 *
 *   401 session_expired       -> /unauthorized?reason=session_expired
 *   401 identity_unavailable  -> /unauthorized?reason=identity_unavailable
 *   500 session_misconfigured -> /server-error
 *
 * Anything else is not a session refusal and is left to fail as it would
 * have -- a database that is down still renders the error page.
 *
 * Never a fallback: a page whose session was refused is never rendered as
 * anyone, the default persona included.
 */

import "server-only";

import { ApiError } from "../api.ts";
import { SERVER_ERROR_PATH, unauthorizedPath } from "./routes.ts";

export type PageRefusal = {
  /** Where the page redirects to. */
  target: string;
  /** For the page's audit row: 401 for "who are you?", 500 for misconfiguration. */
  status: 401 | 500;
  /** The refusal's reason code, for the audit row. */
  reason: string;
};

/** The redirect a page makes for `error`, or `null` when `error` is not a session refusal. */
export function pageRefusalFor(error: unknown): PageRefusal | null {
  if (!(error instanceof ApiError)) return null;

  if (error.status === 401 && (error.code === "session_expired" || error.code === "identity_unavailable")) {
    return { target: unauthorizedPath(error.code), status: 401, reason: error.reason ?? error.code };
  }

  if (error.status === 500 && error.reason === "session_misconfigured") {
    return { target: SERVER_ERROR_PATH, status: 500, reason: error.reason };
  }

  return null;
}
