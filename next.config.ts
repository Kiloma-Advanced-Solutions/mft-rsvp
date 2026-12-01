import type { NextConfig } from "next";

import { parseBasePath } from "./lib/basePath.ts";

/**
 * The path the board is served under (M13 S6, M13-D10): empty for local
 * development, `/MFT_Events` in the organization, where IIS forwards the
 * prefix unchanged. Validated here, so a malformed value fails the build (and
 * a server start) instead of producing links to pages that do not exist.
 *
 * Next reads this file at build time AND again at `next start`. The prefix the
 * application adds itself (`lib/basePath.ts`) is frozen at build time, while
 * Next's routing follows the value read at start -- so the variable must be
 * the same for both. `instrumentation.ts` refuses to start when it is not.
 */
const basePath = parseBasePath(process.env.NEXT_PUBLIC_EVENTS_BASE_PATH);

const nextConfig: NextConfig = {
  basePath,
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
