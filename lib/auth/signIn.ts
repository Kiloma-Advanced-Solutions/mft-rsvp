/**
 * Organizational sign-in: who IIS says this is -- or, in `local` mode, who the
 * configuration says -- whether People lets them in, and the session that
 * follows (M13 S3; decisions M13-D1, D3, D4, D6, D7; M15). SERVER ONLY.
 *
 * Built from its inputs, like `./currentUser.ts`: the header, the directory,
 * the mapping write, the session and the loop-guard cookie are handed in.
 * `lib/session.ts` binds them to Next and `lib/db`; `scripts/check-auth.mts`
 * to synthetic ones, so every branch is checked without IIS or a database.
 *
 * THE STEPS. The first that fails decides; every refusal is a redirect, never
 * an error page, and writes nothing.
 *
 *   1. The session configuration, the authentication mode included
 *      (`./mode.ts`); without a valid one, `/server-error`. So `personas`
 *      in a production build, an invalid mode or an invalid local username
 *      stops here.
 *   2. Personas mode: there is no organizational sign-in. The person is sent
 *      to choose a persona; no header is read.
 *   3. The loop guard: a fourth session for this browser, each within a
 *      minute of the one before, means the cookie is not coming back --
 *      `session_not_stored`.
 *   4. The identity.
 *        - `iis`: from IIS (`parseIisIdentity`, shared with every request).
 *          Missing or malformed: `identity_unavailable`, which signing in
 *          cannot fix. Well-formed but in characters this application cannot
 *          represent: not eligible.
 *        - `local`: the configured `EVENTS_LOCAL_USERNAME`, once the two
 *          local-mode tripwires (`localModeRefusal`) have passed -- a request
 *          carrying an `Authorization` header or a non-loopback `Host` is
 *          `identity_unavailable`. There is never a fallback from one source
 *          to the other.
 *      Every later step is the same for both.
 *   5. One directory read (M13-D7): the People rows for that username, with
 *      the role row and the mapping row -- two statements since People moved
 *      to its own server (M14-D1), People first, then the Events rows for
 *      what it found. A People configuration that is missing or invalid is
 *      `/server-error`; a People server that cannot be reached throws, and is
 *      never read as "nobody". None, more than one (M13-D4),
 *      inactive, or a People username a session cannot carry: not eligible.
 *      The name never decides it: `employeeDisplayName` shows a blank name
 *      as the username and shortens an over-long one.
 *   6. The role: `Events_UserRoles` when it says `organizer` or `admin`,
 *      otherwise `member` (M13-D3). Sign-in reads roles; it never writes one.
 *   7. The mapping row: the existing one, or a new one (M13-D1).
 *   8. The session, verified straight after signing (D7), and the way back --
 *      a checked path inside the application.
 *
 * TRUST. The identity comes only from the `Authorization` header that IIS
 * sets (`./identity.ts` explains the boundary), or in `local` mode from the
 * server's own configuration, which is an override for development and not
 * authentication of the browser user. Nothing in the query string or a body
 * names a person; `returnTo` only says where to go afterwards.
 *
 * LOGGING. `auth.sign_in` on success and `auth.sign_in_refused` on refusal,
 * each with a reason code and nothing else -- never the username, the name or
 * the header. Not audited (M13-D7, as M12 D13 decided for the persona routes).
 */

import "server-only";

import { ApiError } from "../api.ts";
import { log } from "../log.ts";
import type { UserRole } from "../types.ts";
import { directoryRole, employeeDisplayName } from "../userDisplay.ts";
import { requireSessionConfig } from "./config.ts";
import { MAX_SIGN_IN_ATTEMPTS } from "./cookie.ts";
import { isUsername, localModeRefusal, parseIisIdentity } from "./identity.ts";
import { SERVER_ERROR_PATH, safeReturnPath, unauthorizedPath } from "./routes.ts";
import type { SessionSubject } from "./token.ts";
import type { DirectoryEntry } from "../data/people.ts";

type Environment = Readonly<Record<string, string | undefined>>;

export type SignInSources = {
  /** The raw `Authorization` header, as IIS forwarded it. */
  readAuthorization: () => Promise<string | null>;
  /** The raw `Host` header; asked only in `local` mode. */
  readHost: () => Promise<string | null>;
  /** People rows for a username -- at most two -- with role and mapping rows. */
  findPeople: (userName: string) => Promise<DirectoryEntry[]>;
  /** The mapping row's id for a username, creating the row if there is none. */
  ensureMapping: (userName: string) => Promise<string>;
  /** Signs, verifies and sets the session cookie. */
  issueSession: (subject: SessionSubject) => Promise<void>;
  /** The loop guard's count for this browser; 0 when absent. */
  readAttempts: () => Promise<number>;
  writeAttempts: (count: number) => Promise<void>;
  /**
   * What is wrong with the People configuration when `error` is a
   * misconfiguration (`people_table_invalid`, `people_connection_missing`),
   * or `null` for any other error -- which sign-in rethrows.
   */
  directoryMisconfiguration: (error: unknown) => string | null;
  /** Read on every call; `process.env` by default. */
  env?: Environment;
};

