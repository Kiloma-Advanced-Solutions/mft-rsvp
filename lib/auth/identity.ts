/**
 * The identity IIS authenticated, and whether it matches a session (M13 S2,
 * decision M13-D6; the authentication modes of M15). SERVER ONLY.
 *
 * THE TRUST BOUNDARY. In the organization's deployment, IIS authenticates the
 * person with Windows sign-in and forwards the request to Next.js with the
 * identity in the `Authorization` header, and Next.js cannot be reached except
 * through IIS. The header is trustworthy only because of that: this module
 * parses a value, it cannot tell whether IIS wrote it or a browser did.
 * Whether IIS **replaces** a header the browser sent, on every method, is a
 * deployment check (see memory/s_status.md); nothing run locally proves it.
 * Since M15 the header is required in `iis` mode under `next dev` too; only
 * personas mode, where there is no IIS, accepts a request without one.
 *
 * LOCAL MODE (M15, `./mode.ts`; also under a local production build since
 * M16 S3). The identity is the configured
 * `EVENTS_LOCAL_USERNAME`, which authenticates nobody: it is applied to every
 * request that reaches the server. Two tripwires refuse the requests that
 * show the server is being reached some other way than from the developer's
 * own browser on the same machine:
 *
 *   - an `Authorization` header. IIS sends one on every request it forwards,
 *     so an IIS site pointed at a local-mode server fails closed instead of
 *     signing everyone in as the configured employee;
 *   - a `Host` that is not `localhost`, `127.0.0.1` or `[::1]` (any port), so
 *     a browser that reaches the server by its network name or address is
 *     refused, and so is DNS rebinding.
 *
 * They are tripwires, not access control: a client chooses its own `Host`,
 * so a direct HTTP client reaching the port passes both by sending a
 * loopback `Host` and no `Authorization`; the absence of the header does not
 * show the request came from this machine; a reverse proxy may rewrite either
 * header; and the server cannot see which interface it is bound to. Keeping a
 * local-mode server -- `next dev` or `next start` -- unreachable from other
 * people is the infrastructure's job (docs/deployment.md, "Authentication
 * modes"; `npm start -- -H 127.0.0.1` is recommended, M16-D10).
 *
 * PARSING. The raw value is bounded in length, then:
 *
 *   1. a leading `Bearer` scheme word (any case) is removed, and the rest
 *      trimmed -- so a bare username `bearer` is never accepted;
 *   2. the domain. The configured `EVENTS_IIS_DOMAIN` says exactly which form
 *      IIS sends, and nothing else is accepted:
 *        - a domain configured: the value must be `DOMAIN\username` with that
 *          domain, compared without regard to case. A bare username, or
 *          another domain, is malformed;
 *        - no domain configured: the value must be a bare username, and
 *          anything with a backslash is malformed.
 *      Requiring one form means a deployment whose setting does not match
 *      what IIS sends refuses everyone at once, rather than accepting
 *      identities from a domain nobody configured;
 *   3. what is left must be a username: a letter or digit, then letters,
 *      digits, `.`, `_` or `-`, 50 characters at most -- the width of
 *      `People.UserName`. Anything else -- another scheme (`Basic`,
 *      `Negotiate`), an email-style `user@domain`, spaces, a second backslash
 *      -- is malformed. One exception (M13 S3): a single printable word of
 *      up to 50 characters -- no space, control character, `@`, `:` or
 *      backslash, not starting with `.` or `-` -- that fails the pattern only
 *      because of the characters it uses (a `#`, a Hebrew letter) is
 *      `unsupported` -- a well-formed identity this application cannot
 *      represent, which sign-in refuses as not eligible rather than as a
 *      broken header. The pattern itself is not widened. Everywhere else
 *      `unsupported` is treated exactly as `malformed`.
 *
 * MATCHING. Usernames compare without regard to case, as Windows and the
 * database's default collation do. A development persona's subject is
 * `dev:<uid>`, which no username can equal, so a persona session never matches
 * an IIS identity.
 *
 * Nothing here logs, and no result carries the header or the username back out
 * except a successful parse, which the caller must not log either.
 */

import "server-only";

import type { AuthSettings } from "./mode.ts";
import { isUsername } from "./username.ts";

export { isUsername };

/** The longest raw header value parsed; anything longer is malformed. */
const MAX_HEADER_LENGTH = 256;

const BEARER = /^bearer(?:\s+|$)/i;

