import type { NextConfig } from "next";

import { parseBasePath } from "./lib/basePath.ts";

/**
 * The public prefix the board is reached under (M13 S6): empty for local
 * development, `/MFT_EventsBoard` in the organization. Validated here, so a
 * malformed value fails the build (and a server start) instead of producing
 * links to pages that do not exist.
 *
 * There is deliberately no `basePath`. In the organization the prefix is
 * removed before a request reaches Next.js, and with `basePath` Next answers
 * only paths that still carry it, so every page was a 404. The application adds
 * the prefix itself (`lib/basePath.ts`); `assetPrefix` below covers the one
 * thing it cannot, the addresses of Next's own scripts, styles and fonts.
 *
 * Next reads this file at build time AND again at `next start`. The prefix the
 * application adds is frozen at build time, while `assetPrefix` follows the
 * value read at start -- so the variable must be the same for both.
 * `instrumentation.ts` refuses to start when it is not.
 */
const basePath = parseBasePath(process.env.NEXT_PUBLIC_EVENTS_BASE_PATH);

const nextConfig: NextConfig = {
  assetPrefix: basePath || undefined,
  /**
   * Next removes a trailing slash with a redirect of its own, sent before the
   * proxy runs and without the public prefix, so out of the application.
   * `proxy.ts` sends the same redirect with the prefix (`trailingSlashRedirect`
   * in `lib/auth/routes.ts`); this turns Next's off.
   */
  skipTrailingSlashRedirect: true,
  /**
   * The validated value, always inlined -- empty included. Next inlines a
   * `NEXT_PUBLIC_` variable only when it is set at build time; one left unset
   * stays a lookup at run time, so a build made without a prefix would read
   * whatever the server was later started with, in server code only (verified
   * in Next 16.3.1, M13 S6). Defining it here freezes it in every bundle, and
   * gives the start-up guard a real build-time value to compare.
   */
  env: { NEXT_PUBLIC_EVENTS_BASE_PATH: basePath },
  /**
   * `mssql` is loaded with Node's own `require` rather than bundled.
   *
   * It has to be. The driver decides which tedious type to bind a parameter to
   * with a `switch` over **object identity** against the `TYPES` table in
   * `mssql/lib/datatypes.js` (`getTediousType` in `mssql/lib/tedious/request.js`).
   * Bundling produced a second instance of that module, so every `case` missed,
   * the lookup fell through, and each parameterised query failed with
   * `Validation failed for parameter 'id'. parameter.type.validate is not a
   * function` -- while unparameterised reads worked, which is what made it look
   * like a query bug rather than a bundling one.
   *
   * One shared instance of the driver also means one connection pool, which is
   * what `lib/data/client.ts` assumes when it caches the pool on `globalThis`.
   */
  serverExternalPackages: ["mssql"],
};

export default nextConfig;
