/**
 * The session token: signing and verifying it (M13 S2, decisions M13-D5 and
 * D9). SERVER ONLY, and never `"use server"`: an exported Server Function is
 * an endpoint anyone can call, and one that signs tokens would let anyone
 * become anyone.
 *
 * A token is a JWT signed with HS256 by `jose`, valid for exactly one hour,
 * carrying only these claims:
 *
 *   uid   `Events_Users.Id`, a UUID, lowercase
 *   sub   organizational: the People username; development: `dev:<uid>`
 *   name  the display name at sign-in
 *   role  `member`, `organizer` or `admin`
 *   iat   issued at, whole seconds
 *   exp   `iat` + 3600, exactly
 *   aud   `mft-events-board`
 *   dev   `true` on a development persona token; absent otherwise
 *
 * Verification trusts nothing it has not checked: the algorithm is pinned to
 * HS256 (no `none`, no other algorithm, no key from the token), the header may
 * carry only `alg` and `typ`, the audience must be exactly ours, the token
 * must not be expired or issued in the future, its lifetime must be exactly
 * one hour, every claim must be present with the right type and shape, and no
 * other claim may appear. A development token is refused unless the caller
 * says development tokens are allowed, and its `sub` can never be mistaken for
 * a username: `dev:` is outside the username pattern.
 *
 * `verifySession` never throws. It returns a reason code -- for the log and
 * the response code -- and nothing else: not the token, not the claims, not
 * the error `jose` raised, which carries the decoded claims.
 *
 * The secret is passed in, already validated by `config.ts`, so this module
 * reads no environment and the self-check can use synthetic keys.
 */

import "server-only";

import { errors, jwtVerify, SignJWT } from "jose";

import type { UserRole } from "../types.ts";
import { MIN_SECRET_BYTES } from "./config.ts";
import { isUsername } from "./identity.ts";

/** The audience every session token is issued for and verified against. */
export const SESSION_AUDIENCE = "mft-events-board";

/** Fixed, not sliding: one hour from sign-in (M13-D5). */
export const SESSION_TTL_SECONDS = 3600;

/** A cookie holds at most about 4 KB; a token longer than this is refused unread. */
export const MAX_TOKEN_LENGTH = 4096;

const ALGORITHM = "HS256";

/** The longest display name a token may carry, matching `Events_Users.Name`. */
const MAX_NAME_LENGTH = 200;

