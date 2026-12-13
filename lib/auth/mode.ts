/**
 * The authentication mode (M15): where a person's identity comes from.
 * Decided by configuration, never by how Next.js was started.
 *
 *   EVENTS_AUTH_MODE       `iis` (the default when unset or empty), `local`
 *                          or `personas` -- exactly, in lower case. Anything
 *                          else is refused, never guessed.
 *   EVENTS_LOCAL_USERNAME  the People username `local` mode signs in as. A
 *                          bare username: no domain, no `Bearer`. Read only in
 *                          `local` mode, and ignored in every other.
 *
 * THE MODES.
 *
 *   iis       The organization's deployment. The identity is the
 *             `Authorization` header IIS forwards (`./identity.ts`), required
 *             on every request, under `next dev` and `next start` alike.
 *   local     A configured identity for working without IIS, under `next dev`
 *             or a local production build (`next build` + `next start`, M16
 *             S3). It signs in whoever `EVENTS_LOCAL_USERNAME` names, through
 *             the same People, eligibility, role and mapping steps as `iis`.
 *             It is NOT authentication of the browser user: every request
 *             that reaches the server acts as that employee. The application
 *             adds two tripwires (`./identity.ts`) -- no `Authorization`
 *             header, a loopback `Host` -- and nothing more. They are not
 *             network access control: any client that can reach the port can
 *             send a loopback `Host` and omit the header, and a proxy may
 *             rewrite both. Who can reach the server is the infrastructure's
 *             job; binding a local production server to loopback
 *             (`npm start -- -H 127.0.0.1`) is recommended, not enforced
 *             (M16-D10). Organizational QA and Production use `iis`.
 *   personas  The five development fixtures, chosen on `/unauthorized`. For
 *             working outside the organization, with no People data.
 *
 * `personas` exists only on a genuine development server (`isDevelopment()`:
 * built by `next dev` AND started with `NODE_ENV=development`). A production
 * build configured with it is misconfigured, and the session code fails
 * closed. `local` is accepted in both (M16-D8, superseding the part of M15-D5
 * that confined it to `next dev`). No mode ever falls back to another: an
 * invalid mode or local username fails closed, and `iis` never falls back to
 * a configured username.
 *
 * Deliberately NOT `server-only` and free of secrets: `proxy.ts` imports it.
 * The environment is passed in (`process.env` by default) and read on every
 * call, so `npm run check:auth` can try every case.
 */

import { isDevelopment } from "./routes.ts";
import { isUsername } from "./username.ts";

type Environment = Readonly<Record<string, string | undefined>>;

export type AuthMode = "iis" | "local" | "personas";

/** Why the mode settings were refused: the variable and the rule, never a value. */
export type AuthModeProblem =
  | "auth_mode_invalid"
  | "auth_mode_requires_development"
  | "local_username_missing"
  | "local_username_invalid";

export type AuthSettings =
  | { mode: "iis" | "personas"; localUsername: null }
  | { mode: "local"; localUsername: string };

export type AuthSettingsResult = { ok: true; settings: AuthSettings } | { ok: false; problem: AuthModeProblem };

const MODES: ReadonlySet<string> = new Set<AuthMode>(["iis", "local", "personas"]);

/** Reads and validates the mode settings. Never throws. */
export function readAuthSettings(env: Environment = process.env): AuthSettingsResult {
  const raw = env.EVENTS_AUTH_MODE?.trim();
  const mode = raw === undefined || raw === "" ? "iis" : raw;
  if (!MODES.has(mode)) return { ok: false, problem: "auth_mode_invalid" };
  if (mode === "iis") return { ok: true, settings: { mode, localUsername: null } };

  if (mode === "personas") {
    if (!isDevelopment(env)) return { ok: false, problem: "auth_mode_requires_development" };
    return { ok: true, settings: { mode, localUsername: null } };
  }

  const username = env.EVENTS_LOCAL_USERNAME?.trim();
  if (username === undefined || username === "") return { ok: false, problem: "local_username_missing" };
  if (!isUsername(username)) return { ok: false, problem: "local_username_invalid" };
  return { ok: true, settings: { mode: "local", localUsername: username } };
}

/**
 * True only where the development personas are on offer: a genuine
 * development server configured with `EVENTS_AUTH_MODE=personas`. Every
 * persona and fixture affordance asks this, and nothing else -- the persona
 * route, the switcher, the picker, fixtures in the People search and as
 * invitees or share recipients, and development session tokens.
 */
export function personasEnabled(env: Environment = process.env): boolean {
  const result = readAuthSettings(env);
  return result.ok && result.settings.mode === "personas";
}
