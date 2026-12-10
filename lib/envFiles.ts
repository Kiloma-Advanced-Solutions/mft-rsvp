/**
 * The environment-file layout (M15), and the one check that holds it.
 *
 * Exactly three files carry configuration, all in the project root and all
 * ignored by Git:
 *
 *   - `.env`              shared by every command. The database targets live
 *                         here and only here.
 *   - `.env.development`  read by `next dev` only.
 *   - `.env.production`   read by `next build` and `next start` only.
 *
 * Next.js loads `.env.$mode` over `.env` (and the process environment over
 * both). The standalone database scripts have no mode, so they load `.env`
 * alone, through Node's own `--env-file-if-exists=.env` (`package.json`). That
 * is only the same configuration the application uses if two things stay
 * true, and this module is what checks them:
 *
 *   1. no mode file declares a database variable -- otherwise `next dev` or
 *      `next start` would talk to a different database from `db:migrate`;
 *   2. no `*.local` file exists -- Next.js would load it over all three files
 *      and the scripts would not see it at all.
 *
 * Both the scripts (before they connect) and the application (at start-up, in
 * `instrumentation.ts`) refuse to run while either is broken.
 *
 * Only variable *names* are read. A value is never parsed, returned or
 * printed: presence is the whole question, and being stricter than a real
 * `.env` parser is the safe direction ("is this ambiguous?" -- "then do not
 * put it in the file").
 *
 * Plain Node: no `server-only`, no framework imports, extensions on imports,
 * so the `.mts` scripts can load it under type stripping.
 */

import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { resolve } from "node:path";

export const SHARED_ENV_FILE = ".env";
export const MODE_ENV_FILES = [".env.development", ".env.production"] as const;
/** Loaded by Next.js over everything else, and never by the scripts. */
export const LOCAL_ENV_FILES = [".env.local", ".env.development.local", ".env.production.local"] as const;
/** Every file Next.js could load in development or production mode. */
export const ALL_ENV_FILES = [SHARED_ENV_FILE, ...MODE_ENV_FILES, ...LOCAL_ENV_FILES] as const;

/**
 * Variables that must come from `.env`, so the application and the scripts
 * agree on which databases they mean. `EVENTS_FIXTURE_DATABASE` describes the
 * Events database, so it travels with its connection string.
 */
export const SHARED_ONLY_VARIABLES = [
  "EVENTS_DB_CONNECTION_STRING",
  "EVENTS_PEOPLE_DB_CONNECTION_STRING",
  "EVENTS_PEOPLE_TABLE",
  "EVENTS_FIXTURE_DATABASE",
] as const;

export type EnvLayoutProblem =
  | { code: "local_file_present"; file: string }
  | { code: "shared_variable_in_mode_file"; file: string; variable: string }
  | { code: "file_unreadable"; file: string };

// As broad as the parser Next.js bundles (`@next/env`), which also accepts
// `KEY: value` and names with `.` or `-`. Broader than Node's `--env-file`
// on purpose: the layout check must see every line Next.js would load.
const ASSIGNMENT = /^(?:export\s+)?([\w.-]+)(?:\s*=|:(?:\s|$))/;

/**
 * Variable names are compared without regard to case, on every platform.
 * Windows -- where the board is deployed -- treats environment variable names
 * case-insensitively: Next.js copies a mode file's `events_db_connection_string`
 * into `process.env`, where it *is* `EVENTS_DB_CONNECTION_STRING` unless `.env`
 * already set that. Comparing the same way everywhere makes the guards as
 * strict on a developer's Mac as on the host, and testable there; no legitimate
 * setting differs from one of ours only by case.
 */
function sameName(a: string, b: string): boolean {
  return a.toUpperCase() === b.toUpperCase();
}

/** The names an env file's text assigns, as written. Comments and blank lines are skipped. */
export function declaredNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const match = ASSIGNMENT.exec(line.trim());
    if (match) names.add(match[1]);
  }
  return names;
}

