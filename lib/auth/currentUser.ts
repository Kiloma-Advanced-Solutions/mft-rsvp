/**
 * Who is making this request: the session check behind `getCurrentUser()`
 * (M13 S2, decisions M13-D5, D6, D8 and D9). SERVER ONLY.
 *
 * Built from its inputs rather than reaching for them -- the cookie, the
 * `Authorization` header and the user lookup are handed in -- the same way
 * `createErrorHandling` in `lib/apiHandler.ts` is handed its audit recorder.
 * `lib/session.ts` binds it to Next's `cookies()` and `headers()` and to
 * `db.users.get`; `scripts/check-auth.mts` binds it to synthetic ones, so
 * every case below is checked without a server or a database.
 *
 * THE CHECKS, in order. The first that fails decides the answer.
 *
 *   1. The configuration, once the cookie has been read. No valid secret: a
 *      500, in every environment, before anything else is decided.
 *   2. The cookie. None at all: on a development server only, the default
 *      persona stands in, marked as a fallback in the audit row (M13-D-S2-1
 *      -- temporary, to be revisited in S3). A session that ran out arrives
 *      here too: the browser drops the cookie when it expires (M13-D-S2-5).
 *      Anywhere else a missing cookie is a missing session.
 *   3. The token (`verifySession`): signature, algorithm, audience, expiry,
 *      lifetime, every claim. A development token outside development fails
 *      here.
 *   4. The IIS identity against the token's subject (`checkIdentity`).
 *   5. The user row the token names. Gone: the session is no longer valid.
 *
 * A cookie that is present but fails 3, 4 or 5 is a refusal in every
 * environment. It never falls back to the default persona: someone whose
 * session expired must not silently become somebody else.
 *
 * A refusal is a 401 `ApiError`, thrown before the caller has done anything --
 * route handlers ask who is calling before they read or write -- so a
 * refused request changes nothing. Its `code` is `session_expired` (a new
 * session would fix it) or `identity_unavailable` (it would not); its
 * `reason`, for the audit row and the log, says which check failed. Inside a
 * route handler `withErrorHandling` turns it into the response; in a page
 * render `getCurrentUser()` turns it into a redirect (`./pageRefusal.ts`).
 *
 * TRUSTED AND NOT. Identity and role come only from the verified token. The
 * user row is read for what the token does not carry -- email, title,
 * initials, accent -- because today's `User` and its components need them.
 * That read is `Events_Users` by primary key, never People, and is a
 * temporary S2 measure (M13-D-S2-2) until S4 builds the user
 * from the token and the organization's directory.
 *
 * LOGGING. Every refusal logs `auth.session_rejected` with the reason code and
 * nothing else: no token, cookie, header, username, name or id.
 */

import "server-only";

import { ApiError } from "../api.ts";
import { log } from "../log.ts";
import { noteActor } from "../requestContext.ts";
import type { User } from "../types.ts";
import { isDevelopment, requireSessionConfig } from "./config.ts";
import { checkIdentity } from "./identity.ts";
import { verifySession } from "./token.ts";

type Environment = Readonly<Record<string, string | undefined>>;

export type CurrentUserSources = {
  /** The session cookie's value, if the request has one. */
  readSessionCookie: () => Promise<string | undefined>;
  /** The raw `Authorization` header, as IIS forwarded it. */
  readAuthorization: () => Promise<string | null>;
  /** `Events_Users` by id. */
  loadUser: (id: string) => Promise<User | null>;
  /** The development fixture that stands in when there is no cookie. */
  defaultUserId: string;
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
    const development = isDevelopment(env);
    const config = requireSessionConfig(env);

    if (token === undefined || token === "") {
      if (!development) refuse("session_expired", "missing");
      const fallback = await sources.loadUser(sources.defaultUserId);
      if (!fallback) throw new Error("Seed data is missing the default persona.");
      noteActor(fallback, true);
      return fallback;
    }

    const verified = await verifySession(token, config.secret, {
      allowDevTokens: development,
      now: sources.now?.(),
    });
    if (!verified.ok) refuse("session_expired", verified.reason);
    const session = verified.session;

    const identity = checkIdentity(await sources.readAuthorization(), session.sub, {
      domain: config.domain,
      development,
    });
    if (!identity.ok) {
      if (identity.reason === "identity_unavailable") refuse("identity_unavailable", "identity_unavailable");
      refuse("session_expired", "identity_mismatch");
    }

    const row = await sources.loadUser(session.uid);
    if (!row) refuse("session_expired", "user_missing");

    // Identity and role from the token; only the display fields from the row.
    const user: User = { ...row, id: session.uid, name: session.name, role: session.role };
    noteActor(user, false);
    return user;
  };
}
