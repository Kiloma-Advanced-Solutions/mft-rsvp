/**
 * `npm run check:env` -- the environment-file layout (M15), checked without a
 * database, a server or any real configuration.
 *
 *   1. `lib/envFiles.ts`: which names a file declares, and every layout
 *      problem the application and the scripts refuse.
 *   2. How the database scripts load configuration: `.env` only, through
 *      Node's `--env-file-if-exists`, the process environment winning, and
 *      the mode files never read.
 *   3. The seed and reset guards, run as the real commands in a scratch
 *      directory with dummy values. Every case here is refused BEFORE a
 *      connection is opened, so nothing is ever contacted; no case reaches
 *      the database.
 *   4. Git: every real env file name is ignored, and exactly the three
 *      templates are tracked.
 *
 * Next.js's own precedence (`.env.$mode` over `.env`, the process
 * environment over both) is Next's, and is not re-implemented or imported
 * here: it is verified by building and starting the application (see
 * memory/s_status.md, M15).
 *
 * Every value written is a synthetic placeholder. Nothing is printed but
 * names, exit codes and the first line of a refusal.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALL_ENV_FILES,
  declaredNames,
  envLayoutProblems,
  envLayoutReason,
  fileDeclares,
  fileValue,
} from "../lib/envFiles.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SEED = join(ROOT, "lib/data/seed.mts");
const MIGRATE = join(ROOT, "lib/data/migrate.mts");
const DB_CHECK = join(ROOT, "scripts/check-target-compatibility.mts");

/** A connection string that names nothing reachable; no case below connects. */
const DUMMY_CONNECTION = '"Server=synthetic.invalid,1;Database=none;User Id=none;Password=synthetic-not-a-password"';
/** The same string as Node's parser reads it out of `.env` (quotes removed). */
const DUMMY_CONNECTION_VALUE = DUMMY_CONNECTION.slice(1, -1);
/** A second unreachable target, standing for an inherited shell value pointing elsewhere. */
const OTHER_CONNECTION_VALUE = "Server=other.invalid,1;Database=none;User Id=none;Password=synthetic-other-password";

const results: { name: string; ok: boolean; detail?: string }[] = [];
function add(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok, detail });
}