type FileState = { state: "absent" } | { state: "unreadable" } | { state: "read"; names: Set<string> };

function readFile(root: string, file: string): FileState {
  let text: string;
  try {
    text = readFileSync(resolve(root, file), "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    return code === "ENOENT" ? { state: "absent" } : { state: "unreadable" };
  }
  return { state: "read", names: declaredNames(text) };
}

/**
 * Whether `file` assigns `variable`, in any letter case. A missing file does
 * not; an unreadable one is reported as `null`, so a caller deciding a guard
 * can fail closed.
 */
export function fileDeclares(file: string, variable: string, root: string = process.cwd()): boolean | null {
  const read = readFile(root, file);
  if (read.state === "absent") return false;
  if (read.state === "unreadable") return null;
  return [...read.names].some((name) => sameName(name, variable));
}

/**
 * The value `file` itself gives `variable`, as Node's own env-file parser
 * (`util.parseEnv`, what `--env-file` uses) reads it -- never the process
 * environment, which a shell can set. `undefined` when the file is missing or
 * does not assign it; `null` when it cannot be read, or when it assigns the
 * name in more than one letter case, which Windows would merge into one
 * variable and which therefore has no single answer. Callers deciding a guard
 * treat `null` as a refusal.
 */
export function fileValue(file: string, variable: string, root: string = process.cwd()): string | undefined | null {
  let text: string;
  try {
    text = readFileSync(resolve(root, file), "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    return code === "ENOENT" ? undefined : null;
  }
  const parsed = parseEnv(text);
  const spellings = Object.keys(parsed).filter((name) => sameName(name, variable));
  if (spellings.length === 0) return undefined;
  if (spellings.length > 1) return null;
  return parsed[spellings[0]];
}

/** Everything wrong with the layout under `root`; empty when it is sound. */
export function envLayoutProblems(root: string = process.cwd()): EnvLayoutProblem[] {
  const problems: EnvLayoutProblem[] = [];
  for (const file of LOCAL_ENV_FILES) {
    // Any state but absent counts: a file Next.js might load is the problem,
    // whether or not this process can read it.
    if (readFile(root, file).state !== "absent") problems.push({ code: "local_file_present", file });
  }
  for (const file of MODE_ENV_FILES) {
    const read = readFile(root, file);
    if (read.state === "unreadable") problems.push({ code: "file_unreadable", file });
    if (read.state !== "read") continue;
    for (const variable of SHARED_ONLY_VARIABLES) {
      if ([...read.names].some((name) => sameName(name, variable))) {
        problems.push({ code: "shared_variable_in_mode_file", file, variable });
      }
    }
  }
  if (readFile(root, SHARED_ENV_FILE).state === "unreadable") {
    problems.push({ code: "file_unreadable", file: SHARED_ENV_FILE });
  }
  return problems;
}

/** A log-safe reason code: the problem and the file, never a value. */
export function envLayoutReason(problem: EnvLayoutProblem): string {
  return problem.code === "shared_variable_in_mode_file"
    ? `${problem.code}:${problem.file}:${problem.variable}`
    : `${problem.code}:${problem.file}`;
}

/** The explanation a command-line script prints. Names files and variables only. */
export function describeEnvLayoutProblems(problems: readonly EnvLayoutProblem[]): string {
  const lines = problems.map((problem) => {
    switch (problem.code) {
      case "local_file_present":
        return (
          `  - ${problem.file} exists. Next.js would load it over .env, .env.development and ` +
          `.env.production, and this script would not read it at all. Move its settings into ` +
          `those three files, then delete it.`
        );
      case "shared_variable_in_mode_file":
        return (
          `  - ${problem.file} sets ${problem.variable}. Database settings belong in .env only, ` +
          `so the application and the database scripts always mean the same database.`
        );
      case "file_unreadable":
        return `  - ${problem.file} exists but cannot be read.`;
    }
  });
  return (
    `The environment files are not in the supported layout:\n${lines.join("\n")}\n\n` +
    `  See .env.example for which file each setting belongs in.`
  );
}
