/**
 * The start-up guard for the environment-file layout (M15). Node.js only:
 * imported by `instrumentation.ts` after its runtime check, like the base-path
 * guard, so the Edge build never sees `process.exit` or `node:fs`.
 *
 * When a `*.local` env file exists, or a mode file sets a database variable,
 * the application and the database scripts no longer read the same
 * configuration (`lib/envFiles.ts`). The process stops rather than serve on a
 * configuration nobody can see from the three documented files.
 *
 * Next.js reads the env files from the project directory, and `next dev` /
 * `next start` run there (npm runs scripts from the package root), so the
 * working directory is the place to look. Only file and variable names reach
 * the log, never a value.
 */

import { envLayoutProblems, envLayoutReason } from "./envFiles.ts";
import { log } from "./log.ts";

/**
 * Logs `config.env_layout` for each problem and ends the process with exit
 * code 1 when there is any; returns whether it did.
 */
export function stopOnEnvLayoutProblem(): boolean {
  const problems = envLayoutProblems();
  if (problems.length === 0) return false;
  for (const problem of problems) {
    log.error("config.env_layout", { component: "app", reason: envLayoutReason(problem) });
  }
  process.exitCode = 1;
  process.stderr.write("", () => process.exit(1));
  return true;
}