/** A fresh scratch directory holding exactly `files`. */
function scratch(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "check-env-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

function withScratch<T>(files: Record<string, string>, work: (dir: string) => T): T {
  const dir = scratch(files);
  try {
    return work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs a script the way its npm script does, from `dir`, with `env` added. */
function runScript(dir: string, script: string, args: string[] = [], env: Record<string, string> = {}) {
  const clean: Record<string, string> = {};
  // Only what Node needs: no inherited configuration can leak into a case.
  for (const key of ["PATH", "HOME", "SystemRoot", "TEMP", "TMP"]) {
    const value = process.env[key];
    if (value !== undefined) clean[key] = value;
  }
  const result = spawnSync(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--env-file-if-exists=.env", script, ...args],
    { cwd: dir, env: { ...clean, ...env } as NodeJS.ProcessEnv, encoding: "utf8", timeout: 60_000 },
  );
  const output = `${result.stdout}${result.stderr}`;
  const firstLine = output.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
  return { status: result.status, output, firstLine };
}

/* --------------------------------------------------------- 1. the layout */

{
  const names = declaredNames(
    [
      "# EVENTS_DB_CONNECTION_STRING=commented",
      "  EVENTS_SESSION_SECRET = spaced",
      "export LOG_LEVEL=info",
      "EVENTS_PEOPLE_TABLE=",
      "not an assignment",
      "=no name",
      "1BAD=x",
      "EVENTS_DB_CONNECTION_STRING: Server=colon-form",
      "a.b-c=dotted",
      "NOTE:no-space-is-not-an-assignment",
    ].join("\r\n"),
  );
  add(
    "layout: declared names read every form Next.js loads (export, spaced, `KEY: value`, dotted) and skip comments",
    [...names].sort().join(",") === "1BAD,EVENTS_DB_CONNECTION_STRING,EVENTS_PEOPLE_TABLE,EVENTS_SESSION_SECRET,LOG_LEVEL,a.b-c",
    [...names].join(","),
  );

  add(
    "layout: the files Next.js could load are the three plus their .local forms",
    ALL_ENV_FILES.join(",") === ".env,.env.development,.env.production,.env.local,.env.development.local,.env.production.local",
  );

  const reasons = (files: Record<string, string>) =>
    withScratch(files, (dir) => envLayoutProblems(dir).map(envLayoutReason).join(" "));

  add("layout: no files at all is sound", reasons({}) === "");
  add(
    "layout: the documented three files are sound",
    reasons({
      ".env": `EVENTS_DB_CONNECTION_STRING=${DUMMY_CONNECTION}\nEVENTS_PEOPLE_TABLE=dbo.People\nEVENTS_FIXTURE_DATABASE=yes\n`,
      ".env.development": "EVENTS_AUTH_MODE=personas\nNEXT_PUBLIC_EVENTS_BASE_PATH=\nEVENTS_APP_BASE_URL=http://localhost:3000\n",
      ".env.production": "EVENTS_AUTH_MODE=iis\nNEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_EventsBoard\n",
    }) === "",
  );
  for (const file of [".env.local", ".env.development.local", ".env.production.local"]) {
    add(`layout: ${file} is refused, even empty`, reasons({ [file]: "" }) === `local_file_present:${file}`);
  }
  // Windows treats variable names case-insensitively, so Next.js would hand a
  // mode file's lower- or mixed-case spelling to the application as the real
  // setting. The guards compare without regard to case on every platform.
  for (const [file, spelling] of [
    [".env.development", "events_db_connection_string"],
    [".env.production", "Events_People_Db_Connection_String"],
    [".env.development", "events_people_table"],
    [".env.production", "events_fixture_database"],
  ] as const) {
    add(
      `layout: ${spelling} (another letter case) in ${file} is refused`,
      reasons({ [file]: `${spelling}=synthetic\n` }) === `shared_variable_in_mode_file:${file}:${spelling.toUpperCase()}`,
    );
  }
  withScratch(
    {
      ".env": "events_db_allow_reset=yes\nEVENTS_FIXTURE_DATABASE=yes\nevents_fixture_database=no\nevents_db_connection_string=lower\n",
    },
    (dir) => {
      add("files: a declaration is found in any letter case", fileDeclares(".env", "EVENTS_DB_ALLOW_RESET", dir) === true);
      add("files: a value spelled in one other letter case is read", fileValue(".env", "EVENTS_DB_CONNECTION_STRING", dir) === "lower");
      add(
        "files: a name spelled in two letter cases has no single value (Windows would merge them)",
        fileValue(".env", "EVENTS_FIXTURE_DATABASE", dir) === null,
      );
    },
  );
  // On a case-insensitive file system (macOS by default, Windows always),
  // Next.js opening `.env.local` opens `.ENV.Local` too; so does the guard.
  {
    const probe = scratch({ "CaseProbe": "" });
    const caseInsensitive = existsSync(join(probe, "caseprobe"));
    rmSync(probe, { recursive: true, force: true });
    if (caseInsensitive) {
      add("layout: .ENV.Local is refused on a case-insensitive file system", reasons({ ".ENV.Local": "" }) === "local_file_present:.env.local");
    }
  }
  for (const variable of ["EVENTS_DB_CONNECTION_STRING", "EVENTS_PEOPLE_DB_CONNECTION_STRING", "EVENTS_PEOPLE_TABLE", "EVENTS_FIXTURE_DATABASE"]) {
    for (const file of [".env.development", ".env.production"]) {
      add(
        `layout: ${variable} in ${file} is refused`,
        reasons({ [file]: `${variable}=synthetic\n` }) === `shared_variable_in_mode_file:${file}:${variable}`,
      );
    }
  }
  add(
    "layout: a database setting commented out in a mode file is fine",
    reasons({ ".env.production": "# EVENTS_DB_CONNECTION_STRING=synthetic\n" }) === "",
  );
  add(
    "layout: a reason names the file and the variable, never the value",
    !reasons({ ".env.development": "EVENTS_DB_CONNECTION_STRING=synthetic-secret-value\n" }).includes("synthetic-secret-value"),
  );
  add(
    "layout: fileDeclares answers presence, and false for a missing file",
    withScratch({ ".env": "EVENTS_FIXTURE_DATABASE=no\n" }, (dir) =>
      fileDeclares(".env", "EVENTS_FIXTURE_DATABASE", dir) === true &&
      fileDeclares(".env", "EVENTS_DB_ALLOW_RESET", dir) === false &&
      fileDeclares(".env.production", "EVENTS_FIXTURE_DATABASE", dir) === false,
    ),
  );
}

/* ------------------------------------------- 2. how the scripts load files */

{
  // `migrate --dry-run` connects to nothing, so it shows what the scripts load
  // without a database: it needs no connection string. The checks below read
  // the environment through a one-line script instead, with the same flags.
  const probe = join(tmpdir(), `check-env-probe-${process.pid}.mjs`);
  writeFileSync(
    probe,
    "process.stdout.write(JSON.stringify({ a: process.env.SYNTH_A ?? null, b: process.env.SYNTH_B ?? null, mode: process.env.EVENTS_AUTH_MODE ?? null }));\n",
  );
  try {
    const read = (files: Record<string, string>, env: Record<string, string> = {}) =>
      withScratch(files, (dir) => JSON.parse(runScript(dir, probe, [], env).output || "{}") as Record<string, string | null>);

    const loaded = read({
      ".env": "SYNTH_A=from-env\nSYNTH_B=from-env\n",
      ".env.development": "SYNTH_A=from-development\nEVENTS_AUTH_MODE=personas\n",
      ".env.production": "SYNTH_B=from-production\nEVENTS_AUTH_MODE=iis\n",
    });
    add(
      "scripts: load .env, and never .env.development or .env.production",
      loaded.a === "from-env" && loaded.b === "from-env" && loaded.mode === null,
      JSON.stringify(loaded),
    );
    const overridden = read({ ".env": "SYNTH_A=from-env\n" }, { SYNTH_A: "from-process" });
    add("scripts: the process environment wins over .env", overridden.a === "from-process", JSON.stringify(overridden));
  } finally {
    rmSync(probe, { force: true });
  }

  const dryRun = withScratch({}, (dir) => runScript(dir, MIGRATE, ["--dry-run"]));
  add("scripts: migrate --dry-run needs no env file and no connection", dryRun.status === 0, dryRun.firstLine);
}

/* ------------------------------------------- 3. the seed and reset guards */

{
  const DB = `EVENTS_DB_CONNECTION_STRING=${DUMMY_CONNECTION}\n`;
  const FIXTURE = "EVENTS_FIXTURE_DATABASE=yes\n";

  const cases: [string, Record<string, string>, string, string[], Record<string, string>, RegExp][] = [
    ["seed: refused when .env does not declare a fixture database", { ".env": DB }, SEED, [], {}, /needs \.env to declare EVENTS_FIXTURE_DATABASE=yes/],
    ["seed: refused when the declaration is only on the command line", { ".env": DB }, SEED, [], { EVENTS_FIXTURE_DATABASE: "yes" }, /needs \.env to declare/],
    ["seed: refused when .env declares it as anything but yes", { ".env": `${DB}EVENTS_FIXTURE_DATABASE=no\n` }, SEED, [], {}, /needs \.env to declare/],
    ["seed: refused when the shell says yes over a no in .env", { ".env": `${DB}EVENTS_FIXTURE_DATABASE=no\n` }, SEED, [], { EVENTS_FIXTURE_DATABASE: "yes" }, /needs \.env to declare/],
    ["seed: refused when the shell says yes over an empty declaration in .env", { ".env": `${DB}EVENTS_FIXTURE_DATABASE=\n` }, SEED, ["--reset"], { EVENTS_FIXTURE_DATABASE: "yes", EVENTS_DB_ALLOW_RESET: "yes" }, /needs \.env to declare/],
    ["seed: refused when the process says no over a yes in .env", { ".env": DB + FIXTURE }, SEED, [], { EVENTS_FIXTURE_DATABASE: "no" }, /needs \.env to declare/],
    ["reset: refused when the shell's connection string differs from the one in .env (Copilot, PR #60)", { ".env": DB + FIXTURE }, SEED, ["--reset"], { EVENTS_DB_CONNECTION_STRING: OTHER_CONNECTION_VALUE, EVENTS_DB_ALLOW_RESET: "yes" }, /will only use the EVENTS_DB_CONNECTION_STRING written in \.env/],
    ["seed: refused when the shell's connection string differs from the one in .env", { ".env": DB + FIXTURE }, SEED, [], { EVENTS_DB_CONNECTION_STRING: OTHER_CONNECTION_VALUE }, /will only use the EVENTS_DB_CONNECTION_STRING written in \.env/],
    ["seed: refused when .env declares a fixture database but no connection string, and the shell supplies one", { ".env": FIXTURE }, SEED, [], { EVENTS_DB_CONNECTION_STRING: OTHER_CONNECTION_VALUE }, /will only use the EVENTS_DB_CONNECTION_STRING written in \.env/],
    ["reset: the same connection string in the shell and .env passes on to the opt-in guard", { ".env": DB + FIXTURE }, SEED, ["--reset"], { EVENTS_DB_CONNECTION_STRING: DUMMY_CONNECTION_VALUE }, /db:reset needs EVENTS_DB_ALLOW_RESET=yes/],
    ["seed: refused when .env spells the fixture declaration in two letter cases", { ".env": `${DB}${FIXTURE}events_fixture_database=no\n` }, SEED, [], {}, /needs \.env to declare/],
    ["reset: refused when a mode file declares the opt-in in another letter case", { ".env": DB + FIXTURE, ".env.development": "events_db_allow_reset=yes\n" }, SEED, ["--reset"], { EVENTS_DB_ALLOW_RESET: "yes" }, /EVENTS_DB_ALLOW_RESET is set in \.env\.development/],
    ["migrate: refused with a lower-case database setting in a mode file", { ".env": DB, ".env.production": "events_db_connection_string=synthetic\n" }, MIGRATE, [], {}, /not in the supported layout/],
    ["db:check: refused with a mixed-case database setting in a mode file", { ".env": DB, ".env.development": "Events_People_Table=dbo.People\n" }, DB_CHECK, [], {}, /not in the supported layout/],
    ["seed: refused under NODE_ENV=production, declaration or not", { ".env": DB + FIXTURE }, SEED, [], { NODE_ENV: "production" }, /refuses to run with NODE_ENV=production/],
    ["reset: refused without a fixture declaration, opt-in or not", { ".env": DB }, SEED, ["--reset"], { EVENTS_DB_ALLOW_RESET: "yes" }, /db:reset needs \.env to declare/],
    ["reset: refused without the command-line opt-in", { ".env": DB + FIXTURE }, SEED, ["--reset"], {}, /db:reset needs EVENTS_DB_ALLOW_RESET=yes/],
    ...[".env", ".env.development", ".env.production"].map(
      (file) =>
        [
          `reset: refused when ${file} declares the opt-in`,
          file === ".env" ? { ".env": `${DB}${FIXTURE}EVENTS_DB_ALLOW_RESET=yes\n` } : { ".env": DB + FIXTURE, [file]: "EVENTS_DB_ALLOW_RESET=yes\n" },
          SEED,
          ["--reset"],
          { EVENTS_DB_ALLOW_RESET: "yes" },
          new RegExp(`EVENTS_DB_ALLOW_RESET is set in ${file.replace(/\./g, "\\.")}`),
        ] as [string, Record<string, string>, string, string[], Record<string, string>, RegExp],
    ),
    ["seed: refused with a stray .env.local", { ".env": DB + FIXTURE, ".env.local": "" }, SEED, [], {}, /not in the supported layout/],
    ["migrate: refused with a database setting in a mode file in `KEY: value` form", { ".env": DB, ".env.development": `EVENTS_DB_CONNECTION_STRING: ${DUMMY_CONNECTION}\n` }, MIGRATE, [], {}, /not in the supported layout/],
    ["seed --status: refused with a database setting in a mode file", { ".env": DB, ".env.development": DB }, SEED, ["--status"], {}, /not in the supported layout/],
    ["migrate: refused with a stray .env.production.local", { ".env": DB, ".env.production.local": "" }, MIGRATE, [], {}, /not in the supported layout/],
    ["migrate --status: refused with a database setting in a mode file", { ".env": DB, ".env.production": "EVENTS_PEOPLE_TABLE=dbo.People\n" }, MIGRATE, ["--status"], {}, /not in the supported layout/],
    ["db:check: refused with a stray .env.development.local", { ".env": DB, ".env.development.local": "" }, DB_CHECK, [], {}, /not in the supported layout/],
  ];

  for (const [name, files, script, args, env, expected] of cases) {
    const result = withScratch(files, (dir) => runScript(dir, script, args, env));
    add(
      `${name} -- before any connection`,
      result.status === 2 && expected.test(result.output) && !/ESOCKET|ENOTFOUND|ETIMEOUT|Failed to connect|ConnectionError/.test(result.output) &&
        !result.output.includes("synthetic-not-a-password") && !result.output.includes("synthetic-other-password") &&
        !result.output.includes("other.invalid") && !result.output.includes("synthetic.invalid"),
      `exit ${result.status}: ${result.firstLine}`,
    );
  }
}

/* ------------------------------------------------------------------ 4. Git */

{
  const git = (args: string[]) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  const real = [".env", ".env.development", ".env.production", ".env.local", ".env.development.local", ".env.production.local", ".env.test"];
  const ignored = git(["check-ignore", "--no-index", ...real]);
  const ignoredNames = ignored.stdout.split("\n").filter((line) => line !== "");
  add("git: every real env file name is ignored", ignoredNames.sort().join(",") === [...real].sort().join(","), ignoredNames.join(","));

  const templates = [".env.example", ".env.development.example", ".env.production.example"];
  const notIgnored = git(["check-ignore", "--no-index", ...templates]);
  add("git: the three templates are not ignored", notIgnored.stdout.trim() === "", notIgnored.stdout.trim());

  const tracked = git(["ls-files", "--cached", "--others", "--exclude-standard", "--", ".env*"]);
  // A file deleted from the working tree but not yet from the index (an
  // uncommitted removal) is not counted: the next commit drops it.
  const trackedNames = tracked.stdout
    .split("\n")
    .filter((line) => line !== "" && existsSync(join(ROOT, line)))
    .sort();
  add(
    "git: exactly the three templates are tracked or addable -- no real env file, no old deployment template",
    trackedNames.join(",") === [...templates].sort().join(","),
    trackedNames.join(","),
  );
}

/* ---------------------------------------------------------------- report */

let failed = 0;
for (const result of results) {
  if (!result.ok) failed += 1;
  console.log(`${result.ok ? "  ok  " : "FAIL  "}${result.name}${result.ok || result.detail === undefined ? "" : `  (${result.detail})`}`);
}
console.log(`check:env -- ${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 ? 0 : 1);
