/**
 * Who is using the app right now. SERVER ONLY.
 *
 * Since M13 S2 a person is identified by a signed session token in the
 * `eb_session` cookie, checked on every request against the identity IIS
 * authenticated. The checks themselves live in `lib/auth/` and are described
 * there; this module connects them to Next -- the request's cookies and
 * headers -- and to the database, and is what pages, layouts and route
 * handlers import.
 *
 * Treat `getCurrentUser()` as the trusted source of identity on the server.
 * Never let the client tell an API route who it is via the request body.
 *
 * Development personas are still how visibility rules are checked under
 * `next dev`: the switcher asks `/api/session` to issue a session for one of
 * the five fixtures. In any other build there are no personas.
 */

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { requireSessionConfig, isDevelopment } from "./auth/config";
import { LEGACY_PERSONA_COOKIE, SESSION_COOKIE, sessionCookieOptions } from "./auth/cookie";
import { createCurrentUserResolver } from "./auth/currentUser";
import { pageRefusalFor } from "./auth/pageRefusal";
import { isPersonaId, personaRank } from "./auth/personas";
import { signSession, type SessionSubject } from "./auth/token";
import { db } from "./db";
import { inRouteHandler, notePageRefusal, noteRequestId } from "./requestContext";
import { requestIdFrom } from "./requestId";
import { DEFAULT_USER_ID } from "./seed";
import type { User } from "./types";

const resolveCurrentUser = createCurrentUserResolver({
  readSessionCookie: async () => (await cookies()).get(SESSION_COOKIE)?.value,
  readAuthorization: async () => (await headers()).get("authorization"),
  loadUser: (id) => db.users.get(id),
  defaultUserId: DEFAULT_USER_ID,
});

/**
 * The same check for a page or layout render, run once per render: `AppShell`
 * and the page both ask, and React's `cache` -- scoped to one server render --
 * hands the second the first one's answer, refusal included. So a refused page
 * logs its refusal once, and a valid one reads the user row once.
 *
 * A refusal becomes a redirect (`pageRefusalFor`): a page cannot answer with a
 * JSON 401, and it must never render as anyone else instead. The render's
 * request id is noted first, so the refusal's log line carries it even when
 * the layout gets here before the page's audit helper has run.
 */
const resolveForRender = cache(async (): Promise<User> => {
  noteRequestId(requestIdFrom((await headers()) as Headers));
  try {
    return await resolveCurrentUser();
  } catch (error) {
    const refusal = pageRefusalFor(error);
    if (refusal === null) throw error;
    notePageRefusal({ status: refusal.status, reason: refusal.reason });
    redirect(refusal.target);
  }
});

/**
 * The signed-in user. When there is no valid session for this person -- see
 * `lib/auth/currentUser.ts` for every check -- a caller that gets a user back
 * may act as them, and one that does not never runs on:
 *
 *   - in a route handler it throws the 401 `ApiError`, which
 *     `withErrorHandling` answers before the handler has written anything;
 *   - in a page or layout it redirects to `/unauthorized` (or `/server-error`
 *     when the server is misconfigured), never rendering the page.
 *
 * Under `next dev`, and only when the request has no session cookie at all,
 * the default persona stands in, as before M13. A cookie that is present but
 * invalid or expired is refused there too; it never becomes the default.
 *
 * It also tells the request context who it resolved (`noteActor`), so the
 * audit log can record the actor without a second lookup -- with `fallback`
 * true only when the default persona stood in.
 */
export function getCurrentUser(): Promise<User> {
  return inRouteHandler() ? resolveCurrentUser() : resolveForRender();
}

/**
 * The personas on offer, in the order the switcher should show them: the five
 * development fixtures, and nobody else. Empty outside a development server,
 * where there is no switching.
 *
 * Not `db.users.list()` itself, which stays a general-purpose read with no
 * opinion about who is a persona or in what order.
 */
export async function listPersonas(): Promise<User[]> {
  if (!isDevelopment()) return [];
  const users = await db.users.list();
  return users
    .filter((user) => isPersonaId(user.id))
    .sort((a, b) => personaRank(a.id) - personaRank(b.id));
}

/**
 * Starts a session: signs a token for `subject` and sets the cookie, replacing
 * any session the browser had. Cookies can only be written from a Route
 * Handler or a Server Function, so this cannot be called from a page or
 * layout.
 *
 * Under S2 its only caller is the development persona route. S3's sign-in
 * route will call it with an organizational subject.
 */
export async function issueSession(subject: SessionSubject): Promise<void> {
  const { secret } = requireSessionConfig();
  const token = await signSession(subject, secret);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
  cookieStore.delete(LEGACY_PERSONA_COOKIE);
}
