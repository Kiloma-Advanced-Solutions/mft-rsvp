/**
 * Who is making this request: the session check behind `getCurrentUser()`
 * (M13 S2, decisions M13-D5, D6, D8 and D9). SERVER ONLY.
 *
 * Built from its inputs rather than reaching for them -- the cookie and the
 * `Authorization` header are handed in -- the same way `createErrorHandling`
 * in `lib/apiHandler.ts` is handed its audit recorder. `lib/session.ts` binds
 * it to Next's `cookies()` and `headers()`; `scripts/check-auth.mts` binds it
 * to synthetic ones, so every case below is checked without a server or a
 * database -- and it reads no database at all (M13 S4, C1).
 *
 * THE CHECKS, in order. The first that fails decides the answer.
 *
 *   1. The configuration, once the cookie has been read. No valid secret: a
 *      500, in every environment, before anything else is decided.
 *   2. The cookie. None at all is a missing session, in every environment
 *      (M13 S3, C1, which replaced the development default persona of
 *      M13-D-S2-1). A session that ran out arrives here too: the browser
 *      drops the cookie when it expires.
 *   3. The token (`verifySession`): signature, algorithm, audience, expiry,
 *      lifetime, every claim. A development token outside personas mode fails
 *      here (M15).
 *   4. The request's identity against the token's subject (`checkIdentity`):
 *      the IIS header in `iis` mode, the configured username behind the two
 *      tripwires in `local` mode (`./mode.ts`).
 *   5. In personas mode, the token must be a development token for one of
 *      the five development fixtures (`isPersonaId`): an organizational
 *      session is refused there (M15), and only the persona route issues a
 *      development token, for nobody else.
 *
 * Every failure is a refusal in every environment. Nobody is ever resolved as
 * a default persona: someone whose session is missing or expired must not
 * silently become somebody else.
 *
 * A refusal is a 401 `ApiError`, thrown before the caller has done anything --
 * route handlers ask who is calling before they read or write -- so a
 * refused request changes nothing. Its `code` is `session_expired` (a new
 * session would fix it) or `identity_unavailable` (it would not); its
 * `reason`, for the audit row and the log, says which check failed. Inside a
 * route handler `withErrorHandling` turns it into the response; in a page
 * render `getCurrentUser()` turns it into a redirect (`./pageRefusal.ts`).
 *
 * FROM THE TOKEN ONLY (M13 S4, C1). Identity, name and role come from the
 * verified token and nothing else, for an employee and a development persona
 * alike; the initials and the avatar's accent are computed from the token's
 * name and, for the accent, a persona's id or an employee's username (`sub`),
 * by the same functions every list uses (`lib/userDisplay.ts`),
 * so the person in the rail looks exactly like the same person in a list.
 * Nothing is read per request -- not `Events_Users`, not People -- so the
 * session is a snapshot of who signed in and with what role, for its one-hour
 * life. The signed-in `User` carries no email or job title: nothing shows the
 * signed-in person their own, and every route that needs somebody's address
 * reads it for that person.
 *
 * LOGGING. Every refusal logs `auth.session_rejected` with the reason code and
 * nothing else: no token, cookie, header, username, name or id.
 */

import "server-only";

import { ApiError } from "../api.ts";
import { log } from "../log.ts";
import { noteActor } from "../requestContext.ts";
import type { User } from "../types.ts";
import { accentFor, initialsFor } from "../userDisplay.ts";
import { requireSessionConfig } from "./config.ts";
import { checkIdentity } from "./identity.ts";
import { isPersonaId } from "./personas.ts";
import { verifySession } from "./token.ts";

type Environment = Readonly<Record<string, string | undefined>>;

export type CurrentUserSources = {
  /** The session cookie's value, if the request has one. */
  readSessionCookie: () => Promise<string | undefined>;
  /** The raw `Authorization` header, as IIS forwarded it. */
  readAuthorization: () => Promise<string | null>;
  /** The raw `Host` header; asked only in `local` mode. */
  readHost: () => Promise<string | null>;
  /** Read on every call; `process.env` by default. */
  env?: Environment;
  /** The clock; now by default. */
  now?: () => Date;
};

/** Refusals that are routine: a session that ran out, or never existed. */
const ROUTINE = new Set(["missing", "expired"]);

function refuse(code: "session_expired" | "identity_unavailable", reason: string): never {
  const fields = { component: "auth", reason };
  if (ROUTINE.has(reason)) log.info("auth.session_rejected", fields);
  else log.warn("auth.session_rejected", fields);
  throw ApiError.unauthorized(code, reason);
}

/** Builds the resolver `getCurrentUser()` calls. */
export function createCurrentUserResolver(sources: CurrentUserSources): () => Promise<User> {
  return async function resolveCurrentUser(): Promise<User> {
    // The cookie is read first. Reading it is also what tells Next this render
    // depends on the request, so a page is never prerendered at build time --
    // where no secret need exist -- and its answer reused for everyone.
    const token = await sources.readSessionCookie();

    const env = sources.env ?? process.env;
    const config = requireSessionConfig(env);
    const { settings } = config;
    const personas = settings.mode === "personas";

    if (token === undefined || token === "") refuse("session_expired", "missing");

    const verified = await verifySession(token, config.secret, {
      allowDevTokens: personas,
      now: sources.now?.(),
    });
    if (!verified.ok) refuse("session_expired", verified.reason);
    const session = verified.session;

    const identity = checkIdentity(
      {
        authorization: await sources.readAuthorization(),
        host: settings.mode === "local" ? await sources.readHost() : null,
      },
      session.sub,
      { domain: config.domain, settings },
    );
    if (!identity.ok) {
      if (identity.reason === "identity_unavailable") refuse("identity_unavailable", identity.detail);
      refuse("session_expired", "identity_mismatch");
    }

    if (personas && !(session.dev && isPersonaId(session.uid))) refuse("session_expired", "not_persona");

    const user: User = {
      id: session.uid,
      name: session.name,
      email: "",
      title: "",
      role: session.role,
      initials: initialsFor(session.name),
      // A persona by its fixture id, an employee by their username (S5, D3).
      accent: accentFor(session.dev ? session.uid : session.sub),
    };
    noteActor(user, false);
    return user;
  };
}
