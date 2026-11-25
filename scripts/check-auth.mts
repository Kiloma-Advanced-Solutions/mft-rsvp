/**
 * Proves the session primitives do what M13 relies on (S2 Foundation).
 *
 *   npm run check:auth
 *
 * Covers `lib/auth/`, which needs no server, no database and no network:
 *
 *   1. configuration -- the secret's rules, the IIS domain, what counts as a
 *      development server;
 *   2. signing -- the claims a token carries, and refusing a subject a
 *      verifier would refuse;
 *   3. verification -- every way a token can be wrong: missing, oversized,
 *      malformed, another algorithm or `none`, a forged or re-keyed signature,
 *      expired or issued in the future, the wrong audience, a lifetime other
 *      than one hour, claims missing, mistyped or extra, a header parameter it
 *      does not expect, and development tokens outside development;
 *   4. the IIS identity -- parsing, domains, case, the username pattern, and
 *      the per-request match against a session;
 *   5. leaks -- no result or error carries the token, the secret, a username
 *      or a name, and the primitives write nothing to the log or the console;
 *   6. the session resolver behind `getCurrentUser()` -- no default persona
 *      in any environment (M13 S3), and every refusal a 401 with the right
 *      code, before any user lookup it does not need;
 *   7. the session cookie's attributes;
 *   8. personas -- the five fixtures only, and the route 404 outside
 *      development;
 *   9. the API boundary -- a refused session is a 401 the handler never gets
 *      past, audited as `denied` with no actor; a known person refused
 *      permission is still a 403;
 *  10. the log -- one `auth.*` line per refusal, carrying a reason code and
 *      nothing that identifies a person or a session.
 *
 *  12. pages and the client (S2 Pages & Client) -- the proxy's rule, a page's
 *      refusal and its audit row, `fetchJson`'s single reload, and the route
 *      group and frames as written.
 *
 * Not covered here: Next's own `cookies()`, `headers()`, `redirect()` and
 * React `cache`, which only a running server has -- the redirect-per-render
 * behaviour is checked by source shape here and was verified on a running
 * server. What IIS does to a header a
 * browser sent is checked in the organization's environment, never here.
 *
 * `server-only` is a specifier only Next's compiler resolves. The hook below
 * resolves it to an empty module for this process alone, so the real modules
 * -- with their `import "server-only"` intact -- load under bare Node.
 *
 * **Every value here is synthetic.** No real secret, domain or person.
 */

import * as nodeModule from "node:module";

// `module.registerHooks` exists from Node 22.15, below the 22.18 this
// repository requires, but `@types/node` 20 does not declare it yet.
type ResolveResult = { url: string; shortCircuit?: boolean };
type ResolveHook = (
  specifier: string,
  context: unknown,
  nextResolve: (specifier: string, context: unknown) => ResolveResult,
) => ResolveResult;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

// The logger reads its configuration on first use; the checks parse JSON lines.
process.env.LOG_FORMAT = "json";
process.env.LOG_LEVEL = "info";

const { SignJWT, base64url } = await import("jose");
const { ApiError } = await import("../lib/api.ts");
const { createErrorHandling } = await import("../lib/apiHandler.ts");
const { LEGACY_PERSONA_COOKIE, SESSION_COOKIE, sessionCookieOptions } = await import("../lib/auth/cookie.ts");
const { createCurrentUserResolver } = await import("../lib/auth/currentUser.ts");
const { assertPersonaRouteAvailable, isPersonaId } = await import("../lib/auth/personas.ts");
const { currentRequestContext, runWithRequestContext } = await import("../lib/requestContext.ts");
const { DEFAULT_USER_ID, SEED_USER_IDS } = await import("../lib/seed.ts");
const { readFileSync } = await import("node:fs");
import type { AuditInput } from "../lib/audit.ts";
import type { User } from "../lib/types.ts";
const { isDevelopment, readSessionConfig } = await import("../lib/auth/config.ts");
const { checkIdentity, isUsername, parseIisIdentity, sameIdentity } = await import("../lib/auth/identity.ts");
const { MAX_TOKEN_LENGTH, SESSION_AUDIENCE, SESSION_TTL_SECONDS, signSession, verifySession } = await import(
  "../lib/auth/token.ts"
);

type Check = { name: string; ok: boolean; detail?: string };

const checks: Check[] = [];

function add(name: string, ok: boolean, detail?: string): void {
  checks.push({ name, ok, detail });
}

/* ------------------------------------------------------- synthetic fixtures */

const SECRET_TEXT = "Synthetic-Session-Key-0123456789-abcdefXYZ";
const OTHER_SECRET_TEXT = "Another-Synthetic-Key-9876543210-qrstuvLMN";
const SECRET = new TextEncoder().encode(SECRET_TEXT);
const OTHER_SECRET = new TextEncoder().encode(OTHER_SECRET_TEXT);
const UID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const USERNAME = "synth.user";
const NAME = "Synthetic Person Name";
const DOMAIN = "SYNTHDOM";
const NOW = new Date("2026-11-23T10:00:00.000Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);

const ORG = { kind: "organizational", uid: UID, username: USERNAME, name: NAME, role: "organizer" } as const;
const DEV = { kind: "development", uid: UID, name: NAME, role: "member" } as const;

const PROD = { allowDevTokens: false, now: NOW };
const DEVSERVER = { allowDevTokens: true, now: NOW };

const at = (seconds: number) => new Date((NOW_S + seconds) * 1000);

/** A token signed with whatever header and claims a test needs. */
async function rawToken(
  claims: Record<string, unknown>,
  options: { alg?: string; header?: Record<string, unknown>; key?: Uint8Array } = {},
): Promise<string> {
  const alg = options.alg ?? "HS256";
  return new SignJWT(claims)
    .setProtectedHeader({ alg, typ: "JWT", ...options.header })
    .sign(options.key ?? SECRET);
}

/** The claims a valid organizational token carries, for tests to vary. */
function orgClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uid: UID,
    sub: USERNAME,
    name: NAME,
    role: "organizer",
    iat: NOW_S,
    exp: NOW_S + SESSION_TTL_SECONDS,
    aud: SESSION_AUDIENCE,
    ...overrides,
  };
}

function without(claims: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...claims };
  delete copy[key];
  return copy;
}

async function expectRejected(name: string, token: string | undefined, reasons: string[], options = PROD) {
  const result = await verifySession(token, SECRET, options);
  add(name, !result.ok && reasons.includes(result.reason), JSON.stringify(result.ok ? "accepted" : result.reason));
}

/* ------------------------------------------------------------ 1. configuration */

{
  const good = readSessionConfig({ EVENTS_SESSION_SECRET: SECRET_TEXT });
  add("config: a 32+ byte varied secret is accepted, with no domain", good.ok && good.config.domain === null);
  add(
    "config: the secret is returned as its UTF-8 bytes",
    good.ok && Buffer.from(good.config.secret).toString("utf8") === SECRET_TEXT,
  );

  const problem = (env: Record<string, string | undefined>) => {
    const result = readSessionConfig(env);
    return result.ok ? "ok" : result.problem;
  };
  add("config: a missing secret fails closed", problem({}) === "secret_missing");
  add("config: an empty secret fails closed", problem({ EVENTS_SESSION_SECRET: "" }) === "secret_missing");
  add(
    "config: a secret of 31 bytes fails closed",
    problem({ EVENTS_SESSION_SECRET: "Abcdefghijklmnopqrstuvwxyz01234" }) === "secret_too_short",
  );
  add(
    "config: a long but repetitive secret fails closed",
    problem({ EVENTS_SESSION_SECRET: "abababababababababababababababababababab" }) === "secret_low_variety",
  );
  add(
    "config: a template placeholder fails closed",
    problem({ EVENTS_SESSION_SECRET: "<generate-a-random-secret-of-at-least-32-bytes>" }) === "secret_placeholder",
  );
  add(
    "config: a valid domain is accepted and uppercased",
    (() => {
      const result = readSessionConfig({ EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_IIS_DOMAIN: " synthdom " });
      return result.ok && result.config.domain === DOMAIN;
    })(),
  );
  add(
    "config: a domain with a backslash or space fails closed",
    problem({ EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_IIS_DOMAIN: "SYNTH\\DOM" }) === "domain_invalid" &&
      problem({ EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_IIS_DOMAIN: "SYNTH DOM" }) === "domain_invalid",
  );
  add(
    "config: a configuration problem names the rule, never the value",
    !JSON.stringify(readSessionConfig({ EVENTS_SESSION_SECRET: "short-synthetic" })).includes("short-synthetic"),
  );
  add(
    "config: only NODE_ENV=development is a development server",
    isDevelopment({ NODE_ENV: "development" }) &&
      !isDevelopment({ NODE_ENV: "production" }) &&
      !isDevelopment({ NODE_ENV: "test" }) &&
      !isDevelopment({ NODE_ENV: "Development" }) &&
      !isDevelopment({}),
  );
}

/* ------------------------------------------------------------------ 2. signing */

