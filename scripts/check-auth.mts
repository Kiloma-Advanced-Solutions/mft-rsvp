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
 *  13.-15. organizational sign-in (S3), People-backed display (S4) and the
 *      People search (S5).
 *  16. the base path (S6) -- the setting, the one helper that adds the prefix,
 *      and every boundary that uses it (`fetchJson`, the proxy's redirect, the
 *      sign-in targets, `returnTo`, both cookies, the shared link, the
 *      start-up guard), each with no prefix and with `/MFT_EventsBoard`.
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
    // `proxy.ts` imports `next/server`, which bare Node's ESM resolver only
    // finds with its file extension (section 16 runs the real proxy).
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    // The S4 loader checks (section 14) run `lib/events.ts` against a store
    // they control: its `./db` becomes whatever the check put on `globalThis`.
    const parent = (context as { parentURL?: string }).parentURL ?? "";
    if (specifier === "./db" && parent.endsWith("/lib/events.ts")) {
      return { url: "data:text/javascript,export const db = globalThis.__checkAuthDb;", shortCircuit: true };
    }
    // The two-server checks (section 17) run the real People and user reads
    // against a client they control: `./client` from those two modules becomes
    // whatever the check put on `globalThis`. Nothing here ever reaches a
    // database; the real `lib/data/client.ts` is checked on its own, with a
    // fake driver pool.
    if (specifier === "./client" && /\/lib\/data\/(people|users)\.ts$/.test(parent)) {
      return {
        url:
          "data:text/javascript,const c = () => globalThis.__checkAuthClient ?? { getPool: async () => { throw new Error('no client'); }, readPeople: async () => { throw new Error('no client'); } };" +
          "export const getPool = (...a) => c().getPool(...a); export const readPeople = (...a) => c().readPeople(...a);",
        shortCircuit: true,
      };
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      // Next resolves `./date` to `./date.ts`; bare Node needs the extension.
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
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
const { accentFor, initialsFor } = await import("../lib/userDisplay.ts");
const { existsSync, readFileSync } = await import("node:fs");
import type { AuditInput } from "../lib/audit.ts";
import type { User } from "../lib/types.ts";
const { isDevelopment, readSessionConfig } = await import("../lib/auth/config.ts");
const { checkIdentity, isLoopbackHost, isUsername, localModeRefusal, parseIisIdentity, sameIdentity } = await import(
  "../lib/auth/identity.ts"
);
const { personasEnabled, readAuthSettings } = await import("../lib/auth/mode.ts");
const { MAX_TOKEN_LENGTH, SESSION_AUDIENCE, SESSION_TTL_SECONDS, signSession, verifySession } = await import(
  "../lib/auth/token.ts"
);

type Check = { name: string; ok: boolean; detail?: string };

const checks: Check[] = [];

function add(name: string, ok: boolean, detail?: string): void {
  checks.push({ name, ok, detail });
}

/** `first` appears in `source`, and before `then` -- which must appear too. */
function appearsBefore(source: string, first: string, then: string): boolean {
  const a = source.indexOf(first);
  const b = source.indexOf(then);
  return a >= 0 && b >= 0 && a < b;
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

/**
 * Runs `work` as code from a production build would: `next build` replaces
 * `process.env.NODE_ENV` inside `builtForDevelopment()` with "production",
 * and setting it here stands in for that replacement. Whatever `env` the
 * code is then handed -- `NODE_ENV=development` included -- is runtime only.
 */
function asProductionBuild<T>(work: () => T): T {
  const processEnv = process.env as Record<string, string | undefined>;
  const saved = processEnv.NODE_ENV;
  processEnv.NODE_ENV = "production";
  try {
    return work();
  } finally {
    if (saved === undefined) delete processEnv.NODE_ENV;
    else processEnv.NODE_ENV = saved;
  }
}

/** `asProductionBuild` for async work: the build stays "production" until it settles. */
async function asProductionBuildAsync<T>(work: () => Promise<T>): Promise<T> {
  const processEnv = process.env as Record<string, string | undefined>;
  const saved = processEnv.NODE_ENV;
  processEnv.NODE_ENV = "production";
  try {
    return await work();
  } finally {
    if (saved === undefined) delete processEnv.NODE_ENV;
    else processEnv.NODE_ENV = saved;
  }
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
  add(
    "config: a production build is never a development server, whatever NODE_ENV it is started with",
    asProductionBuild(() => !isDevelopment({ NODE_ENV: "development" })),
  );
  add(
    "config: the source compares the build's own mode, which next build inlines",
    (() => {
      const routes = readFileSync(new URL("../lib/auth/routes.ts", import.meta.url), "utf8");
      return (
        /function builtForDevelopment\(\): boolean \{\s*return process\.env\.NODE_ENV !== "production";\s*\}/.test(routes) &&
        /return builtForDevelopment\(\) && env\.NODE_ENV === "development";/.test(routes)
      );
    })(),
  );
}

/* ------------------------------------------------ 1b. authentication modes (M15) */

{
  const DEV_BUILD = { NODE_ENV: "development" };
  const settings = (env: Record<string, string | undefined>) => {
    const result = readAuthSettings(env);
    return result.ok ? `${result.settings.mode}:${result.settings.localUsername ?? "-"}` : result.problem;
  };

  add(
    "mode: unset or empty is iis, in development and production alike",
    settings({}) === "iis:-" && settings({ EVENTS_AUTH_MODE: "" }) === "iis:-" && settings({ EVENTS_AUTH_MODE: "  " }) === "iis:-" &&
      settings(DEV_BUILD) === "iis:-" && settings({ NODE_ENV: "production" }) === "iis:-",
  );
  add(
    "mode: iis, local and personas are the only values; anything else fails closed",
    settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "iis" }) === "iis:-" &&
      settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "personas" }) === "personas:-" &&
      ["IIS", "Local", "persona", "windows", "none", "true", "iis,local"].every(
        (value) => settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: value, EVENTS_LOCAL_USERNAME: USERNAME }) === "auth_mode_invalid",
      ),
  );
  add(
    "mode: local needs a username; the configured one is kept as written",
    settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local" }) === "local_username_missing" &&
      settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: " " }) === "local_username_missing" &&
      settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: " Synth.User " }) === "local:Synth.User",
  );
  add(
    "mode: a local username with a domain, Bearer, @, a space or dev: fails closed",
    [`${DOMAIN}\\${USERNAME}`, `Bearer ${USERNAME}`, "synth.user@example.invalid", "synth user", `dev:${UID}`, "u".repeat(51)].every(
      (value) => settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: value }) === "local_username_invalid",
    ),
  );
  add(
    "mode: iis never reads the local username -- no fallback to it",
    settings({ ...DEV_BUILD, EVENTS_LOCAL_USERNAME: USERNAME }) === "iis:-" &&
      settings({ NODE_ENV: "production", EVENTS_AUTH_MODE: "iis", EVENTS_LOCAL_USERNAME: USERNAME }) === "iis:-",
  );
  add(
    "mode: personas needs NODE_ENV=development at runtime",
    ["production", "test", undefined].every((nodeEnv) => settings({ NODE_ENV: nodeEnv, EVENTS_AUTH_MODE: "personas" }) === "auth_mode_requires_development"),
  );
  add(
    "mode (M16-D8): local is accepted at runtime outside development -- the matrix is iis and local everywhere, personas in development only",
    ["production", "test", undefined].every(
      (nodeEnv) => settings({ NODE_ENV: nodeEnv, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME }) === `local:${USERNAME}`,
    ),
  );
  add(
    "mode (M16-D8, D9): in a production build local keeps every username rule -- missing, blank and invalid all fail closed",
    asProductionBuild(
      () =>
        settings({ NODE_ENV: "production", EVENTS_AUTH_MODE: "local" }) === "local_username_missing" &&
        settings({ NODE_ENV: "production", EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: " " }) === "local_username_missing" &&
        [`${DOMAIN}\\${USERNAME}`, `Bearer ${USERNAME}`, "synth.user@example.invalid", `dev:${UID}`].every(
          (value) => settings({ NODE_ENV: "production", EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: value }) === "local_username_invalid",
        ) &&
        settings({ NODE_ENV: "production", EVENTS_AUTH_MODE: "Local", EVENTS_LOCAL_USERNAME: USERNAME }) === "auth_mode_invalid",
    ),
  );
  add(
    "mode: a production build refuses personas even when started with NODE_ENV=development, and accepts local and iis",
    asProductionBuild(
      () =>
        settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME }) === `local:${USERNAME}` &&
        settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "personas" }) === "auth_mode_requires_development" &&
        settings({ ...DEV_BUILD, EVENTS_AUTH_MODE: "iis" }) === "iis:-" &&
        !personasEnabled({ ...DEV_BUILD, EVENTS_AUTH_MODE: "personas" }) &&
        !personasEnabled({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME }),
    ),
  );
  add(
    "mode: personas are enabled only in personas mode on a development server",
    personasEnabled({ ...DEV_BUILD, EVENTS_AUTH_MODE: "personas" }) &&
      !personasEnabled(DEV_BUILD) &&
      !personasEnabled({ ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME }) &&
      !personasEnabled({ NODE_ENV: "production", EVENTS_AUTH_MODE: "personas" }) &&
      !personasEnabled({ ...DEV_BUILD, EVENTS_AUTH_MODE: "Personas" }),
  );
  add(
    "mode: the session configuration refuses a refused mode, naming the rule and never the value",
    (() => {
      const result = readSessionConfig({ EVENTS_SESSION_SECRET: SECRET_TEXT, NODE_ENV: "production", EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: `${DOMAIN}\\${USERNAME}` });
      const personas = readSessionConfig({ EVENTS_SESSION_SECRET: SECRET_TEXT, NODE_ENV: "production", EVENTS_AUTH_MODE: "personas" });
      return !result.ok && result.problem === "local_username_invalid" && !JSON.stringify(result).includes(USERNAME) &&
        !personas.ok && personas.problem === "auth_mode_requires_development";
    })(),
  );
  add(
    "mode: the session configuration carries the mode and the local username",
    (() => {
      const result = readSessionConfig({ EVENTS_SESSION_SECRET: SECRET_TEXT, ...DEV_BUILD, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME });
      return result.ok && result.config.settings.mode === "local" && result.config.settings.localUsername === USERNAME;
    })(),
  );
  add(
    "mode: the mode module is proxy-safe -- not server-only, and its only imports are routes and username",
    (() => {
      const mode = readFileSync(new URL("../lib/auth/mode.ts", import.meta.url), "utf8");
      const username = readFileSync(new URL("../lib/auth/username.ts", import.meta.url), "utf8");
      const imports = [...mode.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]).sort().join(",");
      return !mode.includes('"server-only"') && !username.includes('"server-only"') && !/^import /m.test(username) &&
        imports === "./routes.ts,./username.ts";
    })(),
  );

  add(
    "local: loopback hosts are localhost, 127.0.0.1 and [::1], with or without a port",
    ["localhost", "localhost:3000", "LOCALHOST:3000", "127.0.0.1", "127.0.0.1:8080", "[::1]", "[::1]:3000"].every(isLoopbackHost),
  );
  add(
    "local: any other Host is not loopback",
    [null, undefined, "", "events.example.invalid", "10.0.0.5:3000", "127.0.0.2", "localhost.example.invalid", "evil.localhost",
      "localhost:3000@evil.example.invalid", "::1", "127.0.0.1:3000:1", "0.0.0.0:3000"].every((host) => !isLoopbackHost(host)),
  );
  add(
    "local: an Authorization header trips first, then a non-loopback Host",
    localModeRefusal({ authorization: `Bearer ${USERNAME}`, host: "localhost:3000" }) === "local_authorization_present" &&
      localModeRefusal({ authorization: "Negotiate abc", host: "events.example.invalid" }) === "local_authorization_present" &&
      localModeRefusal({ authorization: null, host: "events.example.invalid" }) === "local_host_refused" &&
      localModeRefusal({ authorization: undefined, host: null }) === "local_host_refused" &&
      localModeRefusal({ authorization: "  ", host: "127.0.0.1:3000" }) === null &&
      localModeRefusal({ authorization: null, host: "localhost:3000" }) === null,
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

  // The mode decides, never the build (M15): `iis` is the same check under
  // `next dev` and `next start`.
  const iis = { domain: DOMAIN, settings: { mode: "iis", localUsername: null } } as const;
  const personas = { domain: DOMAIN, settings: { mode: "personas", localUsername: null } } as const;
  const local = { domain: DOMAIN, settings: { mode: "local", localUsername: USERNAME } } as const;
  type CheckOptions = typeof iis | typeof personas | typeof local;
  const check = (raw: string | null | undefined, sub: string, options: CheckOptions = iis, host: string | null = null) => {
    const result = checkIdentity({ authorization: raw, host }, sub, options);
    return result.ok ? "ok" : result.reason === "identity_unavailable" ? `${result.reason}:${result.detail}` : result.reason;
  };
  add("check: iis, a matching identity passes", check("Bearer SYNTHDOM\\Synth.User", USERNAME) === "ok");
  add("check: iis, a missing identity is unavailable -- on a development server too", check(undefined, USERNAME) === "identity_unavailable:identity_unavailable");
  add("check: iis, a malformed identity is unavailable", check("Basic abc", USERNAME) === "identity_unavailable:identity_unavailable");
  add("check: iis, somebody else's identity is a mismatch", check("SYNTHDOM\\other.user", USERNAME) === "identity_mismatch");
  add("check: personas, a missing identity passes", check(undefined, `dev:${UID}`, personas) === "ok");
  add(
    "check: personas, a malformed identity is unavailable",
    check("Basic abc", USERNAME, personas) === "identity_unavailable:identity_unavailable",
  );
  add(
    "check: personas, a development session under a real identity is a mismatch",
    check("SYNTHDOM\\synth.user", `dev:${UID}`, personas) === "identity_mismatch",
  );
  add("check: local, the configured username on loopback passes", check(null, USERNAME, local, "localhost:3000") === "ok");
  add("check: local, the username compares without regard to case", check(null, "SYNTH.USER", local, "127.0.0.1:3000") === "ok");
  add(
    "check: local, a session for somebody else is a mismatch -- the setting changed, or it came from iis",
    check(null, "other.user", local, "localhost:3000") === "identity_mismatch" && check(null, `dev:${UID}`, local, "localhost:3000") === "identity_mismatch",
  );
  add(
    "check: local, any Authorization header is refused, even the configured user's own",
    check(`Bearer ${DOMAIN}\\${USERNAME}`, USERNAME, local, "localhost:3000") === "identity_unavailable:local_authorization_present" &&
      check(USERNAME, USERNAME, local, "localhost:3000") === "identity_unavailable:local_authorization_present",
  );
  add(
    "check: local, a non-loopback Host is refused",
    check(null, USERNAME, local, "events.example.invalid") === "identity_unavailable:local_host_refused" &&
      check(null, USERNAME, local, null) === "identity_unavailable:local_host_refused",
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
    results.push(checkIdentity({ authorization: "SYNTHDOM\\other.user", host: null }, USERNAME, { domain: DOMAIN, settings: { mode: "iis", localUsername: null } }));
    results.push(checkIdentity({ authorization: null, host: "other.user.example.invalid" }, USERNAME, { domain: DOMAIN, settings: { mode: "local", localUsername: USERNAME } }));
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
      return keys === "ok,reason" || keys === "ok,problem" || keys === "detail,ok,reason";
    }),
  );
  add("leaks: a refused token never carries the name", !refusals.includes(NAME));
}

/* ------------------------------------------------- 6. the session resolver */

const DEFAULT_ID = DEFAULT_USER_ID;
const REQUEST_ID = "5e6f7a8b-1111-4222-8333-444455556666";
/** A development fixture, for the persona tokens below (M13 S4: a development token must name one). */
const PERSONA_ID = SEED_USER_IDS.daniel;
const PERSONA = { kind: "development", uid: PERSONA_ID, name: NAME, role: "member" } as const;
/** A development server in personas mode, where every persona test runs (M15). */
const DEV_ENV = { NODE_ENV: "development", EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_AUTH_MODE: "personas" };
/** A development server in the default mode, iis (M15). */
const DEV_IIS_ENV = { NODE_ENV: "development", EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_IIS_DOMAIN: DOMAIN };
/** A development server in local mode, signed in as the synthetic user (M15). */
const DEV_LOCAL_ENV = { NODE_ENV: "development", EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME };
const LOOPBACK = "localhost:3000";
const PROD_ENV = { NODE_ENV: "production", EVENTS_SESSION_SECRET: SECRET_TEXT, EVENTS_IIS_DOMAIN: DOMAIN };
const IIS_SELF = `Bearer ${DOMAIN}\\${USERNAME}`;

type Attempt = {
  user?: User;
  error?: unknown;
  actor: { userId: string; name: string; fallback: boolean } | undefined;
};

type Sources = {
  env: Record<string, string | undefined>;
  cookie?: string;
  authorization?: string | null;
  host?: string | null;
};

/**
 * The resolver with synthetic sources. Since M13 S4 (C1) it is handed no user
 * store at all: there is nothing it could look anybody up in.
 */
function resolverFor(options: Sources) {
  return createCurrentUserResolver({
    readSessionCookie: async () => options.cookie,
    readAuthorization: async () => options.authorization ?? null,
    readHost: async () => options.host ?? null,
    env: options.env,
    now: () => NOW,
  });
}