type IdentityParse =
  | { kind: "absent" }
  | { kind: "malformed" }
  | { kind: "unsupported" }
  | { kind: "username"; username: string };

/**
 * One printable word within the column's width, not starting with `.` or `-`,
 * with no space, control character, `@`, `:` or backslash -- see the header.
 */
const SINGLE_WORD = /^(?![.-])[^\s@\\:\p{Cc}]{1,50}$/u;

/**
 * Parses the raw `Authorization` header value. `null` or an empty value is
 * `absent`; see the header of this module for the rest.
 */
export function parseIisIdentity(raw: string | null | undefined, domain: string | null): IdentityParse {
  if (raw === null || raw === undefined || raw.trim() === "") return { kind: "absent" };
  if (raw.length > MAX_HEADER_LENGTH) return { kind: "malformed" };

  let value = raw.trim().replace(BEARER, "").trim();

  const separator = value.indexOf("\\");
  if (domain === null) {
    if (separator !== -1) return { kind: "malformed" };
  } else {
    if (separator === -1 || value.slice(0, separator).toUpperCase() !== domain.toUpperCase()) {
      return { kind: "malformed" };
    }
    value = value.slice(separator + 1);
  }

  if (isUsername(value)) return { kind: "username", username: value };
  return SINGLE_WORD.test(value) ? { kind: "unsupported" } : { kind: "malformed" };
}

/** Whether a session's subject is the identity IIS authenticated. */
export function sameIdentity(sessionSubject: string, username: string): boolean {
  return isUsername(sessionSubject) && sessionSubject.toLowerCase() === username.toLowerCase();
}

/** `localhost`, `127.0.0.1` or `[::1]`, with or without a port; any letter case. */
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

/** True when a `Host` header names this machine's loopback interface. */
export function isLoopbackHost(host: string | null | undefined): boolean {
  return typeof host === "string" && LOOPBACK_HOST.test(host.trim());
}

/** The request headers an identity is decided from. Never logged. */
export type IdentityRequest = {
  /** The raw `Authorization` header. */
  authorization: string | null | undefined;
  /** The raw `Host` header; read only in `local` mode. */
  host: string | null | undefined;
};

/**
 * The local-mode tripwires (see the header): the refusal's log reason, or
 * `null` when the request may proceed.
 */
export function localModeRefusal(request: IdentityRequest): "local_authorization_present" | "local_host_refused" | null {
  if (typeof request.authorization === "string" && request.authorization.trim() !== "") {
    return "local_authorization_present";
  }
  if (!isLoopbackHost(request.host)) return "local_host_refused";
  return null;
}

type IdentityCheck =
  | { ok: true }
  /** No usable identity: refused, never treated as an expired session. */
  | { ok: false; reason: "identity_unavailable"; detail: string }
  /** Somebody else's identity: the session is not this person's. */
  | { ok: false; reason: "identity_mismatch" };

/**
 * The per-request check (M13-D6): the identity for this request against a
 * verified session's subject.
 *
 *   iis       the `Authorization` header is required and must name the
 *             subject, in every build.
 *   local     the tripwires, then the configured username must be the
 *             subject -- so a session signed in as somebody else (before the
 *             setting changed, or in `iis` mode) is refused.
 *   personas  a missing header is accepted; one that is present is checked
 *             as in `iis`, which a persona's `dev:` subject never matches.
 */
export function checkIdentity(
  request: IdentityRequest,
  sessionSubject: string,
  options: { domain: string | null; settings: AuthSettings },
): IdentityCheck {
  const { settings } = options;
  if (settings.mode === "local") {
    const tripped = localModeRefusal(request);
    if (tripped !== null) return { ok: false, reason: "identity_unavailable", detail: tripped };
    return sameIdentity(sessionSubject, settings.localUsername) ? { ok: true } : { ok: false, reason: "identity_mismatch" };
  }

  const parsed = parseIisIdentity(request.authorization, options.domain);
  if (parsed.kind === "absent") {
    return settings.mode === "personas"
      ? { ok: true }
      : { ok: false, reason: "identity_unavailable", detail: "identity_unavailable" };
  }
  if (parsed.kind === "malformed" || parsed.kind === "unsupported") {
    return { ok: false, reason: "identity_unavailable", detail: "identity_unavailable" };
  }
  return sameIdentity(sessionSubject, parsed.username) ? { ok: true } : { ok: false, reason: "identity_mismatch" };
}
