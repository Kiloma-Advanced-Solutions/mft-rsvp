/**
 * Session configuration: the signing secret, the IIS domain, and the
 * authentication mode (M13 S2, decisions M13-D5, D6 and D9; M15). SERVER ONLY.
 *
 * Everything is read from an environment passed in, `process.env` by default,
 * so the self-check (`npm run check:auth`) can try every case without touching
 * the real one. Nothing is cached: the variables are read when asked for, and
 * a value that is wrong is reported, never repaired.
 *
 *   EVENTS_SESSION_SECRET  the HS256 key for the session token. Required in
 *                          every environment: at least 32 bytes of UTF-8 and
 *                          at least 10 distinct characters, and no `<` or `>`
 *                          (a template placeholder left in place). The
 *                          Events Board's own secret, never shared with
 *                          another application.
 *   EVENTS_IIS_DOMAIN      optional. The Windows domain IIS prefixes to an
 *                          identity (`DOMAIN\username`); see `identity.ts`.
 *   EVENTS_AUTH_MODE,      the authentication mode and, in `local` mode, the
 *   EVENTS_LOCAL_USERNAME  username it signs in as; see `./mode.ts`.
 *                          `personas` outside a development server is refused
 *                          here like any other misconfiguration (`local` is
 *                          accepted in a production build since M16 S3).
 *
 * A configuration that fails these rules is refused, and the caller fails
 * closed: no token is signed or accepted, in development too. The failure
 * names the variable and the rule it broke, never the value.
 * `readSessionConfig` only reports; `requireSessionConfig` is what the session
 * code calls, and turns a refusal into a logged 500.
 *
 * Imported with file extensions, and `server-only` resolved by a stub in the
 * self-check, so `scripts/check-auth.mts` can load it under bare Node.
 */

import "server-only";

import { ApiError } from "../api.ts";
import { API_ERRORS } from "../labels.ts";
import { log } from "../log.ts";
import { readAuthSettings, type AuthModeProblem, type AuthSettings } from "./mode.ts";

/** The smallest secret accepted, in bytes: the HS256 key size. */
export const MIN_SECRET_BYTES = 32;

/** Below this, the secret is a repeated or patterned string, not a random one. */
const MIN_SECRET_DISTINCT_CHARACTERS = 10;

/** A NetBIOS or DNS-style domain name: letters, digits, dots and hyphens. */
const DOMAIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/;

type Environment = Readonly<Record<string, string | undefined>>;

/** Why a configuration was refused: a variable and the rule, never a value. */
type ConfigProblem =
  | "secret_missing"
  | "secret_too_short"
  | "secret_low_variety"
  | "secret_placeholder"
  | "domain_invalid"
  | AuthModeProblem;

type SessionConfig = {
  /** The HS256 key, as bytes. Never logged, never returned to a client. */
  secret: Uint8Array;
  /** The IIS domain, uppercased; `null` when none is configured. */
  domain: string | null;
  /** The authentication mode, and the configured username in `local` mode. */
  settings: AuthSettings;
};

type SessionConfigResult =
  | { ok: true; config: SessionConfig }
  | { ok: false; problem: ConfigProblem };

/**
 * True only on a development server (`next dev`); anything else is
 * production. Defined in `./routes.ts`, which `proxy.ts` can also import, so
 * the proxy and the server share one rule.
 */
export { isDevelopment } from "./routes.ts";
export { personasEnabled } from "./mode.ts";

/** Reads and validates the session configuration. Never throws. */
export function readSessionConfig(env: Environment = process.env): SessionConfigResult {
  const rawSecret = env.EVENTS_SESSION_SECRET;
  if (rawSecret === undefined || rawSecret === "") return { ok: false, problem: "secret_missing" };

  const secret = new TextEncoder().encode(rawSecret);
  if (secret.byteLength < MIN_SECRET_BYTES) return { ok: false, problem: "secret_too_short" };
  if (rawSecret.includes("<") || rawSecret.includes(">")) return { ok: false, problem: "secret_placeholder" };
  if (new Set(rawSecret).size < MIN_SECRET_DISTINCT_CHARACTERS) {
    return { ok: false, problem: "secret_low_variety" };
  }

  const rawDomain = env.EVENTS_IIS_DOMAIN?.trim();
  let domain: string | null = null;
  if (rawDomain !== undefined && rawDomain !== "") {
    if (!DOMAIN_PATTERN.test(rawDomain)) return { ok: false, problem: "domain_invalid" };
    domain = rawDomain.toUpperCase();
  }

  const auth = readAuthSettings(env);
  if (!auth.ok) return { ok: false, problem: auth.problem };

  return { ok: true, config: { secret, domain, settings: auth.settings } };
}

/**
 * The configuration, or a 500 that says nothing about it. For the session code:
 * a server that cannot sign or verify tokens must refuse every request rather
 * than guess, and the operator learns why from the log -- `auth.misconfigured`
 * with the rule that failed as its reason -- while the caller sees only the
 * generic "something went wrong".
 */
export function requireSessionConfig(env: Environment = process.env): SessionConfig {
  const result = readSessionConfig(env);
  if (result.ok) return result.config;
  log.error("auth.misconfigured", { component: "auth", reason: result.problem });
  throw new ApiError(500, API_ERRORS.internal, { code: "internal", reason: "session_misconfigured" });
}
