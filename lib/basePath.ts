/**
 * The public prefix the board is reached under, and the one place it is added
 * to a URL or taken off one (M13 S6; since 2026-12-23 without Next's
 * `basePath`, see `memory/dec_log.md`).
 *
 * In the organization the board lives at `http://company/MFT_EventsBoard/events`,
 * but the server receives `/events`: whatever sits in front of it (AuthProxy,
 * as far as we can tell) removes the prefix. So Next.js serves the app from the
 * root and is not told the prefix, except as `assetPrefix` for its own files.
 * With `basePath` it would answer only paths that still carry the prefix, and
 * every page was a 404. Local development runs without a prefix.
 *
 * THE SETTING. `NEXT_PUBLIC_EVENTS_BASE_PATH`: unset or empty, or a path such
 * as `/MFT_EventsBoard`. `next.config.ts` validates it with `parseBasePath` -- a bad
 * value fails the build -- and gives it to Next as `assetPrefix`, and through
 * `env` so that every reference to `process.env.NEXT_PUBLIC_EVENTS_BASE_PATH`
 * written out literally is replaced by the build-time value, in browser and
 * server code alike, empty included (Next alone would leave an unset one to
 * run time). So the prefix this module adds is frozen when the app is built.
 * `next start` reads `next.config.ts` again, though, so the addresses of the
 * scripts and styles follow the value at start; `instrumentation.ts` refuses to
 * start when the two differ (`basePathAtStart` below, `lib/basePathGuard.ts`).
 *
 * THE RULE. Inside the application every path is relative to the app:
 * `/events/…`, `/api/…`, `/unauthorized`. Next.js adds the prefix to nothing
 * but its own files, so each way a URL leaves for the browser adds it once,
 * with `withBasePath`, at that boundary:
 *
 *   links                          `AppLink` (`components/ui/AppLink.tsx`)
 *   the router                     `useAppRouter` (`lib/navigation.ts`)
 *   a redirect from a page         `redirectTo` (`lib/redirectTo.ts`)
 *   `fetchJson`, the proxy's redirect, the sign-in route's `Location`, the
 *   shared event link, the favicon
 *
 * Code that navigates uses those and passes app paths; ESLint refuses Next's
 * own `Link`, `useRouter`, `usePathname` and `redirect` elsewhere.
 * `withBasePath` refuses rather than repairs: a path that is not an app path,
 * or that already carries the prefix, is a bug in the caller. In the other
 * direction, a path read back from the browser goes through `stripBasePath`
 * before it is compared (`useAppPathname`, `QueuedNavigation`).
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
 * True when `path` already starts with the prefix -- `/MFT_EventsBoard`,
 * `/MFT_EventsBoard/…`, `/MFT_EventsBoard?…`. Always false without a prefix. Used where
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

/**
 * The app path behind one the browser shows: `path` without the prefix, its
 * query and fragment kept, and `/` for the prefix alone. A path that does not
 * carry the prefix is returned as it is, which is what the server sees and
 * every path without a prefix.
 */
export function stripBasePath(path: string, basePath: string = builtBasePath()): string {
  if (!hasBasePath(path, basePath)) return path;
  const rest = path.slice(basePath.length);
  return rest.startsWith("/") ? rest : `/${rest}`;
}

/** The cookie `Path` for the board's own cookies: the prefix, or `/` without one. */
export function cookiePath(basePath: string = builtBasePath()): string {
  return basePath === "" ? "/" : basePath;
}

/**
 * The start-up guard's comparison. `built` is the build-time value
 * (`builtBasePath()`); `atStart` is the variable as the starting server reads
 * it -- which is what `next.config.ts` hands Next as `assetPrefix` -- looked up
 * so that nothing can inline it. Unset and empty are the same. Returns `null` when they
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