/** Runs the resolver once, in its own request context. */
async function resolveWith(options: Sources): Promise<Attempt> {
  const resolve = resolverFor(options);
  return runWithRequestContext(REQUEST_ID, async () => {
    try {
      const user = await resolve();
      return { user, actor: currentRequestContext().actor };
    } catch (error) {
      return { error, actor: currentRequestContext().actor };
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
  const dev = await signSession(PERSONA, SECRET, NOW);
  const expiredOrg = await signSession(ORG, SECRET, at(-7200));
  const expiredDev = await signSession(PERSONA, SECRET, at(-7200));
  const [h, p, sig] = dev.split(".");
  const tamperedDev = `${h}.${p}.${(sig[0] === "A" ? "B" : "A") + sig.slice(1)}`;

  // M13 S3, C1: there is no default persona any more, in development either.
  const devMissing = await attempt({ env: DEV_ENV });
  add(
    "session: development, no cookie -> 401 session_expired missing, no actor",
    outcome(devMissing) === "401 session_expired missing" && devMissing.actor === undefined,
    outcome(devMissing),
  );
  const emptyCookie = await attempt({ env: DEV_ENV, cookie: "" });
  add(
    "session: development, an empty cookie counts as no cookie",
    outcome(emptyCookie) === "401 session_expired missing",
  );

  const prodMissing = await attempt({ env: PROD_ENV, authorization: IIS_SELF });
  add(
    "session: production, no cookie -> 401 session_expired",
    outcome(prodMissing) === "401 session_expired missing",
    outcome(prodMissing),
  );

  const valid = await attempt({ env: PROD_ENV, cookie: org, authorization: IIS_SELF });
  add(
    "session: production, a valid token and a matching identity resolve the user",
    outcome(valid) === "ok" && valid.user?.id === UID,
    outcome(valid),
  );
  add(
    "session (S4 C1, S5 D3): the user is the token alone -- id, name, role; no email or title; initials computed, accent keyed by the username",
    JSON.stringify(valid.user) ===
      JSON.stringify({ id: UID, name: NAME, email: "", title: "", role: "organizer", initials: initialsFor(NAME), accent: accentFor(USERNAME) }) &&
      initialsFor(NAME) === "SN",
    JSON.stringify(valid.user),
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
    outcome(devSession) === "ok" && devSession.user?.id === PERSONA_ID && devSession.user?.role === "member" &&
      devSession.user?.accent === accentFor(PERSONA_ID) && devSession.user?.initials === initialsFor(NAME),
    outcome(devSession),
  );
  const devInProd = await attempt({ env: PROD_ENV, cookie: dev, authorization: IIS_SELF });
  add(
    "session: production, a persona token -> 401 session_expired dev_token",
    outcome(devInProd) === "401 session_expired dev_token",
    outcome(devInProd),
  );

  for (const [label, cookie, reason] of [
    ["an expired persona token", expiredDev, "expired"],
    ["a tampered persona token", tamperedDev, "bad_signature"],
    ["a garbage cookie", "not-a-token", "malformed"],
    ["a token signed with another secret", await signSession(PERSONA, OTHER_SECRET, NOW), "bad_signature"],
  ] as const) {
    const result = await attempt({ env: DEV_ENV, cookie });
    add(
      `session: development, ${label} -> 401 ${reason}, never the default persona`,
      outcome(result) === `401 session_expired ${reason}` && result.user === undefined,
      outcome(result),
    );
  }
  const expiredProd = await attempt({ env: PROD_ENV, cookie: expiredOrg, authorization: IIS_SELF });
  add("session: production, an expired token -> 401 expired", outcome(expiredProd) === "401 session_expired expired", outcome(expiredProd));

  const noHeader = await attempt({ env: PROD_ENV, cookie: org });
  add(
    "session: production, no IIS identity -> 401 identity_unavailable",
    outcome(noHeader) === "401 identity_unavailable identity_unavailable",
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
    outcome(otherPerson) === "401 session_expired identity_mismatch",
    outcome(otherPerson),
  );
  const devUnderIdentity = await attempt({ env: { ...DEV_ENV, EVENTS_IIS_DOMAIN: DOMAIN }, cookie: dev, authorization: IIS_SELF });
  add(
    "session: development, a persona token under a real identity -> identity_mismatch",
    outcome(devUnderIdentity) === "401 session_expired identity_mismatch",
    outcome(devUnderIdentity),
  );

  // S4 C1: no user row is read any more, so the persona rule is stated where the token is used.
  const gone = await attempt({ env: DEV_ENV, cookie: await signSession(DEV, SECRET, NOW) });
  add(
    "session: development, a persona token naming somebody who is not a fixture -> 401 not_persona",
    outcome(gone) === "401 session_expired not_persona" && gone.user === undefined,
    outcome(gone),
  );

  // M15: iis mode under `next dev` is the same check as under `next start`.
  const devIis = await attempt({ env: DEV_IIS_ENV, cookie: org, authorization: IIS_SELF });
  add("session: iis under next dev, a valid token and a matching identity resolve the user", outcome(devIis) === "ok" && devIis.user?.id === UID, outcome(devIis));
  const devIisNoHeader = await attempt({ env: DEV_IIS_ENV, cookie: org });
  add(
    "session: iis under next dev, no IIS identity -> 401 identity_unavailable (no development exemption)",
    outcome(devIisNoHeader) === "401 identity_unavailable identity_unavailable",
    outcome(devIisNoHeader),
  );
  const devIisNoHeaderWithLocal = await attempt({ env: { ...DEV_IIS_ENV, EVENTS_LOCAL_USERNAME: USERNAME }, cookie: org, host: LOOPBACK });
  add(
    "session: iis under next dev never falls back to a configured username",
    outcome(devIisNoHeaderWithLocal) === "401 identity_unavailable identity_unavailable",
    outcome(devIisNoHeaderWithLocal),
  );
  const devIisPersona = await attempt({ env: DEV_IIS_ENV, cookie: dev });
  add("session: iis under next dev, a persona token -> 401 dev_token", outcome(devIisPersona) === "401 session_expired dev_token", outcome(devIisPersona));

  // M15: local mode -- the configured username, behind the two tripwires.
  const localOk = await attempt({ env: DEV_LOCAL_ENV, cookie: org, host: LOOPBACK });
  add(
    "session: local, the configured user's token on loopback resolves, with no IIS header",
    outcome(localOk) === "ok" && localOk.user?.id === UID && localOk.user?.role === "organizer",
    outcome(localOk),
  );
  const localHeader = await attempt({ env: DEV_LOCAL_ENV, cookie: org, host: LOOPBACK, authorization: IIS_SELF });
  add(
    "session: local, a request with an Authorization header -> 401 identity_unavailable local_authorization_present",
    outcome(localHeader) === "401 identity_unavailable local_authorization_present",
    outcome(localHeader),
  );
  const localHost = await attempt({ env: DEV_LOCAL_ENV, cookie: org, host: "events.example.invalid" });
  add(
    "session: local, a non-loopback Host -> 401 identity_unavailable local_host_refused",
    outcome(localHost) === "401 identity_unavailable local_host_refused",
    outcome(localHost),
  );
  const localOther = await attempt({ env: { ...DEV_LOCAL_ENV, EVENTS_LOCAL_USERNAME: "other.user" }, cookie: org, host: LOOPBACK });
  add(
    "session: local, after the username changes the old session -> 401 session_expired identity_mismatch",
    outcome(localOther) === "401 session_expired identity_mismatch",
    outcome(localOther),
  );
  const localPersona = await attempt({ env: DEV_LOCAL_ENV, cookie: dev, host: LOOPBACK });
  add("session: local, a persona token -> 401 dev_token", outcome(localPersona) === "401 session_expired dev_token", outcome(localPersona));
  const localMissing = await attempt({ env: DEV_LOCAL_ENV, host: LOOPBACK });
  add("session: local, no cookie -> 401 session_expired missing", outcome(localMissing) === "401 session_expired missing", outcome(localMissing));

  // M15, D6: personas mode refuses an organizational session.
  const personasOrg = await attempt({ env: DEV_ENV, cookie: org });
  add(
    "session: personas, an organizational token -> 401 session_expired not_persona",
    outcome(personasOrg) === "401 session_expired not_persona",
    outcome(personasOrg),
  );

  // M15: a production build never runs personas, even started with NODE_ENV=development.
  const prodBuildPersonas = await asProductionBuildAsync(() => attempt({ env: DEV_ENV, cookie: dev, host: LOOPBACK }));
  add(
    "session: a production build in personas, started with NODE_ENV=development -> 500 session_misconfigured, no fallback",
    outcome(prodBuildPersonas) === "500 internal session_misconfigured" && prodBuildPersonas.user === undefined,
    outcome(prodBuildPersonas),
  );

  // M16 S3 (D8, D9): local under a production build -- the same identity, tripwires and isolation as under next dev.
  const PROD_LOCAL_ENV = { ...PROD_ENV, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME };
  const prodLocal = await asProductionBuildAsync(async () => ({
    ok: await attempt({ env: PROD_LOCAL_ENV, cookie: org, host: LOOPBACK }),
    header: await attempt({ env: PROD_LOCAL_ENV, cookie: org, host: LOOPBACK, authorization: IIS_SELF }),
    host: await attempt({ env: PROD_LOCAL_ENV, cookie: org, host: "events.example.invalid" }),
    noHost: await attempt({ env: PROD_LOCAL_ENV, cookie: org }),
    other: await attempt({ env: { ...PROD_LOCAL_ENV, EVENTS_LOCAL_USERNAME: "other.user" }, cookie: org, host: LOOPBACK }),
    persona: await attempt({ env: PROD_LOCAL_ENV, cookie: dev, host: LOOPBACK }),
    missing: await attempt({ env: PROD_LOCAL_ENV, host: LOOPBACK }),
    devStarted: await attempt({ env: DEV_LOCAL_ENV, cookie: org, host: LOOPBACK }),
  }));
  add(
    "session (M16 S3): local in a production build, the configured user's token on loopback resolves with the same identity and role",
    outcome(prodLocal.ok) === "ok" && prodLocal.ok.user?.id === UID && prodLocal.ok.user?.role === "organizer" &&
      outcome(prodLocal.devStarted) === "ok",
    `${outcome(prodLocal.ok)} / ${outcome(prodLocal.devStarted)}`,
  );
  add(
    "session (M16 S3): local in a production build keeps both tripwires -- an Authorization header, a non-loopback or missing Host -> 401",
    outcome(prodLocal.header) === "401 identity_unavailable local_authorization_present" &&
      outcome(prodLocal.host) === "401 identity_unavailable local_host_refused" &&
      outcome(prodLocal.noHost) === "401 identity_unavailable local_host_refused",
    [prodLocal.header, prodLocal.host, prodLocal.noHost].map(outcome).join(" / "),
  );
  add(
    "session (M16 S3): local in a production build -- a changed username ends the session, a persona token and no cookie are refused",
    outcome(prodLocal.other) === "401 session_expired identity_mismatch" &&
      outcome(prodLocal.persona) === "401 session_expired dev_token" &&
      outcome(prodLocal.missing) === "401 session_expired missing",
    [prodLocal.other, prodLocal.persona, prodLocal.missing].map(outcome).join(" / "),
  );
  for (const env of [
    { ...PROD_ENV, EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: `${DOMAIN}\\${USERNAME}` },
    { ...PROD_ENV, EVENTS_AUTH_MODE: "personas" },
    { ...DEV_IIS_ENV, EVENTS_AUTH_MODE: "Windows" },
    { ...DEV_LOCAL_ENV, EVENTS_LOCAL_USERNAME: `${DOMAIN}\\${USERNAME}` },
  ]) {
    const refused = await attempt({ env, cookie: org, authorization: IIS_SELF, host: LOOPBACK });
    add(
      `session: mode ${env.EVENTS_AUTH_MODE} with NODE_ENV=${env.NODE_ENV}${env.EVENTS_AUTH_MODE === "local" ? " and an invalid username" : ""} -> 500, never iis`,
      outcome(refused) === "500 internal session_misconfigured" && refused.user === undefined,
      outcome(refused),
    );
  }

  for (const env of [{ NODE_ENV: "development" }, { NODE_ENV: "production", EVENTS_IIS_DOMAIN: DOMAIN }]) {
    const misconfigured = await attempt({ env, authorization: IIS_SELF });
    add(
      `session: ${env.NODE_ENV}, no secret -> 500, and no fallback`,
      outcome(misconfigured) === "500 internal session_misconfigured",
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
  add(
    "personas: the route is available in personas mode on a development server",
    status({ NODE_ENV: "development", EVENTS_AUTH_MODE: "personas" }) === "available",
  );
  add(
    "personas: the route is 404 on a development server in iis or local mode",
    status({ NODE_ENV: "development" }) === "404" &&
      status({ NODE_ENV: "development", EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME }) === "404",
  );
  add(
    "personas (M16 S3): the route is 404 in a production build in local or iis mode",
    asProductionBuild(
      () =>
        status({ NODE_ENV: "production", EVENTS_AUTH_MODE: "local", EVENTS_LOCAL_USERNAME: USERNAME }) === "404" &&
        status({ NODE_ENV: "production" }) === "404",
    ),
  );
  add(
    "personas: the route is 404 in production, test, or with NODE_ENV unset -- personas mode included",
    ["production", "test", undefined].every((nodeEnv) => status({ NODE_ENV: nodeEnv, EVENTS_AUTH_MODE: "personas" }) === "404") &&
      status({}) === "404",
  );
  add(
    "personas: the route is 404 in a production build started with NODE_ENV=development",
    asProductionBuild(() => status({ NODE_ENV: "development", EVENTS_AUTH_MODE: "personas" }) === "404"),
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
    "personas: listPersonas is empty outside personas mode, reads just the five and filters to fixtures",
    /if \(!personasEnabled\(\)\) return \[\];/.test(session) && session.includes("db.users.getMany(PERSONA_ORDER)") &&
      session.includes('.filter(({ user, standing }) => standing === "fixture" && isPersonaId(user.id))') && !session.includes("db.users.list("),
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
    const resolve = resolverFor(sources);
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
      headers: { "x-request-id": REQUEST_ID, "Content-Type": "application/json" },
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
  // 14 before M15, 9 more for the authentication modes, and 6 for local under a production build (M16 S3).
  add("log: one auth.session_rejected line per refusal (29 here)", rejected.length === 29, String(rejected.length));
  add(
    "log: the local-mode tripwires log their own reasons, under next dev and a production build alike",
    rejected.filter((line) => line.reason === "local_authorization_present").length === 2 &&
      rejected.filter((line) => line.reason === "local_host_refused").length === 3,
  );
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
    misconfigured.filter((line) => line.reason === "secret_missing").length === 2 &&
      misconfigured.every((line) => line.level === "error"),
  );
  add(
    "log: a refused authentication mode is an error line naming the rule (M15)",
    JSON.stringify(misconfigured.filter((line) => line.reason !== "secret_missing").map((line) => line.reason)) ===
      JSON.stringify([
        "auth_mode_requires_development",
        "local_username_invalid",
        "auth_mode_requires_development",
        "auth_mode_invalid",
        "local_username_invalid",
      ]),
    JSON.stringify(misconfigured.map((line) => line.reason)),
  );
  const text = authLines.join("\n");
  const forbiddenValues = [SECRET_TEXT, USERNAME, "other.user", NAME, UID, DEFAULT_ID, PERSONA_ID, "c3ludGg6cHc=", "eyJ"];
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
  const basePathModule = readFileSync(new URL("../lib/basePath.ts", import.meta.url), "utf8");
  const importsOf = (source: string) => [...source.matchAll(/\bimport\b[^;]*?from\s*"([^"]+)"/g)].map((match) => match[1]);
  add(
    "shape: lib/auth/routes.ts, which the proxy imports, holds no secret, is not server-only, and imports only lib/basePath.ts, which imports nothing",
    !routes.includes('import "server-only";') &&
      importsOf(routes).every((specifier) => specifier === "../basePath.ts") &&
      importsOf(basePathModule).length === 0 &&
      !/server-only/.test(basePathModule) &&
      ![routes, basePathModule].some((source) => /SECRET|jose|db\b/.test(source.replace(/^\s*(\/\/|\*).*$/gm, ""))),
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
const { isPageLoad, loadAsPage, needsPageLoad, REQUEST_PATH_HEADER, trailingSlashRedirect } = await import("../lib/auth/routes.ts");
const { pageRefusalFor } = await import("../lib/auth/pageRefusal.ts");
const { createPageAudit } = await import("../lib/pageAudit.ts");
const { notePageRefusal } = await import("../lib/requestContext.ts");
const { fetchJson, RequestError } = await import("../lib/api.ts");

// The proxy's rule (M13 S3: sign-in in production, the persona choice in development).
{
  const prod = (pathname: string, extra: Partial<{ method: string; hasSessionCookie: boolean; search: string }> = {}) =>
    missingSessionRedirect({ method: "GET", pathname, hasSessionCookie: false, personas: false, ...extra });
  const dev = (pathname: string) => missingSessionRedirect({ method: "GET", pathname, hasSessionCookie: false, personas: true });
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
  const PROD = { personas: false };
  const DEV = { personas: true };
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
  add("routes: / still redirects to /events", /redirectTo\("\/events"\)/.test(read("app/page.tsx")));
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
    "switcher: rendered only in personas mode",
    /personasEnabled\(\) \? \(\s*<PersonaSwitcher[^]*?\) : \(\s*<CurrentUser/.test(shell) && (shell.match(/<PersonaSwitcher/g) ?? []).length === 1,
  );
  add("switcher: /unauthorized offers personas only in personas mode", /personasEnabled\(\) &&/.test(read("app/unauthorized/page.tsx")));
  const labels = read("lib/labels.ts");
  add("switcher: the footnote no longer says there is no sign-in", !labels.includes("אין התחברות בפרויקט הזה"));
  const session = read("lib/session.ts");
  add(
    "session: a route handler gets the 401, a render gets the redirect",
    /return inRouteHandler\(\) \? resolveCurrentUser\(\) : resolveForRender\(\);/.test(session) &&
      /const resolveForRender = cache\(/.test(session) && /redirectTo\(refusal\.target\)/.test(session),
  );
  add(
    "session: a render notes its request id before checking (the refusal's log line carries it)",
    session.indexOf("noteRequestId(") > -1 && session.indexOf("noteRequestId(") < session.indexOf("await resolveCurrentUser()"),
  );
}

/* -------------------------------------------- 13. organizational sign-in (S3) */

const { createSignIn } = await import("../lib/auth/signIn.ts");
const {
  PeopleConfigError,
  classifyPeopleCollation,
  classifyPeoplePermissions,
  parsePeopleTable,
  peopleUserNameCollationStatement,
  usernameCollationsMatch,
} = await import("../lib/data/peopleTable.mts");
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

// db:check's People.UserName collation (M14-D4, PR #59 review): read from the
// catalog of the database holding the configured table, never from a data row.
{
  const two = peopleUserNameCollationStatement("[dbo].[People]");
  const three = peopleUserNameCollationStatement("[HR_Db].[dbo].[People]");
  add(
    "people collation: a two-part name reads the People connection's own sys.columns, by OBJECT_ID(@name)",
    /FROM sys\.columns AS c WHERE c\.object_id = OBJECT_ID\(@name\) AND c\.name = N'UserName'/.test(two),
    two,
  );
  add(
    "people collation: a three-part name reads that database's sys.columns",
    /FROM \[HR_Db\]\.sys\.columns AS c WHERE c\.object_id = OBJECT_ID\(@name\)/.test(three),
    three,
  );
  add(
    "people collation: the statement reads catalog metadata only -- no People row, no sampled value, no write",
    [two, three].every(
      (text) =>
        !/\[People\]|SQL_VARIANT_PROPERTY|\bTOP\b|\b(?:INSERT|UPDATE|DELETE|MERGE|EXEC)\b/i.test(text) &&
        /^SELECT c\.collation_name AS collation FROM /.test(text),
    ),
  );

  const verdict = (rows: { collation: string | null }[]) => JSON.stringify(classifyPeopleCollation(rows));
  // The catalog row does not depend on the table's rows, so an empty People
  // table, one whose usernames are all NULL and a populated one give the same
  // row and the same verdict -- the sampled read gave NULL for the first two.
  const catalogRow = [{ collation: "Hebrew_CI_AS" }];
  add(
    "people collation: the column's collation, the same for an empty, an all-NULL and a populated People table",
    verdict(catalogRow) === '{"kind":"known","collation":"Hebrew_CI_AS"}',
  );
  add(
    "people collation: no visible metadata (no permission, no table, no column) is unreadable, never a pass",
    verdict([]) === '{"kind":"unreadable","reason":"metadata_not_visible"}' &&
      verdict([{ collation: "Hebrew_CI_AS" }, { collation: "Hebrew_CI_AS" }]) === '{"kind":"unreadable","reason":"metadata_not_visible"}',
  );
  add(
    "people collation: a column without a collation (not a character type) is unreadable",
    verdict([{ collation: null }]) === '{"kind":"unreadable","reason":"not_character_type"}' &&
      verdict([{ collation: " " }]) === '{"kind":"unreadable","reason":"not_character_type"}',
  );
  add(
    "people collation: equal collations match; a different or unknown People collation is a mismatch (no default substituted)",
    usernameCollationsMatch("Hebrew_CI_AS", "Hebrew_CI_AS") &&
      !usernameCollationsMatch("Hebrew_CS_AS", "Hebrew_CI_AS") &&
      !usernameCollationsMatch("SQL_Latin1_General_CP1_CI_AS", "Hebrew_CI_AS") &&
      !usernameCollationsMatch(null, "Hebrew_CI_AS"),
  );

  const dbCheck = readFileSync(new URL("./check-target-compatibility.mts", import.meta.url), "utf8");
  const peopleSection = dbCheck.slice(dbCheck.indexOf("async function checkPeople("));
  add(
    "people collation: db:check takes it from the catalog read on the People connection, binds the table name, and compares with usernameCollationsMatch",
    !/SQL_VARIANT_PROPERTY/.test(dbCheck) &&
      /\.input\("name", sql\.NVarChar\(400\), people\.quoted\)\s*\.query<\{ collation: string \| null \}>\(peopleUserNameCollationStatement\(people\.quoted\)\)/.test(peopleSection) &&
      /peopleCollation = collation\.kind === "known" \? collation\.collation : null;/.test(peopleSection) &&
      (peopleSection.match(/peopleCollation =/g) ?? []).length === 1 &&
      /usernameCollationsMatch\(peopleCollation, eventsInfo\.collation\)/.test(dbCheck),
  );
}

// db:check's People permission verdict (runbook B2), apart from the table-name
// and readability checks above: only an explicit 1/0/0/0 is "SELECT only".
{
  const verdict = (sel: number | null, ins: number | null, upd: number | null, del: number | null) =>
    JSON.stringify(classifyPeoplePermissions({ sel, ins, upd, del }));
  add("people permissions: 1/0/0/0 is SELECT only", verdict(1, 0, 0, 0) === '{"kind":"select_only"}');
  add(
    "people permissions: a write equal to 1 is a confirmed write, named",
    verdict(1, 1, 0, 0) === '{"kind":"writes","writes":["INSERT"]}' &&
      verdict(1, 0, 1, 0) === '{"kind":"writes","writes":["UPDATE"]}' &&
      verdict(1, 0, 0, 1) === '{"kind":"writes","writes":["DELETE"]}' &&
      verdict(1, 1, 1, 1) === '{"kind":"writes","writes":["INSERT","UPDATE","DELETE"]}',
  );
  const nulls = [verdict(null, 0, 0, 0), verdict(1, null, 0, 0), verdict(1, 0, null, 0), verdict(1, 0, 0, null)];
  add(
    "people permissions: any NULL is unknown, never SELECT only",
    nulls.every((v) => JSON.parse(v).kind === "unknown") &&
      nulls[1] === '{"kind":"unknown","unknown":["INSERT"]}' &&
      verdict(null, null, null, null) === '{"kind":"unknown","unknown":["SELECT","INSERT","UPDATE","DELETE"]}',
    JSON.stringify(nulls),
  );
  add(
    "people permissions: SELECT 0 with no writes (Azure's answer for an unresolved name) is unknown",
    verdict(0, 0, 0, 0) === '{"kind":"unknown","unknown":["SELECT"]}' && JSON.parse(verdict(0, 1, 0, 0)).kind === "unknown",
  );
  add(
    "people permissions: a confirmed write beside an unknown one is still unknown",
    verdict(1, 1, null, 0) === '{"kind":"unknown","unknown":["UPDATE"]}',
  );
  add("people permissions: a value other than 0 or 1 is unknown", JSON.parse(verdict(1, 2, 0, 0)).kind === "unknown");
}

const SIGN_IN_USER = "s3.member";
const SIGN_IN_ROW_ID = "3f0c6a2e-8b1d-4e5f-9a7c-2d4b6e8f0a1c";
const PERSON: DirectoryEntry = {
  userName: "S3.Member",
  firstName: " Synthetic ",
  lastName: "Employee ",
  email: "",
  isActive: true,
  role: null,
  mappingId: null,
};

type SignInRun = {
  location: string;
  headerReads: number;
  hostReads: number;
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
  host?: string | null;
  people?: DirectoryEntry[] | (() => never);
  attempts?: number;
  returnTo?: string;
  issueFails?: unknown;
}): Promise<SignInRun> {
  const run: SignInRun = { location: "", headerReads: 0, hostReads: 0, lookups: [], mappings: [], issued: [], attemptsWritten: [], lines: [] };
  const signIn = createSignIn({
    readAuthorization: async () => {
      run.headerReads += 1;
      return options.authorization === undefined ? `Bearer ${DOMAIN}\\${SIGN_IN_USER}` : options.authorization;
    },
    readHost: async () => {
      run.hostReads += 1;
      return options.host === undefined ? "localhost:3000" : options.host;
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
    directoryMisconfiguration: (error) => (error instanceof PeopleConfigError ? error.problem : null),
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
  // 1. Personas mode reads no identity at all (C3; M15).
  const dev = await signInCase({ env: DEV_ENV, authorization: `Bearer ${SIGN_IN_USER}` });
  add(
    "sign-in: personas mode -> the persona choice, the identity header never read",
    dev.location === "/unauthorized?reason=no_session" && dev.headerReads === 0 && dev.hostReads === 0 && dev.issued.length === 0,
  );

  // M15: iis mode under next dev signs in through IIS, exactly as a production build does.
  const devIis = await signInCase({ env: { ...DEV_IIS_ENV, EVENTS_LOCAL_USERNAME: "someone.else" } });
  add(
    "sign-in: iis under next dev -> signs in whoever IIS names, never the configured local username",
    devIis.location === "/events" && devIis.lookups.join() === SIGN_IN_USER && devIis.issued.length === 1 &&
      devIis.issued[0].kind === "organizational" && devIis.hostReads === 0 && reasonOf(devIis) === "auth.sign_in:first_sign_in",
    JSON.stringify({ location: devIis.location, lookups: devIis.lookups, reason: reasonOf(devIis) }),
  );
  const devIisNoHeader = await signInCase({ env: { ...DEV_IIS_ENV, EVENTS_LOCAL_USERNAME: SIGN_IN_USER }, authorization: null });
  add(
    "sign-in: iis under next dev with no IIS identity -> identity_unavailable, no fallback to the local username",
    devIisNoHeader.location === "/unauthorized?reason=identity_unavailable" && devIisNoHeader.lookups.length === 0 && devIisNoHeader.issued.length === 0,
  );

  // M15: local mode -- the configured username through the same People steps.
  const LOCAL_ENV = { ...DEV_LOCAL_ENV, EVENTS_LOCAL_USERNAME: SIGN_IN_USER };
  const local = await signInCase({ env: LOCAL_ENV, authorization: null });
  add(
    "sign-in: local -> the configured username through People, an organizational session, logged as local",
    local.location === "/events" && local.lookups.join() === SIGN_IN_USER && local.mappings.join() === "S3.Member" &&
      local.issued.length === 1 && local.issued[0].kind === "organizational" &&
      (local.issued[0] as { username?: string }).username === "S3.Member" && reasonOf(local) === "auth.sign_in:first_sign_in_local",
    JSON.stringify({ location: local.location, reason: reasonOf(local) }),
  );
  const localHeader = await signInCase({ env: LOCAL_ENV });
  add(
    "sign-in: local, a request with an Authorization header -> identity_unavailable, nothing looked up",
    localHeader.location === "/unauthorized?reason=identity_unavailable" && localHeader.lookups.length === 0 &&
      localHeader.issued.length === 0 && reasonOf(localHeader) === "auth.sign_in_refused:local_authorization_present",
  );
  const localHost = await signInCase({ env: LOCAL_ENV, authorization: null, host: "events.example.invalid" });
  add(
    "sign-in: local, a non-loopback Host -> identity_unavailable, nothing looked up",
    localHost.location === "/unauthorized?reason=identity_unavailable" && localHost.lookups.length === 0 &&
      reasonOf(localHost) === "auth.sign_in_refused:local_host_refused",
  );
  for (const [label, people, expected] of [
    ["unknown to People", [], "unknown_user"],
    ["inactive", [{ ...PERSON, isActive: false }], "inactive"],
    ["ambiguous", [PERSON, { ...PERSON, mappingId: SIGN_IN_ROW_ID }], "ambiguous_user"],
  ] as const) {
    const refused = await signInCase({ env: LOCAL_ENV, authorization: null, people: [...people] });
    add(
      `sign-in: local, a configured username ${label} -> not eligible, nothing written`,
      refused.location === NOT_ELIGIBLE && refused.issued.length === 0 && refused.mappings.length === 0 &&
        reasonOf(refused) === `auth.sign_in_refused:${expected}`,
      reasonOf(refused),
    );
  }
  // M16 S3 (D8): a production build signs in as the configured username, behind the same tripwires.
  const PROD_LOCAL_SIGN_IN = { ...LOCAL_ENV, NODE_ENV: "production" };
  const prodSignIn = await asProductionBuildAsync(async () => ({
    ok: await signInCase({ env: PROD_LOCAL_SIGN_IN, authorization: null }),
    header: await signInCase({ env: PROD_LOCAL_SIGN_IN }),
    host: await signInCase({ env: PROD_LOCAL_SIGN_IN, authorization: null, host: "events.example.invalid" }),
    missing: await signInCase({ env: { ...PROD_LOCAL_SIGN_IN, EVENTS_LOCAL_USERNAME: "" }, authorization: null }),
  }));
  add(
    "sign-in (M16 S3): local in a production build -> the configured username through People, an organizational session, logged as local",
    prodSignIn.ok.location === "/events" && prodSignIn.ok.lookups.join() === SIGN_IN_USER && prodSignIn.ok.issued.length === 1 &&
      prodSignIn.ok.issued[0].kind === "organizational" && (prodSignIn.ok.issued[0] as { username?: string }).username === "S3.Member" &&
      reasonOf(prodSignIn.ok) === "auth.sign_in:first_sign_in_local",
    JSON.stringify({ location: prodSignIn.ok.location, reason: reasonOf(prodSignIn.ok) }),
  );
  add(
    "sign-in (M16 S3): local in a production build keeps the tripwires and the username rule -- nothing looked up or issued",
    reasonOf(prodSignIn.header) === "auth.sign_in_refused:local_authorization_present" &&
      reasonOf(prodSignIn.host) === "auth.sign_in_refused:local_host_refused" &&
      prodSignIn.missing.location === "/server-error" &&
      [prodSignIn.header, prodSignIn.host, prodSignIn.missing].every((run) => run.lookups.length === 0 && run.issued.length === 0),
    [prodSignIn.header, prodSignIn.host, prodSignIn.missing].map(reasonOf).join(" / "),
  );
  for (const [label, env] of [
    ["a missing username", { ...LOCAL_ENV, EVENTS_LOCAL_USERNAME: "" }],
    ["an invalid username", { ...LOCAL_ENV, EVENTS_LOCAL_USERNAME: `${DOMAIN}\\${SIGN_IN_USER}` }],
  ] as const) {
    const refused = await signInCase({ env, authorization: null });
    add(
      `sign-in: local with ${label} -> /server-error, nothing read or written`,
      refused.location === "/server-error" && refused.lookups.length === 0 && refused.issued.length === 0 && refused.headerReads === 0,
      reasonOf(refused),
    );
  }
  const prodPersonasRun = await asProductionBuildAsync(() => signInCase({ env: DEV_ENV }));
  add(
    "sign-in: personas in a production build started with NODE_ENV=development -> /server-error",
    prodPersonasRun.location === "/server-error" && prodPersonasRun.issued.length === 0,
    prodPersonasRun.location,
  );

  // 2. Configuration.
  const noSecret = await signInCase({ env: { NODE_ENV: "production" } });
  add("sign-in: no session secret -> /server-error, nothing read", noSecret.location === "/server-error");
  const badPeople = await signInCase({
    people: () => {
      throw new PeopleConfigError("people_table_invalid");
    },
  });
  add(
    "sign-in: an invalid People setting -> /server-error, logged as misconfigured",
    badPeople.location === "/server-error" && reasonOf(badPeople) === "auth.misconfigured:people_table_invalid" && badPeople.issued.length === 0,
  );
  const noPeopleConnection = await signInCase({
    people: () => {
      throw new PeopleConfigError("people_connection_missing");
    },
  });
  add(
    "sign-in: no People connection string -> /server-error, logged as misconfigured, nothing written (M14-D2)",
    noPeopleConnection.location === "/server-error" &&
      reasonOf(noPeopleConnection) === "auth.misconfigured:people_connection_missing" &&
      noPeopleConnection.issued.length === 0 && noPeopleConnection.mappings.length === 0,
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
      run.location === "/unauthorized?reason=identity_unavailable" && run.issued.length === 0,
      run.location,
    );
  }
  for (const [label, name] of [["a #", "ab#cd"], ["Hebrew letters", "\u05d0\u05d1\u05d2"]] as const) {
    const run = await signInCase({ authorization: `Bearer ${DOMAIN}\\${name}` });
    add(
      `sign-in: a well-formed username with ${label} -> not_eligible (the pattern is not widened), People not read`,
      run.location === NOT_ELIGIBLE && reasonOf(run) === "auth.sign_in_refused:username_unsupported",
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
  // The name is display only (Copilot review of PR #57, finding 3): it never refuses.
  const nameless = await signInCase({ people: [{ ...PERSON, firstName: " ", lastName: "\t" }] });
  add(
    "sign-in: a People row with a blank name is signed in, named by the People username",
    nameless.location === "/events" && nameless.issued.length === 1 && nameless.issued[0]?.name === "S3.Member" &&
      reasonOf(nameless) === "auth.sign_in:first_sign_in",
    JSON.stringify({ location: nameless.location, name: nameless.issued[0]?.name }),
  );
  const nullNames = await signInCase({ people: [{ ...PERSON, firstName: null, lastName: null }] });
  const nullFirst = await signInCase({ people: [{ ...PERSON, firstName: null, lastName: " Employee " }] });
  const nullLast = await signInCase({ people: [{ ...PERSON, firstName: " Synthetic ", lastName: null }] });
  const nullAndBlank = await signInCase({ people: [{ ...PERSON, firstName: null, lastName: " \t" }] });
  add(
    "sign-in: NULL People names never fail -- both NULL, or NULL beside whitespace, is the username; one NULL leaves the other",
    [nullNames, nullFirst, nullLast, nullAndBlank].every((run) => run.location === "/events" && run.issued.length === 1 && run.error === undefined) &&
      nullNames.issued[0]?.name === "S3.Member" && nullFirst.issued[0]?.name === "Employee" &&
      nullLast.issued[0]?.name === "Synthetic" && nullAndBlank.issued[0]?.name === "S3.Member",
    JSON.stringify([nullNames, nullFirst, nullLast, nullAndBlank].map((run) => ({ location: run.location, name: run.issued[0]?.name }))),
  );
  const halfNamed = await signInCase({ people: [{ ...PERSON, firstName: "  ", lastName: " Employee " }] });
  add("sign-in: a People row with only a last name is signed in under it", halfNamed.issued[0]?.name === "Employee");
  const longNamed = await signInCase({ people: [{ ...PERSON, firstName: "א".repeat(150), lastName: "ב".repeat(150) }] });
  const longName = longNamed.issued[0]?.name ?? "";
  add(
    "sign-in: an over-long People name is signed in, shortened to the token's limit with an ellipsis",
    longNamed.location === "/events" && longName.length === 200 && longName.endsWith("…") && longName.startsWith("א".repeat(150)),
    JSON.stringify({ location: longNamed.location, length: longName.length }),
  );
  add(
    "sign-in: the shortened name is one a session token accepts",
    longNamed.issued[0] !== undefined &&
      (await verifySession(await signSession(longNamed.issued[0], SECRET, NOW), SECRET, { allowDevTokens: false, now: NOW })).ok === true,
  );
  add("sign-in: no name_unusable refusal is left in the code", !readFileSync(new URL("../lib/auth/signIn.ts", import.meta.url), "utf8").includes("name_unusable"));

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
      .every((line) => (["personas_mode", "unknown_user", "inactive"].includes(String(line.reason)) ? line.level === "info" : line.level === "warn")),
  );
}

// The sign-in route, the data module and the boundaries, as written.
{
  const route = readFileSync(new URL("../app/api/user/route.ts", import.meta.url), "utf8");
  add("route: GET /api/user is wrapped, declares no audit (M13-D7)", /export const GET = withErrorHandling\(/.test(route) && !/audit:/.test(route));
  add("route: it only redirects, relative and never cached", /status: 303/.test(route) && /"Cache-Control": "no-store"/.test(route) && !/jsonOk|Response\.json/.test(route));
  add("route: nothing but returnTo is read from the request", (route.match(/searchParams\.get\(/g) ?? []).length === 1 && /searchParams\.get\("returnTo"\)/.test(route) && !/request\.json|readJson|formData/.test(route));
  const people = readFileSync(new URL("../lib/data/people.ts", import.meta.url), "utf8");
  const { directoryEntryStatement } = await import("../lib/data/people.ts");
  const statement = directoryEntryStatement("[dbo].[People]");
  add(
    "people: sign-in's People statement is a SELECT, TOP 2, People only, the username a parameter",
    /^\s*SELECT TOP 2/.test(statement) && /WHERE\s+p\.UserName = @userName;/.test(statement) && !/Events_/.test(statement) &&
      !/\b(INSERT|UPDATE|DELETE|MERGE|EXEC|DROP|ALTER|CREATE|JOIN)\b/i.test(statement),
    statement,
  );
  const entryBuilder = people.slice(people.indexOf("export function directoryEntryStatement"), people.indexOf("export async function findDirectoryEntries"));
  add(
    "people: the only interpolation is the validated table name, read through peopleTable()",
    (entryBuilder.match(/\$\{[^}]*\}/g) ?? []).join() === "${people}" && people.includes("directoryEntryStatement(peopleTable())"),
  );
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

/* ------------------------------------- 14. People-backed user display (S4) */

const { toResolvedUser } = await import("../lib/data/rows.ts");
const { AVATAR_ACCENTS, MAX_NAME_LENGTH, directoryRole, employeeDisplayName, firstWordOf, personName } = await import("../lib/userDisplay.ts");
const { USER_LABELS } = await import("../lib/labels.ts");
const { isAddressable, canViewEvent: canView } = await import("../lib/permissions.ts");
import type { UserReadRow } from "../lib/data/rows.ts";
import type { EventRecord, Registration, ResolvedUser } from "../lib/types.ts";

/** A read row with every People and role column empty -- what a fixture comes back as. */
function readRow(fields: Partial<UserReadRow> & { Id: string }): UserReadRow {
  return {
    UserName: null, Name: null, Email: null, Title: null, Role: null,
    PeopleMatches: 0, FirstName: null, LastName: null, PeopleEmail: null, IsActive: null, DirectoryRole: null,
    ...fields,
  };
}
/** An organizational mapping row whose username exactly one People row carries. */
function employeeRow(id: string, fields: Partial<UserReadRow> = {}): UserReadRow {
  return readRow({
    Id: id.toUpperCase(), UserName: `Synth.${id.slice(-4)}`, PeopleMatches: 1,
    FirstName: "Synthetic", LastName: "Employee", PeopleEmail: "synthetic.employee@example.invalid", IsActive: true,
    ...fields,
  });
}
const sid = (n: number) => `5a5a5a5a-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DEV_SERVER = { personas: true };
const PROD_BUILD = { personas: false };

// The resolver: one function, every kind of row.
{
  const fixture = toResolvedUser(readRow({ Id: sid(1).toUpperCase(), Name: "Daniel Ross", Email: "daniel@example.invalid", Title: "Synthetic Title", Role: "organizer" }));
  add(
    "resolve: a fixture keeps its stored name, email, title and role; initials and accent are computed",
    fixture.standing === "fixture" && fixture.user.id === sid(1) && fixture.user.name === "Daniel Ross" &&
      fixture.user.email === "daniel@example.invalid" && fixture.user.title === "Synthetic Title" && fixture.user.role === "organizer" &&
      fixture.user.initials === "DR" && fixture.user.accent === accentFor(sid(1)) && fixture.hasEmail,
    JSON.stringify(fixture),
  );
  add("resolve: a fixture with an unknown stored role is a member", toResolvedUser(readRow({ Id: sid(1), Name: "X Y", Role: "owner" })).user.role === "member");

  const employee = toResolvedUser(employeeRow(sid(2), { FirstName: "  Synthetic ", LastName: " Employee  ", PeopleEmail: " synthetic.employee@example.invalid " }));
  add(
    "resolve: an employee's name and email come from People, trimmed; no title; member without a role row",
    employee.standing === "active" && employee.user.id === sid(2) && employee.user.name === "Synthetic Employee" &&
      employee.user.email === "synthetic.employee@example.invalid" && employee.user.title === "" && employee.user.role === "member" &&
      employee.user.initials === "SE" && employee.user.accent === accentFor("synth.0002") && employee.hasEmail,
    JSON.stringify(employee),
  );
  const stale = toResolvedUser(employeeRow(sid(2), { Name: "Stored Name", Email: "stored@example.invalid", Title: "Stored Title", Role: "admin" }));
  add(
    "resolve: an employee is never shown from Events_Users columns, nor given their role",
    stale.user.name === "Synthetic Employee" && stale.user.email !== "stored@example.invalid" && stale.user.title === "" && stale.user.role === "member",
  );
  const roles = ([[null, "member"], ["member", "member"], ["organizer", "organizer"], ["admin", "admin"], ["superuser", "member"], ["Admin", "member"], ["", "member"]] as const)
    .map(([raw, expected]) => [raw, toResolvedUser(employeeRow(sid(3), { DirectoryRole: raw })).user.role, expected] as const);
  add(
    "resolve: an active employee's role is Events_UserRoles by the sign-in rule -- organizer, admin, otherwise member",
    roles.every(([, actual, expected]) => actual === expected) && roles.every(([raw, , expected]) => directoryRole(raw) === expected),
    JSON.stringify(roles),
  );

  const noMail = toResolvedUser(employeeRow(sid(4), { PeopleEmail: null }));
  const blankMail = toResolvedUser(employeeRow(sid(4), { PeopleEmail: "   " }));
  add(
    "resolve: a NULL or blank People email is an empty address, and no usable one",
    noMail.user.email === "" && !noMail.hasEmail && blankMail.user.email === "" && !blankMail.hasEmail && noMail.standing === "active",
  );

  const inactive = toResolvedUser(employeeRow(sid(5), { IsActive: false, DirectoryRole: "admin" }));
  add(
    "resolve: an inactive employee keeps their People name, is inactive, and holds no elevated role",
    inactive.standing === "inactive" && inactive.user.name === "Synthetic Employee" && inactive.user.role === "member" && !isAddressable(inactive, DEV_SERVER) && !isAddressable(inactive, PROD_BUILD),
    JSON.stringify(inactive),
  );

  for (const [label, row] of [
    ["no People row", employeeRow(sid(6), { PeopleMatches: 0, FirstName: null, LastName: null, PeopleEmail: null, IsActive: null, DirectoryRole: "admin" })],
    ["two People rows (the first is not guessed)", employeeRow(sid(6), { PeopleMatches: 2, DirectoryRole: "admin" })],
  ] as const) {
    const resolved = toResolvedUser(row);
    add(
      `resolve: ${label} -> the fixed label, no email, member, unavailable`,
      resolved.standing === "unavailable" && resolved.user.name === USER_LABELS.unavailable && resolved.user.email === "" &&
        !resolved.hasEmail && resolved.user.role === "member" && resolved.user.title === "" && resolved.user.initials === "?" &&
        resolved.user.accent === accentFor("synth.0006") && !isAddressable(resolved, DEV_SERVER),
      JSON.stringify(resolved),
    );
  }
  const blankName = toResolvedUser(employeeRow(sid(6), { FirstName: "  ", LastName: "", DirectoryRole: "admin" }));
  add(
    "resolve: an active employee with a blank People name is active, shown as the username, keeps the directory role and email",
    blankName.standing === "active" && blankName.user.name === "Synth.0006" && blankName.user.role === "admin" &&
      blankName.user.email === "synthetic.employee@example.invalid" && blankName.hasEmail && blankName.user.initials === "S" &&
      blankName.user.accent === accentFor("synth.0006") && isAddressable(blankName, PROD_BUILD),
    JSON.stringify(blankName),
  );
  const blankInactive = toResolvedUser(employeeRow(sid(6), { FirstName: "", LastName: " ", IsActive: false, DirectoryRole: "admin" }));
  add(
    "resolve: an inactive employee with a blank name stays inactive, a member, not addressable",
    blankInactive.standing === "inactive" && blankInactive.user.name === "Synth.0006" && blankInactive.user.role === "member" && !isAddressable(blankInactive, PROD_BUILD),
  );
  const nullResolved = [
    toResolvedUser(employeeRow(sid(6), { FirstName: null, LastName: null, DirectoryRole: "organizer" })),
    toResolvedUser(employeeRow(sid(6), { FirstName: null, LastName: "Employee" })),
    toResolvedUser(employeeRow(sid(6), { FirstName: "Synthetic", LastName: null })),
  ];
  add(
    "resolve: one active People row with NULL names is active -- the username, or the remaining name -- and keeps its role",
    nullResolved.every((person) => person.standing === "active" && isAddressable(person, PROD_BUILD)) &&
      nullResolved[0].user.name === "Synth.0006" && nullResolved[0].user.role === "organizer" &&
      nullResolved[1].user.name === "Employee" && nullResolved[2].user.name === "Synthetic",
    JSON.stringify(nullResolved.map((person) => [person.standing, person.user.name, person.user.role])),
  );
  const nullUnavailable = [0, 2].map((matches) =>
    toResolvedUser(employeeRow(sid(6), { PeopleMatches: matches, FirstName: null, LastName: null, DirectoryRole: "admin" })),
  );
  add(
    "resolve: zero or two People matches stay unavailable, with NULL names too",
    nullUnavailable.every((person) => person.standing === "unavailable" && person.user.name === USER_LABELS.unavailable && person.user.role === "member"),
  );
  const longResolved = toResolvedUser(employeeRow(sid(6), { FirstName: "x".repeat(300), LastName: "y" }));
  add(
    "resolve: an over-long People name is shortened by the same rule sign-in uses",
    longResolved.standing === "active" && longResolved.user.name === employeeDisplayName("x".repeat(300), "y", "Synth.0006") && longResolved.user.name.length === 200,
  );
  add(
    "resolve: active employees are addressable everywhere; fixtures only on a development server (S5, D2); nobody else",
    isAddressable({ standing: "fixture" }, DEV_SERVER) && !isAddressable({ standing: "fixture" }, PROD_BUILD) &&
      isAddressable({ standing: "active" }, DEV_SERVER) && isAddressable({ standing: "active" }, PROD_BUILD) &&
      ["inactive", "unavailable"].every((standing) => ![DEV_SERVER, PROD_BUILD].some((env) => isAddressable({ standing: standing as "inactive" }, env))),
  );
}

// Initials and accent.
{
  const cases: [string, string][] = [
    ["Maya Cohen", "MC"], ["maya cohen", "MC"], ["Priya  Nair", "PN"], ["Anna Maria de la Cruz", "AC"], ["Cher", "C"],
    ["מיכל לוי", "מל"], ["יעל בן דוד", "יד"], ["'Neil O'Brien", "NO"], ["  ", "?"], ["", "?"], ["— ...", "?"], ["Ünal Şahin", "ÜŞ"],
  ];
  const wrong = cases.filter(([name, expected]) => initialsFor(name) !== expected).map(([name]) => `${name}:${initialsFor(name)}`);
  add("display: initials are the first letters of the first and last name, Hebrew and English", wrong.length === 0, wrong.join());
  add("display: a People name is first and last name, trimmed", personName(" יעל ", " בן דוד ") === "יעל בן דוד" && personName("A", "") === "A");

  // The employee display name (Copilot review of PR #57, finding 3): display only, never eligibility.
  const display = (first: string, last: string, user = "Synth.User") => employeeDisplayName(first, last, user);
  add(
    "display name: first and last trimmed and joined; one alone when the other is blank",
    display(" יעל ", " בן דוד ") === "יעל בן דוד" && display("Synthetic", "  ") === "Synthetic" && display("\t", "Employee ") === "Employee",
  );
  add(
    "display name: both blank or whitespace (tab, no-break, ideographic space) -> the username, as People spells it",
    display("", "") === "Synth.User" && display(" \t", "\u00a0\u3000") === "Synth.User" && display("", "", " Mixed.Case ") === "Mixed.Case",
  );
  // NULL and undefined names, handled in the helper alone (Copilot review of PR #57, second round).
  add(
    "display name: NULL or undefined components count as empty -- the remaining name, or the username",
    employeeDisplayName(null, null, "Synth.User") === "Synth.User" && employeeDisplayName(undefined, undefined, "Synth.User") === "Synth.User" &&
      employeeDisplayName(null, " Cohen ", "Synth.User") === "Cohen" && employeeDisplayName(" Maya ", null, "Synth.User") === "Maya" &&
      employeeDisplayName(undefined, "Cohen", "Synth.User") === "Cohen" && employeeDisplayName(null, " \t ", "Synth.User") === "Synth.User" &&
      employeeDisplayName("  ", null, "Synth.User") === "Synth.User" && employeeDisplayName("", "", "Synth.User") === "Synth.User",
  );
  add(
    "display name: a NULL component beside an over-long one is still cut to the limit",
    employeeDisplayName(null, "x".repeat(300), "Synth.User").length === MAX_NAME_LENGTH &&
      employeeDisplayName(null, "x".repeat(300), "Synth.User").endsWith("…"),
  );
  add("display name: text is not normalized or re-cased", display("e\u0301mile", "DOE") === "e\u0301mile DOE");
  // The board's greeting addresses the signed-in person by the first word of this display name.
  add(
    "greeting name: the first word of the display name is the first name, Hebrew and English; a compound first name gives its first word",
    firstWordOf(display("ירדן", "אהרון")) === "ירדן" && firstWordOf(display("Maya", "Cohen")) === "Maya" &&
      firstWordOf(display("בת שבע", "כהן")) === "בת" && firstWordOf(display("אנה-מריה", "לוי")) === "אנה-מריה",
  );
  add(
    "greeting name: a blank first name gives the last name, both blank the username; any whitespace separates, and none is kept",
    firstWordOf(display("", "כהן")) === "כהן" && firstWordOf(display(" ", "\t", "Synth.User")) === "Synth.User" &&
      firstWordOf(" \tירדן\u00a0אהרון ") === "ירדן" && firstWordOf("") === "" && firstWordOf(" \t ") === "",
  );
  const at = (n: number) => display("a".repeat(n - 2), "b");
  add(
    "display name: exactly MAX_NAME_LENGTH is kept whole; one more is cut to the limit with an ellipsis",
    MAX_NAME_LENGTH === 200 && at(200) === `${"a".repeat(198)} b` && at(201).length === 200 && at(201) === `${"a".repeat(199)}…`,
  );
  add(
    "display name: no space is left before the ellipsis",
    display(`${"a".repeat(198)} ${"b".repeat(10)}`, "") === `${"a".repeat(198)}…`,
  );
  const graphemes = (text: string) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((part) => part.segment);
  // Each unit below is one grapheme of several UTF-16 code units.
  const units = [
    ["Hebrew with vowel marks (shin, shin dot, qamats: 3 code units)", "\u05e9\u05c1\u05b8"],
    ["a surrogate pair (2 code units)", "\u{1d49c}"],
    ["an emoji ZWJ sequence (8 code units)", "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}"],
  ] as const;
  for (const [label, unit] of units) {
    for (const lead of ["", "a"]) {
      const result = display(lead + unit.repeat(150), "");
      const kept = result.slice(0, -1);
      add(
        `display name: ${label}${lead ? ", offset by one" : ""} -- cut between graphemes, at most MAX_NAME_LENGTH code units with the ellipsis`,
        result.length <= MAX_NAME_LENGTH && result.endsWith("…") && graphemes(kept).every((g, index) => (index === 0 && lead ? g === lead : g === unit)) &&
          result.length > MAX_NAME_LENGTH - unit.length - 1,
        JSON.stringify({ length: result.length }),
      );
    }
  }
  add(
    "display name: a single grapheme longer than the limit falls back to the username",
    display(`a${"\u0301".repeat(300)}`, "") === "Synth.User",
  );
  const tokenNames = [at(201), display("\u05e9\u05c1\u05b8".repeat(150), ""), display("\u{1f468}\u200d\u{1f469}\u200d\u{1f467}".repeat(40), ""), display("", "")];
  const accepted = await Promise.all(
    tokenNames.map(async (name) => (await verifySession(await signSession({ ...ORG, name }, SECRET, NOW), SECRET, PROD)).ok),
  );
  add("display name: every shortened or fallback name is one the session token accepts", accepted.every(Boolean), JSON.stringify(accepted));
  const ids = Array.from({ length: 600 }, (_, index) => sid(index));
  const accents = new Set(ids.map((id) => accentFor(id)));
  add(
    "display: the accent is stable per id, case-blind, always one of the six, and uses all six",
    ids.every((id) => accentFor(id) === accentFor(id.toUpperCase()) && AVATAR_ACCENTS.includes(accentFor(id))) &&
      accents.size === 6 && AVATAR_ACCENTS.length === 6,
    [...accents].join(),
  );
}

// The batching and the statement.
{
  const { idBatches, idFilter, userReadStatement, peopleForUsersStatement, getUsers, ID_BATCH } = await import("../lib/data/users.ts");
  add("batch: no ids, or only malformed ones, make no batch", idBatches([]).length === 0 && idBatches(["", "not-a-uuid", "x"]).length === 0);
  const duplicates = idBatches([sid(1), sid(1).toUpperCase(), sid(2), "nope", sid(1)]);
  add("batch: ids are de-duplicated case-blind, lower-cased, in first-seen order", JSON.stringify(duplicates) === JSON.stringify([[sid(1), sid(2)]]));
  const many = idBatches(Array.from({ length: 1200 }, (_, index) => sid(index)));
  add(
    "batch: 1,200 ids are three statements of at most 500 parameters",
    ID_BATCH === 500 && many.map((batch) => batch.length).join() === "500,500,200" && new Set(many.flat()).size === 1200,
  );
  add("batch: the filter binds one parameter per id", idFilter([sid(1), sid(2), sid(3)]) === "WHERE  u.Id IN (@id0, @id1, @id2)");
  const previous = process.env.EVENTS_DB_CONNECTION_STRING;
  delete process.env.EVENTS_DB_CONNECTION_STRING;
  let empty: unknown;
  try {
    empty = await getUsers(["not-a-uuid", ""]);
  } catch (error) {
    empty = error;
  }
  if (previous !== undefined) process.env.EVENTS_DB_CONNECTION_STRING = previous;
  add("batch: getUsers with no usable id answers [] without touching the database", Array.isArray(empty) && empty.length === 0, String(empty));

  const statement = userReadStatement(idFilter([sid(1)]));
  add(
    "sql: the user read's Events half is one SELECT -- no write, no 2008 R2-incompatible feature, no People",
    /^\s*SELECT /.test(statement) && !/\b(INSERT|UPDATE|DELETE|MERGE|EXEC|DROP|ALTER|CREATE|STRING_SPLIT|OPENJSON|IIF|TRY_CONVERT|OFFSET|FETCH|APPLY)\b/i.test(statement) &&
      !/People/.test(statement),
    statement,
  );
  add(
    "sql: the Events half reads the mapping row and its role row, filtered by id",
    /FROM\s+dbo\.Events_Users AS u\s+LEFT\s+JOIN dbo\.Events_UserRoles AS r\s+ON r\.UserName = u\.UserName/.test(statement) && /WHERE\s+u\.Id IN \(@id0\);/.test(statement),
    statement,
  );
  const peopleHalf = peopleForUsersStatement("[dbo].[People]", 2);
  add(
    "sql: the People half is one summary per key: the count of every matching row and the lowest-PersonID row, on the People server (PR #59 review)",
    /^\s*SELECT v\.K, m\.PeopleMatches, p\.FirstName, p\.LastName, p\.Email, p\.IsActive\s+FROM\s+\(VALUES \(0, @name0\), \(1, @name1\)\) AS v \(K, UserName\)\s+CROSS\s+APPLY \(SELECT COUNT\(\*\) AS PeopleMatches\s+FROM\s+\[dbo\]\.\[People\] AS y\s+WHERE\s+y\.UserName = v\.UserName\) AS m\s+OUTER\s+APPLY \(SELECT TOP 1 x\.FirstName, x\.LastName, x\.Email, x\.IsActive\s+FROM\s+\[dbo\]\.\[People\] AS x\s+WHERE\s+x\.UserName = v\.UserName\s+ORDER\s+BY x\.PersonID ASC\) AS p\s+WHERE\s+m\.PeopleMatches > 0\s+ORDER\s+BY v\.K ASC;\s*$/.test(peopleHalf) &&
      !/Events_/.test(peopleHalf) && !/\b(INSERT|UPDATE|DELETE|MERGE|EXEC|DROP|ALTER|CREATE|JOIN)\b/i.test(peopleHalf) &&
      // Bounded by the keys: the only row sources besides v are an aggregate
      // (exactly one row) and TOP 1 (at most one); neither filters on IsActive.
      (peopleHalf.match(/\bTOP\b/g) ?? []).length === 1 && !/IsActive\s*=/.test(peopleHalf),
    peopleHalf,
  );
  const users = readFileSync(new URL("../lib/data/users.ts", import.meta.url), "utf8");
  const builder = users.slice(users.indexOf("export function userReadStatement"), users.indexOf("export function withPeople"));
  add(
    "sql: the only interpolations are the id filter, the validated People name and the keyed names",
    (builder.match(/\$\{[^}]*\}/g) ?? []).sort().join() === "${keyedNames(count)},${people},${people},${where}" &&
      (users.match(/userReadStatement\(/g) ?? []).length === 3 && users.includes("userReadStatement(idFilter(batch))") &&
      users.includes("peopleForUsersStatement(peopleTable(), names.length)") &&
      users.includes(
        `"WHERE  u.UserName IS NULL\\n  AND  (LTRIM(u.Name) LIKE @pattern OR u.Name LIKE N'% ' + @pattern)\\nORDER  BY u.Name ASC, u.Id ASC"`,
      ),
  );
  add(
    "sql: screens get no addresses -- only getUser keeps the email",
    users.includes("return (await readUsers(ids)).map(withoutEmail);") && users.includes(".map((row) => withoutEmail(toResolvedUser(row)))") &&
      /export async function getUser\([^]*?await readUsers\(\[id\]\)/.test(users),
  );
}

// The screens' loaders, against a store the checks control.
{
  const FUTURE = "2099-03-01T10:00:00.000Z";
  const ORGANIZER = toResolvedUser(readRow({ Id: sid(10), Name: "Fixture Organizer", Email: "fo@example.invalid", Title: "T", Role: "organizer" }));
  const MEMBER = toResolvedUser(readRow({ Id: sid(11), Name: "Fixture Member", Email: "fm@example.invalid", Title: "T", Role: "member" }));
  const OTHER_HOST = toResolvedUser(readRow({ Id: sid(12), Name: "Other Host", Email: "oh@example.invalid", Title: "T", Role: "organizer" }));
  const EMP_ADMIN = toResolvedUser(employeeRow(sid(20), { DirectoryRole: "admin", FirstName: "Admin" }));
  const EMP_ACTIVE = toResolvedUser(employeeRow(sid(21), { FirstName: "Active" }));
  const EMP_NOMAIL = toResolvedUser(employeeRow(sid(22), { FirstName: "Nomail", PeopleEmail: null }));
  const EMP_INACTIVE = toResolvedUser(employeeRow(sid(23), { FirstName: "Inactive", IsActive: false, DirectoryRole: "admin" }));
  const EMP_MISSING = toResolvedUser(employeeRow(sid(24), { PeopleMatches: 0, DirectoryRole: "admin" }));
  const EMP_AMBIGUOUS = toResolvedUser(employeeRow(sid(25), { PeopleMatches: 2, DirectoryRole: "admin" }));
  const DIRECTORY: ResolvedUser[] = [ORGANIZER, MEMBER, OTHER_HOST, EMP_ADMIN, EMP_ACTIVE, EMP_NOMAIL, EMP_INACTIVE, EMP_MISSING, EMP_AMBIGUOUS];

  const event = (id: number, fields: Partial<EventRecord>): EventRecord => ({
    id: sid(id), title: `E${id}`, summary: "", description: "", startsAt: FUTURE, endsAt: FUTURE, location: { kind: "online" },
    category: "social", accent: "blue", capacity: null, access: "open", status: "published", organizerId: ORGANIZER.user.id,
    coHostIds: [], invitedUserIds: [], createdAt: FUTURE, updatedAt: FUTURE, ...fields,
  }) as EventRecord;
  const INVITE = event(100, {
    access: "invite", coHostIds: [OTHER_HOST.user.id],
    invitedUserIds: [EMP_ACTIVE.user.id, EMP_INACTIVE.user.id, EMP_MISSING.user.id, EMP_ADMIN.user.id, EMP_NOMAIL.user.id],
  });
  const OPEN = event(101, { organizerId: OTHER_HOST.user.id });
  const DRAFT = event(102, { status: "draft", organizerId: EMP_ACTIVE.user.id });
  const INVITE_EMPTY = event(103, { access: "invite" });
  const EVENTS = [INVITE, OPEN, DRAFT, INVITE_EMPTY];
  const registration = (n: number, eventId: string, userId: string): Registration =>
    ({ id: sid(200 + n), eventId, userId, status: "going", createdAt: FUTURE, updatedAt: FUTURE }) as Registration;
  const REGISTRATIONS = [
    registration(1, INVITE.id, EMP_INACTIVE.user.id),
    registration(2, INVITE.id, EMP_ACTIVE.user.id),
    registration(3, INVITE.id, EMP_ADMIN.user.id),
    registration(4, OPEN.id, MEMBER.user.id),
    // Unresolvable people with an admin role row, going on an event nobody invited them to.
    registration(5, INVITE_EMPTY.id, EMP_MISSING.user.id),
    registration(6, INVITE_EMPTY.id, EMP_AMBIGUOUS.user.id),
  ];

  const calls = { list: 0, getMany: [] as string[][] };
  (globalThis as Record<string, unknown>).__checkAuthDb = {
    events: {
      list: async () => EVENTS,
      get: async (id: string) => EVENTS.find((candidate) => candidate.id === id) ?? null,
    },
    registrations: {
      list: async (filter?: { eventId: string }) => (filter ? REGISTRATIONS.filter((row) => row.eventId === filter.eventId) : REGISTRATIONS),
    },
    users: {
      list: async () => {
        calls.list += 1;
        return DIRECTORY;
      },
      getMany: async (ids: Iterable<string>) => {
        const asked = [...ids];
        calls.getMany.push(asked);
        return DIRECTORY.filter((person) => asked.includes(person.user.id));
      },
    },
  };
  const reset = () => {
    calls.list = 0;
    calls.getMany = [];
  };
  const { getVisibleEventsWithContext, getEventDetailForViewer } = await import("../lib/events.ts");
  const names = (users: { name: string }[] | null | undefined) => (users ?? []).map((user) => user.name).join("|");

  reset();
  const memberBoard = await getVisibleEventsWithContext(MEMBER.user);
  add(
    "board: a member reads only the hosts of the events they see, in one read, and never the directory",
    memberBoard.map((context) => context.event.id).join() === OPEN.id && calls.list === 0 && calls.getMany.length === 1 &&
      JSON.stringify(calls.getMany[0]) === JSON.stringify([OTHER_HOST.user.id]) && memberBoard[0].hosts[0]?.name === "Other Host",
    JSON.stringify(calls),
  );
  reset();
  const adminBoard = await getVisibleEventsWithContext(EMP_ADMIN.user);
  add(
    "board: an employee admin (role from the role table) sees every event; still one read of hosts only, an employee host by People name",
    adminBoard.length === 4 && calls.list === 0 && calls.getMany.length === 1 &&
      new Set(calls.getMany[0]).size === 3 && adminBoard.find((context) => context.event.id === DRAFT.id)?.hosts[0]?.name === "Active Employee",
    JSON.stringify(calls),
  );

  reset();
  const guest = await getEventDetailForViewer(INVITE.id, EMP_ACTIVE.user);
  add(
    "detail, not a host: reads only the hosts and who is going -- never the directory -- and builds nothing host-only",
    guest !== null && calls.list === 0 && calls.getMany.length === 1 &&
      [...calls.getMany[0]].sort().join() === [ORGANIZER, OTHER_HOST, EMP_INACTIVE, EMP_ACTIVE, EMP_ADMIN].map(({ user }) => user.id).sort().join() &&
      guest.invitations === null && guest.requests.length === 0 && guest.managedAttendees.length === 0,
    JSON.stringify(calls),
  );
  add(
    "detail, not a host: an inactive employee who is going is still shown by name and still counted",
    names(guest?.attendees).includes("Inactive Employee") && guest?.attendanceCount === 2 + 3,
    names(guest?.attendees),
  );

  reset();
  const host = await getEventDetailForViewer(INVITE.id, ORGANIZER.user);
  add(
    "detail, host (S5): one read of the hosts, everyone registered and everyone invited -- never the directory",
    calls.list === 0 && calls.getMany.length === 1 &&
      [...new Set(calls.getMany[0])].sort().join() ===
        [ORGANIZER, OTHER_HOST, EMP_INACTIVE, EMP_ACTIVE, EMP_ADMIN, EMP_MISSING, EMP_NOMAIL].map(({ user }) => user.id).sort().join() &&
      host?.managedAttendees.length === 3 && !("shareRecipients" in (host ?? {})) && !("candidates" in (host?.invitations ?? {})),
    JSON.stringify(calls),
  );
  const invitees = (host?.invitations?.invitees ?? []).map(({ invitee }) => invitee);
  add(
    "detail, host: everyone already invited stays listed, inactive and unavailable included, in display-name order",
    invitees.map((invitee) => invitee.id).sort().join() ===
      [EMP_ACTIVE, EMP_INACTIVE, EMP_MISSING, EMP_ADMIN, EMP_NOMAIL].map(({ user }) => user.id).sort().join() &&
      names(invitees).includes(USER_LABELS.unavailable) &&
      invitees.every((invitee, index) => index === 0 || new Intl.Collator("he", { sensitivity: "base", numeric: true }).compare(invitees[index - 1].name, invitee.name) <= 0),
    names(invitees),
  );
  add("detail: canViewEvent still lets an employee admin see an invite-only event", canView(INVITE, EMP_ADMIN.user));
  const removal = new Map((host?.managedAttendees ?? []).flatMap((row) => (row.status === "going" ? [[row.attendee.id, row.removal.state]] : [])));
  const reasons = new Map((host?.managedAttendees ?? []).flatMap((row) => (row.status === "going" && row.removal.state === "closed" ? [[row.attendee.id, row.removal.reason]] : [])));
  add(
    "detail, host: an inactive former admin's place can be taken back; an active employee admin's cannot (manager)",
    removal.get(EMP_INACTIVE.user.id) === "open" && removal.get(EMP_ACTIVE.user.id) === "open" &&
      removal.get(EMP_ADMIN.user.id) === "closed" && reasons.get(EMP_ADMIN.user.id) === "manager" &&
      EMP_INACTIVE.user.role === "member" && EMP_ADMIN.user.role === "admin",
    JSON.stringify([...removal]),
  );

  // Option A (M13-D-S4-4): no People row, or more than one, grants nothing --
  // even with an admin role row -- so a host can take the place back.
  const unresolved = await getEventDetailForViewer(INVITE_EMPTY.id, ORGANIZER.user);
  const unresolvedRemoval = new Map((unresolved?.managedAttendees ?? []).flatMap((row) => (row.status === "going" ? [[row.attendee.id, row.removal.state]] : [])));
  add(
    "detail, host: a going attendee with no People row, or two, is listed under the label, counted, and removable",
    unresolvedRemoval.get(EMP_MISSING.user.id) === "open" && unresolvedRemoval.get(EMP_AMBIGUOUS.user.id) === "open" &&
      (unresolved?.managedAttendees ?? []).every((row) => row.attendee.name === USER_LABELS.unavailable) &&
      unresolved?.attendanceCount === 1 + 2 && names(unresolved?.attendees).split(USER_LABELS.unavailable).length - 1 === 2,
    JSON.stringify([...unresolvedRemoval]),
  );
  const { getAttendeeRemovalAvailability } = await import("../lib/permissions.ts");
  const going = registration(9, INVITE_EMPTY.id, EMP_MISSING.user.id);
  const closedBy = (fields: Partial<EventRecord>) => {
    const availability = getAttendeeRemovalAvailability({ ...INVITE_EMPTY, ...fields }, { registration: going, attendee: EMP_MISSING.user });
    return availability.state === "closed" ? availability.reason : "open";
  };
  add(
    "removal: for an unresolved attendee the existing event rules still apply -- draft, cancelled, ended, open access",
    closedBy({}) === "open" && closedBy({ status: "draft" }) === "draft" && closedBy({ status: "cancelled" }) === "cancelled" &&
      closedBy({ startsAt: "2000-01-01T00:00:00.000Z" }) === "open" && closedBy({ endsAt: "2000-01-01T00:00:00.000Z" }) === "ended" && closedBy({ access: "open" }) === "open_access",
  );
  delete (globalThis as Record<string, unknown>).__checkAuthDb;
}

// The routes and the current user, as written.
{
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const invite = read("app/api/events/[id]/invitations/[userId]/route.ts");
  const post = invite.slice(invite.indexOf("export const POST"));
  const revoke = read("app/api/events/[id]/invitations/[userId]/revoke/route.ts") + read("app/api/events/[id]/invitations/[userId]/target.ts");
  add(
    "invite route (id): refuses an unaddressable person -- fixtures outside development included (D2) -- before any rule or write; revoking does not",
    /if \(!isAddressable\(resolved, \{ personas: personasEnabled\(\) \}\)\) \{\s*throw ApiError\.notFound\(undefined, "invitee_unavailable"\);/.test(post) &&
      appearsBefore(post, "isAddressable(resolved", "getInvitationAvailability(") &&
      appearsBefore(post, "isAddressable(resolved", "db.events.invite(") && !revoke.includes("isAddressable"),
  );
  const share = read("lib/shareEmail.ts");
  const shareBody = share.slice(share.indexOf("export async function shareEvent"));
  add(
    "share (both routes): an unaddressable recipient is the same 404, before the visibility rule and the send; the address is the resolved one",
    /if \(!isAddressable\(resolved, \{ personas: personasEnabled\(\) \}\)\) \{\s*throw ApiError\.notFound\(undefined, "recipient_unavailable"\);/.test(shareBody) &&
      appearsBefore(shareBody, "isAddressable(resolved", "canViewEvent(event, person)") &&
      appearsBefore(shareBody, "isAddressable(resolved", "await sendEventShareEmail(") && shareBody.includes("recipientEmail: person.email") &&
      appearsBefore(shareBody, "ApiError.notFound()", "await recipient.read()") && appearsBefore(shareBody, "ApiError.forbidden(", "await recipient.read()") &&
      appearsBefore(shareBody, "await recipient.read()", "getSharingAvailability(event)") &&
      appearsBefore(shareBody, "getSharingAvailability(event)", "await recipient.find(named, event)") &&
      read("app/api/events/[id]/share-emails/[userId]/route.ts").includes("shareEvent(viewer, id, { read: async () => userId, find: (named) => db.users.get(named) })") &&
      read("app/api/events/[id]/share-emails/by-username/route.ts").includes("read: () => readUsernameBody(request),"),
  );
  const remove = read("app/api/events/[id]/registrations/[registrationId]/remove/route.ts");
  add("remove route: the attendee's role is the resolved one", /const resolved = await db\.users\.get\(registration\.userId\);[^]*?const attendee = resolved\.user;/.test(remove));
  const persona = read("app/api/session/route.ts");
  add("persona route: only a fixture row becomes a persona", persona.includes('if (!resolved || resolved.standing !== "fixture")'));
  const current = read("lib/auth/currentUser.ts").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  add(
    "current user (C1): no store is handed in and nothing is read -- no db, no People, no loadUser",
    !/loadUser|db\.|\bpeople\b|getPool|findDirectory/i.test(current) && !read("lib/session.ts").includes("loadUser"),
  );
  const events = read("lib/events.ts");
  const board = events.slice(events.indexOf("export async function getVisibleEventsWithContext"), events.indexOf("export async function getEventForViewer"));
  add("board: the loader never reads the whole directory", !board.includes("db.users.list(") && board.includes("db.users.getMany(visible.flatMap(getHostIds))"));
  add(
    "detail (S5): nothing reads the whole directory any more -- no list read in the store, the loaders or the pages",
    !read("lib/db.ts").includes("async list(): Promise<ResolvedUser[]>") && !/export async function listUsers/.test(read("lib/data/users.ts")) &&
      !events.includes("db.users.list(") && !read("app/(board)/events/[id]/page.tsx").includes("pickers"),
  );
  const signIn = read("lib/auth/signIn.ts");
  add(
    "sign-in: name and role use the shared rules the lists use",
    signIn.includes("employeeDisplayName(person.firstName, person.lastName, person.userName)") && signIn.includes("directoryRole(person.role)") &&
      read("lib/data/rows.ts").includes("employeeDisplayName(row.FirstName, row.LastName, row.UserName)"),
  );
}

/* ----------------------------------------------- 15. the People search (S5) */

{
  const {
    createEmployeeInvitation,
    createPeopleSearch,
    parseSearchPurpose,
    parseSearchQuery,
    pickResults,
    resolveEmployee,
    SEARCH_QUERY_MAX,
    SEARCH_QUERY_MIN,
    SEARCH_RESULT_LIMIT,
  } = await import("../lib/people.ts");
  const { SEARCH_CANDIDATE_CAP, prefixPattern, directorySearchStatement } = await import("../lib/data/people.ts");
  const { apiRouteLabel, API_ROUTE_PATTERNS } = await import("../lib/apiHandler.ts");
  const { toResolvedUser: resolve } = await import("../lib/data/rows.ts");
  type Row = import("../lib/data/rows.ts").UserReadRow;
  type Entry = import("../lib/data/people.ts").DirectoryEntry;
  type Event = import("../lib/types.ts").EventRecord;
  type Person = import("../lib/types.ts").ResolvedUser;
  type Write = import("../lib/data/events.ts").InvitationWrite;

  const FUTURE = "2099-03-01T10:00:00.000Z";
  const HOST_ID = sid(900);
  const event = (fields: Partial<Event> = {}): Event =>
    ({
      id: sid(901), title: "E", summary: "", description: "", startsAt: FUTURE, endsAt: FUTURE, location: { kind: "online" },
      category: "social", accent: "blue", capacity: null, access: "invite", status: "published", organizerId: HOST_ID,
      coHostIds: [], invitedUserIds: [], createdAt: FUTURE, updatedAt: FUTURE, ...fields,
    }) as Event;

  /** A People search row: an active employee, mapped when `mapping` is given. */
  const searchRow = (n: number, fields: Partial<Row> & { mapping?: string } = {}): Row => {
    const { mapping, ...rest } = fields;
    return {
      Id: mapping === undefined ? "" : mapping.toUpperCase(),
      UserName: `Emp.${String(n).padStart(4, "0")}`,
      Name: null, Email: null, Title: null, Role: null,
      PeopleMatches: 1, FirstName: "Emp", LastName: `Number${n}`, PeopleEmail: `emp${n}@example.invalid`, IsActive: true, DirectoryRole: null,
      ...rest,
    };
  };

  // Input validation.
  const long = "א".repeat(50);
  add(
    "search: the text is trimmed and must be 1–50 characters of text -- one character is a search, empty or whitespace is not; Hebrew counted by character, control characters refused",
    SEARCH_QUERY_MIN === 1 && SEARCH_QUERY_MAX === 50 &&
      parseSearchQuery("  ab ") === "ab" && parseSearchQuery("a") === "a" && parseSearchQuery(" ד ") === "ד" &&
      parseSearchQuery("") === null && parseSearchQuery("   ") === null && parseSearchQuery("\u00a0") === null && parseSearchQuery(long) === long &&
      parseSearchQuery(`${long}א`) === null && parseSearchQuery("מי") === "מי" && parseSearchQuery("a\nb") === null &&
      parseSearchQuery(42) === null && parseSearchQuery(undefined) === null,
  );
  add(
    "search: the purpose is invite or share, nothing else",
    parseSearchPurpose("invite") === "invite" && parseSearchPurpose("share") === "share" && parseSearchPurpose("Invite") === null && parseSearchPurpose(null) === null,
  );
  add("search: a prefix pattern -- LIKE wildcards in the text match only themselves, one % after it", prefixPattern("a%b_c[d") === "a[%]b[_]c[[]d%" && prefixPattern("לוי") === "לוי%" && prefixPattern("d") === "d%");

  // What the pattern matches, by SQL Server's LIKE rules in a case-insensitive
  // collation: `%` any run, `_` one character, `[x]` the character x.
  const like = (value: string | null, pattern: string): boolean => {
    if (value === null) return false;
    const source = pattern.replace(/\[(.)\]|%|_|[^[%_]+/gu, (token, bracketed: string | undefined) =>
      bracketed !== undefined ? bracketed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : token === "%" ? ".*" : token === "_" ? "." : token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
    return new RegExp(`^${source}$`, "isu").test(value);
  };
  /** The four predicates of the search statement, as SQL Server evaluates them. */
  const employeeMatches = (q: string, p: { first: string | null; last: string | null; userName: string }): boolean => {
    const pattern = prefixPattern(q);
    const ltrim = (v: string | null) => (v === null ? null : v.replace(/^ +/, ""));
    const full = p.first === null || p.last === null ? null : `${p.first.trim()} ${p.last.trim()}`;
    return like(ltrim(p.first), pattern) || like(ltrim(p.last), pattern) || like(full, pattern) || like(p.userName, pattern);
  };
  /** The fixture predicate: the name, or a word after a space in it. */
  const fixtureMatches = (q: string, name: string): boolean => like(name.replace(/^ +/, ""), prefixPattern(q)) || like(name, `% ${prefixPattern(q)}`);
  const DANIEL = { first: "Daniel", last: "Ross", userName: "dross" };
  add(
    "search: prefix, not substring -- 'dan', 'D', 'ross', 'dro' and 'daniel r' find Daniel Ross; 'niel', 'oss', 'el r' and 'ross d' do not",
    ["dan", "D", "ross", "dro", "daniel r", "DANIEL ROSS"].every((q) => employeeMatches(q, DANIEL)) &&
      ["niel", "oss", "el r", "ross d", "aniel"].every((q) => !employeeMatches(q, DANIEL)),
  );
  add(
    "search: padded People names still match -- leading and trailing spaces in first and last name, and in the full name",
    employeeMatches("dan", { first: "  Daniel ", last: " Ross  ", userName: "x" }) &&
      employeeMatches("daniel ro", { first: "  Daniel ", last: " Ross  ", userName: "x" }) &&
      employeeMatches("ross", { first: "  Daniel ", last: " Ross  ", userName: "x" }),
  );
  add(
    "search: Hebrew prefixes -- 'כ' and 'כהן' find כהן; 'הן' does not",
    employeeMatches("כ", { first: "דנה", last: "כהן", userName: "dk" }) && employeeMatches("כהן", { first: "דנה", last: "כהן", userName: "dk" }) &&
      employeeMatches("דנה כ", { first: "דנה", last: "כהן", userName: "dk" }) && !employeeMatches("הן", { first: "דנה", last: "כהן", userName: "dk" }),
  );
  add(
    "search: typed wildcards are literal -- '%', '_' and '[' match only names that begin with them",
    !employeeMatches("%", DANIEL) && !employeeMatches("_", DANIEL) && !employeeMatches("[", DANIEL) && !employeeMatches("d%s", DANIEL) &&
      employeeMatches("a_", { first: "a_b", last: "c", userName: "y" }) && employeeMatches("50%", { first: "50% off", last: "c", userName: "y" }),
  );
  add(
    "search: fixtures by the same rule -- the name or the last name begins with it, not the middle of a word",
    fixtureMatches("dan", "Daniel Ross") && fixtureMatches("ross", "Daniel Ross") && fixtureMatches("daniel r", "Daniel Ross") &&
      !fixtureMatches("niel", "Daniel Ross") && !fixtureMatches("oss", "Daniel Ross") && !fixtureMatches("%", "Daniel Ross"),
  );

  // The field in the dialogs asks by the same bounds, and never for nothing.
  const searchField = readFileSync(new URL("../components/events/PeopleSearch.tsx", import.meta.url), "utf8");
  add(
    "search field: from one character to fifty, empty or whitespace asks nothing; 250 ms pause, aborts the last request, uses an answer only for the text now",
    searchField.includes("const MIN = 1;") && searchField.includes("const MAX = 50;") && searchField.includes("const DEBOUNCE_MS = 250;") &&
      searchField.includes("const q = query.trim();") && searchField.includes("const ready = length >= MIN && length <= MAX;") &&
      searchField.includes("if (!ready) return;") && searchField.includes('if (!ready) return { status: "idle" };') &&
      searchField.includes("controller.abort();") && searchField.includes("if (answer?.key !== key)") && searchField.includes("maxLength={MAX}") &&
      !searchField.includes("keepTyping"),
  );
  add(
    "search field: loading feedback only after 400 ms, on its own clock -- the request still waits only the 250 ms pause; a new text, an emptied field or closing clears it",
    searchField.includes("const SLOW_MS = 400;") && searchField.includes("const timer = setTimeout(() => setSlowKey(key), SLOW_MS);") &&
      searchField.includes("return () => clearTimeout(timer);") && /\}, DEBOUNCE_MS\);/.test(searchField) && !/SLOW_MS\);\s*return \(\) => \{\s*clearTimeout\(timer\);\s*controller/.test(searchField) &&
      searchField.includes('status: "loading", previous: answer, slow: slowKey === key') && searchField.includes('data-stale={slow ? "" : undefined}') &&
      searchField.includes("const note = slow && people.length === 0 ? PEOPLE_SEARCH_LABELS.searching : view.note;") &&
      searchField.includes("if (!ready && answer !== null) setAnswer(null);"),
  );
  add(
    "search field: rows keyed by person, so whoever stays is not remounted; arrivals and notes fade in with the shared entrance",
    (searchField.match(/key=\{personKey\(person\)\}/g) ?? []).length === 2 && searchField.includes("className={styles.enter}") &&
      searchField.includes("<p key={note} className={cx(styles.note, styles.enter)}>"),
  );
  add(
    "search field: the ticked people slide (the shared hook, automatic), scroll inside themselves past about three rows, and the newest is brought into view",
    searchField.includes('useHeightTransition(selected.map(personKey).join("\\n"), { automatic: true })') &&
      searchField.includes("scroller.scrollTo({ top: scroller.scrollHeight") && searchField.includes('reduce ? "auto" : "smooth"'),
  );
  add(
    "search field: an employee's username goes in the body of the by-username request, never in its path",
    searchField.includes("path: `/api/events/${eventId}/${kind}/by-username`,") &&
      searchField.includes("body: JSON.stringify({ username: person.username ?? \"\" })") && !/by-username\/\$\{/.test(searchField) &&
      ["components/events/InvitationActions.tsx", "components/events/ShareEventActions.tsx"].every((path) => {
        const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
        return source.includes("personRequest(eventId,") && !source.includes("personActionPath");
      }),
  );
  add(
    "search field: a cut-off search says so before it could say nobody matches; already-ticked results say so",
    appearsBefore(searchField, "if (answer.result.incomplete) return { people, note: PEOPLE_SEARCH_LABELS.incomplete };", "if (answer.result.people.length === 0) return { people, note: PEOPLE_SEARCH_LABELS.noMatches };") &&
      searchField.includes("PEOPLE_SEARCH_LABELS.allSelected"),
  );
  const searchStyles = readFileSync(new URL("../components/events/PeopleSearch.module.css", import.meta.url), "utf8");
  add(
    "search field: the results area keeps the height of five rows, from tokens",
    /\.results \{[^}]*min-height: calc\(5 \* var\(--result-row\) \+ 5 \* var\(--space-1\)\);[^}]*padding-bottom: var\(--space-1\);/.test(searchStyles) &&
      searchStyles.includes("--result-row: calc(var(--avatar-size-xs) + 2 * var(--space-1));") && !/#[0-9a-f]{3,8}\b/i.test(searchStyles),
  );
  add(
    "search field: the ticked area slides and clips only while moving; it scrolls past about three rows; the entrance is 120 ms and nothing else animates",
    /\.selectedArea \{\s*transition: height var\(--transition-base\);\s*\}/.test(searchStyles) && /\.selectedArea\[data-resizing\] \{\s*overflow: hidden;/.test(searchStyles) &&
      /\.selectedScroller \{[^}]*max-height: calc\(3\.5 \* var\(--result-row\) \+ 4 \* var\(--space-1\)\);[^}]*overflow-y: auto;[^}]*padding-bottom: var\(--space-1\);/.test(searchStyles) &&
      /\.enter \{\s*animation: enter var\(--transition-fast\);\s*\}/.test(searchStyles) && (searchStyles.match(/animation:/g) ?? []).length === 1,
  );
  const sharedHook = readFileSync(new URL("../components/ui/useHeightTransition.ts", import.meta.url), "utf8");
  const form = readFileSync(new URL("../components/events/EventForm.tsx", import.meta.url), "utf8");
  add(
    "height hook: shared, the form's two uses unchanged (measured, not automatic), the slide itself as it was",
    !form.includes("function useHeightTransition") && form.includes("useHeightTransition(locationKind);") && form.includes("useHeightTransition(unlimited);") &&
      sharedHook.includes("const start = from.current ?? (automatic ? drawn.current : null);") && sharedHook.includes("{ automatic = false }") &&
      sharedHook.includes('element.dataset.resizing = "";') && sharedHook.includes("void element.offsetHeight;"),
  );

  // The statement.
  const statement = directorySearchStatement("[dbo].[People]");
  add(
    "search sql: one SELECT, People only, TOP (501), active rows with a username, a prefix of the trimmed first, last, full name and username, deterministic order",
    SEARCH_CANDIDATE_CAP === 500 && /^\s*SELECT TOP \(501\)/.test(statement) &&
      /WHERE\s+p\.IsActive = 1\s+AND\s+p\.UserName IS NOT NULL/.test(statement) &&
      (statement.match(/LIKE @pattern/g) ?? []).length === 4 && statement.includes("(LTRIM(RTRIM(p.FirstName)) + N' ' + LTRIM(RTRIM(p.LastName))) LIKE @pattern") &&
      statement.includes("LTRIM(p.FirstName) LIKE @pattern") && statement.includes("LTRIM(p.LastName) LIKE @pattern") && statement.includes("p.UserName LIKE @pattern") &&
      !/N?'%'\s*\+\s*@pattern/.test(statement) &&
      /ORDER\s+BY p\.FirstName ASC, p\.LastName ASC, p\.PersonID ASC;/.test(statement) &&
      !/\b(INSERT|UPDATE|DELETE|MERGE|EXEC|DROP|ALTER|CREATE|STRING_SPLIT|OPENJSON|IIF|TRY_CONVERT|OFFSET|FETCH|CONCAT|JOIN)\b/i.test(statement) &&
      !/Events_/.test(statement),
    statement,
  );
  const searchCss = readFileSync(new URL("../components/events/PeopleSearch.module.css", import.meta.url), "utf8");
  const staleRule = /\.resultsContent\[data-stale\]\s*\{([^}]*)\}/.exec(searchCss)?.[1] ?? "";
  const contentRule = /\.resultsContent\s*\{([^}]*)\}/.exec(searchCss)?.[1] ?? "";
  add(
    "search css: stale results turn the muted text colour, never fade (opacity fell below AA contrast)",
    /color:\s*var\(--color-text-muted\)/.test(staleRule) && !/opacity/.test(staleRule) &&
      /transition:\s*color var\(--transition-fast\)/.test(contentRule),
    JSON.stringify({ staleRule, contentRule }),
  );
  const peopleSource = readFileSync(new URL("../lib/data/people.ts", import.meta.url), "utf8");
  const builder = peopleSource.slice(peopleSource.indexOf("export function directorySearchStatement"), peopleSource.indexOf("type DirectoryCandidateRow"));
  add(
    "search sql: the only interpolations are the validated People name and the cap; the text is a parameter",
    (builder.match(/\$\{[^}]*\}/g) ?? []).sort().join() === "${SEARCH_CANDIDATE_CAP + 1},${people},${people}" &&
      peopleSource.includes('.input("pattern", sql.NVarChar(160), prefixPattern(q))') && !peopleSource.includes("containsPattern"),
  );

  // The search, against fakes.
  type Fakes = { rows: Row[]; fixtures?: Person[]; env?: Record<string, string> };
  const asked = { local: 0, directory: 0 };
  const run = (fakes: Fakes, ev: Event, purpose: "invite" | "share") =>
    createPeopleSearch({
      searchDirectory: async () => ((asked.directory += 1), fakes.rows),
      searchLocalUsers: async () => ((asked.local += 1), fakes.fixtures ?? []),
      env: fakes.env ?? { NODE_ENV: "production" },
    })(ev, { q: "em", purpose });
  const ids = (result: { people: { username?: string; userId?: string }[] }) => result.people.map((person) => person.username ?? person.userId).join();

  const invitedIds = Array.from({ length: 30 }, (_, index) => sid(1000 + index));
  const beyond = await run(
    { rows: [...invitedIds.map((id, index) => searchRow(index, { mapping: id })), searchRow(30)] },
    event({ invitedUserIds: invitedIds }),
    "invite",
  );
  add(
    "search: an eligible person behind 30 ineligible matches (past the old 25-row window) is found; not incomplete",
    ids(beyond) === "Emp.0030" && beyond.incomplete === false,
    JSON.stringify(beyond),
  );

  const none500 = await run({ rows: invitedIds.slice(0, 1).flatMap(() => Array.from({ length: 500 }, (_, index) => searchRow(index, { PeopleMatches: 2 }))) }, event(), "invite");
  add("search: exactly 500 matches, none eligible -> nobody, and a definite answer (not incomplete)", none500.people.length === 0 && none500.incomplete === false);
  const cut = await run({ rows: [...Array.from({ length: 500 }, (_, index) => searchRow(index, { PeopleMatches: 2 })), searchRow(500)] }, event(), "invite");
  add(
    "search: 501 matches -> the 501st is never read, and the answer says incomplete rather than nobody",
    cut.people.length === 0 && cut.incomplete === true,
    JSON.stringify(cut),
  );
  const partial = await run(
    { rows: [searchRow(1), ...Array.from({ length: 498 }, (_, index) => searchRow(index + 2, { PeopleMatches: 2 })), searchRow(600), searchRow(601)] },
    event(),
    "invite",
  );
  add(
    "search: a cut-off window keeps what it found -- two people and incomplete",
    ids(partial) === "Emp.0001,Emp.0600" && partial.incomplete === true,
    JSON.stringify(partial),
  );
  const full = await run({ rows: [...Array.from({ length: 501 }, (_, index) => searchRow(index))] }, event(), "invite");
  add(
    "search: five people found is complete even when the window was cut off; at most five, in the statement's order",
    SEARCH_RESULT_LIMIT === 5 && ids(full) === "Emp.0000,Emp.0001,Emp.0002,Emp.0003,Emp.0004" && full.incomplete === false,
  );
  add(
    "search: pickResults is pure -- a window that was not cut off is never incomplete",
    pickResults([], false, () => true).incomplete === false && pickResults([], true, () => true).incomplete === true,
  );

  const ADMIN_ROW = searchRow(7, { DirectoryRole: "admin" });
  const MAPPED_INVITED = searchRow(8, { mapping: sid(808) });
  const HASH = searchRow(9, { UserName: "Emp#0009" });
  const DUP = searchRow(10, { PeopleMatches: 2 });
  const SELF = searchRow(11, { mapping: HOST_ID });
  const NOMAIL = searchRow(12, { PeopleEmail: null });
  const PLAIN = searchRow(13);
  const mixed = [ADMIN_ROW, MAPPED_INVITED, HASH, DUP, SELF, NOMAIL, PLAIN];
  const inviteRun = await run({ rows: mixed }, event({ invitedUserIds: [sid(808)] }), "invite");
  add(
    "search, invite: leaves out an employee admin (role row, no user row yet), the already invited, a username sign-in refuses, a duplicated username, the host; keeps an unmapped employee with or without an address",
    ids(inviteRun) === "Emp.0012,Emp.0013",
    ids(inviteRun),
  );
  // A blank People name decides nothing (Copilot review of PR #57, finding 3).
  const blankRow = searchRow(40, { FirstName: " ", LastName: "" });
  const blankInvite = await run({ rows: [blankRow] }, event(), "invite");
  const blankShare = await run({ rows: [blankRow] }, event({ access: "open" }), "share");
  add(
    "search: an active employee with a blank People name is offered for both purposes, shown as the username",
    ids(blankInvite) === "Emp.0040" && blankInvite.people[0]?.name === "Emp.0040" && ids(blankShare) === "Emp.0040",
    JSON.stringify({ invite: blankInvite.people, share: blankShare.people }),
  );
  const nullRow = searchRow(41, { FirstName: null, LastName: null });
  const halfNullRow = searchRow(42, { FirstName: null, LastName: "Number42" });
  const nullInvite = await run({ rows: [nullRow, halfNullRow] }, event(), "invite");
  const nullShare = await run({ rows: [nullRow, halfNullRow] }, event({ access: "open" }), "share");
  add(
    "search: active employees with NULL People names are offered for both purposes -- the username, or the remaining name",
    ids(nullInvite) === "Emp.0041,Emp.0042" && nullInvite.people.map((person) => person.name).join() === "Emp.0041,Number42" &&
      ids(nullShare) === "Emp.0041,Emp.0042",
    JSON.stringify({ invite: nullInvite.people, share: nullShare.people }),
  );
  const shareInvite = await run({ rows: mixed }, event({ invitedUserIds: [sid(808)] }), "share");
  add(
    "search, share on an invite-only event (M16 S2): who can see it -- the invited, an admin and the host themselves -- not someone uninvited, with or without an address",
    ids(shareInvite) === "Emp.0007,Emp.0008,Emp.0011",
    ids(shareInvite),
  );
  const shareOpen = await run({ rows: mixed }, event({ access: "open" }), "share");
  add(
    "search, share on an open event (M16 S2): everyone addressable -- the host, an admin, the already invited and someone with no address included",
    ids(shareOpen) === "Emp.0007,Emp.0008,Emp.0011,Emp.0012,Emp.0013",
    ids(shareOpen),
  );
  // M16 S2 (D15, D16): a recipient's role, relation to the event or address never hides them from a share search.
  const CO_HOST_ID = sid(950);
  const ORGANIZER_ROW = searchRow(20, { mapping: HOST_ID, DirectoryRole: "organizer" });
  const CO_HOST_ROW = searchRow(21, { mapping: CO_HOST_ID });
  const INVITED_NOMAIL = searchRow(22, { mapping: sid(922), PeopleEmail: null });
  const INVITED_BADMAIL = searchRow(23, { mapping: sid(923), PeopleEmail: "not-an-address" });
  const INVITED_INACTIVE = searchRow(24, { mapping: sid(924), IsActive: false });
  const UNINVITED_ADMIN = searchRow(25, { DirectoryRole: "admin" });
  const UNINVITED_MEMBER = searchRow(26);
  const managed = event({ coHostIds: [CO_HOST_ID], invitedUserIds: [sid(922), sid(923), sid(924)] });
  const managers = await run(
    { rows: [ORGANIZER_ROW, CO_HOST_ROW, INVITED_NOMAIL, INVITED_BADMAIL, INVITED_INACTIVE, UNINVITED_ADMIN, UNINVITED_MEMBER] },
    managed,
    "share",
  );
  add(
    "search, share (M16 S2): the organizer, a co-host and an admin are offered on an invite-only event without being invited; invited people with a missing or malformed address are offered; an inactive invitee and an uninvited member are not",
    ids(managers) === "Emp.0020,Emp.0021,Emp.0022,Emp.0023,Emp.0025",
    ids(managers),
  );
  const managersInvite = await run({ rows: [ORGANIZER_ROW, CO_HOST_ROW, UNINVITED_ADMIN, UNINVITED_MEMBER] }, managed, "invite");
  add(
    "search, invite (unchanged by M16 S2): whoever manages the event is still never offered an invitation -- only the uninvited member",
    ids(managersInvite) === "Emp.0026",
    ids(managersInvite),
  );
  add(
    "search: a result carries a name, initials, an accent and its identifier -- never an address, title, role or standing",
    [...inviteRun.people, ...shareOpen.people].every((person) => Object.keys(person).sort().join() === "accent,initials,name,username") &&
      !JSON.stringify(shareOpen).includes("@example.invalid"),
    JSON.stringify(shareOpen.people[0]),
  );

  const fixture = { ...resolve(readRow({ Id: sid(77), Name: "Fixture Person", Email: "f@example.invalid", Title: "T", Role: "member" })) };
  asked.local = 0;
  const prodFixtures = await run({ rows: [PLAIN], fixtures: [fixture] }, event({ access: "open" }), "invite");
  const devFixtures = await run({ rows: [PLAIN], fixtures: [fixture], env: { NODE_ENV: "development", EVENTS_AUTH_MODE: "personas" } }, event({ access: "invite" }), "invite");
  add(
    "search (D2): fixtures are read and offered only on a development server -- first, by user id",
    asked.local === 1 && !JSON.stringify(prodFixtures).includes(sid(77)) && devFixtures.people[0]?.userId === sid(77) &&
      Object.keys(devFixtures.people[0]).sort().join() === "accent,initials,name,userId",
    JSON.stringify(devFixtures),
  );

  // Avatar colour (D3): the same for an employee before and after their user row exists, and in their own rail.
  const before = (await run({ rows: [PLAIN] }, event(), "invite")).people[0];
  const after = resolve(searchRow(13, { mapping: sid(1313) }));
  const listed = resolve(employeeRow(sid(1313), { UserName: "Emp.0013", FirstName: "Emp", LastName: "Number13" }));
  const rail = await signSession({ kind: "organizational", uid: sid(1313), username: "emp.0013", name: "Emp Number13", role: "member" }, SECRET, NOW);
  const railUser = await attempt({ env: { ...PROD_ENV }, cookie: rail, authorization: `Bearer ${DOMAIN}\\emp.0013` });
  add(
    "colour (D3): an employee's accent is the same in search before their user row, after it, in every list and in their own rail",
    before?.accent === accentFor("emp.0013") && after.user.accent === before?.accent && listed.user.accent === before?.accent &&
      railUser.user?.accent === before?.accent && fixture.user.accent === accentFor(sid(77)),
    JSON.stringify({ before: before?.accent, after: after.user.accent, rail: railUser.user?.accent ?? outcome(railUser) }),
  );

  // Acting by username: sign-in's eligibility.
  const entry = (fields: Partial<Entry> = {}): Entry => ({
    userName: "New.Person", firstName: "New", lastName: "Person", email: "new.person@example.invalid", isActive: true, role: null, mappingId: null, ...fields,
  });
  add(
    "by username: exactly one active People row with an acceptable username that is the one asked for",
    resolveEmployee([entry()], "new.person")?.person.standing === "active" && resolveEmployee([], "new.person") === null &&
      resolveEmployee([entry(), entry()], "new.person") === null && resolveEmployee([entry({ isActive: false })], "new.person") === null &&
      resolveEmployee([entry({ userName: "New#Person" })], "new#person") === null && resolveEmployee([entry()], "other.person") === null,
  );
  const blankTarget = resolveEmployee([entry({ firstName: " ", lastName: "" })], "new.person");
  add(
    "by username: a blank People name does not decide eligibility -- the employee is resolved, shown as the username",
    blankTarget?.person.standing === "active" && blankTarget.person.user.name === "New.Person" && blankTarget.userName === "New.Person",
    JSON.stringify(blankTarget),
  );
  const nullTargets = [entry({ firstName: null, lastName: null }), entry({ firstName: null, lastName: "Person" }), entry({ firstName: "New", lastName: null })]
    .map((one) => resolveEmployee([one], "new.person"));
  add(
    "by username: NULL People names do not decide eligibility -- the username, or the remaining name",
    nullTargets.every((target) => target?.person.standing === "active") &&
      nullTargets.map((target) => target?.person.user.name).join() === "New.Person,Person,New" &&
      resolveEmployee([entry({ firstName: null, lastName: null }), entry({ firstName: null, lastName: null })], "new.person") === null &&
      resolveEmployee([entry({ firstName: null, lastName: null, isActive: false })], "new.person") === null,
  );
  const blankInactiveTarget = resolveEmployee([entry({ firstName: " ", lastName: "", isActive: false })], "new.person");
  add("by username: a blank-named inactive employee is still refused", blankInactiveTarget === null);
  const known = resolveEmployee([entry({ mappingId: sid(55), role: "organizer" })], "NEW.PERSON");
  add(
    "by username: the target keeps the People spelling, the user row, the role row's role and -- server-side only -- the address",
    known?.userName === "New.Person" && known.mappingId === sid(55) && known.person.user.id === sid(55) &&
      known.person.user.role === "organizer" && known.person.user.email === "new.person@example.invalid" && known.person.user.title === "",
  );

  // Inviting by username, against fakes that record every step.
  type Log = string[];
  const inviteWith = (log: Log, entries: Entry[], options: { write?: Write; mappings?: Map<string, string> } = {}) => {
    const mappings = options.mappings ?? new Map<string, string>();
    let next = 0;
    return createEmployeeInvitation({
      findPeople: async (userName) => (log.push(`find:${userName}`), entries),
      ensureMapping: async (userName) => {
        // The filtered unique index on Events_Users.UserName, as ensureMapping meets it: one row, whoever asks first.
        await Promise.resolve();
        const key = userName.toLowerCase();
        if (!mappings.has(key)) mappings.set(key, sid(7000 + next++));
        log.push(`ensure:${userName}`);
        return mappings.get(key)!;
      },
      invite: async (eventId, invitee) => (log.push(`invite:${eventId}:${invitee.id}:${invitee.role}`), options.write ?? { outcome: "invited" }),
    });
  };
  {
    const log: Log = [];
    const mappings = new Map<string, string>();
    const result = await inviteWith(log, [entry()], { mappings })(event(), "new.person");
    add(
      "invite by username, never opened the board: People read, rules first, then exactly one user row, then the locked write with that id -- no role, member",
      result.outcome === "written" && result.write.outcome === "invited" && result.invitee.id === sid(7000) && result.invitee.role === "member" &&
        log.join(" ") === `find:new.person ensure:New.Person invite:${sid(901)}:${sid(7000)}:member` && mappings.size === 1,
      log.join(" "),
    );
  }
  {
    const log: Log = [];
    const result = await inviteWith(log, [entry({ mappingId: sid(55) })])(event(), "new.person");
    add(
      "invite by username, already has a user row: it is reused, nothing is created",
      result.outcome === "written" && result.invitee.id === sid(55) && log.join(" ") === `find:new.person invite:${sid(901)}:${sid(55)}:member`,
      log.join(" "),
    );
  }
  for (const [label, ev, entries] of [
    ["already invited", event({ invitedUserIds: [sid(55)] }), [entry({ mappingId: sid(55) })]],
    ["an admin by the role row, with no user row yet", event(), [entry({ role: "admin" })]],
    ["the list closed (not invite-only)", event({ access: "open" }), [entry()]],
    ["the list closed (cancelled)", event({ status: "cancelled" }), [entry()]],
  ] as const) {
    const log: Log = [];
    const result = await inviteWith(log, [...entries])(ev, "new.person");
    add(
      `invite by username, refused (${label}): closed before anything is written -- no user row, no invitation; the existing user row, if any, for the audit`,
      result.outcome === "closed" && log.join(" ") === "find:new.person" &&
        result.userId === (entries[0]?.mappingId ?? null),
      log.join(" "),
    );
  }
  for (const [label, username, entries, reads] of [
    ["a username sign-in refuses", "new#person", [entry()], ""],
    ["unknown to People", "new.person", [], "find:new.person"],
    ["two People rows", "new.person", [entry(), entry()], "find:new.person"],
    ["inactive", "new.person", [entry({ isActive: false })], "find:new.person"],
  ] as const) {
    const log: Log = [];
    const result = await inviteWith(log, [...entries])(event(), username);
    add(`invite by username, unavailable (${label}): the 404, nothing written`, result.outcome === "unavailable" && log.join(" ") === reads, log.join(" "));
  }
  {
    const log: Log = [];
    const mappings = new Map<string, string>();
    const invite = inviteWith(log, [entry()], { mappings });
    const [a, b] = await Promise.all([invite(event(), "new.person"), invite(event(), "NEW.PERSON")]);
    add(
      "invite by username, two at once: both reach the write with the same id and one user row exists (the unique index's guarantee, as faked)",
      a.outcome === "written" && b.outcome === "written" && a.invitee.id === b.invitee.id && mappings.size === 1,
      log.join(" "),
    );
  }
  {
    const log: Log = [];
    const mappings = new Map<string, string>();
    const result = await inviteWith(log, [entry()], { mappings, write: { outcome: "refused", availability: { state: "closed", reason: "already_invited" } } })(event(), "new.person");
    add(
      "invite by username, refused under the lock after the row was made: the refusal stands; the user row stays (permanent by design, M13-D1)",
      result.outcome === "written" && result.write.outcome === "refused" && mappings.size === 1,
    );
  }

  // The routes, as written.
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const code = (path: string) => read(path).replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  const searchRoute = code("app/api/events/[id]/people/route.ts");
  add(
    "search route (D1, C5): POST only, wrapped, no audit; 404 and 403 before the body is read; the 400 is a fixed message",
    /export const POST = withErrorHandling\(/.test(searchRoute) && !/export const (GET|PATCH|PUT|DELETE)/.test(searchRoute) && !/audit:/.test(searchRoute) &&
      appearsBefore(searchRoute, "ApiError.notFound()", "await readJson") && appearsBefore(searchRoute, "ApiError.forbidden(", "await readJson") &&
      searchRoute.includes('typeof body === "object" && body !== null') &&
      searchRoute.includes('ApiError.badRequest(PEOPLE_SEARCH_LABELS.invalidSearch, undefined, "invalid_search")') && !/log\.|console\./.test(searchRoute),
  );
  const byUsernameInvite = code("app/api/events/[id]/invitations/by-username/route.ts");
  const byUsernameShare = code("app/api/events/[id]/share-emails/by-username/route.ts");
  add(
    "invite route (username in the body): 404, 403, then the body (400), then the factory; the audit subject is the invitee's user id; audited as invitation.add",
    appearsBefore(byUsernameInvite, "ApiError.notFound()", "ApiError.forbidden(") &&
      appearsBefore(byUsernameInvite, "ApiError.forbidden(", "await readUsernameBody(request)") &&
      byUsernameInvite.indexOf("readUsernameBody(") > byUsernameInvite.indexOf("ApiError.forbidden(") && !/readJson|request\.(json|text|clone)\(/.test(byUsernameInvite) &&
      appearsBefore(byUsernameInvite, "await readUsernameBody(request)", "inviteEmployee(event, username)") &&
      !byUsernameInvite.includes("[username]") && !/\{ id, username \}/.test(byUsernameInvite) &&
      byUsernameInvite.includes("noteAuditSubjectUser(invitee.id)") && byUsernameInvite.includes("if (result.userId !== null) noteAuditSubjectUser(result.userId);") &&
      byUsernameInvite.includes('{ audit: "invitation.add" }'),
  );
  add(
    "share route (username in the body): read through shareEvent after 404 and 403, resolved with sign-in's rules, audited as share.email",
    byUsernameShare.includes("read: () => readUsernameBody(request),") && byUsernameShare.includes("if (!isUsername(username)) return null;") &&
      byUsernameShare.includes("resolveEmployee(await db.directory.find(username), username)?.person ?? null") &&
      byUsernameShare.includes('{ audit: "share.email" }') && !byUsernameShare.includes("[username]"),
  );
  add(
    "the username-in-path routes are gone; only the body routes and the id routes remain",
    !existsSync(new URL("../app/api/events/[id]/invitations/by-username/[username]", import.meta.url)) &&
      !existsSync(new URL("../app/api/events/[id]/share-emails/by-username/[username]", import.meta.url)),
  );
  {
    const { parseUsernameField, readUsernameBody, USERNAME_FIELD_MAX } = await import("../lib/people.ts");
    add(
      "username body: a string that is not empty or whitespace is taken as sent; anything else is no username",
      parseUsernameField({ username: "Some.Person" }) === "Some.Person" && parseUsernameField({ username: "not a username!" }) === "not a username!" &&
        [null, undefined, "Some.Person", 42, [], {}, { username: null }, { username: 7 }, { username: "" }, { username: "   " }, { username: ["a"] },
          { username: "a".repeat(USERNAME_FIELD_MAX + 1) }, { user: "Some.Person" }].every((body) => parseUsernameField(body) === null),
    );
    const refusal = async (body: string) => {
      try {
        await readUsernameBody(new Request("http://localhost/x", { method: "POST", body, headers: { "content-type": "application/json" } }));
        return null;
      } catch (error) {
        return error as { status?: number; message?: string; reason?: string };
      }
    };
    const malformed = await refusal("{not json");
    const nothing = await refusal("null");
    // Each refused body carries a marker elsewhere in it, so an echo of the body would show.
    const wrong = await refusal(JSON.stringify({ username: 12, note: "Leaky.Name" }));
    const blank = await refusal(JSON.stringify({ username: "   ", note: "Leaky.Name" }));
    add(
      "username body: malformed JSON, null, a wrong type and a blank value are 400s with fixed words that echo nothing",
      malformed?.status === 400 && nothing?.status === 400 && wrong?.status === 400 && blank?.status === 400 &&
        nothing?.reason === "invalid_username" && wrong?.reason === "invalid_username" &&
        [malformed, nothing, wrong, blank].every((error) => !JSON.stringify({ message: error?.message, details: (error as { details?: unknown } | null)?.details }).includes("Leaky")),
    );
    const accepted = await refusal(JSON.stringify({ username: "Some.Person" }));
    add("username body: a username string is accepted", accepted === null);
  }
  const noRowWriters = ["lib/shareEmail.ts", "app/api/events/[id]/share-emails/by-username/route.ts", "app/api/events/[id]/people/route.ts"];
  const peopleModule = code("lib/people.ts");
  const searchPart = peopleModule.slice(peopleModule.indexOf("export function createPeopleSearch"), peopleModule.indexOf("export type EmployeeTarget"));
  add(
    "no user row from a search or a share: neither the search nor either share path can reach ensureMapping or the insert",
    noRowWriters.every((path) => !/ensureMapping|insertUserMapping|INSERT/.test(code(path))) && !/ensureMapping|insertUserMapping/.test(searchPart),
  );
  add(
    "no role is ever written: nothing in the application writes Events_UserRoles",
    !/INSERT INTO dbo\.Events_UserRoles|UPDATE dbo\.Events_UserRoles|DELETE FROM dbo\.Events_UserRoles/.test(
      ["lib/people.ts", "lib/data/people.ts", "lib/data/users.ts", "lib/db.ts", "lib/shareEmail.ts"].map(code).join("\n"),
    ),
  );
  add(
    "logs and audit name the new routes by pattern -- the by-username routes are static, not mistaken for an id; an old username path is unmatched",
    ["/api/events/[id]/people", "/api/events/[id]/invitations/by-username", "/api/events/[id]/share-emails/by-username"].every((pattern) =>
      (API_ROUTE_PATTERNS as readonly string[]).includes(pattern),
    ) && !(API_ROUTE_PATTERNS as readonly string[]).some((pattern) => pattern.includes("[username]")) &&
      apiRouteLabel(`/api/events/${sid(1)}/invitations/by-username`) === "/api/events/:id/invitations/by-username" &&
      apiRouteLabel(`/api/events/${sid(1)}/share-emails/by-username`) === "/api/events/:id/share-emails/by-username" &&
      apiRouteLabel(`/api/events/${sid(1)}/invitations/by-username/Some.Person`) === "unmatched" &&
      apiRouteLabel(`/api/events/${sid(1)}/invitations/${sid(2)}`) === "/api/events/:id/invitations/:userId" &&
      apiRouteLabel(`/api/events/${sid(1)}/people`) === "/api/events/:id/people",
  );

  // The audit row of a by-username action: the user id as subject, never the username.
  {
    const rows: AuditInput[] = [];
    const withHandling = createErrorHandling(async (input) => {
      rows.push(input);
    });
    const { noteAuditSubjectUser } = await import("../lib/requestContext.ts");
    const handler = withHandling(
      async (request: Request, context: { params: Promise<{ id: string }> }) => {
        void context;
        const { readUsernameBody } = await import("../lib/people.ts");
        await readUsernameBody(request);
        noteAuditSubjectUser(sid(4242));
        return Response.json({ ok: true }, { status: 201 });
      },
      { audit: "invitation.add" },
    );
    const request = new Request(`http://localhost/api/events/${sid(1)}/invitations/by-username`, {
      method: "POST",
      headers: { "x-request-id": "5e6f7a8b-1111-4222-8333-444455557777", "content-type": "application/json" },
      body: JSON.stringify({ username: "Some.Person" }),
    });
    const logged = await captureLog(() => handler(request, { params: Promise.resolve({ id: sid(1) }) }));
    const row = rows[0];
    add(
      "audit (by username in the body): the subject is the user id the route noted; the route is the pattern; the username is in neither the row nor the log",
      row?.subject?.type === "user" && row.subject.id === sid(4242) && row.route === "/api/events/:id/invitations/by-username" &&
        !JSON.stringify(row).toLowerCase().includes("some.person") && !JSON.stringify(logged).toLowerCase().includes("some.person"),
      JSON.stringify(row),
    );
  }
}

/* ----------------------------------------------------- 16. the base path (S6) */

const {
  BasePathError,
  basePathAtStart,
  builtBasePath,
  cookiePath,
  hasBasePath,
  parseBasePath,
  stripBasePath,
  withBasePath,
} = await import("../lib/basePath.ts");

const BP = "/MFT_EventsBoard";
const BASE_PATH_VARIABLE = "NEXT_PUBLIC_EVENTS_BASE_PATH";

/** Runs `work` with the build's base path set as bare Node sees it, then restores it. */
async function underBasePath<T>(value: string | undefined, work: () => T | Promise<T>): Promise<T> {
  const previous = process.env[BASE_PATH_VARIABLE];
  if (value === undefined) delete process.env[BASE_PATH_VARIABLE];
  else process.env[BASE_PATH_VARIABLE] = value;
  try {
    return await work();
  } finally {
    if (previous === undefined) delete process.env[BASE_PATH_VARIABLE];
    else process.env[BASE_PATH_VARIABLE] = previous;
  }
}

const throwsBasePathError = (work: () => unknown) => {
  try {
    work();
    return false;
  } catch (error) {
    return error instanceof BasePathError;
  }
};

// The setting.
{
  add(
    "base path: unset or empty is no prefix; /MFT_EventsBoard and nested segments are accepted as written",
    parseBasePath(undefined) === "" && parseBasePath("") === "" && parseBasePath(BP) === BP && parseBasePath("/a/b-c_1") === "/a/b-c_1",
  );
  const invalid = ["MFT_EventsBoard", "/MFT_EventsBoard/", "/", "//MFT_EventsBoard", "/MFT EventsBoard", "/MFT_EventsBoard?x=1", "/MFT_EventsBoard#x", "/./x", "/../x", "/a//b", "/MFT%5FEventsBoard", "http://company/MFT_EventsBoard", "/MFT_ÉventsBoard", " /MFT_EventsBoard", `/${"a".repeat(120)}`];
  const accepted = invalid.filter((value) => !throwsBasePathError(() => parseBasePath(value)));
  add("base path: every malformed setting throws, never guessed at", accepted.length === 0, accepted.join(" | "));
  add(
    "base path: the build's value is read from the setting (bare Node reads the environment)",
    (await underBasePath(BP, () => builtBasePath())) === BP && (await underBasePath(undefined, () => builtBasePath())) === "",
  );
  add("base path: a malformed build value throws where it is used", await underBasePath("MFT_EventsBoard", () => throwsBasePathError(() => builtBasePath())));
  const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  add(
    "base path: next.config.ts gives Next the validated setting as assetPrefix, and no basePath -- the server receives paths without the prefix",
    /const basePath = parseBasePath\(process\.env\.NEXT_PUBLIC_EVENTS_BASE_PATH\)/.test(config) &&
      /^ {2}assetPrefix: basePath \|\| undefined,$/m.test(config) &&
      !/^\s*basePath\s*[,:]/m.test(config),
  );
  add(
    "base path: Next's own trailing-slash redirect is off (it knows no prefix), and its RSC header validation is left on",
    /^ {2}skipTrailingSlashRedirect: true,$/m.test(config) && !/validateRSCRequestHeaders/.test(config),
  );
}

// The one helper.
{
  add(
    "withBasePath: no prefix leaves an app path exactly as it was, query and fragment included",
    withBasePath("/events", "") === "/events" && withBasePath("/events/a?x=1&y=%2F#top", "") === "/events/a?x=1&y=%2F#top",
  );
  add(
    "withBasePath: the prefix is added once, query and fragment kept",
    withBasePath("/events", BP) === "/MFT_EventsBoard/events" &&
      withBasePath("/api/events/a/people", BP) === "/MFT_EventsBoard/api/events/a/people" &&
      withBasePath("/events/a?x=1#top", BP) === "/MFT_EventsBoard/events/a?x=1#top" &&
      withBasePath("/", BP) === "/MFT_EventsBoard/",
  );
  const refused = ["", "events", "//evil.example", "/\\evil.example", "http://company/events", "?x=1", "#x"].flatMap((path) => [
    [path, ""],
    [path, BP],
  ]);
  const notRefused = refused.filter(([path, base]) => !throwsBasePathError(() => withBasePath(path, base)));
  add("withBasePath: anything but an app path throws, with or without a prefix -- it never normalizes", notRefused.length === 0, JSON.stringify(notRefused));
  const doubled = ["/MFT_EventsBoard", "/MFT_EventsBoard/", "/MFT_EventsBoard/events", "/MFT_EventsBoard?x=1", "/MFT_EventsBoard#x"].filter(
    (path) => !throwsBasePathError(() => withBasePath(path, BP)),
  );
  add("withBasePath: a path that already carries the prefix throws instead of doubling it", doubled.length === 0, doubled.join(" | "));
  add(
    "withBasePath: only the whole segment counts as the prefix (/MFT_EventsBoardX, /mft_eventsboard are app paths)",
    withBasePath("/MFT_EventsBoardX", BP) === "/MFT_EventsBoard/MFT_EventsBoardX" && withBasePath("/mft_eventsboard/x", BP) === "/MFT_EventsBoard/mft_eventsboard/x",
  );
  add(
    "withBasePath: the build's prefix is the default",
    (await underBasePath(BP, () => withBasePath("/events"))) === "/MFT_EventsBoard/events" && (await underBasePath(undefined, () => withBasePath("/events"))) === "/events",
  );
  const samples = ["/", "/events", "/events/x?y=1", "/api/user?returnTo=%2Fevents"];
  add(
    "withBasePath: no result ever starts with // (another host to a browser)",
    samples.every((path) => !withBasePath(path, "").startsWith("//") && !withBasePath(path, BP).startsWith("//")),
  );
  add(
    "hasBasePath: true only for the prefix itself or what is under it, never without a prefix",
    hasBasePath(BP, BP) && hasBasePath("/MFT_EventsBoard/events", BP) && !hasBasePath("/MFT_EventsBoardX", BP) && !hasBasePath("/events", BP) && !hasBasePath(BP, ""),
  );
}

// The way back: a path the browser shows, as an app path.
{
  add(
    "stripBasePath: takes the prefix off once, keeping query and fragment; the prefix alone is /",
    stripBasePath("/MFT_EventsBoard/events", BP) === "/events" &&
      stripBasePath("/MFT_EventsBoard/events/a?x=1#top", BP) === "/events/a?x=1#top" &&
      stripBasePath(BP, BP) === "/" && stripBasePath("/MFT_EventsBoard/", BP) === "/" &&
      stripBasePath("/MFT_EventsBoard?x=1", BP) === "/?x=1" && stripBasePath("/MFT_EventsBoard#top", BP) === "/#top",
  );
  add(
    "stripBasePath: a path without the prefix is unchanged (what the server sees), and so is every path when there is none",
    stripBasePath("/events?x=1", BP) === "/events?x=1" && stripBasePath("/MFT_EventsBoardX/events", BP) === "/MFT_EventsBoardX/events" &&
      stripBasePath("/MFT_EventsBoard/events", "") === "/MFT_EventsBoard/events",
  );
  const paths = ["/", "/events", "/events/new", "/events?section=past&category=social#list"];
  add(
    "stripBasePath: undoes withBasePath, with a prefix and without",
    paths.every((path) => stripBasePath(withBasePath(path, BP), BP) === path && stripBasePath(withBasePath(path, ""), "") === path),
  );
}

// Both cookies: same attributes as before, path from the base path.
{
  add("cookie path: / without a prefix, the prefix itself with one", cookiePath("") === "/" && cookiePath(BP) === BP);
  const plain = sessionCookieOptions({}, "");
  const prefixed = sessionCookieOptions({}, BP);
  const sameOtherwise = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    JSON.stringify({ ...a, path: null }) === JSON.stringify({ ...b, path: null });
  add(
    "cookie: eb_session's path is the base path; HttpOnly, SameSite=Lax, Max-Age and Secure unchanged",
    plain.path === "/" && prefixed.path === BP && sameOtherwise(plain, prefixed) && prefixed.httpOnly && prefixed.sameSite === "lax" && prefixed.maxAge === 3600 && prefixed.secure === false,
  );
  add(
    "cookie: Secure still follows the configured address under a prefix",
    sessionCookieOptions({ EVENTS_APP_BASE_URL: "https://events.example.invalid" }, BP).secure === true &&
      sessionCookieOptions({ EVENTS_APP_BASE_URL: "http://events.example.invalid" }, BP).secure === false,
  );
  const guardPlain = signInAttemptsCookieOptions("");
  const guardPrefixed = signInAttemptsCookieOptions(BP);
  add(
    "cookie: eb_signin has the session cookie's path (decision S6-D2), and is still HttpOnly, Lax, a minute long and never Secure",
    guardPlain.path === "/" && guardPrefixed.path === BP && sameOtherwise(guardPlain, guardPrefixed) &&
      guardPrefixed.httpOnly && guardPrefixed.sameSite === "lax" && guardPrefixed.maxAge === 60 && guardPrefixed.secure === false,
  );
  add(
    "cookie: both cookies default to the build's base path, and always share a path",
    (await underBasePath(BP, () => sessionCookieOptions({}).path === BP && signInAttemptsCookieOptions().path === BP)) &&
      (await underBasePath(undefined, () => sessionCookieOptions({}).path === "/" && signInAttemptsCookieOptions().path === "/")),
  );
}

// returnTo: an app path, refused when it already carries the prefix.
{
  add(
    "returnTo under a prefix: an app path and its query survive; a fragment is dropped, as before",
    safeReturnPath("/events/abc?view=host", BP) === "/events/abc?view=host" && safeReturnPath("/events/abc?x=1#top", BP) === "/events/abc?x=1",
  );
  const prefixed = ["/MFT_EventsBoard", "/MFT_EventsBoard/", "/MFT_EventsBoard/events/abc", "/MFT_EventsBoard/events?x=1", "/MFT_EventsBoard?x=1", "/x/../MFT_EventsBoard/events", "/./MFT_EventsBoard/events"];
  const kept = prefixed.filter((value) => safeReturnPath(value, BP) !== DEFAULT_RETURN_PATH);
  add("returnTo under a prefix: a value already carrying it returns to the board, never prefixed twice", kept.length === 0, kept.join(" | "));
  const hostile = ["https://evil.example/", "//evil.example", "/\\evil.example", "\\\\evil.example", "/.//evil.example", "/%2e//evil.example", "/api/events", "/MFT_EventsBoard/api/events", "/unauthorized", "/server-error", "javascript:alert(1)", "/\tevents"];
  const leaked = hostile.filter((value) => safeReturnPath(value, BP) !== DEFAULT_RETURN_PATH);
  add("returnTo under a prefix: external, scheme-relative, backslash, API and no-session values are still refused", leaked.length === 0, leaked.join(" | "));
  add(
    "returnTo without a prefix: unchanged -- /MFT_EventsBoard/… is just an app path there",
    safeReturnPath("/MFT_EventsBoard/events", "") === "/MFT_EventsBoard/events" && safeReturnPath("/events?x=1", "") === "/events?x=1",
  );
  add("returnTo: the build's base path is the default", await underBasePath(BP, () => safeReturnPath("/MFT_EventsBoard/events/abc") === DEFAULT_RETURN_PATH));
  add(
    "returnTo: the sign-in link built with a prefixed value carries the board instead",
    await underBasePath(BP, () => signInPath("/MFT_EventsBoard/events/abc") === SIGN_IN_PATH),
  );
}

// fetchJson: the prefix once, and the expired-session rule unchanged.
{
  const realFetch = globalThis.fetch;
  async function request(path: string, status = 200, body: unknown = { ok: 1 }) {
    const urls: string[] = [];
    let reloads = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    let threw: unknown;
    const settled = fetchJson(path, { method: "POST", body: "{}" }, () => {
      reloads += 1;
    }).catch((error: unknown) => {
      threw = error;
    });
    await Promise.race([settled, new Promise((resolve) => setTimeout(resolve, 50))]);
    globalThis.fetch = realFetch;
    return { urls, reloads, threw };
  }
  const plain = await underBasePath(undefined, () => request("/api/events/x/people"));
  const prefixed = await underBasePath(BP, () => request("/api/events/x/people"));
  add(
    "fetchJson: requests the app path as given without a prefix, and with the prefix exactly once under one",
    plain.urls.join() === "/api/events/x/people" && prefixed.urls.join() === "/MFT_EventsBoard/api/events/x/people",
    `${plain.urls.join()} ${prefixed.urls.join()}`,
  );
  const doubled = await underBasePath(BP, () => request("/MFT_EventsBoard/api/events/x/people"));
  const absolute = await underBasePath(BP, () => request("http://evil.example/api/events"));
  add(
    "fetchJson: an already-prefixed or absolute path throws before any request is sent",
    doubled.urls.length === 0 && doubled.threw instanceof BasePathError && absolute.urls.length === 0 && absolute.threw instanceof BasePathError,
  );
  const expired = await underBasePath(BP, () => request("/api/events/x/registrations", 401, { error: { message: "m", code: "session_expired" } }));
  add(
    "fetchJson under a prefix: 401 session_expired still reloads once, sent once, prefixed once",
    expired.reloads === 1 && expired.urls.join() === "/MFT_EventsBoard/api/events/x/registrations" && expired.threw === undefined,
  );
}

// The proxy itself: its redirect is prefixed once. Requests arrive as they do in
// the organization, the prefix already removed, and Next has no basePath.
{
  const { NextRequest } = await import("next/server.js");
  const { proxy } = await import("../proxy.ts");
  const run = (url: string, cookie?: string) => {
    const init: Record<string, unknown> = {};
    if (cookie) init.headers = { cookie };
    const request = new NextRequest(url, init as ConstructorParameters<typeof NextRequest>[1]);
    const response = proxy(request);
    return { pathname: request.nextUrl.pathname, status: response.status, location: response.headers.get("location"), id: response.headers.get("x-request-id") };
  };
  const prefixedPage = await underBasePath(BP, () => run("http://localhost:3001/events/abc?x=1"));
  add(
    "proxy under a prefix: a page with no cookie goes to the prefixed sign-in, carrying the app path back",
    prefixedPage.pathname === "/events/abc" && prefixedPage.status === 307 &&
      new URL(prefixedPage.location ?? "").pathname === "/MFT_EventsBoard/api/user" &&
      new URL(prefixedPage.location ?? "").searchParams.get("returnTo") === "/events/abc?x=1" && prefixedPage.id !== null,
    prefixedPage.location ?? "",
  );
  const plainPage = await underBasePath(undefined, () => run("http://localhost:3001/events/abc"));
  add(
    "proxy without a prefix: unchanged -- /api/user?returnTo=/events/abc",
    plainPage.status === 307 && new URL(plainPage.location ?? "").pathname === "/api/user" && new URL(plainPage.location ?? "").searchParams.get("returnTo") === "/events/abc",
    plainPage.location ?? "",
  );
  const api = await underBasePath(BP, () => run("http://localhost:3001/api/events"));
  const open = await underBasePath(BP, () => run("http://localhost:3001/unauthorized"));
  const withCookie = await underBasePath(BP, () => run("http://localhost:3001/events", `${SESSION_COOKIE}=x`));
  add(
    "proxy under a prefix: APIs, no-session pages and requests with a cookie still pass untouched",
    api.status === 200 && api.location === null && open.location === null && withCookie.location === null,
  );
  const root = await underBasePath(BP, () => run("http://localhost:3001/"));
  add(
    "proxy under a prefix: the entry page /MFT_EventsBoard goes to sign-in with no returnTo (the board is the default)",
    root.pathname === "/" && new URL(root.location ?? "").pathname === "/MFT_EventsBoard/api/user",
    root.location ?? "",
  );
}

// The trailing slash, which the proxy removes in Next's place, and the path it tells a page.
{
  const { NextRequest } = await import("next/server.js");
  const { proxy } = await import("../proxy.ts");
  const send = (url: string, method = "GET", headers: Record<string, string> = {}) => {
    const response = proxy(new NextRequest(`http://localhost:3001${url}`, { method, headers }));
    const location = response.headers.get("location");
    return {
      status: response.status,
      location: location === null ? null : location.replace("http://localhost:3001", ""),
      id: response.headers.get("x-request-id"),
      told: response.headers.get(`x-middleware-request-${REQUEST_PATH_HEADER}`),
    };
  };
  const cases: [string, string, string?][] = [
    ["/events/", "/events"],
    ["/events/abc/?edit=1&x=a%2Fb", "/events/abc?edit=1&x=a%2Fb"],
    ["/unauthorized/?reason=not_eligible", "/unauthorized?reason=not_eligible"],
    ["/api/user/?returnTo=%2Fevents%2Fabc", "/api/user?returnTo=%2Fevents%2Fabc"],
    ["/api/events/", "/api/events", "POST"],
    ["/api/events/abc/delete/", "/api/events/abc/delete", "POST"],
    // A raw backslash in the query, which a running Next encodes before the proxy
    // sees it and this direct call does not: encoded once, `%5C` left as it is.
    ["/events/?q=\\", "/events?q=%5C"],
    ["/events/?x=a%2Fb&q=a\\b\\\\c%5C%255C+%20&x=2", "/events?x=a%2Fb&q=a%5Cb%5C%5Cc%5C%255C+%20&x=2"],
    ["/api/events/?q=\\", "/api/events?q=%5C", "POST"],
  ];
  for (const [label, base] of [["under a prefix", BP], ["without a prefix", undefined]] as const) {
    const wrong = await underBasePath(base, () =>
      cases.filter(([from, to, method]) => {
        const got = send(from, method);
        const again = send(to, method, { cookie: `${SESSION_COOKIE}=x` });
        return got.status !== 308 || got.location !== `${base ?? ""}${to}` || got.id === null || again.status === 308;
      }),
    );
    add(`trailing slash ${label}: a 308 to the same path without it, prefixed once, query kept, and never a second one`, wrong.length === 0, wrong.join(" | "));
  }
  const left = ["/", "/events", "//evil.example/", "/a//b/", "/\\evil.example/", "/MFT_EventsBoard/", "/MFT_EventsBoard/events/", ""];
  add(
    "trailing slash: the root, a path without one, a doubled slash, a backslash and an already-prefixed path are left alone",
    left.every((pathname) => trailingSlashRedirect({ pathname }, BP) === null),
    left.filter((pathname) => trailingSlashRedirect({ pathname }, BP) !== null).join(" "),
  );

  const session = { cookie: `${SESSION_COOKIE}=x` };
  const told = await underBasePath(BP, () =>
    ["text/html,*/*", "*/*"].map((accept) => send("/events/abc?x=1", "GET", { ...session, accept, [REQUEST_PATH_HEADER]: "/events/new" }).told),
  );
  add("return path: a page is told its own path, never the client's", told.every((path) => path === "/events/abc?x=1"), told.join(" "));
  const refused = (returnTo?: string) =>
    pageRefusalFor(ApiError.unauthorized("session_expired", "expired"), { personas: false, returnTo })?.target;
  add(
    "return path: a refused page comes back to itself after sign-in; a hostile value goes to the board",
    refused("/events/abc?x=1") === "/api/user?returnTo=%2Fevents%2Fabc%3Fx%3D1" && refused() === "/api/user" &&
      ["//evil.example", "/\\evil.example", "/api/events", "http://evil.example/"].every((value) => refused(value) === "/api/user"),
  );
}

// Next's client cannot follow a chain of redirects under the prefix, so there a
// request it makes without a session gets an empty answer, and it loads the page
// instead. Without a prefix it can, and only sign-in answers that way, and only
// to a navigation: a prefetch renews the session, so an open form stays savable.
{
  const { NextRequest } = await import("next/server.js");
  const { proxy } = await import("../proxy.ts");
  const HTML = "text/html,application/xhtml+xml,*/*;q=0.8";
  const send = (url: string, headers: Record<string, string>, method = "GET") => {
    const response = proxy(new NextRequest(`http://localhost:3001${url}`, { method, headers }));
    return {
      status: response.status,
      location: response.headers.get("location"),
      cache: response.headers.get("cache-control"),
      id: response.headers.get("x-request-id"),
      empty: response.body === null,
      challenge: response.headers.has("www-authenticate"),
      cookie: response.headers.has("set-cookie"),
    };
  };
  for (const [label, base] of [["under a prefix", BP], ["without a prefix", undefined]] as const) {
    const [script, page, unsaid, signedIn] = await underBasePath(base, () => [
      send("/events/abc?x=1", { accept: "*/*" }),
      send("/events/abc?x=1", { accept: HTML }),
      send("/events/abc?x=1", {}),
      send("/events/abc?x=1", { accept: "*/*", cookie: `${SESSION_COOKIE}=x` }),
    ]);
    if (base === undefined) {
      add("reauthentication without a prefix: a script without a session is sent to sign-in, so a prefetch can renew it", script.status === 307 && (script.location ?? "").includes("/api/user?returnTo="), JSON.stringify(script));
    } else {
      add(
        "reauthentication under a prefix: a script without a session gets an empty, uncacheable 204 -- no redirect, no cookie, no login challenge",
        script.status === 204 && script.empty && script.location === null && script.cache === "no-store" && script.id !== null && !script.challenge && !script.cookie,
        JSON.stringify(script),
      );
    }
    add(
      `reauthentication ${label}: a page load, or a request that names no type, still goes to sign-in and back to that page`,
      [page, unsaid].every(({ status, location }) => status === 307 && new URL(location ?? "").pathname === `${base ?? ""}/api/user` && new URL(location ?? "").searchParams.get("returnTo") === "/events/abc?x=1"),
      `${page.location} ${unsaid.location}`,
    );
    add(`reauthentication ${label}: a script with a session cookie passes untouched`, signedIn.status === 200 && signedIn.location === null);
  }
  const others = await underBasePath(BP, () => [
    send("/api/events", { accept: "*/*" }, "POST"),
    send("/api/events/abc", { accept: "*/*" }, "PATCH"),
    send("/api/events/abc/people", { accept: "*/*" }, "POST"),
    send("/unauthorized", { accept: "*/*" }),
    send("/server-error", { accept: "*/*" }),
  ]);
  add("reauthentication: API requests, writes and the no-session pages never get it", others.every(({ status, location }) => status === 200 && location === null), others.map(({ status }) => status).join());
  add(
    "reauthentication: what counts as a page load",
    isPageLoad(HTML) && isPageLoad(null) && isPageLoad(" ") && !isPageLoad("*/*") && !isPageLoad("text/x-component"),
  );
  add("reauthentication: the answer can never be taken for a page or followed", loadAsPage().status === 204 && loadAsPage().body === null && [...loadAsPage().headers.keys()].join() === "cache-control");
  const route = readFileSync(new URL("../app/api/user/route.ts", import.meta.url), "utf8");
  const from = (headers: Record<string, string>) => needsPageLoad(new Headers(headers));
  add(
    "reauthentication: at sign-in a navigation or refresh becomes a page load; a prefetch or a page load does not",
    from({ rsc: "1" }) && !from({ rsc: "1", "next-router-prefetch": "1" }) && !from({ rsc: "1", "next-router-prefetch": "2" }) && !from({ accept: HTML }),
  );
  const guard = route.indexOf("if (needsPageLoad(request.headers)) return loadAsPage();");
  add("reauthentication: the sign-in route answers a navigation before it signs anyone in", guard !== -1 && guard < route.indexOf("await signIn("));
}

// Sign-in: every place it sends the browser is an app path, prefixed once by the route.
{
  const locations = await underBasePath(BP, async () => [
    (await signInCase({ returnTo: "/events/abc?x=1" })).location,
    (await signInCase({ returnTo: "/MFT_EventsBoard/events/abc" })).location,
    (await signInCase({ returnTo: "//evil.example" })).location,
    (await signInCase({ attempts: MAX_SIGN_IN_ATTEMPTS })).location,
    (await signInCase({ authorization: null })).location,
    (await signInCase({ people: [] })).location,
    (await signInCase({ env: { NODE_ENV: "production" } })).location,
  ]);
  add(
    "sign-in under a prefix: it returns app paths; an already-prefixed returnTo goes to the board",
    locations.join(" ") ===
      "/events/abc?x=1 /events /events /unauthorized?reason=session_not_stored /unauthorized?reason=identity_unavailable /unauthorized?reason=not_eligible /server-error",
    locations.join(" "),
  );
  const sent = locations.map((location) => {
    try {
      return withBasePath(location, BP);
    } catch {
      return `refused:${location}`;
    }
  });
  add(
    "sign-in under a prefix: each Location the route sends carries /MFT_EventsBoard exactly once",
    sent.every((location) => location.startsWith("/MFT_EventsBoard/") && !location.startsWith("/MFT_EventsBoard/MFT_EventsBoard") && !location.startsWith("//")),
    sent.join(" "),
  );
  const route = readFileSync(new URL("../app/api/user/route.ts", import.meta.url), "utf8");
  add(
    "sign-in route: every Location goes through redirectTo, which adds the base path",
    /Location: withBasePath\(location\)/.test(route) && (route.match(/Location:/g) ?? []).length === 1 && !/NextResponse\.redirect|from "next\/navigation"/.test(route),
  );
}

// A page's refusal stays an app path: Next's redirect() in a page adds the prefix itself.
{
  const refusals = await underBasePath(BP, () => [
    pageRefusalFor(ApiError.unauthorized("session_expired", "expired"), { personas: false })?.target,
    pageRefusalFor(ApiError.unauthorized("identity_unavailable", "missing"), { personas: false })?.target,
    pageRefusalFor(ApiError.unauthorized("session_expired", "missing"), { personas: true })?.target,
    pageRefusalFor(new ApiError(500, "x", { code: "internal", reason: "session_misconfigured" }), { personas: false })?.target,
  ]);
  add(
    "page refusals under a prefix: the targets stay unprefixed (prefixing them here would double it)",
    refusals.join(" ") === "/api/user /unauthorized?reason=identity_unavailable /unauthorized?reason=no_session /server-error",
    refusals.join(" "),
  );
}

// The shared link (copied, and in the email): origin + base path + /events/<id>.
{
  const { buildEventShareUrl } = await import("../lib/shareLinks.ts");
  const previous = process.env.EVENTS_APP_BASE_URL;
  const share = (origin: string | undefined, base: string) => {
    if (origin === undefined) delete process.env.EVENTS_APP_BASE_URL;
    else process.env.EVENTS_APP_BASE_URL = origin;
    return buildEventShareUrl(sid(7), base);
  };
  const id = sid(7);
  const results = {
    plain: share("http://localhost:3000", ""),
    prefixed: share("http://company", BP),
    slash: share("http://company/", BP),
    withPath: share("http://company/MFT_EventsBoard", BP),
    missing: share(undefined, BP),
  };
  const byDefault = await underBasePath(BP, () => share("http://company", undefined as unknown as string));
  if (previous === undefined) delete process.env.EVENTS_APP_BASE_URL;
  else process.env.EVENTS_APP_BASE_URL = previous;
  add(
    "share link: origin/events/<id> without a prefix, origin/MFT_EventsBoard/events/<id> with one, a trailing slash on the origin harmless",
    results.plain === `http://localhost:3000/events/${id}` && results.prefixed === `http://company/MFT_EventsBoard/events/${id}` && results.slash === `http://company/MFT_EventsBoard/events/${id}`,
    JSON.stringify(results),
  );
  add(
    "share link: EVENTS_APP_BASE_URL with a path is still refused (no second source of the prefix), a missing one is null",
    results.withPath === null && results.missing === null,
  );
  add("share link: the build's base path is the default", byDefault === `http://company/MFT_EventsBoard/events/${id}`);
  const shareEmail = readFileSync(new URL("../lib/shareEmail.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../app/(board)/events/[id]/page.tsx", import.meta.url), "utf8");
  add(
    "share link: the email and the copied link both take buildEventShareUrl's URL unchanged",
    /const eventUrl = buildEventShareUrl\(event\.id\)/.test(shareEmail) && /const url = buildEventShareUrl\(event\.id\)/.test(page),
  );
}

// The start-up guard.
{
  const cases: Array<[string, string | undefined, string | null]> = [
    ["", undefined, null],
    ["", "", null],
    [BP, BP, null],
    ["", BP, "differs"],
    [BP, undefined, "differs"],
    [BP, "", "differs"],
    [BP, "/Other", "differs"],
    [BP, "/MFT_EventsBoard/", "invalid_at_start"],
    ["", "MFT_EventsBoard", "invalid_at_start"],
  ];
  const wrong = cases.filter(([built, atStart, expected]) => basePathAtStart(built, atStart) !== expected);
  add("start-up guard: agrees only when build and start match (unset = empty); a malformed start value is a mismatch", wrong.length === 0, JSON.stringify(wrong));
  const strip = (source: string) => source.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  const guard = strip(readFileSync(new URL("../lib/basePathGuard.ts", import.meta.url), "utf8"));
  const instrumentation = strip(readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8"));
  add(
    "start-up guard: it reads the start value by a computed name -- the literal form would be inlined by the build -- and stops on a mismatch; register() runs it first",
    !/process\.env\.NEXT_PUBLIC_EVENTS_BASE_PATH/.test(guard) &&
      /basePathAtStart\(builtBasePath\(\), process\.env\[BASE_PATH_VARIABLE\]\)/.test(guard) &&
      /config\.base_path_mismatch/.test(guard) && /process\.exit\(1\)/.test(guard) &&
      /if \(stopOnBasePathMismatch\(\)\) return;/.test(instrumentation) &&
      instrumentation.indexOf("stopOnBasePathMismatch()") < instrumentation.indexOf('"app.started"'),
  );
  const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  add(
    "start-up guard: next.config.ts always inlines the validated value, empty included (Next leaves an unset NEXT_PUBLIC_ variable to run time)",
    /env: \{ NEXT_PUBLIC_EVENTS_BASE_PATH: basePath \}/.test(config),
  );
}

// Light source checks, beside the behavioural ones above: where a prefix could
// be missed or doubled without any test above noticing.
{
  const { readdirSync, statSync } = await import("node:fs");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      const path = `${dir}/${name}`;
      if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  ["app", "components", "lib", "emails"].forEach(walk);
  files.push("proxy.ts", "instrumentation.ts", "next.config.ts");
  const code = (path: string) =>
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
  const literal = files.filter((path) => /MFT_Events/.test(code(path)));
  add("source: no code hardcodes the base path -- it comes from the setting", literal.length === 0, literal.join(", "));
  const browserFetch = files.filter((path) => /^(app|components)\//.test(path) && /(?<![.\w])fetch\(/.test(code(path)));
  add("source: pages and components reach the API only through fetchJson", browserFetch.length === 0, browserFetch.join(", "));
  const routeRedirects = files.filter((path) => path.startsWith("app/api/") && /from "next\/navigation"|NextResponse\.redirect/.test(code(path)));
  add("source: no route handler redirects with Next's redirect() or NextResponse.redirect, which do not add the prefix", routeRedirects.length === 0, routeRedirects.join(", "));

  // Navigation. ESLint refuses the originals too (`eslint.config.mjs`); this
  // also sees a disabled rule, a dynamic import and an address set by hand.
  const wrappers = ["components/ui/AppLink.tsx", "lib/navigation.ts", "lib/redirectTo.ts"];
  const others = files.filter((path) => !wrappers.includes(path));
  const unwrapped = others.filter(
    (path) =>
      /["']next\/(link|form)["']/.test(code(path)) ||
      /\b(useRouter|usePathname|permanentRedirect)\b/.test(code(path)) ||
      /(?<![.\w])redirect\(/.test(code(path)),
  );
  add("source: Next's own link, router, pathname and page redirect appear only in the wrappers that add the prefix", unwrapped.length === 0, unwrapped.join(", "));
  const byHand = others.filter((path) => /\blocation\.(href\s*=(?!=)|assign\(|replace\()|\bhistory\.(push|replace)State\(|\bwindow\.open\(|<a\b[^>]*\bhref=(\{\s*)?["'`]\//.test(code(path)));
  add("source: nothing navigates by hand to an address without the prefix", byHand.length === 0, byHand.join(", "));
  const [link, hooks, redirectHelper] = wrappers.map(code);
  add(
    "source: each wrapper adds the prefix exactly once, and passes the rest to Next unchanged",
    /return <Link \{\.\.\.linkProps\} href=\{withBasePath\(href\)\} \/>;/.test(link) && (link.match(/withBasePath\(/g) ?? []).length === 1 && !/prefetch/.test(link) &&
      /router\.push\(withBasePath\(path\), options\)/.test(hooks) && /router\.replace\(withBasePath\(path\), options\)/.test(hooks) &&
      /refresh: \(\) => router\.refresh\(\)/.test(hooks) && /stripBasePath\(usePathname\(\)\)/.test(hooks) &&
      /redirect\(withBasePath\(path\)\)/.test(redirectHelper),
  );
  const queued = code("components/ui/QueuedNavigation.tsx");
  add(
    "source: the board's queued clicks compare app paths -- a prefixed href never equals the page's location, and would hold the next click",
    (queued.match(/getAttribute\("href"\)/g) ?? []).length === 1 && /stripBasePath\(href\)/.test(queued) && (queued.match(/appHref\(link\)/g) ?? []).length === 2,
  );
  const exists = (path: string) => {
    try {
      return statSync(new URL(`../${path}`, import.meta.url)).isFile();
    } catch {
      return false;
    }
  };
  add(
    "source: the favicon is public/favicon.ico, linked with the prefix -- Next's own link for app/favicon.ico has none",
    exists("public/favicon.ico") && !exists("app/favicon.ico") && /icon: withBasePath\("\/favicon\.ico"\)/.test(code("app/layout.tsx")),
  );
}

/* -------------------------------------- 17. two SQL Server instances (M14) */

// People and the Events tables are on two servers (M14-D1): every read that
// needs both runs one statement on each and combines them by the key the
// database matched. These run the real reads in `lib/data/people.ts` and
// `lib/data/users.ts` against a client the checks control (the hook at the
// top), and the real `lib/data/client.ts` against a fake driver pool. Nothing
// here reaches a database.

type Sent = { side: "events" | "people"; statement: string; inputs: Record<string, unknown> };
type Answer = (statement: string, inputs: Record<string, unknown>) => unknown[];
const m14Sent: Sent[] = [];
function scriptClient(events: Answer, people: Answer): void {
  m14Sent.length = 0;
  const run = (side: Sent["side"], answer: Answer, statement: string, inputs: Record<string, unknown>) => {
    m14Sent.push({ side, statement, inputs });
    return answer(statement, inputs);
  };
  (globalThis as { __checkAuthClient?: unknown }).__checkAuthClient = {
    getPool: async () => ({
      request() {
        const inputs: Record<string, unknown> = {};
        const request = {
          input(name: string, _type: unknown, value: unknown) {
            inputs[name] = value;
            return request;
          },
          query: async (statement: string) => ({ recordset: run("events", events, statement, inputs) }),
        };
        return request;
      },
    }),
    readPeople: async (statement: string, bind: (request: unknown) => void) => {
      const inputs: Record<string, unknown> = {};
      const request = {
        input(name: string, _type: unknown, value: unknown) {
          inputs[name] = value;
          return request;
        },
      };
      bind(request);
      return run("people", people, statement, inputs);
    },
  };
}
const NO_ROWS: Answer = () => [];
const fails = (message: string): Answer => () => {
  throw new Error(message);
};
/** The usernames a keyed statement bound, by key. */
const namesOf = (inputs: Record<string, unknown>) =>
  Object.keys(inputs)
    .filter((key) => /^name\d+$/.test(key))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((key) => String(inputs[key]));
const settle = async <T,>(work: () => Promise<T>): Promise<{ value?: T; error?: unknown }> => {
  try {
    return { value: await work() };
  } catch (error) {
    return { error };
  }
};
const mixed = () =>
  m14Sent.filter(({ side, statement }) => (side === "people" ? /Events_/.test(statement) : /People\b/.test(statement)));

const { findDirectoryEntries, searchDirectory, keyedNames, NAME_BATCH } = await import("../lib/data/people.ts");
const { getUsers, getUser, searchLocalUsers, withPeople } = await import("../lib/data/users.ts");
const savedPeopleTable = process.env.EVENTS_PEOPLE_TABLE;
delete process.env.EVENTS_PEOPLE_TABLE;

// The keyed derived table: SQL Server 2008 syntax, only the count interpolated.
add(
  "m14 sql: the keyed names are a VALUES derived table of (key, @nameN), the usernames parameters",
  keyedNames(3) === "(VALUES (0, @name0), (1, @name1), (2, @name2)) AS v (K, UserName)" && NAME_BATCH === 500,
  keyedNames(3),
);

// Sign-in's read (P1).
{
  scriptClient(NO_ROWS, NO_ROWS);
  const none = await findDirectoryEntries("synth.nobody");
  add(
    "m14 sign-in read: no People row -> [], and no Events statement at all",
    none.length === 0 && m14Sent.length === 1 && m14Sent[0].side === "people" && m14Sent[0].inputs.userName === "synth.nobody",
    JSON.stringify(m14Sent),
  );

  scriptClient(
    (_statement, inputs) =>
      namesOf(inputs).map((_, K) => ({ K, MappingId: K === 0 ? sid(7).toUpperCase() : null, Role: K === 0 ? "organizer" : null })),
    () => [{ UserName: "Synth.One", FirstName: "Synth", LastName: "One", Email: " synth@example.invalid ", IsActive: true }],
  );
  const one = await findDirectoryEntries("synth.one");
  const eventsSide = m14Sent.find(({ side }) => side === "events");
  add(
    "m14 sign-in read: People first, then the Events identity of People's own spelling, combined by key",
    one.length === 1 && one[0].userName === "Synth.One" && one[0].mappingId === sid(7) && one[0].role === "organizer" &&
      one[0].email === "synth@example.invalid" && one[0].isActive && m14Sent.map(({ side }) => side).join() === "people,events" &&
      namesOf(eventsSide?.inputs ?? {}).join() === "Synth.One" &&
      /FROM\s+\(VALUES \(0, @name0\)\) AS v \(K, UserName\)\s+LEFT\s+JOIN dbo\.Events_Users AS u\s+ON u\.UserName = v\.UserName COLLATE DATABASE_DEFAULT\s+LEFT\s+JOIN dbo\.Events_UserRoles AS r\s+ON r\.UserName = v\.UserName COLLATE DATABASE_DEFAULT;/.test(
        eventsSide?.statement ?? "",
      ),
    JSON.stringify({ one, m14Sent }),
  );

  scriptClient(
    (_statement, inputs) => namesOf(inputs).map((_, K) => ({ K, MappingId: null, Role: K === 1 ? "admin" : null })),
    () => [
      { UserName: "synth.twin", FirstName: "A", LastName: "One", Email: null, IsActive: true },
      { UserName: "SYNTH.TWIN", FirstName: "B", LastName: "Two", Email: null, IsActive: false },
    ],
  );
  const twins = await findDirectoryEntries("synth.twin");
  add(
    "m14 sign-in read: two People rows stay two entries, each with its own key's answer (M13-D4)",
    twins.length === 2 && twins[0].role === null && twins[1].role === "admin" && !twins[1].isActive && mixed().length === 0,
    JSON.stringify(twins),
  );

  scriptClient(NO_ROWS, fails("people unreachable"));
  const peopleDown = await settle(() => findDirectoryEntries("synth.one"));
  add(
    "m14 sign-in read: People unreachable -> it throws, never [] (an outage is not 'nobody'), and Events is not asked",
    peopleDown.error instanceof Error && peopleDown.error.message === "people unreachable" && m14Sent.every(({ side }) => side === "people"),
  );
  scriptClient(fails("events unreachable"), () => [{ UserName: "synth.one", FirstName: "S", LastName: "O", Email: null, IsActive: true }]);
  const eventsDown = await settle(() => findDirectoryEntries("synth.one"));
  add(
    "m14 sign-in read: Events unreachable after People -> it throws, never an entry without its role",
    eventsDown.error instanceof Error && eventsDown.error.message === "events unreachable",
  );
}

// The People search (P2).
{
  const rows = Array.from({ length: 501 }, (_, index) => ({
    UserName: `synth.${String(index).padStart(3, "0")}`,
    FirstName: `F${String(index).padStart(3, "0")}`,
    LastName: "L",
    PeopleEmail: null,
    PeopleMatches: 1,
  }));
  scriptClient(
    (_statement, inputs) =>
      namesOf(inputs).map((name, K) => ({
        K,
        MappingId: name === "synth.003" || name === "synth.500" ? sid(Number(name.slice(6))) : null,
        Role: name === "synth.500" ? "organizer" : null,
      })),
    () => rows,
  );
  const found = await searchDirectory("synth");
  const eventsBatches = m14Sent.filter(({ side }) => side === "events").map(({ inputs }) => namesOf(inputs).length);
  add(
    "m14 search: one People statement, then the 501 candidates' identities in batches of 500 and 1, People's order kept",
    found.length === 501 && found.every((row, index) => row.UserName === rows[index].UserName) &&
      eventsBatches.join() === "500,1" && m14Sent[0].side === "people" && m14Sent[0].inputs.pattern === "synth%" &&
      found[3].Id === sid(3) && found[4].Id === "" && found[500].Id === sid(500) && found[500].DirectoryRole === "organizer" &&
      found[0].DirectoryRole === null && found.every((row) => row.IsActive === true) && mixed().length === 0,
    JSON.stringify({ eventsBatches, first: found[0], last: found[500] }),
  );
  scriptClient(NO_ROWS, fails("people unreachable"));
  const down = await settle(() => searchDirectory("synth"));
  add("m14 search: People unreachable -> it throws, never an empty result", down.error instanceof Error && down.value === undefined);
}

// The user read (P3) and the fixtures' search (P4).
{
  const FIXTURE = { Id: sid(101), UserName: null, Name: "Synth Fixture", Email: "f@example.invalid", Title: "T", Role: "organizer", DirectoryRole: null };
  process.env.EVENTS_PEOPLE_TABLE = "not a valid name";
  scriptClient(() => [FIXTURE], fails("People must not be asked"));
  const fixtures = await getUsers([sid(101)]);
  const local = await searchLocalUsers("synth");
  process.env.EVENTS_PEOPLE_TABLE = "dbo.People";
  add(
    "m14 users: fixtures only -> no People statement, and no People setting is even read",
    fixtures.length === 1 && fixtures[0].standing === "fixture" && local.length === 1 && local[0].standing === "fixture" &&
      m14Sent.every(({ side }) => side === "events"),
    JSON.stringify(m14Sent.map(({ side }) => side)),
  );

  const employee = (n: number, userName: string, role: string | null = null) => ({
    Id: sid(n), UserName: userName, Name: null, Email: null, Title: null, Role: null, DirectoryRole: role,
  });
  const people: Record<string, Array<{ FirstName: string; LastName: string; Email: string | null; IsActive: boolean }>> = {
    "synth.active": [{ FirstName: "Ada", LastName: "Active", Email: "ada@example.invalid", IsActive: true }],
    "synth.twin": [
      { FirstName: "First", LastName: "ByPersonId", Email: null, IsActive: true },
      { FirstName: "Second", LastName: "Row", Email: null, IsActive: true },
    ],
    "synth.inactive": [{ FirstName: "Ian", LastName: "Inactive", Email: null, IsActive: false }],
    "synth.admin": [{ FirstName: "Ann", LastName: "Admin", Email: null, IsActive: true }],
  };
  scriptClient(
    () => [
      FIXTURE,
      employee(102, "synth.active"),
      employee(103, "synth.twin"),
      employee(104, "synth.inactive", "organizer"),
      employee(105, "synth.missing"),
      employee(106, "synth.admin", "admin"),
    ],
    // As the People server answers: one summary per key it has -- the count
    // and the lowest-PersonID row (each list below is in PersonID order).
    (_statement, inputs) =>
      namesOf(inputs).flatMap((name, K) => {
        const rows = people[name] ?? [];
        return rows.length === 0 ? [] : [{ K, PeopleMatches: rows.length, ...rows[0] }];
      }),
  );
  const resolved = await getUsers([sid(101), sid(102), sid(103), sid(104), sid(105), sid(106)]);
  const by = new Map(resolved.map((person) => [person.user.id, person]));
  const peopleSent = m14Sent.filter(({ side }) => side === "people");
  add(
    "m14 users: one Events statement, then one People statement for the batch's distinct usernames only",
    m14Sent.map(({ side }) => side).join() === "events,people" && peopleSent.length === 1 &&
      namesOf(peopleSent[0].inputs).join() === "synth.active,synth.twin,synth.inactive,synth.missing,synth.admin" && mixed().length === 0,
    JSON.stringify(m14Sent.map(({ side, inputs }) => [side, namesOf(inputs)])),
  );
  add(
    "m14 users: active, ambiguous, inactive, missing and fixture resolve exactly as before",
    by.get(sid(101))?.standing === "fixture" && by.get(sid(101))?.user.role === "organizer" &&
      by.get(sid(102))?.standing === "active" && by.get(sid(102))?.user.name === "Ada Active" && by.get(sid(102))?.user.role === "member" &&
      by.get(sid(103))?.standing === "unavailable" &&
      by.get(sid(104))?.standing === "inactive" && by.get(sid(104))?.user.role === "member" &&
      by.get(sid(105))?.standing === "unavailable" &&
      by.get(sid(106))?.standing === "active" && by.get(sid(106))?.user.role === "admin" &&
      resolved.every(({ user }) => user.email === ""),
    JSON.stringify(resolved.map(({ user, standing }) => [user.id.slice(-3), standing, user.role, user.name])),
  );
  const merged = withPeople(
    [
      employee(110, "synth.twin"),
      employee(111, "synth.solo"),
      employee(112, "synth.none"),
      employee(113, "synth.gone"),
      employee(114, "synth.mixed"),
      employee(115, "synth.three"),
      FIXTURE,
    ],
    ["synth.twin", "synth.solo", "synth.none", "synth.gone", "synth.mixed", "synth.three"],
    [
      { K: 0, PeopleMatches: 2, FirstName: "First", LastName: "X", Email: null, IsActive: true },
      { K: 1, PeopleMatches: 1, FirstName: "Solo", LastName: "Z", Email: "s@example.invalid", IsActive: true },
      { K: 3, PeopleMatches: 1, FirstName: "Gone", LastName: "Q", Email: null, IsActive: false },
      { K: 4, PeopleMatches: 2, FirstName: "Lowest", LastName: "Inactive", Email: null, IsActive: false },
      { K: 5, PeopleMatches: 3, FirstName: "Low", LastName: "Id", Email: null, IsActive: true },
      // A second summary for a key never comes from the statement; if one did, the first stands.
      { K: 5, PeopleMatches: 1, FirstName: "Stray", LastName: "Row", Email: null, IsActive: true },
    ],
  );
  const standing = merged.map((row) => toResolvedUser(row).standing);
  add(
    "m14 users: the merge takes each key's server-side count and lowest-PersonID row as they are",
    merged[0].PeopleMatches === 2 && merged[0].FirstName === "First" &&
      merged[1].PeopleMatches === 1 && merged[1].PeopleEmail === "s@example.invalid" &&
      merged[4].PeopleMatches === 2 && merged[4].FirstName === "Lowest" && merged[4].IsActive === false &&
      merged[5].PeopleMatches === 3 && merged[5].FirstName === "Low",
    JSON.stringify(merged),
  );
  add(
    "m14 users: no People row, one active, one inactive, duplicates (mixed too), and a fixture resolve as before",
    merged[2].PeopleMatches === 0 && merged[2].FirstName === null && merged[6].PeopleMatches === 0 &&
      standing.join() === "unavailable,active,unavailable,inactive,unavailable,unavailable,fixture",
    standing.join(),
  );

  scriptClient(() => [employee(102, "synth.active")], (_statement, inputs) => namesOf(inputs).map((_, K) => ({ K, PeopleMatches: 1, ...people["synth.active"][0] })));
  const one = await getUser(sid(102));
  add("m14 users: getUser keeps the People address, for the share route", one?.user.email === "ada@example.invalid" && one.standing === "active");

  scriptClient(() => [employee(102, "synth.active", "admin")], fails("people unreachable"));
  const down = await settle(() => getUser(sid(102)));
  add(
    "m14 users: People unreachable -> the read throws; nobody is shown as unavailable and no role is decided without People",
    down.error instanceof Error && down.value === undefined,
  );

  const many = Array.from({ length: 1200 }, (_, index) => sid(1000 + index));
  scriptClient(
    (_statement, inputs) =>
      Object.keys(inputs).filter((key) => /^id\d+$/.test(key)).map((key, index) => employee(5000 + index, `synth.${String(inputs[key]).slice(-6)}`)),
    () => [],
  );
  await getUsers(many);
  const sides = m14Sent.map(({ side, inputs }) => `${side}:${side === "people" ? namesOf(inputs).length : Object.keys(inputs).length}`);
  add(
    "m14 users: 1,200 ids are three Events statements of at most 500, each followed by one People statement of at most 500 names",
    sides.join() === "events:500,people:500,events:500,people:500,events:200,people:200",
    sides.join(),
  );
}

if (savedPeopleTable === undefined) delete process.env.EVENTS_PEOPLE_TABLE;
else process.env.EVENTS_PEOPLE_TABLE = savedPeopleTable;
delete (globalThis as { __checkAuthClient?: unknown }).__checkAuthClient;

// The source: no statement mixes the two servers, and People never meets a
// transaction.
{
  const code = (path: string) =>
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  // Every module in lib/data, today's and any added later, and every string
  // form a statement can take there -- template, double- or single-quoted.
  const { readdirSync } = await import("node:fs");
  const dataFiles = readdirSync(new URL("../lib/data/", import.meta.url))
    .filter((name) => /\.m?ts$/.test(name))
    .map((name) => `lib/data/${name}`);
  const literals = dataFiles.flatMap((path) =>
    (code(path).match(/`[^`]*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g) ?? []).map((text) => ({ path, text })),
  );
  const mixing = literals.filter(({ text }) => /Events_/.test(text) && /\$\{people|peopleTable\(\)|People\b/.test(text));
  add(
    `m14 source: no SQL text in lib/data (${dataFiles.length} modules) names both People and an Events_ table`,
    dataFiles.length >= 13 && mixing.length === 0,
    JSON.stringify(mixing),
  );
  // SQL lives in lib/data only (CLAUDE.md "Data and permissions"), so the scan
  // above sees every statement the application runs.
  const sourceFiles = (dir: string): string[] =>
    readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sourceFiles(`${dir}/${entry.name}`)
        : /\.m?tsx?$/.test(entry.name)
          ? [`${dir}/${entry.name}`]
          : [],
    );
  const sqlOutside = ["app", "components", "lib"]
    .flatMap(sourceFiles)
    .filter((path) => !path.startsWith("lib/data/"))
    .filter((path) => /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[\s\S]{0,200}?\b(?:FROM|INTO|SET)\s+(?:\[?dbo\]?\.|\$\{)/.test(code(path)));
  add("m14 source: no SQL statement outside lib/data", sqlOutside.length === 0, sqlOutside.join());
  const transactional = dataFiles.filter((path) => /inTransaction|sql\.Transaction|\bTransaction\(/.test(code(path)) && path !== "lib/data/client.ts");
  const reachesPeople = transactional.filter((path) => /readPeople|peopleTable|from "\.\/people"|from "\.\/users"/.test(code(path)));
  add(
    "m14 source: no module that opens an Events transaction can reach People",
    transactional.length >= 3 && reachesPeople.length === 0,
    JSON.stringify({ transactional, reachesPeople }),
  );
  const users = dataFiles.filter((path) => /readPeople[<(]/.test(code(path)) && path !== "lib/data/client.ts");
  const client = code("lib/data/client.ts");
  add(
    "m14 source: readPeople is the only way to People -- used by people.ts and users.ts only; the People pool is not exported",
    users.join() === "lib/data/people.ts,lib/data/users.ts" &&
      /export async function readPeople<Row>\(statement: string, bind: \(request: Request\) => void\): Promise<Row\[\]>/.test(client) &&
      !/export (async )?function (getPeoplePool|connectedPool)/.test(client) &&
      !/Transaction/.test(client.slice(client.indexOf("export async function readPeople"), client.indexOf("export async function inTransaction"))),
  );
  add(
    "m14 source: the Events-only CLIs never read the People connection",
    ["lib/data/migrate.mts", "lib/data/seed.mts"].every((path) => !/EVENTS_PEOPLE|PEOPLE_CONNECTION|peopleTable/.test(code(path))),
  );
}

// The real connection layer, with a fake driver pool.
{
  const sqlModule = (await import("mssql")).default as unknown as { ConnectionPool: unknown };
  const realPool = sqlModule.ConnectionPool;
  const created: FakePool[] = [];
  const connect = { mode: "ok" as "ok" | "fail" };
  class FakePool {
    readonly connectionString: string;
    readonly handlers: Record<string, (error: unknown) => void> = {};
    closed = 0;
    constructor(connectionString: string) {
      if (connectionString.includes("MALFORMED")) throw new Error(`could not parse ${connectionString}`);
      this.connectionString = connectionString;
      created.push(this);
    }
    connect() {
      const mode = connect.mode;
      return new Promise<FakePool>((resolve, reject) =>
        setTimeout(() => (mode === "ok" ? resolve(this) : reject(new Error("connect failed"))), 1),
      );
    }
    on(event: string, handler: (error: unknown) => void) {
      this.handlers[event] = handler;
      return this;
    }
    close() {
      this.closed += 1;
      return Promise.resolve();
    }
    request() {
      const request = { input: () => request, query: async () => ({ recordset: [{ ok: 1 }] }) };
      return request;
    }
  }
  sqlModule.ConnectionPool = FakePool;

  const EVENTS_CS = "Server=tcp:events-synth.example.net,1433;Database=EvSynthDb;User Id=ev_synth;Password=EventsSynthPw-1111;Encrypt=true";
  const PEOPLE_CS = "Server=people-synth.example.org;Database=PeSynthDb;User Id=pe_synth;Password=PeopleSynthPw-2222;Encrypt=true";
  const saved = { events: process.env.EVENTS_DB_CONNECTION_STRING, people: process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING };
  const caches = globalThis as typeof globalThis & { __eventsBoardPool?: unknown; __eventsBoardPeoplePool?: unknown };
  const resetCaches = () => {
    delete caches.__eventsBoardPool;
    delete caches.__eventsBoardPeoplePool;
  };
  resetCaches();
  process.env.EVENTS_DB_CONNECTION_STRING = EVENTS_CS;
  process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING = PEOPLE_CS;
  // A fresh evaluation, so the redactor it installs at load is built from
  // these two synthetic strings.
  const freshClient = "../lib/data/client.ts?m14";
  const client = (await import(freshClient)) as typeof import("../lib/data/client.ts");
  const { log, setLogRedactor } = await import("../lib/log.ts");

  const { lines: maskedLines } = await captureLog(async () =>
    log.error("db.pool_error", {
      component: "db",
      err: new Error(`login failed: PeopleSynthPw-2222 at people-synth.example.org; EventsSynthPw-1111 at events-synth.example.net:1433`),
    }),
  );
  const masked = maskedLines.join("");
  add(
    "m14 client: the log masks both connection strings' passwords and hosts, installed when the module loads",
    masked !== "" && !/PeopleSynthPw|EventsSynthPw|people-synth\.example\.org|events-synth\.example\.net/.test(masked),
    masked,
  );

  const [a, b] = [client.getPool(), client.getPool()];
  const [p1, p2] = await Promise.all([client.readPeople("SELECT 1", () => undefined), client.readPeople("SELECT 1", () => undefined)]);
  await Promise.all([a, b]);
  add(
    "m14 client: concurrent first calls share one attempt per pool; the two pools are separate, each with its own string",
    a === b && created.length === 2 && created.filter((pool) => pool.connectionString === EVENTS_CS).length === 1 &&
      created.filter((pool) => pool.connectionString === PEOPLE_CS).length === 1 && p1.length === 1 && p2.length === 1,
    JSON.stringify(created.map((pool) => pool.connectionString.slice(0, 12))),
  );
  const eventsPool = await client.getPool();
  const peoplePool = created.find((pool) => pool.connectionString === PEOPLE_CS)!;
  await client.readPeople("SELECT 1", () => undefined);
  add("m14 client: later calls reuse each pool", created.length === 2 && (await client.getPool()) === eventsPool);

  const { lines: errorLines } = await captureLog(async () => peoplePool.handlers.error?.(new Error("socket reset by people-synth.example.org")));
  await client.readPeople("SELECT 1", () => undefined);
  const errorLine = JSON.parse(errorLines.find((line) => line.includes("db.pool_error")) ?? "{}") as Record<string, unknown>;
  add(
    "m14 client: a People pool error closes and replaces only the People pool, logged with reason people and masked",
    peoplePool.closed === 1 && created.length === 3 && created[2].connectionString === PEOPLE_CS &&
      (await client.getPool()) === eventsPool && (eventsPool as unknown as FakePool).closed === 0 &&
      errorLine.reason === "people" && errorLine.component === "db" && !errorLines.join("").includes("people-synth.example.org"),
    errorLines.join(""),
  );

  const livePeople = created[2];
  const failingEvents = eventsPool as unknown as FakePool;
  const { lines: eventsErrorLines } = await captureLog(async () => failingEvents.handlers.error?.(new Error("socket reset")));
  const replacedEvents = await client.getPool();
  await client.readPeople("SELECT 1", () => undefined);
  const eventsErrorLine = JSON.parse(eventsErrorLines.find((line) => line.includes("db.pool_error")) ?? "{}") as Record<string, unknown>;
  add(
    "m14 client: an Events pool error closes and replaces only the Events pool, and the People pool is kept",
    failingEvents.closed === 1 && replacedEvents !== eventsPool && created.length === 4 &&
      created[3].connectionString === EVENTS_CS && livePeople.closed === 0 && eventsErrorLine.reason === "events",
    eventsErrorLines.join(""),
  );

  resetCaches();
  connect.mode = "fail";
  const failedPeople = await settle(() => client.readPeople("SELECT 1", () => undefined));
  const cachedAfterFailure = caches.__eventsBoardPeoplePool;
  connect.mode = "ok";
  const recovered = await settle(() => client.readPeople("SELECT 1", () => undefined));
  add(
    "m14 client: a People connection that fails is not cached, and the next call connects again",
    failedPeople.error instanceof Error && cachedAfterFailure === undefined && recovered.value?.length === 1 && caches.__eventsBoardPool === undefined,
  );

  resetCaches();
  const before = created.length;
  delete process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING;
  const missing = await settle(() => client.readPeople("SELECT 1", () => undefined));
  const eventsStillWork = await settle(() => client.getPool());
  add(
    "m14 client: no People string -> PeopleConfigError, no pool built, no fallback to the Events string, Events unaffected (M14-D2)",
    missing.error instanceof PeopleConfigError && missing.error.problem === "people_connection_missing" &&
      created.length === before + 1 && created[created.length - 1].connectionString === EVENTS_CS &&
      eventsStillWork.value !== undefined && caches.__eventsBoardPeoplePool === undefined,
  );
  process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING = "   ";
  const blank = await settle(() => client.readPeople("SELECT 1", () => undefined));
  add("m14 client: a blank People string is missing too", blank.error instanceof PeopleConfigError);

  resetCaches();
  process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING = PEOPLE_CS;
  delete process.env.EVENTS_DB_CONNECTION_STRING;
  const noEvents = await settle(async () => client.getPool());
  const peopleWithoutEvents = await settle(() => client.readPeople("SELECT 1", () => undefined));
  add(
    "m14 client: no Events string fails Events only; People still works",
    noEvents.error instanceof Error && /EVENTS_DB_CONNECTION_STRING is not set/.test(String(noEvents.error)) &&
      !String(noEvents.error).includes("PeopleSynthPw") && peopleWithoutEvents.value?.length === 1,
  );

  resetCaches();
  process.env.EVENTS_DB_CONNECTION_STRING = EVENTS_CS;
  process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING = "MALFORMED;Password=PeopleSynthPw-2222";
  const malformed = await settle(() => client.readPeople("SELECT 1", () => undefined));
  add(
    "m14 client: a People string the driver cannot parse throws to the caller and leaves nothing cached",
    malformed.error instanceof Error && caches.__eventsBoardPeoplePool === undefined,
  );

  resetCaches();
  process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING = PEOPLE_CS;
  const opened = await client.getPool();
  const beforeClose = created.length;
  await client.closePool();
  add(
    "m14 client: closePool closes what is open and builds nothing to close it",
    (opened as unknown as FakePool).closed === 1 && created.length === beforeClose &&
      caches.__eventsBoardPool === undefined && caches.__eventsBoardPeoplePool === undefined,
  );

  sqlModule.ConnectionPool = realPool;
  resetCaches();
  setLogRedactor((text) => text);
  if (saved.events === undefined) delete process.env.EVENTS_DB_CONNECTION_STRING;
  else process.env.EVENTS_DB_CONNECTION_STRING = saved.events;
  if (saved.people === undefined) delete process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING;
  else process.env.EVENTS_PEOPLE_DB_CONNECTION_STRING = saved.people;
}

/* ------------------------------------------------------------------ report */

const failed = checks.filter((check) => !check.ok);
for (const check of failed) {
  console.error(`FAIL  ${check.name}${check.detail ? `  (${check.detail})` : ""}`);
}
console.log(`check:auth -- ${checks.length - failed.length}/${checks.length} checks passed`);

process.exit(failed.length === 0 ? 0 : 1);
