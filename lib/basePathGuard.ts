/**
 * The start-up guard for the base path (M13 S6). Node.js only: imported by
 * `instrumentation.ts` after its runtime check, like the logger, so the Edge
 * build never sees `process.exit`.
 *
 * The prefix the app adds itself was fixed when it was built
 * (`builtBasePath()`, inlined by `next.config.ts`), but `next start` reads
 * `next.config.ts` again, so the addresses of its scripts and styles follow the
 * variable as it is at start -- read here by a computed name, which the build
 * cannot replace. If they differ, links and assets point at two different
 * places, so the process stops rather than serve a board that cannot work.
 *
 * The values are not logged; the reason code says whether the start value is
 * different or malformed. Imports carry their extensions so the bare-Node
 * self-checks can load this file through `instrumentation.ts`.
 */

import { basePathAtStart, builtBasePath } from "./basePath.ts";
import { log } from "./log.ts";

/** The setting's name, assembled so that no build step can inline the read. */
const BASE_PATH_VARIABLE = ["NEXT", "PUBLIC", "EVENTS", "BASE", "PATH"].join("_");

/**
 * Logs `config.base_path_mismatch` and ends the process with exit code 1 when
 * the build and the start disagree; returns whether it did.
 */
export function stopOnBasePathMismatch(): boolean {
  const mismatch = basePathAtStart(builtBasePath(), process.env[BASE_PATH_VARIABLE]);
  if (mismatch === null) return false;
  log.error("config.base_path_mismatch", { component: "app", reason: mismatch });
  process.exitCode = 1;
  // Exit once the line above (an error, so on stderr) has been written out.
  process.stderr.write("", () => process.exit(1));
  return true;
}