/** Refusals that are someone simply not being a board user, not a fault. */
const ROUTINE = new Set(["personas_mode", "unknown_user", "inactive"]);

function refused(reason: string, location: string): string {
  const fields = { component: "auth", reason };
  if (ROUTINE.has(reason)) log.info("auth.sign_in_refused", fields);
  else log.warn("auth.sign_in_refused", fields);
  return location;
}

const NOT_ELIGIBLE = unauthorizedPath("not_eligible");

/** Builds the sign-in `/api/user` runs. It returns where to send the browser. */
export function createSignIn(sources: SignInSources): (request: { returnTo?: string }) => Promise<string> {
  return async function signIn({ returnTo }): Promise<string> {
    const env = sources.env ?? process.env;

    let config: ReturnType<typeof requireSessionConfig>;
    try {
      config = requireSessionConfig(env);
    } catch (error) {
      if (error instanceof ApiError) return SERVER_ERROR_PATH; // logged as auth.misconfigured
      throw error;
    }
    const { domain, settings } = config;

    if (settings.mode === "personas") return refused("personas_mode", unauthorizedPath("no_session"));

    const attempts = await sources.readAttempts();
    if (attempts >= MAX_SIGN_IN_ATTEMPTS) return refused("session_not_stored", unauthorizedPath("session_not_stored"));

    let identity: { kind: "username"; username: string };
    if (settings.mode === "local") {
      const tripped = localModeRefusal({
        authorization: await sources.readAuthorization(),
        host: await sources.readHost(),
      });
      if (tripped !== null) return refused(tripped, unauthorizedPath("identity_unavailable"));
      identity = { kind: "username", username: settings.localUsername };
    } else {
      const parsed = parseIisIdentity(await sources.readAuthorization(), domain);
      if (parsed.kind === "absent" || parsed.kind === "malformed") {
        return refused("identity_unavailable", unauthorizedPath("identity_unavailable"));
      }
      if (parsed.kind === "unsupported") return refused("username_unsupported", NOT_ELIGIBLE);
      identity = parsed;
    }

    let entries: DirectoryEntry[];
    try {
      entries = await sources.findPeople(identity.username);
    } catch (error) {
      const problem = sources.directoryMisconfiguration(error);
      if (problem === null) throw error;
      log.error("auth.misconfigured", { component: "auth", reason: problem });
      return SERVER_ERROR_PATH;
    }

    if (entries.length === 0) return refused("unknown_user", NOT_ELIGIBLE);
    if (entries.length > 1) return refused("ambiguous_user", NOT_ELIGIBLE);
    const [person] = entries;
    if (!person.isActive) return refused("inactive", NOT_ELIGIBLE);
    // People's own spelling becomes the session's subject; it has to be one a
    // session can carry, and it must still be the person IIS named.
    if (!isUsername(person.userName) || person.userName.toLowerCase() !== identity.username.toLowerCase()) {
      return refused("username_unsupported", NOT_ELIGIBLE);
    }
    // The name is display only (TASKS.md M13, M13-D4): a blank or over-long
    // People name never refuses an eligible employee.
    const name = employeeDisplayName(person.firstName, person.lastName, person.userName);

    const role: UserRole = directoryRole(person.role);
    const firstSignIn = person.mappingId === null;
    const uid = person.mappingId ?? (await sources.ensureMapping(person.userName));

    try {
      await sources.issueSession({ kind: "organizational", uid, username: person.userName, name, role });
    } catch (error) {
      if (error instanceof ApiError && error.status === 500) return SERVER_ERROR_PATH; // logged where it failed
      throw error;
    }
    await sources.writeAttempts(attempts + 1);

    // A `local`-mode sign-in says so, so the log never passes it off as one
    // IIS authenticated (the audit log cannot tell them apart; M15).
    const kind = firstSignIn ? "first_sign_in" : "repeat_sign_in";
    log.info("auth.sign_in", { component: "auth", reason: settings.mode === "local" ? `${kind}_local` : kind });
    return safeReturnPath(returnTo);
  };
}