{
  const token = await signSession(ORG, SECRET, NOW);
  const [header, payload] = token.split(".").slice(0, 2).map((part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8")));
  add("sign: the header is exactly HS256 / JWT", JSON.stringify(header) === JSON.stringify({ alg: "HS256", typ: "JWT" }));
  add(
    "sign: an organizational token carries exactly uid, sub, name, role, iat, exp, aud",
    JSON.stringify(Object.keys(payload).sort()) === JSON.stringify(["aud", "exp", "iat", "name", "role", "sub", "uid"]),
  );
  add(
    "sign: sub is the username, aud ours, and exp is iat + 3600",
    payload.sub === USERNAME && payload.aud === SESSION_AUDIENCE && payload.iat === NOW_S && payload.exp === NOW_S + 3600,
  );

  const dev = await signSession(DEV, SECRET, NOW);
  const devPayload = JSON.parse(Buffer.from(dev.split(".")[1], "base64url").toString("utf8"));
  add("sign: a development token carries dev: true and sub dev:<uid>", devPayload.dev === true && devPayload.sub === `dev:${UID}`);

  const refuses = async (subject: unknown, key: Uint8Array = SECRET) => {
    try {
      await signSession(subject as typeof ORG, key, NOW);
      return { threw: false, message: "" };
    } catch (error) {
      return { threw: true, message: error instanceof Error ? error.message : String(error) };
    }
  };
  const badUsername = await refuses({ ...ORG, username: "dev:someone" });
  add("sign: a username outside the pattern is refused", badUsername.threw);
  add("sign: the refusal does not quote the value", !badUsername.message.includes("dev:someone"));
  add("sign: an uppercase or malformed uid is refused", (await refuses({ ...ORG, uid: UID.toUpperCase() })).threw);
  add("sign: an empty name is refused", (await refuses({ ...ORG, name: "   " })).threw);
  add("sign: an unknown role is refused", (await refuses({ ...ORG, role: "owner" })).threw);
  add("sign: a short key is refused", (await refuses(ORG, new TextEncoder().encode("short"))).threw);
}

/* ------------------------------------------------------------- 3. verification */

{
  const org = await signSession(ORG, SECRET, NOW);
  const dev = await signSession(DEV, SECRET, NOW);

  const valid = await verifySession(org, SECRET, PROD);
  add(
    "verify: a valid organizational token is accepted with its claims",
    valid.ok &&
      valid.session.uid === UID &&
      valid.session.sub === USERNAME &&
      valid.session.name === NAME &&
      valid.session.role === "organizer" &&
      valid.session.dev === false &&
      valid.session.exp - valid.session.iat === 3600,
  );
  add("verify: an organizational token is accepted on a development server too", (await verifySession(org, SECRET, DEVSERVER)).ok);
  add(
    "verify: a valid one is still accepted one second before it expires",
    (await verifySession(org, SECRET, { allowDevTokens: false, now: at(3599) })).ok,
  );

  const devResult = await verifySession(dev, SECRET, DEVSERVER);
  add(
    "verify: a development token is accepted on a development server, marked dev",
    devResult.ok && devResult.session.dev && devResult.session.sub === `dev:${UID}`,
  );
  await expectRejected("verify: a development token is refused in production", dev, ["dev_token"]);

  await expectRejected("verify: no token is refused", undefined, ["missing"]);
  await expectRejected("verify: an empty token is refused", "", ["missing"]);
  await expectRejected("verify: an oversized token is refused unread", "a".repeat(MAX_TOKEN_LENGTH + 1), ["oversized"]);
  await expectRejected("verify: garbage is refused", "not-a-token", ["malformed"]);
  await expectRejected("verify: a two-part token is refused", org.split(".").slice(0, 2).join("."), ["malformed"]);

  await expectRejected(
    "verify: an expired token is refused at exactly exp",
    org,
    ["expired"],
    { allowDevTokens: false, now: at(3600) },
  );
  await expectRejected("verify: an expired token is refused later", org, ["expired"], {
    allowDevTokens: false,
    now: at(7200),
  });
  await expectRejected("verify: a token issued in the future is refused", org, ["bad_claims"], {
    allowDevTokens: false,
    now: at(-60),
  });

  const [h, p, s] = org.split(".");
  const flipped = (s[0] === "A" ? "B" : "A") + s.slice(1);
  await expectRejected("verify: a tampered signature is refused", `${h}.${p}.${flipped}`, ["bad_signature"]);
  const forgedPayload = base64url.encode(JSON.stringify(orgClaims({ role: "admin" })));
  await expectRejected("verify: a payload edited to admin is refused", `${h}.${forgedPayload}.${s}`, ["bad_signature"]);
  const otherKey = await signSession(ORG, OTHER_SECRET, NOW);
  await expectRejected("verify: a token signed with another secret is refused", otherKey, ["bad_signature"]);

  await expectRejected("verify: HS512 is refused", await rawToken(orgClaims(), { alg: "HS512" }), ["bad_algorithm"]);
  const noneHeader = base64url.encode(JSON.stringify({ alg: "none", typ: "JWT" }));
  await expectRejected("verify: alg none is refused", `${noneHeader}.${base64url.encode(JSON.stringify(orgClaims()))}.`, [
    "bad_algorithm",
    "malformed",
  ]);
  const rsHeader = base64url.encode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  await expectRejected("verify: RS256 with an HMAC-style signature is refused", `${rsHeader}.${p}.${s}`, ["bad_algorithm"]);
  await expectRejected(
    "verify: an unexpected header parameter (kid) is refused",
    await rawToken(orgClaims(), { header: { kid: "synthetic" } }),
    ["malformed"],
  );
  await expectRejected(
    "verify: a typ other than JWT is refused",
    await rawToken(orgClaims(), { header: { typ: "at+jwt" } }),
    ["malformed"],
  );

  await expectRejected("verify: another audience is refused", await rawToken(orgClaims({ aud: "another-app" })), [
    "wrong_audience",
  ]);
  await expectRejected(
    "verify: an audience list containing ours is refused",
    await rawToken(orgClaims({ aud: [SESSION_AUDIENCE, "another-app"] })),
    ["bad_claims"],
  );
  await expectRejected("verify: a missing audience is refused", await rawToken(without(orgClaims(), "aud")), [
    "bad_claims",
    "wrong_audience",
  ]);

  await expectRejected(
    "verify: a lifetime of two hours is refused",
    await rawToken(orgClaims({ exp: NOW_S + 7200 })),
    ["bad_claims"],
  );
  await expectRejected(
    "verify: a lifetime of 59 minutes is refused",
    await rawToken(orgClaims({ exp: NOW_S + 3540 })),
    ["bad_claims"],
  );
  await expectRejected("verify: a fractional iat is refused", await rawToken(orgClaims({ iat: NOW_S + 0.5, exp: NOW_S + 3600.5 })), [
    "bad_claims",
  ]);

  for (const claim of ["uid", "sub", "name", "role", "iat", "exp"]) {
    await expectRejected(`verify: a missing ${claim} is refused`, await rawToken(without(orgClaims(), claim)), [
      "bad_claims",
    ]);
  }

  const mistyped: Array<[string, Record<string, unknown>]> = [
    ["uid not a UUID", { uid: "not-a-uuid" }],
    ["uid in uppercase", { uid: UID.toUpperCase() }],
    ["uid a number", { uid: 42 }],
    ["sub a number", { sub: 42 }],
    ["sub outside the username pattern", { sub: "synth user" }],
    ["name empty", { name: "" }],
    ["name blank", { name: "   " }],
    ["name over 200 characters", { name: "n".repeat(201) }],
    ["name an object", { name: { first: "Synthetic" } }],
    ["role unknown", { role: "owner" }],
    ["role in another case", { role: "Admin" }],
    ["iat a string", { iat: String(NOW_S) }],
    ["dev false", { dev: false }],
    ["dev a string", { dev: "true" }],
    ["an extra claim", { email: "someone@example.invalid" }],
    ["an extra nbf", { nbf: NOW_S }],
  ];
  for (const [label, overrides] of mistyped) {
    await expectRejected(`verify: ${label} is refused`, await rawToken(orgClaims(overrides)), ["bad_claims"], DEVSERVER);
  }

  await expectRejected(
    "verify: a development token whose sub is not dev:<uid> is refused",
    await rawToken(orgClaims({ dev: true, sub: "dev:0a1b2c3d-0000-4000-8000-000000000000" })),
    ["bad_claims"],
    DEVSERVER,
  );
  await expectRejected(
    "verify: a development token carrying a username as sub is refused",
    await rawToken(orgClaims({ dev: true })),
    ["bad_claims"],
    DEVSERVER,
  );
  await expectRejected(
    "verify: an organizational token claiming a dev: subject is refused",
    await rawToken(orgClaims({ sub: `dev:${UID}` })),
    ["bad_claims"],
    DEVSERVER,
  );

  const shortKey = await verifySession(org, new TextEncoder().encode("short"), PROD);
  add("verify: a key below the minimum never verifies", !shortKey.ok);

  let threw = false;
  for (const input of [null, 42, {}, [], "a.b.c", "....", `${h}.${p}`, `${h}..${s}`] as unknown[]) {
    try {
      await verifySession(input as string, SECRET, PROD);
    } catch {
      threw = true;
    }
  }
  add("verify: never throws, whatever it is given", !threw);
}

/* ------------------------------------------------------------- 4. IIS identity */

{
  const parse = (raw: string | null | undefined, domain: string | null = DOMAIN) => parseIisIdentity(raw, domain);
  const username = (raw: string | null | undefined, domain: string | null = DOMAIN) => {
    const result = parse(raw, domain);
    return result.kind === "username" ? result.username : result.kind;
  };

  add("identity: no header is absent", parse(undefined).kind === "absent" && parse(null).kind === "absent");
  add("identity: an empty or blank header is absent", parse("").kind === "absent" && parse("   ").kind === "absent");
  add("identity: with no domain configured, a bare username parses", username("synth.user", null) === "synth.user");
  add("identity: Bearer, in any case, is removed", username("Bearer synth.user", null) === "synth.user" && username("bearer   synth.user", null) === "synth.user");
  add("identity: surrounding whitespace is trimmed", username("  Bearer synth.user  ", null) === "synth.user");
  add("identity: the configured domain is removed", username("SYNTHDOM\\synth.user") === "synth.user");
  add("identity: with a domain configured, a bare username is malformed", username("synth.user") === "malformed" && username("Bearer synth.user") === "malformed");
  add("identity: the domain compares without regard to case", username("Bearer synthdom\\synth.user") === "synth.user");
  add("identity: another domain is malformed", username("OTHERDOM\\synth.user") === "malformed");
  add("identity: a domain when none is configured is malformed", username("SYNTHDOM\\synth.user", null) === "malformed");
  add("identity: a second backslash is malformed", username("SYNTHDOM\\synth\\user") === "malformed");
  add("identity: a domain with no username is malformed", username("SYNTHDOM\\") === "malformed");
  add("identity: Bearer with nothing after it is malformed", username("Bearer", null) === "malformed" && username("Bearer   ", null) === "malformed");
  add("identity: Basic credentials are malformed", username("Basic c3ludGg6cHc=", null) === "malformed");
  add("identity: a Negotiate token is malformed", username("Negotiate YIIGhgYGKwYBBQUCoIIGejCCBnagMDAuBgkqhkiC", null) === "malformed");
  add("identity: an email-style identity is malformed", username("synth.user@example.invalid", null) === "malformed");
  add("identity: a space inside is malformed", username("synth user", null) === "malformed");
  add("identity: a dev: subject is malformed", username(`dev:${UID}`, null) === "malformed");
  add("identity: control characters are malformed", username("synth\u0000user", null) === "malformed" && username("synth\nuser", null) === "malformed");
  add("identity: a leading dot or hyphen is malformed", username(".synth", null) === "malformed" && username("-synth", null) === "malformed");
  add("identity: 50 characters parse, 51 do not", username("u".repeat(50), null) === "u".repeat(50) && username(`SYNTHDOM\\${"u".repeat(51)}`) === "malformed");
  add("identity: an over-long header is malformed", username(`Bearer ${" ".repeat(300)}synth`, null) === "malformed");
  add(
    "identity: the username pattern is the one tokens use",
    isUsername("synth.user") && isUsername("A1_b-2.c") && !isUsername("dev:x") && !isUsername("") && !isUsername(42),
  );

  add("identity: the same username in another case matches", sameIdentity("synth.user", "SYNTH.USER"));
  add("identity: a different username does not match", !sameIdentity("synth.user", "synth.user2"));
  add("identity: a development subject never matches", !sameIdentity(`dev:${UID}`, "dev"));

  const prod = { domain: DOMAIN, development: false };
  const devServer = { domain: DOMAIN, development: true };
  const check = (raw: string | null | undefined, sub: string, options = prod) => {
    const result = checkIdentity(raw, sub, options);
    return result.ok ? "ok" : result.reason;
  };
  add("check: a matching identity passes", check("Bearer SYNTHDOM\\Synth.User", USERNAME) === "ok");
  add("check: a missing identity in production is unavailable", check(undefined, USERNAME) === "identity_unavailable");
  add("check: a missing identity on a development server passes", check(undefined, `dev:${UID}`, devServer) === "ok");
  add("check: a malformed identity is unavailable, in production", check("Basic abc", USERNAME) === "identity_unavailable");
  add(
    "check: a malformed identity is unavailable on a development server too",
    check("Basic abc", USERNAME, devServer) === "identity_unavailable",
  );
  add("check: somebody else's identity is a mismatch", check("SYNTHDOM\\other.user", USERNAME) === "identity_mismatch");
  add(
    "check: a development session under a real identity is a mismatch",
    check("SYNTHDOM\\synth.user", `dev:${UID}`, devServer) === "identity_mismatch",
  );
}

/* -------------------------------------------------------------------- 5. leaks */

{
  const captured: string[] = [];
  const originals = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
    out: process.stdout.write.bind(process.stdout),
    err: process.stderr.write.bind(process.stderr),
  };
  const sink = (...args: unknown[]) => {
    captured.push(args.map(String).join(" "));
  };
  console.log = console.info = console.warn = console.error = console.debug = sink;
  process.stdout.write = ((chunk: unknown) => (captured.push(String(chunk)), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => (captured.push(String(chunk)), true)) as typeof process.stderr.write;

  const results: unknown[] = [];
  let org = "";
  try {
    org = await signSession(ORG, SECRET, NOW);
    const [h, p, s] = org.split(".");
    for (const token of [
      org,
      `${h}.${p}.${(s[0] === "A" ? "B" : "A") + s.slice(1)}`,
      await rawToken(orgClaims({ aud: "another-app" })),
      await rawToken(orgClaims({ email: "someone@example.invalid" })),
      await signSession(DEV, SECRET, NOW),
    ]) {
      results.push(await verifySession(token, SECRET, PROD));
      results.push(await verifySession(token, SECRET, { allowDevTokens: false, now: at(9999) }));
    }
    results.push(readSessionConfig({ EVENTS_SESSION_SECRET: "too-short-synthetic" }));
    results.push(parseIisIdentity("Basic c3ludGg6cHc=", DOMAIN));
    results.push(checkIdentity("SYNTHDOM\\other.user", USERNAME, { domain: DOMAIN, development: false }));
  } finally {
    Object.assign(console, { log: originals.log, info: originals.info, warn: originals.warn, error: originals.error, debug: originals.debug });
    process.stdout.write = originals.out;
    process.stderr.write = originals.err;
  }

  add("leaks: the modules write nothing to the console, stdout or stderr", captured.length === 0, `${captured.length} write(s)`);
  const refusals = JSON.stringify(results.slice(1));
  const secrets = [SECRET_TEXT, org, org.split(".")[1], org.split(".")[2], "too-short-synthetic", "c3ludGg6cHc=", "other.user", "someone@example.invalid"];
  add(
    "leaks: no refusal carries a token, signature, secret, header or address",
    secrets.every((value) => !refusals.includes(value)),
  );
  const rejected = results.filter((result) => typeof result === "object" && result !== null && (result as { ok?: boolean }).ok === false);
  add(
    "leaks: a refused token yields only a reason code, never claims",
    // `reason` for a token or an identity, `problem` for the configuration.
    rejected.every((result) => {
      const keys = Object.keys(result as object).sort().join(",");
      return keys === "ok,reason" || keys === "ok,problem";
    }),
  );
  add("leaks: a refused token never carries the name", !refusals.includes(NAME));
}

/* ------------------------------------------------- 6. the session resolver */

const DEFAULT_ID = DEFAULT_USER_ID;
const REQUEST_ID = "5e6f7a8b-1111-4222-8333-444455556666";
const ROW: User = {
  id: UID,
  name: "Row Display Name",
  email: "row@example.invalid",
  title: "Synthetic Title",
  role: "member",
  initials: "RD",
  accent: "blue",
};
const DEFAULT_ROW: User = { ...ROW, id: DEFAULT_ID, name: "Synthetic Default Persona" };
const DEV_ENV = { NODE_ENV: "development", EVENTS_SESSION_SECRET: SECRET_TEXT };
const PROD_ENV = { NODE_ENV: "production", EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_IIS_DOMAIN: DOMAIN };
const IIS_SELF = `Bearer ${DOMAIN}\\${USERNAME}`;

type Attempt = {
  user?: User;
  error?: unknown;
  /** Every id the resolver asked the user store for. */
  lookups: string[];
  actor: { userId: string; name: string; fallback: boolean } | undefined;
};

type Sources = {
  env: Record<string, string | undefined>;
  cookie?: string;
  authorization?: string | null;
  rows?: User[];
};

/** The resolver with synthetic sources; every id it looks up lands in `lookups`. */
function resolverFor(options: Sources, lookups: string[]) {
  const rows = new Map((options.rows ?? [ROW, DEFAULT_ROW]).map((row) => [row.id, row]));
  return createCurrentUserResolver({
    readSessionCookie: async () => options.cookie,
    readAuthorization: async () => options.authorization ?? null,
    loadUser: async (id) => {
      lookups.push(id);
      return rows.get(id) ?? null;
    },
    env: options.env,
    now: () => NOW,
  });
}

/** Runs the resolver once, in its own request context. */
async function resolveWith(options: Sources): Promise<Attempt> {
  const lookups: string[] = [];
  const resolve = resolverFor(options, lookups);
  return runWithRequestContext(REQUEST_ID, async () => {
    try {
      const user = await resolve();
      return { user, lookups, actor: currentRequestContext().actor };
    } catch (error) {
      return { error, lookups, actor: currentRequestContext().actor };
    }
  });
}

/** `"401 session_expired expired"`, `"500 internal session_misconfigured"`, or `"ok"`. */
function outcome(attempt: Attempt): string {
  if (attempt.error === undefined) return "ok";
  if (attempt.error instanceof ApiError) return `${attempt.error.status} ${attempt.error.code} ${attempt.error.reason}`;
  return `threw ${String(attempt.error)}`;
}

/** Captures everything the logger writes while `work` runs. */
async function captureLog<T>(work: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  const sink = ((chunk: unknown) => (lines.push(String(chunk)), true)) as typeof process.stdout.write;
  process.stdout.write = sink;
  process.stderr.write = sink;
  try {
    return { result: await work(), lines };
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
}

const authLines: string[] = [];
async function attempt(options: Parameters<typeof resolveWith>[0]): Promise<Attempt> {
  const { result, lines } = await captureLog(() => resolveWith(options));
  authLines.push(...lines);
  return result;
}

{
  const org = await signSession(ORG, SECRET, NOW);
  const dev = await signSession(DEV, SECRET, NOW);
  const expiredOrg = await signSession(ORG, SECRET, at(-7200));
  const expiredDev = await signSession(DEV, SECRET, at(-7200));
  const [h, p, sig] = dev.split(".");
  const tamperedDev = `${h}.${p}.${(sig[0] === "A" ? "B" : "A") + sig.slice(1)}`;

  // M13 S3, C1: there is no default persona any more, in development either.
  const devMissing = await attempt({ env: DEV_ENV });
  add(
    "session: development, no cookie -> 401 session_expired missing, nobody looked up, no actor",
    outcome(devMissing) === "401 session_expired missing" && devMissing.lookups.length === 0 && devMissing.actor === undefined,
    outcome(devMissing),
  );
  const emptyCookie = await attempt({ env: DEV_ENV, cookie: "" });
  add(
    "session: development, an empty cookie counts as no cookie",
    outcome(emptyCookie) === "401 session_expired missing" && emptyCookie.lookups.length === 0,
  );

  const prodMissing = await attempt({ env: PROD_ENV, authorization: IIS_SELF });
  add(
    "session: production, no cookie -> 401 session_expired, nobody looked up",
    outcome(prodMissing) === "401 session_expired missing" && prodMissing.lookups.length === 0,
    outcome(prodMissing),
  );

  const valid = await attempt({ env: PROD_ENV, cookie: org, authorization: IIS_SELF });
  add(
    "session: production, a valid token and a matching identity resolve the user",
    outcome(valid) === "ok" && valid.user?.id === UID && valid.lookups.join() === UID,
    outcome(valid),
  );
  add(
    "session: identity and role come from the token, display fields from the row",
    valid.user?.role === "organizer" &&
      valid.user?.name === NAME &&
      valid.user?.email === ROW.email &&
      valid.user?.title === ROW.title &&
      valid.user?.initials === ROW.initials,
  );
  add(
    "session: the actor is noted, not as a fallback",
    valid.actor?.userId === UID && valid.actor?.name === NAME && valid.actor?.fallback === false,
  );
  const otherCase = await attempt({ env: PROD_ENV, cookie: org, authorization: `${DOMAIN.toLowerCase()}\\SYNTH.USER` });
  add("session: the identity matches without regard to case", outcome(otherCase) === "ok", outcome(otherCase));

  const devSession = await attempt({ env: DEV_ENV, cookie: dev });
  add(
    "session: development, a persona token resolves without an IIS identity",
    outcome(devSession) === "ok" && devSession.user?.id === UID && devSession.user?.role === "member",
    outcome(devSession),
  );
  const devInProd = await attempt({ env: PROD_ENV, cookie: dev, authorization: IIS_SELF });
  add(
    "session: production, a persona token -> 401 session_expired dev_token",
    outcome(devInProd) === "401 session_expired dev_token" && devInProd.lookups.length === 0,
    outcome(devInProd),
  );

  for (const [label, cookie, reason] of [
    ["an expired persona token", expiredDev, "expired"],
    ["a tampered persona token", tamperedDev, "bad_signature"],
    ["a garbage cookie", "not-a-token", "malformed"],
    ["a token signed with another secret", await signSession(DEV, OTHER_SECRET, NOW), "bad_signature"],
  ] as const) {
    const result = await attempt({ env: DEV_ENV, cookie });
    add(
      `session: development, ${label} -> 401 ${reason}, never the default persona`,
      outcome(result) === `401 session_expired ${reason}` && !result.lookups.includes(DEFAULT_ID) && result.user === undefined,
      outcome(result),
    );
  }
  const expiredProd = await attempt({ env: PROD_ENV, cookie: expiredOrg, authorization: IIS_SELF });
  add("session: production, an expired token -> 401 expired", outcome(expiredProd) === "401 session_expired expired", outcome(expiredProd));

  const noHeader = await attempt({ env: PROD_ENV, cookie: org });
  add(
    "session: production, no IIS identity -> 401 identity_unavailable",
    outcome(noHeader) === "401 identity_unavailable identity_unavailable" && noHeader.lookups.length === 0,
    outcome(noHeader),
  );
  const badHeader = await attempt({ env: PROD_ENV, cookie: org, authorization: "Basic c3ludGg6cHc=" });
  add(
    "session: production, a malformed identity -> 401 identity_unavailable",
    outcome(badHeader) === "401 identity_unavailable identity_unavailable",
    outcome(badHeader),
  );
  const otherPerson = await attempt({ env: PROD_ENV, cookie: org, authorization: `${DOMAIN}\\other.user` });
  add(
    "session: production, somebody else's identity -> 401 session_expired identity_mismatch",
    outcome(otherPerson) === "401 session_expired identity_mismatch" && otherPerson.lookups.length === 0,
    outcome(otherPerson),
  );
  const devUnderIdentity = await attempt({ env: { ...DEV_ENV, EVENTS_IIS_DOMAIN: DOMAIN }, cookie: dev, authorization: IIS_SELF });
  add(
    "session: development, a persona token under a real identity -> identity_mismatch",
    outcome(devUnderIdentity) === "401 session_expired identity_mismatch",
    outcome(devUnderIdentity),
  );

  const gone = await attempt({ env: DEV_ENV, cookie: dev, rows: [DEFAULT_ROW] });
  add(
    "session: a token for a user row that is gone -> 401 user_missing, never the default persona",
    outcome(gone) === "401 session_expired user_missing" && gone.lookups.join() === UID,
    outcome(gone),
  );

  for (const env of [{ NODE_ENV: "development" }, { NODE_ENV: "production", EVENTS_IIS_DOMAIN: DOMAIN }]) {
    const misconfigured = await attempt({ env, authorization: IIS_SELF });
    add(
      `session: ${env.NODE_ENV}, no secret -> 500, and no fallback`,
      outcome(misconfigured) === "500 internal session_misconfigured" && misconfigured.lookups.length === 0,
      outcome(misconfigured),
    );
  }

  const refusals = [prodMissing, devInProd, expiredProd, noHeader, otherPerson, gone];
  add("session: no refusal notes an actor", refusals.every((result) => result.actor === undefined));
  add(
    "session: a refusal's message is the generic label, not the reason",
    refusals.every((result) => result.error instanceof ApiError && !/expired|missing|token|identity_/.test(result.error.message)),
  );
}

/* -------------------------------------------------------------- 7. the cookie */

{
  const options = sessionCookieOptions({});
  add(
    "cookie: eb_session, HttpOnly, SameSite=Lax, path /, Max-Age 3600",
    SESSION_COOKIE === "eb_session" &&
      options.httpOnly === true &&
      options.sameSite === "lax" &&
      options.path === "/" &&
      options.maxAge === 3600,
  );
  add(
    "cookie: Secure only when the configured address is https",
    sessionCookieOptions({ EVENTS_APP_BASE_URL: "https://events.example.invalid" }).secure === true &&
      sessionCookieOptions({ EVENTS_APP_BASE_URL: "http://localhost:3000" }).secure === false &&
      sessionCookieOptions({ EVENTS_APP_BASE_URL: "not a url" }).secure === false &&
      options.secure === false,
  );
  add("cookie: the old persona cookie is a different name", LEGACY_PERSONA_COOKIE === "eb_persona");
}

/* ------------------------------------------------------------- 8. personas */

{
  const fixtures = Object.values(SEED_USER_IDS);
  add("personas: the five fixtures are personas", fixtures.length === 5 && fixtures.every(isPersonaId));
  add(
    "personas: anyone else is not, nor a fixture id in another case",
    !isPersonaId(UID) && !isPersonaId(fixtures[0].toUpperCase()) && !isPersonaId(""),
  );

  const status = (env: Record<string, string | undefined>) => {
    try {
      assertPersonaRouteAvailable(env);
      return "available";
    } catch (error) {
      return error instanceof ApiError ? String(error.status) : "threw";
    }
  };
  add("personas: the route is available on a development server", status({ NODE_ENV: "development" }) === "available");
  add(
    "personas: the route is 404 in production, test, or with NODE_ENV unset",
    status({ NODE_ENV: "production" }) === "404" && status({ NODE_ENV: "test" }) === "404" && status({}) === "404",
  );

  const route = readFileSync(new URL("../app/api/session/route.ts", import.meta.url), "utf8");
  const guarded = route.match(/withErrorHandling\(async \([^)]*\) => \{\s*assertPersonaRouteAvailable\(\);/g) ?? [];
  add("personas: GET and POST /api/session check availability before anything else", guarded.length === 2);
  add(
    "personas: POST asks isPersonaId before looking anyone up, and issues a development session",
    /isPersonaId\(body\.userId\) \? await db\.users\.get\(body\.userId\) : null/.test(route) &&
      route.includes('issueSession({ kind: "development"'),
  );

  const session = readFileSync(new URL("../lib/session.ts", import.meta.url), "utf8");
  add(
    "personas: listPersonas is empty outside development and filters to fixtures",
    /if \(!isDevelopment\(\)\) return \[\];/.test(session) && session.includes(".filter((user) => isPersonaId(user.id))"),
  );
}

/* ------------------------------------------------------ 9. the API boundary */

{
  const rows: AuditInput[] = [];
  const withHandling = createErrorHandling(async (input) => {
    rows.push(input);
  });
  const EVENT_ID = "7a1b2c3d-1111-4222-8333-444455556666";
  let writes = 0;

  // The handler a route would be: who is asking first, then its own rules,
  // then the write. Inside the wrapper's request context, as in a real route.
  const call = async (sources: Sources, body?: () => never) => {
    const resolve = resolverFor(sources, []);
    const handler = withHandling(
      async (request: Request, context: { params: Promise<{ id: string }> }) => {
        void request;
        void context;
        await resolve();
        if (body) body();
        writes += 1;
        return Response.json({ ok: true });
      },
      { audit: "event.publish" },
    );
    const request = new Request(`http://localhost/api/events/${EVENT_ID}/publish`, {
      method: "POST",
      headers: { "x-request-id": REQUEST_ID },
    });
    rows.length = 0;
    const { result } = await captureLog(() => handler(request, { params: Promise.resolve({ id: EVENT_ID }) }));
    return { response: result, json: await result.json(), row: rows[0] };
  };

  const org = await signSession(ORG, SECRET, NOW);
  const expiredOrg = await signSession(ORG, SECRET, at(-7200));

  const expired = await call({ env: PROD_ENV, cookie: expiredOrg, authorization: IIS_SELF });
  add(
    "boundary: an expired session is a 401 with code session_expired",
    expired.response.status === 401 && expired.json.error?.code === "session_expired",
    JSON.stringify(expired.json),
  );
  add(
    "boundary: the response carries a message and a code, never the reason",
    Object.keys(expired.json.error ?? {}).sort().join() === "code,message" && !JSON.stringify(expired.json).includes('"expired"'),
    JSON.stringify(expired.json),
  );
  add("boundary: the handler never got past the session check", writes === 0);
  add(
    "boundary: audited as denied, 401, reason expired, with no actor",
    expired.row?.outcome === "denied" &&
      expired.row?.httpStatus === 401 &&
      expired.row?.reasonCode === "expired" &&
      expired.row?.actor === null,
    JSON.stringify(expired.row),
  );

  const unavailable = await call({ env: PROD_ENV, cookie: org });
  add(
    "boundary: a missing IIS identity is a 401 with code identity_unavailable",
    unavailable.response.status === 401 &&
      unavailable.json.error?.code === "identity_unavailable" &&
      unavailable.row?.reasonCode === "identity_unavailable" &&
      writes === 0,
    JSON.stringify(unavailable.json),
  );

  const forbidden = await call({ env: PROD_ENV, cookie: org, authorization: IIS_SELF }, () => {
    throw ApiError.forbidden(undefined, "not_host");
  });
  add(
    "boundary: a known person refused permission is still a 403, with the actor recorded",
    forbidden.response.status === 403 &&
      forbidden.json.error?.code === "forbidden" &&
      forbidden.row?.outcome === "denied" &&
      forbidden.row?.actor?.userId === UID &&
      writes === 0,
    JSON.stringify(forbidden.json),
  );

  const allowed = await call({ env: PROD_ENV, cookie: org, authorization: IIS_SELF });
  add(
    "boundary: a valid session reaches the handler and is audited as its actor",
    allowed.response.status === 200 && writes === 1 && allowed.row?.outcome === "success" && allowed.row?.actor?.userId === UID,
  );

  const misconfigured = await call({ env: { NODE_ENV: "production" }, cookie: org, authorization: IIS_SELF });
  add(
    "boundary: a misconfigured server is a 500 that says nothing about why",
    misconfigured.response.status === 500 &&
      misconfigured.json.error?.code === "internal" &&
      misconfigured.row?.reasonCode === "session_misconfigured" &&
      writes === 1,
    JSON.stringify(misconfigured.json),
  );
}

/* ------------------------------------------------------------------ 10. log */

{
  const parsed = authLines.map((line) => {
    try {
      return JSON.parse(line) as Record<string, unknown>;
    } catch {
      return { unparsed: line };
    }
  });
  const rejected = parsed.filter((line) => line.event === "auth.session_rejected");
  const misconfigured = parsed.filter((line) => line.event === "auth.misconfigured");
  add("log: every line the resolver wrote is a JSON auth.* line", parsed.every((line) => String(line.event ?? "").startsWith("auth.")), JSON.stringify(parsed[0]));
  add("log: one auth.session_rejected line per refusal (14 here)", rejected.length === 14, String(rejected.length));
  add(
    "log: each carries component auth, a reason code and the request id",
    rejected.every((line) => line.component === "auth" && typeof line.reason === "string" && line.requestId === REQUEST_ID),
  );
  add(
    "log: expired and missing sessions are info, everything else warn",
    rejected.every((line) => (line.reason === "expired" || line.reason === "missing" ? line.level === "info" : line.level === "warn")),
    JSON.stringify(rejected.map((line) => `${line.level}:${line.reason}`)),
  );
  add(
    "log: a missing secret is an error line naming the rule",
    misconfigured.length === 2 && misconfigured.every((line) => line.level === "error" && line.reason === "secret_missing"),
  );
  const text = authLines.join("\n");
  const forbiddenValues = [SECRET_TEXT, USERNAME, "other.user", NAME, ROW.name, ROW.email, UID, DEFAULT_ID, "c3ludGg6cHc=", "eyJ"];
  add(
    "log: no line carries a token, secret, username, name, email, user id or header",
    forbiddenValues.every((value) => !text.includes(value)),
    forbiddenValues.filter((value) => text.includes(value)).join(),
  );
}

/* -------------------------------------------------------- 11. module shape */

{
  const sources = ["config", "cookie", "currentUser", "identity", "pageRefusal", "personas", "signIn", "token"].map((name) =>
    readFileSync(new URL(`../lib/auth/${name}.ts`, import.meta.url), "utf8"),
  );
  const routes = readFileSync(new URL("../lib/auth/routes.ts", import.meta.url), "utf8");
  add(
    "shape: lib/auth/routes.ts, which the proxy imports, holds no secret and is not server-only",
    !routes.includes('import "server-only";') && !/\bimport\b[^;]*from/.test(routes) && !/SECRET|jose|db\b/.test(routes.replace(/^\s*(\/\/|\*).*$/gm, "")),
  );
  const session = readFileSync(new URL("../lib/session.ts", import.meta.url), "utf8");
  add("shape: every lib/auth module imports server-only", sources.every((source) => source.includes('import "server-only";')));
  add(
    "shape: no auth or session module is a Server Functions module",
    [...sources, session].every((source) => !/["']use server["']/.test(source.replace(/^\s*(\/\/|\*).*$/gm, ""))),
  );
  add("shape: no auth module writes to the console", sources.every((source) => !/\bconsole\./.test(source)));
}

/* --------------------------------------------------- 12. pages and the client */

const {
  DEFAULT_RETURN_PATH,
  SERVER_ERROR_PATH,
  SIGN_IN_PATH,
  UNAUTHORIZED_PATH,
  missingSessionRedirect,
  missingSessionTarget,
  parseUnauthorizedReason,
  safeReturnPath,
  signInPath,
  unauthorizedPath,
} = await import("../lib/auth/routes.ts");
const { pageRefusalFor } = await import("../lib/auth/pageRefusal.ts");
const { createPageAudit } = await import("../lib/pageAudit.ts");
const { notePageRefusal } = await import("../lib/requestContext.ts");
const { fetchJson, RequestError } = await import("../lib/api.ts");

// The proxy's rule (M13 S3: sign-in in production, the persona choice in development).
{
  const prod = (pathname: string, extra: Partial<{ method: string; hasSessionCookie: boolean; search: string }> = {}) =>
    missingSessionRedirect({ method: "GET", pathname, hasSessionCookie: false, development: false, ...extra });
  const dev = (pathname: string) => missingSessionRedirect({ method: "GET", pathname, hasSessionCookie: false, development: true });
  add("proxy: production page with no cookie -> sign-in, back to the board", prod("/events") === "/api/user");
  add(
    "proxy: production keeps the page and query it was going to",
    prod("/events/x", { search: "?view=host" }) === `/api/user?returnTo=${encodeURIComponent("/events/x?view=host")}`,
  );
  add("proxy: the root returns to the root", prod("/") === `/api/user?returnTo=${encodeURIComponent("/")}`);
  add("proxy: HEAD is a page request too", prod("/events", { method: "HEAD" }) === SIGN_IN_PATH);
  add("proxy: development page with no cookie -> the persona choice", dev("/events") === "/unauthorized?reason=no_session");
  add("proxy: a cookie that is present is never judged here", prod("/events", { hasSessionCookie: true }) === null);
  add(
    "proxy: never redirects an API request, sign-in included",
    prod("/api/events") === null && prod("/api") === null && prod("/api/session") === null && prod(SIGN_IN_PATH) === null,
  );
  add("proxy: never a non-GET", prod("/events", { method: "POST" }) === null);
  add(
    "proxy: the no-session pages are never redirected (no loop)",
    prod(UNAUTHORIZED_PATH) === null && prod(SERVER_ERROR_PATH) === null && prod(`${UNAUTHORIZED_PATH}/x`) === null &&
      dev(UNAUTHORIZED_PATH) === null,
  );
  add(
    "proxy: each target itself passes the rule (no loop)",
    [missingSessionTarget(false, "/events/x"), missingSessionTarget(true)].every((target) => prod(new URL(target, "http://h").pathname) === null),
  );
  add("proxy: a look-alike path is not exempt", prod("/apiary") !== null && prod("/unauthorizedx") !== null);
  const source = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
  add(
    "proxy: reads only whether the cookie exists -- no verification, no secret",
    source.includes("missingSessionRedirect") && !/verifySession|jose|requireSessionConfig|getCurrentUser/.test(source),
  );
}

// Where sign-in may send someone back to.
{
  add("returnTo: an ordinary page and its query survive", safeReturnPath("/events/abc?view=host") === "/events/abc?view=host");
  add("returnTo: harmless dot segments are normalized, not refused", safeReturnPath("/events/./abc") === "/events/abc" && safeReturnPath("/x/../events") === "/events");
  const hostile = [
    undefined, "", "events", "https://evil.example/x", "//evil.example/x", "/\\evil.example", "/\\/evil.example",
    "\\evil.example", "/%0d%0aSet-Cookie:x", "/ev\nents", "/ev\tents", "javascript:alert(1)", "/api/events",
    "/api/user?returnTo=/x", "/unauthorized", "/server-error", "/x".padEnd(2000, "x"), ["/events"],
    // Dot segments that normalize into a scheme-relative `//host` (found in the S3 review).
    "/.//evil.example", "/..//evil.example", "/%2e//evil.example", "/%2E%2E//evil.example", "/a/..//evil.example",
    "/events/../..//evil.example/x", "/././/evil.example", "/api/../..//evil.example",
  ];
  const leaked = hostile.filter((value) => safeReturnPath(value) !== DEFAULT_RETURN_PATH && !String(safeReturnPath(value)).startsWith("/%0d"));
  add("returnTo: anything else goes back to the board", leaked.length === 0, JSON.stringify(leaked));
  add(
    "returnTo: an encoded CR/LF stays encoded, a path, never a header",
    !/[\r\n]/.test(safeReturnPath("/%0d%0aSet-Cookie:x")) && safeReturnPath("/%0d%0aSet-Cookie:x").startsWith("/"),
  );
  add("returnTo: the sign-in link encodes it, and omits it for the board", signInPath("/events/x") === "/api/user?returnTo=%2Fevents%2Fx" && signInPath("/events") === "/api/user" && signInPath("//evil") === "/api/user");
}

// `/unauthorized`'s reason parameter.
{
  const all = ["no_session", "session_expired", "identity_unavailable", "not_eligible", "session_not_stored"];
  add("routes: reasons round-trip", all.every((reason) => parseUnauthorizedReason(reason) === reason));
  add(
    "routes: anything else is no reason",
    [undefined, "", "expired", ["session_expired"], "<script>", "session_expired ", "missing"].every((value) => parseUnauthorizedReason(value) === null),
  );
  add("routes: the path carries the code only", unauthorizedPath("identity_unavailable") === "/unauthorized?reason=identity_unavailable");
}

// A page's refusal.
{
  const PROD = { development: false };
  const DEV = { development: true };
  const expired = pageRefusalFor(ApiError.unauthorized("session_expired", "expired"), PROD);
  add(
    "page: production, session_expired -> sign-in, 401, the check's reason",
    expired?.target === "/api/user" && expired.status === 401 && expired.reason === "expired",
  );
  const missing = pageRefusalFor(ApiError.unauthorized("session_expired", "missing"), PROD);
  add("page: production, no cookie -> sign-in too", missing?.target === "/api/user" && missing.reason === "missing");
  const devMissing = pageRefusalFor(ApiError.unauthorized("session_expired", "missing"), DEV);
  add("page: development, no cookie -> the persona choice (no_session)", devMissing?.target === "/unauthorized?reason=no_session");
  const devExpired = pageRefusalFor(ApiError.unauthorized("session_expired", "bad_signature"), DEV);
  add("page: development, a refused cookie -> the persona choice (session_expired)", devExpired?.target === "/unauthorized?reason=session_expired");
  const identity = pageRefusalFor(ApiError.unauthorized("identity_unavailable", "identity_unavailable"), PROD);
  add("page: identity_unavailable -> its own reason, never sign-in", identity?.target === "/unauthorized?reason=identity_unavailable" && identity.status === 401);
  const misconfigured = pageRefusalFor(new ApiError(500, "x", { code: "internal", reason: "session_misconfigured" }), PROD);
  add("page: a misconfigured secret -> /server-error, 500", misconfigured?.target === "/server-error" && misconfigured.status === 500 && misconfigured.reason === "session_misconfigured");
  add(
    "page: anything else is not a session refusal",
    pageRefusalFor(ApiError.forbidden(), PROD) === null &&
      pageRefusalFor(ApiError.notFound(), PROD) === null &&
      pageRefusalFor(new ApiError(500, "x", { code: "internal" }), PROD) === null &&
      pageRefusalFor(new Error("database down"), PROD) === null &&
      pageRefusalFor(undefined, PROD) === null,
  );
  add(
    "page: no target carries more than a fixed code",
    [expired, missing, devMissing, devExpired, identity, misconfigured].every(
      (refusal) => refusal !== null && /^\/[a-z/-]+(\?reason=[a-z_]+)?$/.test(refusal.target),
    ),
  );
}

// A refused page's audit row.
{
  const REQUEST = "7b2f9a10-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
  async function pageRow(act: (audit: Awaited<ReturnType<ReturnType<typeof createPageAudit>>>) => void) {
    const written: AuditInput[] = [];
    const callbacks: Array<() => Promise<void>> = [];
    const begin = createPageAudit({
      after: (callback) => {
        callbacks.push(callback);
      },
      readHeaders: async () => new Headers({ "x-request-id": REQUEST }),
      record: async (input) => {
        written.push(input);
      },
    });
    await runWithRequestContext(REQUEST, async () => {
      act(await begin("board.view"));
    });
    for (const callback of callbacks) await callback();
    return written[0];
  }
  const refused = await pageRow(() => notePageRefusal({ status: 401, reason: "expired" }));
  add(
    "page audit: a refused page is denied, 401, with the reason and no actor",
    refused?.outcome === "denied" && refused.httpStatus === 401 && refused.reasonCode === "expired" && refused.actor === null,
    JSON.stringify(refused),
  );
  const broken = await pageRow(() => notePageRefusal({ status: 500, reason: "session_misconfigured" }));
  add(
    "page audit: a misconfigured server is error, 500, session_misconfigured",
    broken?.outcome === "error" && broken.httpStatus === 500 && broken.reasonCode === "session_misconfigured",
  );
  const plain = await pageRow(() => undefined);
  add("page audit: a render that just fails is still error, 500, no reason", plain?.outcome === "error" && plain.httpStatus === 500 && plain.reasonCode === null);
  const decided = await pageRow((audit) => {
    audit.success();
    notePageRefusal({ status: 401, reason: "expired" });
  });
  add("page audit: an outcome the page stated is never overridden", decided?.outcome === "success" && decided.httpStatus === 200);
}

// fetchJson and an expired session.
{
  const realFetch = globalThis.fetch;
  async function call(status: number, body: unknown, init: RequestInit = { method: "POST", body: "{}" }) {
    const requests: string[] = [];
    let reloads = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, given?: RequestInit) => {
      requests.push(`${given?.method ?? "GET"} ${String(input)}`);
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const settled = fetchJson("/api/events/x/registrations", init, () => {
      reloads += 1;
    }).then(
      (value) => ({ state: "resolved" as const, value }),
      (error: unknown) => ({ state: "rejected" as const, error }),
    );
    const outcome = await Promise.race([settled, new Promise<{ state: "pending" }>((resolve) => setTimeout(() => resolve({ state: "pending" }), 50))]);
    globalThis.fetch = realFetch;
    return { outcome, requests, reloads: () => reloads };
  }

  const expired = await call(401, { error: { message: "m", code: "session_expired" } });
  add("fetchJson: 401 session_expired reloads the page once", expired.reloads() === 1);
  add("fetchJson: ...and never settles, so no error is shown", expired.outcome.state === "pending");
  add("fetchJson: ...and the mutation is sent exactly once, never replayed", expired.requests.length === 1 && expired.requests[0].startsWith("POST "));
  await new Promise((resolve) => setTimeout(resolve, 60));
  add("fetchJson: ...still once after waiting", expired.requests.length === 1 && expired.reloads() === 1);

  const identity = await call(401, { error: { message: "m", code: "identity_unavailable" } });
  add(
    "fetchJson: 401 identity_unavailable is thrown, no reload",
    identity.reloads() === 0 && identity.outcome.state === "rejected" &&
      identity.outcome.error instanceof RequestError && identity.outcome.error.status === 401 && identity.outcome.error.code === "identity_unavailable",
  );
  const forbidden = await call(403, { error: { message: "m", code: "forbidden" } });
  add(
    "fetchJson: 403 stays a thrown refusal with its own code, no reload",
    forbidden.reloads() === 0 && forbidden.outcome.state === "rejected" &&
      forbidden.outcome.error instanceof RequestError && forbidden.outcome.error.status === 403 && forbidden.outcome.error.code === "forbidden",
  );
  const bare = await call(401, null);
  add("fetchJson: a 401 with no code is thrown, not reloaded", bare.reloads() === 0 && bare.outcome.state === "rejected");
  const ok = await call(200, { ok: 1 }, { method: "GET" });
  add("fetchJson: success unchanged", ok.outcome.state === "resolved" && (ok.outcome.value as { ok: number }).ok === 1 && ok.reloads() === 0);
}

// The pages and the frame, as written.
{
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const exists = (path: string) => {
    try {
      readFileSync(new URL(`../${path}`, import.meta.url));
      return true;
    } catch {
      return false;
    }
  };
  // A route group is not part of the URL, so these are still /events, /events/:id, /events/new.
  const pages = ["app/(board)/events/page.tsx", "app/(board)/events/[id]/page.tsx", "app/(board)/events/new/page.tsx"];
  add("routes: the board pages are in the (board) group", pages.every(exists));
  add(
    "routes: their URLs are unchanged",
    JSON.stringify(pages.map((page) => page.replace(/^app/, "").replace("/(board)", "").replace(/\/page\.tsx$/, ""))) ===
      JSON.stringify(["/events", "/events/[id]", "/events/new"]),
  );
  add("routes: nothing is left at the old location", !exists("app/events/page.tsx") && !exists("app/events/[id]/page.tsx") && !exists("app/events/new/page.tsx"));
  add("routes: / still redirects to /events", /redirect\("\/events"\)/.test(read("app/page.tsx")));
  add("frame: the root layout no longer renders AppShell", !/import \{ AppShell \}|<AppShell/.test(read("app/layout.tsx")));
  add("frame: the (board) layout does", /<AppShell>\{children\}<\/AppShell>/.test(read("app/(board)/layout.tsx")));
  add("frame: board pages keep their 404 inside the frame", exists("app/(board)/not-found.tsx"));
  // Next does not re-render a shared layout on a client-side navigation, so
  // AppShell's check does not run then: each board page must ask itself.
  const { readdirSync } = await import("node:fs");
  const boardPages = (readdirSync(new URL("../app/(board)", import.meta.url), { recursive: true }) as string[])
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => /(^|\/)page\.tsx$/.test(file))
    .map((file) => `app/(board)/${file}`)
    .sort();
  const unchecked = boardPages.filter((page) => !/await (Promise\.all\(\[\s*)?getCurrentUser\(\)/.test(read(page)));
  add(
    "frame: every page in the (board) group checks the session itself, not only through the layout",
    boardPages.length === 3 && unchecked.length === 0,
    `pages ${JSON.stringify(boardPages)}; unchecked ${JSON.stringify(unchecked)}`,
  );
  for (const page of ["app/unauthorized/page.tsx", "app/server-error/page.tsx", "app/not-found.tsx"]) {
    const source = read(page);
    add(`frame: ${page} reads no session and no cookie`, !/getCurrentUser|cookies\(|headers\(|AppShell/.test(source));
  }
  add("frame: /server-error touches neither the session module nor the database", !/lib\/session|lib\/db/.test(read("app/server-error/page.tsx")));
  const shell = read("components/layout/AppShell.tsx");
  add(
    "switcher: rendered only on a development server",
    /isDevelopment\(\) \? \(\s*<PersonaSwitcher[^]*?\) : \(\s*<CurrentUser/.test(shell) && (shell.match(/<PersonaSwitcher/g) ?? []).length === 1,
  );
  add("switcher: /unauthorized offers personas only in development", /isDevelopment\(\) &&/.test(read("app/unauthorized/page.tsx")));
  const labels = read("lib/labels.ts");
  add("switcher: the footnote no longer says there is no sign-in", !labels.includes("אין התחברות בפרויקט הזה"));
  const session = read("lib/session.ts");
  add(
    "session: a route handler gets the 401, a render gets the redirect",
    /return inRouteHandler\(\) \? resolveCurrentUser\(\) : resolveForRender\(\);/.test(session) &&
      /const resolveForRender = cache\(/.test(session) && /redirect\(refusal\.target\)/.test(session),
  );
  add(
    "session: a render notes its request id before checking (the refusal's log line carries it)",
    session.indexOf("noteRequestId(") > -1 && session.indexOf("noteRequestId(") < session.indexOf("await resolveCurrentUser()"),
  );
}

/* -------------------------------------------- 13. organizational sign-in (S3) */

const { createSignIn } = await import("../lib/auth/signIn.ts");
const { parsePeopleTable } = await import("../lib/data/peopleTable.mts");
const { MAX_SIGN_IN_ATTEMPTS, SIGN_IN_ATTEMPTS_COOKIE, signInAttemptsCookieOptions } = await import("../lib/auth/cookie.ts");
import type { DirectoryEntry } from "../lib/data/people.ts";
import type { SessionSubject } from "../lib/auth/token.ts";

// The People name setting (M13-D2).
{
  const quoted = (raw: string | undefined) => {
    const parsed = parsePeopleTable(raw);
    return parsed.ok ? parsed.quoted : parsed.problem;
  };
  add("people table: unset is DEV's dbo.People", quoted(undefined) === "[dbo].[People]" && quoted("  ") === "[dbo].[People]");
  add("people table: a three-part name is bracketed part by part", quoted("HR_Db.dbo.People") === "[HR_Db].[dbo].[People]");
  const refused = ["People", "a.b.c.d", "dbo.Peo;ple", "[dbo].[People]", "dbo. People", "dbo.People--", "db..People", "dbo.People;DROP TABLE x", "dbo.\"People\"", "1db.dbo.People"];
  add(
    "people table: anything but plain identifiers is refused",
    refused.every((raw) => quoted(raw) === "people_table_invalid"),
    JSON.stringify(refused.filter((raw) => quoted(raw) !== "people_table_invalid")),
  );
}

const SIGN_IN_USER = "s3.member";
const SIGN_IN_ROW_ID = "3f0c6a2e-8b1d-4e5f-9a7c-2d4b6e8f0a1c";
const PERSON: DirectoryEntry = {
  userName: "S3.Member",
  firstName: " Synthetic ",
  lastName: "Employee ",
  isActive: true,
  role: null,
  mappingId: null,
};

type SignInRun = {
  location: string;
  headerReads: number;
  lookups: string[];
  mappings: string[];
  issued: SessionSubject[];
  attemptsWritten: number[];
  lines: string[];
  error?: unknown;
};

async function signInWith(options: {
  env?: Record<string, string>;
  authorization?: string | null;
  people?: DirectoryEntry[] | (() => never);
  attempts?: number;
  returnTo?: string;
  issueFails?: unknown;
}): Promise<SignInRun> {
  const run: SignInRun = { location: "", headerReads: 0, lookups: [], mappings: [], issued: [], attemptsWritten: [], lines: [] };
  const signIn = createSignIn({
    readAuthorization: async () => {
      run.headerReads += 1;
      return options.authorization === undefined ? `Bearer ${DOMAIN}\\${SIGN_IN_USER}` : options.authorization;
    },
    findPeople: async (userName) => {
      run.lookups.push(userName);
      const people = options.people ?? [PERSON];
      if (typeof people === "function") return people();
      return people;
    },
    ensureMapping: async (userName) => {
      run.mappings.push(userName);
      return SIGN_IN_ROW_ID;
    },
    issueSession: async (subject) => {
      if (options.issueFails !== undefined) throw options.issueFails;
      run.issued.push(subject);
    },
    readAttempts: async () => options.attempts ?? 0,
    writeAttempts: async (count) => {
      run.attemptsWritten.push(count);
    },
    isDirectoryMisconfigured: (error) => error instanceof Error && error.name === "PeopleConfigError",
    env: options.env ?? PROD_ENV,
  });
  const { result, lines } = await captureLog(async () => {
    try {
      return await signIn({ returnTo: options.returnTo });
    } catch (error) {
      run.error = error;
      return "";
    }
  });
  run.location = result;
  run.lines = lines;
  return run;
}

const signInRuns: SignInRun[] = [];
async function signInCase(options: Parameters<typeof signInWith>[0]): Promise<SignInRun> {
  const run = await signInWith(options);
  signInRuns.push(run);
  return run;
}
const reasonOf = (run: SignInRun) => {
  const line = run.lines.map((text) => JSON.parse(text) as Record<string, unknown>).find((parsed) => String(parsed.event).startsWith("auth."));
  return `${String(line?.event)}:${String(line?.reason)}`;
};
const NOT_ELIGIBLE = "/unauthorized?reason=not_eligible";

{
  // 1. Development reads no identity at all (C3).
  const dev = await signInCase({ env: DEV_ENV, authorization: `Bearer ${SIGN_IN_USER}` });
  add(
    "sign-in: under next dev -> the persona choice, the identity header never read",
    dev.location === "/unauthorized?reason=no_session" && dev.headerReads === 0 && dev.lookups.length === 0 && dev.issued.length === 0,
  );

  // 2. Configuration.
  const noSecret = await signInCase({ env: { NODE_ENV: "production" } });
  add("sign-in: no session secret -> /server-error, nothing read", noSecret.location === "/server-error" && noSecret.lookups.length === 0);
  const badPeople = await signInCase({
    people: () => {
      throw Object.assign(new Error("x"), { name: "PeopleConfigError" });
    },
  });
  add(
    "sign-in: an invalid People setting -> /server-error, logged as misconfigured",
    badPeople.location === "/server-error" && reasonOf(badPeople) === "auth.misconfigured:people_table_invalid",
  );

  // 3. The loop guard.
  const looping = await signInCase({ attempts: MAX_SIGN_IN_ATTEMPTS });
  add(
    "sign-in: a fourth session within the minute -> session_not_stored, nothing read or issued",
    looping.location === "/unauthorized?reason=session_not_stored" && looping.headerReads === 0 && looping.issued.length === 0,
  );
  const third = await signInCase({ attempts: MAX_SIGN_IN_ATTEMPTS - 1 });
  add("sign-in: the third is still allowed, and counted", third.issued.length === 1 && third.attemptsWritten.join() === String(MAX_SIGN_IN_ATTEMPTS));
  const options = signInAttemptsCookieOptions();
  add(
    "sign-in: the loop guard is an HttpOnly count on /, a minute long, never Secure",
    SIGN_IN_ATTEMPTS_COOKIE === "eb_signin" && options.httpOnly && options.path === "/" && options.maxAge === 60 && options.secure === false,
  );

  // 4. The identity from IIS.
  for (const [label, header] of [
    ["missing", null],
    ["empty", ""],
    ["another scheme", "Basic dXNlcjpwdw=="],
    ["another domain", `Bearer OTHER\\${SIGN_IN_USER}`],
    ["no domain where one is configured", `Bearer ${SIGN_IN_USER}`],
    ["an email-style name", `Bearer ${SIGN_IN_USER}@example.com`],
  ] as const) {
    const run = await signInCase({ authorization: header });
    add(
      `sign-in: ${label} identity -> identity_unavailable, People not read`,
      run.location === "/unauthorized?reason=identity_unavailable" && run.lookups.length === 0 && run.issued.length === 0,
      run.location,
    );
  }
  for (const [label, name] of [["a #", "ab#cd"], ["Hebrew letters", "\u05d0\u05d1\u05d2"]] as const) {
    const run = await signInCase({ authorization: `Bearer ${DOMAIN}\\${name}` });
    add(
      `sign-in: a well-formed username with ${label} -> not_eligible (the pattern is not widened), People not read`,
      run.location === NOT_ELIGIBLE && run.lookups.length === 0 && reasonOf(run) === "auth.sign_in_refused:username_unsupported",
      run.location,
    );
  }
  const plain = await signInCase({ env: { ...PROD_ENV, EVENTS_IIS_DOMAIN: "" }, authorization: `Bearer ${SIGN_IN_USER}` });
  add("sign-in: with no domain configured, a bare username is the identity", plain.issued.length === 1);

  // 5. The directory.
  const unknown = await signInCase({ people: [] });
  add("sign-in: nobody in People -> not_eligible, nothing written", unknown.location === NOT_ELIGIBLE && unknown.mappings.length === 0 && unknown.issued.length === 0 && reasonOf(unknown) === "auth.sign_in_refused:unknown_user");
  const twins = await signInCase({ people: [PERSON, { ...PERSON, firstName: "Other" }] });
  add("sign-in: two People rows for the username -> not_eligible (M13-D4), nothing written", twins.location === NOT_ELIGIBLE && twins.mappings.length === 0 && twins.issued.length === 0 && reasonOf(twins) === "auth.sign_in_refused:ambiguous_user");
  const inactive = await signInCase({ people: [{ ...PERSON, isActive: false }] });
  add("sign-in: an inactive employee -> not_eligible, no mapping row", inactive.location === NOT_ELIGIBLE && inactive.mappings.length === 0 && inactive.issued.length === 0 && reasonOf(inactive) === "auth.sign_in_refused:inactive");
  const noUser = await signInCase({ people: [{ ...PERSON, userName: null }] });
  add("sign-in: a People row without a username -> not_eligible", noUser.location === NOT_ELIGIBLE && noUser.issued.length === 0);
  const padded = await signInCase({ people: [{ ...PERSON, userName: "S3.Member " }] });
  add("sign-in: a People spelling a session cannot carry -> not_eligible", padded.location === NOT_ELIGIBLE && padded.issued.length === 0 && reasonOf(padded) === "auth.sign_in_refused:username_unsupported");
  const someoneElse = await signInCase({ people: [{ ...PERSON, userName: "other.person" }] });
  add("sign-in: a People row for a different username is never used", someoneElse.location === NOT_ELIGIBLE && someoneElse.issued.length === 0);
  const nameless = await signInCase({ people: [{ ...PERSON, firstName: " ", lastName: "" }] });
  add("sign-in: a People row with no name -> not_eligible", nameless.location === NOT_ELIGIBLE && nameless.issued.length === 0 && reasonOf(nameless) === "auth.sign_in_refused:name_unusable");

  // 6–8. A first sign-in.
  const first = await signInCase({ returnTo: "/events/abc?view=host" });
  const subject = first.issued[0];
  add(
    "sign-in: first sign-in creates the mapping row once, for People's spelling",
    first.mappings.length === 1 && first.mappings[0] === "S3.Member" && first.lookups.join() === SIGN_IN_USER,
  );
  add(
    "sign-in: the session is organizational, for the mapping row, People's username and name, as a member",
    subject?.kind === "organizational" && subject.uid === SIGN_IN_ROW_ID && subject.username === "S3.Member" &&
      subject.name === "Synthetic Employee" && subject.role === "member",
    JSON.stringify(subject),
  );
  add("sign-in: it returns to the checked path, and counts the session", first.location === "/events/abc?view=host" && first.attemptsWritten.join() === "1");
  add("sign-in: logged as a first sign-in", reasonOf(first) === "auth.sign_in:first_sign_in");

  const repeat = await signInCase({ people: [{ ...PERSON, mappingId: SIGN_IN_ROW_ID }], attempts: 1 });
  add(
    "sign-in: signing in again reuses the mapping row and writes none",
    repeat.mappings.length === 0 && repeat.issued[0]?.uid === SIGN_IN_ROW_ID && reasonOf(repeat) === "auth.sign_in:repeat_sign_in" && repeat.attemptsWritten.join() === "2",
  );

  // Roles: read, never invented (M13-D3).
  for (const [stored, expected] of [[null, "member"], ["member", "member"], ["organizer", "organizer"], ["admin", "admin"], ["superuser", "member"], ["Admin", "member"]] as const) {
    const run = await signInCase({ people: [{ ...PERSON, role: stored, mappingId: SIGN_IN_ROW_ID }] });
    add(`sign-in: role row ${String(stored)} -> ${expected}`, run.issued[0]?.role === expected);
  }

  // The way back.
  const hostile = await signInCase({ returnTo: "//evil.example/steal" });
  add("sign-in: a hostile returnTo goes to the board", hostile.location === "/events" && hostile.issued.length === 1);
  const naming = await signInCase({ returnTo: "/events?user=other.person&userName=admin" });
  add(
    "sign-in: nothing in the query string decides who signs in",
    naming.issued[0]?.kind === "organizational" && naming.issued[0].username === "S3.Member" && naming.lookups.join() === SIGN_IN_USER,
  );

  // A session that cannot be issued.
  const unsigned = await signInCase({ issueFails: new ApiError(500, "x", { code: "internal", reason: "session_self_check_failed" }) });
  add("sign-in: a session that fails its self-check -> /server-error, not counted", unsigned.location === "/server-error" && unsigned.attemptsWritten.length === 0);
  const broken = await signInCase({ people: () => { throw new Error("database unreachable"); } });
  add("sign-in: anything unexpected is thrown for the route to log", broken.error instanceof Error && broken.location === "");

  // Logging.
  const parsedLines = signInRuns.flatMap((run) => run.lines).map((text) => JSON.parse(text) as Record<string, unknown>);
  const authOnly = parsedLines.filter((line) => String(line.event).startsWith("auth."));
  add("sign-in log: every line is auth.* with component auth and a reason", authOnly.length === parsedLines.length && authOnly.every((line) => line.component === "auth" && typeof line.reason === "string"));
  const text = signInRuns.flatMap((run) => run.lines).join("\n");
  const forbidden = [SIGN_IN_USER, "S3.Member", "s3.member", "Synthetic", "Employee", "other.person", "ab#cd", SIGN_IN_ROW_ID, DOMAIN, "Bearer", SECRET_TEXT];
  add(
    "sign-in log: no username, name, mapping id, header or secret",
    forbidden.every((value) => !text.includes(value)),
    JSON.stringify(forbidden.filter((value) => text.includes(value))),
  );
  add(
    "sign-in log: refusals of people who simply are not users are info; the rest warn",
    authOnly
      .filter((line) => line.event === "auth.sign_in_refused")
      .every((line) => (["development", "unknown_user", "inactive"].includes(String(line.reason)) ? line.level === "info" : line.level === "warn")),
  );
}

// C2: an organizational mapping row has NULL display columns until S4.
{
  const { toUser } = await import("../lib/data/rows.ts");
  const { isPlausibleRecipientEmail } = await import("../lib/emails/recipientEmail.ts");
  const mapped = toUser({ Id: SIGN_IN_ROW_ID.toUpperCase(), Name: null, Email: null, Title: null, Role: null, Initials: null, Accent: null });
  add(
    "display: a mapping row's NULL text columns become empty strings, nothing invented",
    mapped.id === SIGN_IN_ROW_ID && mapped.name === "" && mapped.email === "" && mapped.title === "" && mapped.initials === "",
    JSON.stringify(mapped),
  );
  let crashed = false;
  try {
    // What the invite and share pickers do to every candidate, and what the share route does to the address.
    const query = "a";
    void (mapped.name.toLocaleLowerCase().includes(query) || mapped.title.toLocaleLowerCase().includes(query));
    void isPlausibleRecipientEmail(mapped.email);
  } catch {
    crashed = true;
  }
  add("display: searching and the email check survive a mapping row", !crashed && isPlausibleRecipientEmail(mapped.email) === false);
  const fixture = toUser({ Id: SIGN_IN_ROW_ID, Name: "N", Email: "e@x.y", Title: "T", Role: "organizer", Initials: "NN", Accent: "blue" });
  add("display: a fixture row is unchanged", fixture.name === "N" && fixture.email === "e@x.y" && fixture.role === "organizer" && fixture.accent === "blue");
}

// The sign-in route, the data module and the boundaries, as written.
{
  const route = readFileSync(new URL("../app/api/user/route.ts", import.meta.url), "utf8");
  add("route: GET /api/user is wrapped, declares no audit (M13-D7)", /export const GET = withErrorHandling\(/.test(route) && !/audit:/.test(route));
  add("route: it only redirects, relative and never cached", /status: 303/.test(route) && /"Cache-Control": "no-store"/.test(route) && !/jsonOk|Response\.json/.test(route));
  add("route: nothing but returnTo is read from the request", (route.match(/searchParams\.get\(/g) ?? []).length === 1 && /searchParams\.get\("returnTo"\)/.test(route) && !/request\.json|readJson|formData/.test(route));
  const people = readFileSync(new URL("../lib/data/people.ts", import.meta.url), "utf8");
  const statement = people.slice(people.indexOf("const statement"), people.indexOf("const pool"));
  add(
    "people: the one statement is a SELECT, TOP 2, the username a parameter",
    /^const statement = `\s*SELECT TOP 2/.test(statement) && /WHERE\s+p\.UserName = @userName;/.test(statement) &&
      !/\b(INSERT|UPDATE|DELETE|MERGE|EXEC|DROP|ALTER|CREATE)\b/i.test(statement),
  );
  add("people: the only interpolation is the validated table name", (statement.match(/\$\{/g) ?? []).join() === "${" && statement.includes("${peopleTable()}"));
  const users = readFileSync(new URL("../lib/data/users.ts", import.meta.url), "utf8");
  add(
    "users: the mapping insert writes Id and UserName only, to Events_Users",
    /INSERT INTO dbo\.Events_Users \(Id, UserName\)/.test(users) && (users.match(/INSERT INTO/g) ?? []).length === 1 && !/UPDATE|DELETE/.test(users.replace(/^\s*(\/\/|\*).*$/gm, "")),
  );
  const signIn = readFileSync(new URL("../lib/auth/signIn.ts", import.meta.url), "utf8");
  add("sign-in: never writes a role", !/Events_UserRoles|writeRole|setRole/.test(signIn.replace(/^\s*(\/\/|\*).*$/gm, "")));
  const session = readFileSync(new URL("../lib/session.ts", import.meta.url), "utf8");
  add(
    "session: a new token is verified before the cookie is set (M13-D7)",
    session.indexOf("verifySession(token") > -1 && session.indexOf("verifySession(token") < session.indexOf("cookieStore.set(SESSION_COOKIE"),
  );
  add("session: no default persona is wired in", !/DEFAULT_USER_ID|defaultUserId/.test(session));
}

/* ------------------------------------------------------------------ report */

const failed = checks.filter((check) => !check.ok);
for (const check of failed) {
  console.error(`FAIL  ${check.name}${check.detail ? `  (${check.detail})` : ""}`);
}
console.log(`check:auth -- ${checks.length - failed.length}/${checks.length} checks passed`);

process.exit(failed.length === 0 ? 0 : 1);
