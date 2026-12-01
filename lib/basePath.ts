/**
 * The path the board is served under, and the one place it is added to a URL
 * (M13 S6, decision M13-D10).
 *
 * In the organization the board lives at `http://company/MFT_Events/events`;
 * IIS forwards the prefix unchanged, and Next.js serves the app under it
 * (`basePath` in `next.config.ts`). Local development runs without one.
 *
 * THE SETTING. `NEXT_PUBLIC_EVENTS_BASE_PATH`: unset or empty, or a path such
 * as `/MFT_Events`. `next.config.ts` validates it with `parseBasePath` -- a bad
 * value fails the build -- and gives it to Next as `basePath`, and through
 * `env` so that every reference to `process.env.NEXT_PUBLIC_EVENTS_BASE_PATH`
 * written out literally is replaced by the build-time value, in browser and
 * server code alike, empty included (Next alone would leave an unset one to
 * run time). So the prefix this module adds is frozen when the app is built.
 * `next start` reads `next.config.ts` again, though, so the server's routing
 * follows the value at start; `instrumentation.ts` refuses to start when the
 * two differ (`basePathAtStart` below, `lib/basePathGuard.ts`).
 *
 * THE RULE. Inside the application every path is relative to the app:
 * `/events/…`, `/api/…`, `/unauthorized`. Next.js adds the prefix itself to
 * `<Link>`, the router and `redirect()` in a page, so those are given app
 * paths and nothing else. `withBasePath` is for the URLs that leave by a way
 * Next.js does not manage -- `fetchJson`, the proxy's redirect, the sign-in
 * route's `Location`, the cookie path, the shared event link -- and is called
 * once, at that boundary. It refuses rather than repairs: a path that is not
 * an app path, or that already carries the prefix, is a bug in the caller.
 *
 * Shared with Client Components, `proxy.ts` and the bare-Node self-checks:
 * no imports, no secrets.
 */

/** A path segment the setting may contain. */
const SEGMENT = /^[A-Za-z0-9_-]+$/;

/** The longest setting accepted; a prefix is a short application name. */
const MAX_BASE_PATH_LENGTH = 100;

export class BasePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BasePathError";
  }
}

/**
 * `""` for an unset or empty setting, otherwise the setting itself when it is
 * one or more `/segment`s of letters, digits, `_` or `-`: leading slash, no
 * trailing slash, no query, dot segments, doubled slashes or spaces. Anything
 * else throws -- a wrong prefix would send every link to a page that does not
 * exist, so it must stop the build rather than be guessed at.
 */
export function parseBasePath(raw: string | undefined): string {
  if (raw === undefined || raw === "") return "";
  const valid =
    raw.length <= MAX_BASE_PATH_LENGTH &&
    raw.startsWith("/") &&
    raw.slice(1).split("/").every((segment) => SEGMENT.test(segment));
  if (!valid) {
    throw new BasePathError(
      "NEXT_PUBLIC_EVENTS_BASE_PATH must be empty or an absolute path such as /Name: " +
        "a leading slash, no trailing slash, and only letters, digits, _ and - in each segment.",
    );
  }
  return raw;
}

/**
 * The prefix this build was made with. The literal `process.env.…` reference
 * is what Next replaces with the build-time value; under bare Node (the
 * self-checks) it is read from the environment on each call.
 */
export function builtBasePath(): string {
  return parseBasePath(process.env.NEXT_PUBLIC_EVENTS_BASE_PATH);
}

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}?`) || pathname.startsWith(`${prefix}#`);
}

/**
 * True when `path` already starts with the prefix -- `/MFT_Events`,
 * `/MFT_Events/…`, `/MFT_Events?…`. Always false without a prefix. Used where
 * an app path arrives from outside (`safeReturnPath`), so such a value is
 * refused there instead of being prefixed a second time.
 */
export function hasBasePath(path: string, basePath: string = builtBasePath()): boolean {
  return basePath !== "" && isUnder(path, basePath);
}

/**
 * `basePath + path`, for an app path: it must start with exactly one `/`,
 * contain no backslash, and not already carry the prefix. The query and
 * fragment are kept as they are. Throws on anything else; it never
 * normalizes.
 */
export function withBasePath(path: string, basePath: string = builtBasePath()): string {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new BasePathError("withBasePath expects an application path starting with a single /.");
  }
  if (hasBasePath(path, basePath)) {
    throw new BasePathError("withBasePath was given a path that already carries the base path.");
  }
  return `${basePath}${path}`;
}

/** The cookie `Path` for the board's own cookies: the prefix, or `/` without one. */
export function cookiePath(basePath: string = builtBasePath()): string {
  return basePath === "" ? "/" : basePath;
}

/**
 * The start-up guard's comparison. `built` is the build-time value
 * (`builtBasePath()`); `atStart` is the variable as the starting server reads
 * it -- which is what `next.config.ts` hands Next's router -- looked up so that
 * nothing can inline it. Unset and empty are the same. Returns `null` when they
 * agree, else a reason code; an unparsable value at start is a mismatch too.
 */
export function basePathAtStart(built: string, atStart: string | undefined): "invalid_at_start" | "differs" | null {
  let start: string;
  try {
    start = parseBasePath(atStart);
  } catch {
    return "invalid_at_start";
  }
  return start === built ? null : "differs";
}
