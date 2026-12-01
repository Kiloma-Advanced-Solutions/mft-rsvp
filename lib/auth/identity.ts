/**
 * The identity IIS authenticated, and whether it matches a session (M13 S2,
 * decision M13-D6). SERVER ONLY.
 *
 * THE TRUST BOUNDARY. In the organization's deployment, IIS authenticates the
 * person with Windows sign-in and forwards the request to Next.js with the
 * identity in the `Authorization` header, and Next.js cannot be reached except
 * through IIS. The header is trustworthy only because of that: this module
 * parses a value, it cannot tell whether IIS wrote it or a browser did.
 * Whether IIS **replaces** a header the browser sent, on every method, is a
 * deployment check (see memory/s_status.md); nothing run locally proves it.
 * On a development server there is no IIS, so a missing header is accepted
 * there and nowhere else.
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

/** The longest raw header value parsed; anything longer is malformed. */
const MAX_HEADER_LENGTH = 256;

const USERNAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;

const BEARER = /^bearer(?:\s+|$)/i;

/** True when `value` has the shape of a username. */
export function isUsername(value: unknown): value is string {
  return typeof value === "string" && USERNAME.test(value);
}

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

type IdentityCheck =
  | { ok: true }
  /** No usable identity: refused, never treated as an expired session. */
  | { ok: false; reason: "identity_unavailable" }
  /** Somebody else's identity: the session is not this person's. */
  | { ok: false; reason: "identity_mismatch" };

/**
 * The per-request check (M13-D6): the IIS identity against a verified
 * session's subject. On a development server a missing header is accepted;
 * a header that is present is checked in every environment.
 */
export function checkIdentity(
  raw: string | null | undefined,
  sessionSubject: string,
  options: { domain: string | null; development: boolean },
): IdentityCheck {
  const parsed = parseIisIdentity(raw, options.domain);
  if (parsed.kind === "absent") return options.development ? { ok: true } : { ok: false, reason: "identity_unavailable" };
  if (parsed.kind === "malformed" || parsed.kind === "unsupported") return { ok: false, reason: "identity_unavailable" };
  return sameIdentity(sessionSubject, parsed.username) ? { ok: true } : { ok: false, reason: "identity_mismatch" };
}