const ROLES: ReadonlySet<string> = new Set<UserRole>(["member", "organizer", "admin"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DEV_SUBJECT_PREFIX = "dev:";

const ALLOWED_CLAIMS: ReadonlySet<string> = new Set(["uid", "sub", "name", "role", "iat", "exp", "aud", "dev"]);

const ALLOWED_HEADER_PARAMETERS: ReadonlySet<string> = new Set(["alg", "typ"]);

/** What a verified token says. Only ever built from a token that passed every check. */
type SessionClaims = {
  uid: string;
  /** The username for an organizational session; `dev:<uid>` for a persona. */
  sub: string;
  name: string;
  role: UserRole;
  /** Seconds since the epoch. */
  iat: number;
  exp: number;
  /** True for a development persona token. */
  dev: boolean;
};

/** Who a token is being signed for. */
export type SessionSubject =
  | { kind: "organizational"; uid: string; username: string; name: string; role: UserRole }
  | { kind: "development"; uid: string; name: string; role: UserRole };

/** Why a token was refused. Every one of them means "no valid session". */
type TokenRejection =
  | "missing"
  | "oversized"
  | "malformed"
  | "bad_algorithm"
  | "bad_signature"
  | "expired"
  | "wrong_audience"
  | "bad_claims"
  | "dev_token";

type VerifyResult = { ok: true; session: SessionClaims } | { ok: false; reason: TokenRejection };

type VerifyOptions = {
  /** True only on a development server; see `isDevelopment()` in `config.ts`. */
  allowDevTokens: boolean;
  /** The time to verify at; now by default. */
  now?: Date;
};

function isValidName(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= MAX_NAME_LENGTH;
}

function isRole(value: unknown): value is UserRole {
  return typeof value === "string" && ROLES.has(value);
}

function assertKey(secret: Uint8Array): void {
  if (secret.byteLength < MIN_SECRET_BYTES) throw new Error("Session secret is shorter than the minimum.");
}

/**
 * Signs a session token for one hour from `now`. Throws on a subject that a
 * verifier would refuse -- a programming error, never a caller's input --
 * with a message that names the field, not its value.
 */
export async function signSession(subject: SessionSubject, secret: Uint8Array, now: Date = new Date()): Promise<string> {
  assertKey(secret);
  if (!UUID.test(subject.uid)) throw new Error("Session subject: uid is not a lowercase UUID.");
  if (!isValidName(subject.name)) throw new Error("Session subject: name is empty or too long.");
  if (!isRole(subject.role)) throw new Error("Session subject: role is not a known role.");
  if (subject.kind === "organizational" && !isUsername(subject.username)) {
    throw new Error("Session subject: username does not match the username pattern.");
  }

  const iat = Math.floor(now.getTime() / 1000);
  const claims: Record<string, unknown> = { uid: subject.uid, name: subject.name, role: subject.role };
  if (subject.kind === "development") claims.dev = true;

  return new SignJWT(claims)
    .setProtectedHeader({ alg: ALGORITHM, typ: "JWT" })
    .setSubject(subject.kind === "development" ? `${DEV_SUBJECT_PREFIX}${subject.uid}` : subject.username)
    .setAudience(SESSION_AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(iat + SESSION_TTL_SECONDS)
    .sign(secret);
}

/** The `jose` failure, as a reason code. Reads only the error's code and claim name. */
function rejectionFor(error: unknown): TokenRejection {
  if (error instanceof errors.JWTExpired) return "expired";
  if (error instanceof errors.JWSSignatureVerificationFailed) return "bad_signature";
  if (error instanceof errors.JOSEAlgNotAllowed || error instanceof errors.JOSENotSupported) return "bad_algorithm";
  if (error instanceof errors.JWTClaimValidationFailed) {
    return error.claim === "aud" && error.reason === "check_failed" ? "wrong_audience" : "bad_claims";
  }
  return "malformed";
}

/** The claims, checked one by one; `null` when any is missing, mistyped or extra. */
function readClaims(payload: Record<string, unknown>): SessionClaims | null {
  for (const key of Object.keys(payload)) if (!ALLOWED_CLAIMS.has(key)) return null;

  const { uid, sub, name, role, iat, exp, aud, dev } = payload;
  if (typeof uid !== "string" || !UUID.test(uid)) return null;
  if (typeof sub !== "string") return null;
  if (!isValidName(name) || !isRole(role)) return null;
  if (!Number.isInteger(iat) || !Number.isInteger(exp)) return null;
  if ((exp as number) - (iat as number) !== SESSION_TTL_SECONDS) return null;
  // `jose` accepts an array containing the audience; a session token has exactly one.
  if (aud !== SESSION_AUDIENCE) return null;
  if (dev !== undefined && dev !== true) return null;

  const isDev = dev === true;
  if (isDev ? sub !== `${DEV_SUBJECT_PREFIX}${uid}` : !isUsername(sub)) return null;

  return { uid, sub, name, role, iat: iat as number, exp: exp as number, dev: isDev };
}

/** Verifies a session token. Never throws; see the header for every check. */
export async function verifySession(
  token: string | undefined,
  secret: Uint8Array,
  options: VerifyOptions,
): Promise<VerifyResult> {
  // Typed as a string, but a cookie store or a caller can hand over anything.
  if (typeof token !== "string" || token === "") return { ok: false, reason: "missing" };
  if (token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: "oversized" };
  if (secret.byteLength < MIN_SECRET_BYTES) return { ok: false, reason: "bad_signature" };

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, secret, {
      algorithms: [ALGORITHM],
      audience: SESSION_AUDIENCE,
      requiredClaims: ["uid", "sub", "name", "role", "iat", "exp", "aud"],
      // Also refuses an `iat` in the future.
      maxTokenAge: SESSION_TTL_SECONDS,
      currentDate: options.now,
    });
    for (const key of Object.keys(verified.protectedHeader)) {
      if (!ALLOWED_HEADER_PARAMETERS.has(key)) return { ok: false, reason: "malformed" };
    }
    if (verified.protectedHeader.typ !== undefined && verified.protectedHeader.typ !== "JWT") {
      return { ok: false, reason: "malformed" };
    }
    payload = verified.payload as Record<string, unknown>;
  } catch (error) {
    return { ok: false, reason: rejectionFor(error) };
  }

  const session = readClaims(payload);
  if (session === null) return { ok: false, reason: "bad_claims" };
  if (session.dev && !options.allowDevTokens) return { ok: false, reason: "dev_token" };
  return { ok: true, session };
}
