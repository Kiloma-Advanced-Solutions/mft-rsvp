/**
 * Who is using the app right now. SERVER ONLY.
 *
 * Since M13 a person is identified by a signed session token in the
 * `eb_session` cookie, checked on every request against the identity IIS
 * authenticated. The checks themselves live in `lib/auth/` and are described
 * there; this module connects them to Next -- the request's cookies and
 * headers -- and to the database, and is what pages, layouts and route
 * handlers import.
 *
 * Treat `getCurrentUser()` as the trusted source of identity on the server.
 * Never let the client tell an API route who it is via the request body.
 *
 * A session starts in one of two places, decided by the authentication mode
 * (`lib/auth/mode.ts`, M15). In `iis` mode -- the default, under `next dev`
 * and `next start` alike -- organizational sign-in at `/api/user` (`signIn`
 * below) starts one for whoever IIS authenticated; in `local` mode, a
 * development-only override, the same sign-in starts one for the configured
 * username. In personas mode, also development-only, the persona switcher
 * asks `/api/session` for one of the five development fixtures.
 */

import { cookies, headers } from "next/headers";
import { cache } from "react";

import { ApiError } from "./api";
import { personasEnabled, requireSessionConfig } from "./auth/config";
import {
  LEGACY_PERSONA_COOKIE,
  SESSION_COOKIE,
  SIGN_IN_ATTEMPTS_COOKIE,
  sessionCookieOptions,
  signInAttemptsCookieOptions,
} from "./auth/cookie";
import { createCurrentUserResolver } from "./auth/currentUser";
import { pageRefusalFor } from "./auth/pageRefusal";
import { REQUEST_PATH_HEADER } from "./auth/routes";
import { isPersonaId, personaRank } from "./auth/personas";
import { createSignIn } from "./auth/signIn";
import { signSession, verifySession, type SessionSubject } from "./auth/token";
import { PeopleConfigError } from "./data/people";
import { db } from "./db";
import { API_ERRORS } from "./labels";
import { log } from "./log";
import { redirectTo } from "./redirectTo";
import { PERSONA_ORDER } from "./seed";
import { inRouteHandler, notePageRefusal, noteRequestId } from "./requestContext";
import { requestIdFrom } from "./requestId";
import type { User } from "./types";

const readAuthorization = async () => (await headers()).get("authorization");
const readHost = async () => (await headers()).get("host");

const resolveCurrentUser = createCurrentUserResolver({
  readSessionCookie: async () => (await cookies()).get(SESSION_COOKIE)?.value,
  readAuthorization,
  readHost,
});

/**
 * The same check for a page or layout render, run once per render: `AppShell`
 * and the page both ask, and React's `cache` -- scoped to one server render --
 * hands the second the first one's answer, refusal included. So a refused page
 * logs its refusal once, and a valid one verifies its token once.
 *
 * A refusal becomes a redirect (`pageRefusalFor`): a page cannot answer with a
 * JSON 401, and it must never render as anyone else instead. The render's
 * request id is noted first, so the refusal's log line carries it even when
 * the layout gets here before the page's audit helper has run.
 */
const resolveForRender = cache(async (): Promise<User> => {
  const requestHeaders = await headers();
  noteRequestId(requestIdFrom(requestHeaders as Headers));
  try {
    return await resolveCurrentUser();
  } catch (error) {
    const refusal = pageRefusalFor(error, {
      personas: personasEnabled(),
      returnTo: requestHeaders.get(REQUEST_PATH_HEADER) ?? undefined,
    });
    if (refusal === null) throw error;
    notePageRefusal({ status: refusal.status, reason: refusal.reason });
    redirectTo(refusal.target);
  }
});

/**
 * The signed-in user. When there is no valid session for this person -- see
 * `lib/auth/currentUser.ts` for every check -- a caller that gets a user back
 * may act as them, and one that does not never runs on:
 *
 *   - in a route handler it throws the 401 `ApiError`, which
 *     `withErrorHandling` answers before the handler has written anything;
 *   - in a page or layout it redirects -- to sign-in, or to the persona
 *     choice in personas mode, to `/unauthorized` when IIS sent no
 *     usable identity, to `/server-error` when the server is misconfigured --
 *     never rendering the page.
 *
 * There is no default person (M13 S3, C1): no cookie is no session, in every
 * environment.
 *
 * It also tells the request context who it resolved (`noteActor`), so the
 * audit log can record the actor without a second lookup.
 */
export function getCurrentUser(): Promise<User> {
  return inRouteHandler() ? resolveCurrentUser() : resolveForRender();
}

/**
 * The personas on offer, in the order the switcher should show them: the five
 * development fixtures, and nobody else. Empty outside personas mode, where
 * there is no switching -- and nothing is read there.
 *
 * Reads just the five (M13 S4), never the directory; the filter keeps it to
 * fixtures even if an id were ever reused.
 */
export async function listPersonas(): Promise<User[]> {
  if (!personasEnabled()) return [];
  const personas = await db.users.getMany(PERSONA_ORDER);
  return personas
    .filter(({ user, standing }) => standing === "fixture" && isPersonaId(user.id))
    .map(({ user }) => user)
    .sort((a, b) => personaRank(a.id) - personaRank(b.id));
}

/**
 * Starts a session: signs a token for `subject`, verifies it straight away
 * with the same rules every later request applies, and only then sets the
 * cookie, replacing any session the browser had (M13-D7). A token this server
 * would itself refuse -- a secret that changed under it, a subject the
 * verifier rejects -- is a logged 500, never a cookie that sends the person
 * round in a loop.
 *
 * Cookies can only be written from a Route Handler or a Server Function, so
 * this cannot be called from a page or layout. Its callers: the development
 * persona route and organizational sign-in.
 */
export async function issueSession(subject: SessionSubject): Promise<void> {
  const { secret } = requireSessionConfig();
  const token = await signSession(subject, secret);
  const check = await verifySession(token, secret, { allowDevTokens: personasEnabled() });
  if (!check.ok) {
    log.error("auth.session_self_check_failed", { component: "auth", reason: check.reason });
    throw new ApiError(500, API_ERRORS.internal, { code: "internal", reason: "session_self_check_failed" });
  }
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
  cookieStore.delete(LEGACY_PERSONA_COOKIE);
}

/**
 * Organizational sign-in, bound to the request and the database. See
 * `lib/auth/signIn.ts` for every step; `app/api/user/route.ts` is its only
 * caller. Returns where to send the browser.
 */
export const signIn = createSignIn({
  readAuthorization,
  readHost,
  findPeople: (userName) => db.directory.find(userName),
  ensureMapping: (userName) => db.users.ensureMapping(userName),
  issueSession,
  readAttempts: async () => {
    const raw = (await cookies()).get(SIGN_IN_ATTEMPTS_COOKIE)?.value;
    const count = raw === undefined ? 0 : Number.parseInt(raw, 10);
    return Number.isInteger(count) && count > 0 ? count : 0;
  },
  writeAttempts: async (count) => {
    (await cookies()).set(SIGN_IN_ATTEMPTS_COOKIE, String(count), signInAttemptsCookieOptions());
  },
  directoryMisconfiguration: (error) => (error instanceof PeopleConfigError ? error.problem : null),
});
