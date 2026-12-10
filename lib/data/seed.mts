/**
 * Development fixtures for the SQL database. A CLI, not part of the application.
 *
 *   npm run db:seed     # insert the fixtures into an empty application schema
 *   npm run db:reset    # clear this application's domain data, then re-seed
 *   npm run db:seed -- --status    # read-only: what is in our tables right now
 *
 * It lives under `lib/data/` for the same reason `migrate.mts` does: that
 * directory is a scan root of `npm run check:tsql`, so every statement written
 * here is held to the SQL Server 2008 R2 feature floor *and* to the ownership
 * rules that keep this project's writes inside its own tables.
 *
 * The application does not use any of this. It reads and writes SQL through
 * `lib/db.ts`, which has no reset and is not meant to grow one -- product
 * persistence and database administration are different jobs. Nothing in `app/`,
 * `components/` or `lib/*.ts` imports this module, which `npm run lint` now
 * enforces (see `eslint.config.mjs`), so no request -- starting the server,
 * loading the board, viewing an event, registering, approving -- can reach the
 * code below. There is no HTTP route that resets anything either; the opt-in
 * below is stated at the moment of the reset, which is exactly what a web
 * request cannot do. A reset happens because somebody typed the command and
 * supplied the opt-in, or it does not happen.
 *
 * THE SHARED DATABASE. This runs against an organizational database full of
 * tables that are not ours, with an account that holds `db_owner`. Every
 * safeguard is therefore application-side:
 *
 *   - the five tables a reset clears are written out as string constants. There
 *     is no `LIKE 'Events_%'` sweep, no catalog lookup, and no table name that
 *     is ever computed -- a dynamic name would also trip this project's own
 *     `check:tsql` ownership rule, which is the point of having it;
 *   - `Events_SchemaMigrations` is not one of them, and no statement here
 *     changes it. It is read -- the row counts report it, and a reset checks it
 *     is the same afterwards -- but never written, because wiping it would make
 *     the schema state unknowable;
 *   - nothing here issues DDL. It cannot create, alter or drop anything;
 *   - seed and reset both need `.env` to declare the target a disposable
 *     fixture database (`EVENTS_FIXTURE_DATABASE=yes`, M15), and reset also
 *     needs an opt-in stated on the command line. None of these is the
 *     connection string.
 *
 * Written to the SQL Server 2008 R2 feature floor and statically enforced;
 * runtime execution has been verified against Azure SQL DEV only.
 */

import sql from "mssql";
import type { ConnectionPool, Transaction } from "mssql";

import {
  ALL_ENV_FILES,
  SHARED_ENV_FILE,
  describeEnvLayoutProblems,
  envLayoutProblems,
  fileDeclares,
  fileValue,
} from "../envFiles.ts";
import { createRedactor } from "./redact.mts";

/**
 * Duplicated from `lib/data/client.ts` rather than imported, because that
 * module is `server-only` and a bare-Node process cannot resolve it.
 */
const CONNECTION_STRING_VAR = "EVENTS_DB_CONNECTION_STRING";

/**
 * The second of the two guards a reset needs, and the one that has to be
 * supplied deliberately.
 *
 * Presence is not enough: the value must be exactly `yes`. Someone who sets
 * `EVENTS_DB_ALLOW_RESET=false` is trying to turn this *off*, and a
 * presence-only check would read that as permission.
 *
 * It belongs on the command line, and **not** in any env file: a value parked
 * in one would pre-authorise every future reset and turn the guard into a
 * one-time setup step. That is not left to discipline -- reset reads every env
 * file Next.js could load and refuses outright if the variable is declared in
 * any of them, because Node merges `.env` into `process.env` and keeps no
 * record of where a variable came from.
 */
const RESET_OPT_IN_VAR = "EVENTS_DB_ALLOW_RESET";
const RESET_OPT_IN_VALUE = "yes";

/**
 * The first guard seed and reset need (M15): `.env` has to say that the
 * Events database it points at is a disposable fixture database.
 *
 * It replaces the role `NODE_ENV=production` in the env file used to play.
 * That line protected only the hosts whose file carried it, and the three-file
 * layout keeps `NODE_ENV` out of the files altogether, so an organizational
 * database would otherwise be guarded by the reset opt-in alone. The default
 * is now refusal: a database is fixture data only where somebody wrote so.
 *
 * Two conditions, both required:
 *
 *   - the value in the environment is exactly `yes` (presence is not enough --
 *     `=no` is somebody saying no);
 *   - `.env` itself declares it. It describes the database, so it lives beside
 *     the connection string, and a value typed into the shell for one command
 *     does not count: that would make the declaration a per-command opt-in,
 *     which is what the reset guard already is.
 *
 * A mode file may not set it either; `lib/envFiles.ts` refuses that layout
 * before this guard is reached.
 */
const FIXTURE_DECLARATION_VAR = "EVENTS_FIXTURE_DATABASE";
const FIXTURE_DECLARATION_VALUE = "yes";

/** The env files that declare the reset opt-in, which none may. */
function envFilesDeclaringOptIn(): string[] {
  // An unreadable file counts as declaring it: this decides a guard, and the
  // safe answer to "cannot tell" is to refuse.
  return ALL_ENV_FILES.filter((file) => fileDeclares(file, RESET_OPT_IN_VAR) !== false);
}

/* -------------------------------------------------------------- the tables */

/**
 * Everything this tool may touch, and the order a reset must delete in.
 *
 * Child before parent, because every foreign key in `migrations/0001` is
 * `ON DELETE NO ACTION` -- deliberately, so that a forgotten cleanup fails
 * loudly instead of silently cascading. Registrations, co-hosts and invites all
 * point at both events and users; events point at users.
 *
 * `Events_SchemaMigrations` is absent on purpose and must stay absent.
 */
const DOMAIN_TABLES = [
  "Events_Registrations",
  "Events_EventCoHosts",
  "Events_EventInvites",
  "Events_Events",
  "Events_Users",
] as const;

/**
 * One `DELETE` per table, each naming its table as a literal.
 *
 * Written out rather than generated from the list above. A generated
 * DELETE with the table name interpolated would read identically to a human
 * and would be exactly the dynamically-targeted destructive SQL the
 * shared-database rules forbid -- and `check:tsql` would reject it, because
 * it could no longer see which table was being emptied.
 *
 * The order here is `DOMAIN_TABLES`, and `assertAllowlistMatchesStatements()`
 * below proves it -- run before any destructive work, so the two lists cannot
 * drift into disagreeing about what a reset clears.
 */
const DELETE_STATEMENTS = [
  `DELETE FROM dbo.Events_Registrations;`,
  `DELETE FROM dbo.Events_EventCoHosts;`,
  `DELETE FROM dbo.Events_EventInvites;`,
  `DELETE FROM dbo.Events_Events;`,
  `DELETE FROM dbo.Events_Users;`,
] as const;

/**
 * The event-side lock **both commands take before touching anything else.**
 *
 * `TABLOCKX` because a reset clears every event, so there is no single row to
 * lock; `HOLDLOCK` so it is held to the end of the transaction rather than the
 * end of the statement, which is the whole point -- a lock released early would
 * let a seat claim slip in between this and the deletes and restore the cycle.
 *
 * Taken first by `reset` *and* by `seed`, which is what puts every writer in
 * this application on one lock order: the event side, then whatever references
 * it. `lib/data/seats.ts` does the same for one row with `UPDLOCK, ROWLOCK`.
 * Two writers that agree on the order cannot form a cycle, so this is also the
 * whole of the deadlock story here -- there is no application lock and no
 * second mutex to keep in step with it.
 *
 * Both hints predate SQL Server 2008 R2. The isolation level is untouched.
 */
const LOCK_EVENTS_TABLE = `
SELECT COUNT(*) AS Locked
FROM   dbo.Events_Events WITH (TABLOCKX, HOLDLOCK);
`;

/**
 * Proves the destructive statements are exactly the allowlist, in order.
 *
 * Two lists describing one thing will drift eventually, and the failure is
 * quiet: `DOMAIN_TABLES` is what the operator is *shown* as the scope of a
 * reset, while `DELETE_STATEMENTS` is what actually runs. A drift would make
 * the printed scope a lie about a destructive operation on a shared database.
 *
 * The regex is deliberately strict -- `DELETE FROM dbo.<Table>;` and nothing
 * else -- so a statement that grew a `WHERE`, a second table or an interpolated
 * name fails here rather than executing.
 *
 * Called from `main()` before any command runs, so `db:seed` and `--status`
 * check it too: a drift is a programming error and there is no reading of it
 * under which the tool should carry on.
 */
function assertAllowlistMatchesStatements(): void {
  const targets = DELETE_STATEMENTS.map((statement) => {
    const match = /^DELETE FROM dbo\.([A-Za-z0-9_]+);$/.exec(statement.trim());
    return match === null ? null : match[1];
  });

  const agrees =
    targets.length === DOMAIN_TABLES.length &&
    targets.every((target, index) => target === DOMAIN_TABLES[index]);

  if (!agrees) {
    throw new SeedError(
      `The reset allowlist and the reset statements disagree.\n\n` +
        `  allowlist:  ${DOMAIN_TABLES.join(", ")}\n` +
        `  statements: ${targets.map((t) => t ?? "<unrecognised>").join(", ")}\n\n` +
        `  These two lists describe the same thing and one of them has moved. ` +
        `Nothing was\n  run. Fix lib/data/seed.mts before using this tool ` +
        `again.`,
      2,
    );
  }
}

const INSERT_USER = `
INSERT INTO dbo.Events_Users
    (Id, Name, Email, Title, Role, Initials, Accent)
VALUES
    (@id, @name, @email, @title, @role, @initials, @accent);
`;

const INSERT_EVENT = `
INSERT INTO dbo.Events_Events
    (Id, Title, Summary, Description, StartsAt, EndsAt, LocationKind,
     LocationVenue, LocationAddress, LocationUrl, LocationPlatform,
     Category, Accent, Capacity, Access, Status, OrganizerId,
     CreatedAt, UpdatedAt)
VALUES
    (@id, @title, @summary, @description, @startsAt, @endsAt, @locationKind,
     @locationVenue, @locationAddress, @locationUrl, @locationPlatform,
     @category, @accent, @capacity, @access, @status, @organizerId,
     @createdAt, @updatedAt);
`;

const INSERT_REGISTRATION = `
INSERT INTO dbo.Events_Registrations
    (Id, EventId, UserId, Status, Message, CreatedAt, UpdatedAt,
     DecidedBy, DecidedAt)
VALUES
    (@id, @eventId, @userId, @status, @message, @createdAt, @updatedAt,
     @decidedBy, @decidedAt);
`;

const INSERT_COHOST = `
INSERT INTO dbo.Events_EventCoHosts (EventId, UserId)
VALUES (@eventId, @userId);
`;

const INSERT_INVITE = `
INSERT INTO dbo.Events_EventInvites (EventId, UserId)
VALUES (@eventId, @userId);
`;

/**
 * Does our schema exist yet? Read-only, and it names only our own tables.
 *
 * Asked before anything else so that running this before `db:migrate` produces
 * a sentence rather than a driver error about an invalid object name.
 */
const TABLES_EXIST = `
SELECT
    OBJECT_ID(N'dbo.Events_Users', N'U')            AS Users,
    OBJECT_ID(N'dbo.Events_Events', N'U')           AS Events,
    OBJECT_ID(N'dbo.Events_Registrations', N'U')    AS Registrations,
    OBJECT_ID(N'dbo.Events_EventCoHosts', N'U')     AS CoHosts,
    OBJECT_ID(N'dbo.Events_EventInvites', N'U')     AS Invites,
    OBJECT_ID(N'dbo.Events_SchemaMigrations', N'U') AS Migrations;
`;

/**
 * What is in our tables. One round trip, and the migration count rides along so
 * every report can show that the history is still intact.
 */
const COUNT_ROWS = `
SELECT
    (SELECT COUNT(*) FROM dbo.Events_Users)            AS Users,
    (SELECT COUNT(*) FROM dbo.Events_Events)           AS Events,
    (SELECT COUNT(*) FROM dbo.Events_Registrations)    AS Registrations,
    (SELECT COUNT(*) FROM dbo.Events_EventCoHosts)     AS CoHosts,
    (SELECT COUNT(*) FROM dbo.Events_EventInvites)     AS Invites,
    (SELECT COUNT(*) FROM dbo.Events_SchemaMigrations) AS Migrations;
`;

/* ------------------------------------------------------------------- errors */

/** Something the operator can fix. Reported as a message, never a stack. */
class SeedError extends Error {
  readonly exitCode: number;

  /** 2 for configuration or authorisation, 1 for a refusal or a failure. */
  constructor(message: string, exitCode: 1 | 2) {
    super(message);
    this.name = "SeedError";
    this.exitCode = exitCode;
  }
}

/** Whatever the driver threw, reduced to fields that are safe to show. */
function describeError(error: unknown, redact: (text: string) => string): string {
  if (!(error instanceof Error)) return redact(String(error));

  const parts = [`${error.name}: ${redact(error.message)}`];

  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") parts.push(`code=${code}`);

  const original = (error as { originalError?: unknown }).originalError;
  if (original instanceof Error) parts.push(`cause: ${redact(original.message)}`);

  return parts.join(" | ");
}

/* ----------------------------------------------------------------- fixtures */

/**
 * The fixture types, taken from `lib/seed.ts` itself.
 *
 * `typeof import(...)` is a type-level query: it is erased entirely, so nothing
 * here resolves a module at runtime. Deriving the types this way rather than
 * importing them from `lib/types.ts` keeps the whole of this file's knowledge of
 * the fixtures flowing through one place.
 */
type SeedModule = typeof import("../seed");
type User = SeedModule["SEED_USERS"][number];
type EventRecord = ReturnType<SeedModule["createSeedEvents"]>[number];
type Registration = ReturnType<SeedModule["createSeedRegistrations"]>[number];

/** An `(EventId, UserId)` pair, which is all either junction table holds. */
type Membership = { eventId: string; userId: string };

type Fixtures = {
  users: User[];
  events: EventRecord[];
  registrations: Registration[];
  coHosts: Membership[];
  invites: Membership[];
};

/**
 * The application's own fixtures, flattened for SQL.
 *
 * `lib/seed.ts` is the single definition of this data and stays that way: there
 * is no second copy here, so the board a developer sees and the rows in the
 * database cannot describe different events.
 *
 * The import is dynamic and its specifier is computed, which is what lets this
 * work with no change to `tsconfig.json`. Node needs the real `.ts` extension to
 * resolve the file; TypeScript refuses a written `.ts` extension unless
 * `allowImportingTsExtensions` is on. Building the URL at runtime hides the
 * extension from TypeScript, and the cast hands the types straight back -- so
 * this is still fully type-checked, not an `any`.
 *
 * Note that the fixtures' timestamps are computed relative to now, by design:
 * `lib/seed.ts` spreads events across past, present and future so the board is
 * worth looking at whenever it is built. Ids are fixed; timestamps are not, so
 * a reset deliberately produces a fresh spread rather than restoring the
 * timestamps a previous seed happened to write.
 */
async function loadFixtures(): Promise<Fixtures> {
  const seed = (await import(
    new URL("../seed.ts", import.meta.url).href
  )) as SeedModule;

  const events = seed.createSeedEvents();

  return {
    users: seed.SEED_USERS,
    events,
    registrations: seed.createSeedRegistrations(),
    // `coHostIds` and `invitedUserIds` are arrays on the event; the schema has
    // no array type and the floor has no way to split one, so each element
    // becomes a row. Order is not preserved because nothing depends on it.
    coHosts: events.flatMap((event) =>
      event.coHostIds.map((userId) => ({ eventId: event.id, userId })),
    ),
    invites: events.flatMap((event) =>
      event.invitedUserIds.map((userId) => ({ eventId: event.id, userId })),
    ),
  };
}

/* ------------------------------------------------------------------ binding */

/**
 * An optional field, as SQL sees it.
 *
 * The domain model marks absent values by leaving the property off -- see
 * `parseLocation()` in `lib/eventInput.ts`, which deletes the fields a location
 * kind does not use, and the registration write path, which clears `message`,
 * `decidedBy` and `decidedAt` to `undefined` when a withdrawn row is revived.
 * `undefined` is converted here rather than left to the driver, so what reaches
 * the column is an explicit SQL NULL and not whichever behaviour `mssql`
 * happens to have.
 */
function orNull<T>(value: T | undefined): T | null {
  return value ?? null;
}

/** An ISO timestamp as a bound `datetime2(3)`, or NULL when there is none. */
function orNullDate(value: string | undefined): Date | null {
  return value === undefined ? null : new Date(value);
}

type Counts = {
  Users: number;
  Events: number;
  Registrations: number;
  CoHosts: number;
  Invites: number;
  Migrations: number;
};

/** The five domain tables, in the order a report should list them. */
const COUNT_KEYS = [
  "Users",
  "Events",
  "Registrations",
  "CoHosts",
  "Invites",
] as const;

async function readCounts(runner: ConnectionPool | Transaction): Promise<Counts> {
  const result = await runner.request().query<Counts>(COUNT_ROWS);
  return result.recordset[0];
}

/**
 * Writes every fixture row. The one and only insert path.
 *
 * `db:seed` and `db:reset` both come through here, so a reset cannot produce
 * different data from a fresh seed -- which is the failure a second
 * implementation would eventually cause.
 *
 * Users first, then events, then everything that points at both. That order is
 * the foreign keys read forwards.
 *
 * One statement per row: 48 round trips inside a single transaction, which is
 * about a second against Azure SQL. A multi-row `VALUES` constructor is at the
 * floor and would be fewer trips, but it makes the parameter names positional
 * and buys nothing at this size.
 */
async function insertFixtures(
  transaction: Transaction,
  fixtures: Fixtures,
): Promise<void> {
  for (const user of fixtures.users) {
    await transaction
      .request()
      .input("id", sql.UniqueIdentifier, user.id)
      .input("name", sql.NVarChar(200), user.name)
      .input("email", sql.NVarChar(320), user.email)
      .input("title", sql.NVarChar(200), user.title)
      .input("role", sql.NVarChar(16), user.role)
      .input("initials", sql.NVarChar(8), user.initials)
      .input("accent", sql.NVarChar(16), user.accent)
      .query(INSERT_USER);
  }

  for (const event of fixtures.events) {
    await transaction
      .request()
      .input("id", sql.UniqueIdentifier, event.id)
      .input("title", sql.NVarChar(sql.MAX), event.title)
      .input("summary", sql.NVarChar(sql.MAX), event.summary)
      .input("description", sql.NVarChar(sql.MAX), event.description)
      .input("startsAt", sql.DateTime2(3), new Date(event.startsAt))
      .input("endsAt", sql.DateTime2(3), new Date(event.endsAt))
      .input("locationKind", sql.NVarChar(16), event.location.kind)
      .input("locationVenue", sql.NVarChar(sql.MAX), orNull(event.location.venue))
      .input("locationAddress", sql.NVarChar(sql.MAX), orNull(event.location.address))
      .input("locationUrl", sql.NVarChar(sql.MAX), orNull(event.location.url))
      .input("locationPlatform", sql.NVarChar(sql.MAX), orNull(event.location.platform))
      .input("category", sql.NVarChar(16), event.category)
      .input("accent", sql.NVarChar(16), event.accent)
      // Already `number | null` in the domain: null *is* "unlimited", not a
      // missing value, so it is passed through rather than defaulted.
      .input("capacity", sql.Int, event.capacity)
      .input("access", sql.NVarChar(16), event.access)
      .input("status", sql.NVarChar(16), event.status)
      .input("organizerId", sql.UniqueIdentifier, event.organizerId)
      .input("createdAt", sql.DateTime2(3), new Date(event.createdAt))
      .input("updatedAt", sql.DateTime2(3), new Date(event.updatedAt))
      .query(INSERT_EVENT);
  }

  for (const registration of fixtures.registrations) {
    await transaction
      .request()
      .input("id", sql.UniqueIdentifier, registration.id)
      .input("eventId", sql.UniqueIdentifier, registration.eventId)
      .input("userId", sql.UniqueIdentifier, registration.userId)
      .input("status", sql.NVarChar(16), registration.status)
      .input("message", sql.NVarChar(sql.MAX), orNull(registration.message))
      .input("createdAt", sql.DateTime2(3), new Date(registration.createdAt))
      .input("updatedAt", sql.DateTime2(3), new Date(registration.updatedAt))
      .input("decidedBy", sql.UniqueIdentifier, orNull(registration.decidedBy))
      .input("decidedAt", sql.DateTime2(3), orNullDate(registration.decidedAt))
      .query(INSERT_REGISTRATION);
  }

  for (const coHost of fixtures.coHosts) {
    await transaction
      .request()
      .input("eventId", sql.UniqueIdentifier, coHost.eventId)
      .input("userId", sql.UniqueIdentifier, coHost.userId)
      .query(INSERT_COHOST);
  }

  for (const invite of fixtures.invites) {
    await transaction
      .request()
      .input("eventId", sql.UniqueIdentifier, invite.eventId)
      .input("userId", sql.UniqueIdentifier, invite.userId)
      .query(INSERT_INVITE);
  }
}

/* -------------------------------------------------------------- transaction */

/**
 * Runs `work` in a transaction, all of it or none of it.
 *
 * The same defensive shape as `migrate.mts`: the server can abort a transaction
 * on its own, after which rolling back again throws, and the `rollback` event is
 * how we know that happened.
 */
async function inTransaction<T>(
  pool: ConnectionPool,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  const transaction = new sql.Transaction(pool);

  let abortedByServer = false;
  transaction.on("rollback", () => {
    abortedByServer = true;
  });

  await transaction.begin();

  try {
    const result = await work(transaction);
    // From here until `commit()` resolves, the outcome is genuinely unknown: a
    // connection lost after the server commits and before the acknowledgement
    // arrives looks exactly like a commit that never happened.
    phase = "committing";
    await transaction.commit();
    return result;
  } catch (error) {
    // Only the pre-commit failure can be rolled back to a known state. A commit
    // that threw is already past that, and rolling back on top of it would tell
    // us nothing -- so the phase is left saying so.
    if (phase === "in-transaction") {
      if (abortedByServer) {
        phase = "rolled-back";
      } else {
        try {
          await transaction.rollback();
          phase = "rolled-back";
        } catch {
          // Left as `in-transaction`: the rollback was attempted and its
          // outcome is unknown, which is not the same as rolled back.
        }
      }
    }
    throw error;
  }
}

/* ------------------------------------------------------------------- guards */

/**
 * The env files have to be in the supported layout (`lib/envFiles.ts`), or
 * this script and the application could be pointed at different databases.
 * Checked for every command, `--status` included, since all of them connect.
 */
function requireEnvLayout(): void {
  const problems = envLayoutProblems();
  if (problems.length > 0) throw new SeedError(describeEnvLayoutProblems(problems), 2);
}

/**
 * Neither command may run against a production database. Seeding one with
 * demonstration data is as unwelcome as clearing it.
 *
 * Kept from before M15 as a second line: the env files no longer set
 * `NODE_ENV`, but a shell or service that does still stops both commands.
 */
function refuseInProduction(command: string): void {
  if (process.env.NODE_ENV === "production") {
    throw new SeedError(
      `${command} refuses to run with NODE_ENV=production.\n` +
        `  These fixtures are development data and this tool has no business ` +
        `pointing at a production database.`,
      2,
    );
  }
}

/**
 * Seed and reset both need `.env` to declare a fixture database. The value is
 * not echoed back, for the same reason as the reset opt-in's.
 */
function requireFixtureDeclaration(command: string): void {
  // The file's own value decides, not `process.env`: `--env-file` never
  // overrides a variable the shell already set, so a shell `yes` would
  // otherwise outvote a `.env` that says `no`. The process value must agree
  // too, so a shell `no` is not outvoted by the file either.
  const inFile = fileValue(SHARED_ENV_FILE, FIXTURE_DECLARATION_VAR);
  const inProcess = process.env[FIXTURE_DECLARATION_VAR];
  const declared =
    typeof inFile === "string" &&
    inFile.trim() === FIXTURE_DECLARATION_VALUE &&
    inProcess !== undefined &&
    inProcess.trim() === FIXTURE_DECLARATION_VALUE;
  if (declared) {
    requireDeclaredConnection(command);
    return;
  }

  throw new SeedError(
    `${command} needs ${SHARED_ENV_FILE} to declare ` +
      `${FIXTURE_DECLARATION_VAR}=${FIXTURE_DECLARATION_VALUE}.\n\n` +
      `  These fixtures are development data. They may be written only to a ` +
      `database that\n  has been declared disposable, and the declaration ` +
      `lives in ${SHARED_ENV_FILE}, beside\n  ${CONNECTION_STRING_VAR}, so it ` +
      `always describes the database that string points at.\n\n` +
      `  Add the line to ${SHARED_ENV_FILE} only if that database is a ` +
      `disposable fixture\n  database. Never add it where ${SHARED_ENV_FILE} ` +
      `points at an organizational DEV, QA or\n  Production database: there ` +
      `it is the only thing standing between this command\n  and the ` +
      `organization's data. A value set on the command line does not count.`,
    2,
  );
}

/**
 * The declaration describes the connection string beside it in `.env`, so
 * that is the only one seed and reset may use. `--env-file` never overrides a
 * variable the shell already set: an inherited `EVENTS_DB_CONNECTION_STRING`
 * would otherwise be used under a fixture database's declaration. Refused
 * before any connection, and neither value is shown -- not even whether they
 * look alike.
 */
function requireDeclaredConnection(command: string): void {
  const declared = fileValue(SHARED_ENV_FILE, CONNECTION_STRING_VAR);
  const effective = process.env[CONNECTION_STRING_VAR];
  if (typeof declared === "string" && declared.trim() !== "" && effective === declared) return;

  throw new SeedError(
    `${command} will only use the ${CONNECTION_STRING_VAR} written in ` +
      `${SHARED_ENV_FILE}, beside\n  ${FIXTURE_DECLARATION_VAR}, and this ` +
      `process has a different one (or ${SHARED_ENV_FILE} has none).\n\n` +
      `  A value set in the shell outranks ${SHARED_ENV_FILE}, so the ` +
      `declaration would\n  describe a database this command is not about ` +
      `to touch. Unset it in the shell\n  (\`unset ${CONNECTION_STRING_VAR}\`) ` +
      `and run the command again. The values are not shown.`,
    2,
  );
}

/**
 * The second guard, required only by reset because only reset destroys
 * anything. Being able to connect is not permission to empty the tables.
 *
 * The value is never echoed back -- saying what was found invites pasting a
 * connection-adjacent value into a terminal, and the operator knows what they
 * set.
 */
function requireResetOptIn(): void {
  // The opt-in must be stated for *this* invocation, so a value parked in an
  // env file is refused before the value itself is even considered. Node loads
  // `.env` into `process.env` and keeps no record of where a variable came
  // from, so the files are the thing that has to be asked.
  const parked = envFilesDeclaringOptIn();
  if (parked.length > 0) {
    throw new SeedError(
      `${RESET_OPT_IN_VAR} is set in ${parked.join(", ")}, and reset will not accept ` +
        `that.\n\n` +
        `  The opt-in has to mean "empty the database now", which a value ` +
        `sitting in a file\n  cannot: it would pre-authorise every future ` +
        `reset, including the ones nobody\n  meant to run. Remove the line ` +
        `(or comment it out) and state the intent on the\n  command line ` +
        `instead:\n\n` +
        `      ${RESET_OPT_IN_VAR}=${RESET_OPT_IN_VALUE} npm run db:reset\n\n` +
        `  ${SHARED_ENV_FILE} is still where ${CONNECTION_STRING_VAR} belongs. It is ` +
        `only this one\n  variable that may not live in an env file.`,
      2,
    );
  }

  const value = process.env[RESET_OPT_IN_VAR];
  if (value === undefined || value.trim() !== RESET_OPT_IN_VALUE) {
    throw new SeedError(
      `db:reset needs ${RESET_OPT_IN_VAR}=${RESET_OPT_IN_VALUE}.\n\n` +
        `  Reset deletes every row this application owns. Being able to reach ` +
        `the database\n  is not authorisation to empty it, so the intent has to ` +
        `be stated:\n\n` +
        `      ${RESET_OPT_IN_VAR}=${RESET_OPT_IN_VALUE} npm run db:reset\n\n` +
        `  Supply it on the command line. It may not be set in an env file: a ` +
        `value parked\n  there would pre-authorise every future reset, which ` +
        `is the opposite of what this\n  guard is for, and is refused ` +
        `separately.`,
      2,
    );
  }
}

/** Our schema has to exist before either command has anything to do. */
async function requireSchema(pool: ConnectionPool): Promise<void> {
  const result = await pool
    .request()
    .query<Record<string, number | null>>(TABLES_EXIST);
  const row = result.recordset[0];

  const missing = Object.entries(row)
    .filter(([, objectId]) => objectId == null)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new SeedError(
      `The application schema is not present (missing: ${missing.join(", ")}).\n` +
        `  Run \`npm run db:migrate\` first.`,
      2,
    );
  }
}

/* ----------------------------------------------------------------- commands */

/**
 * How far the process got, so a failure can say what is actually known -- and
 * only what is actually known.
 *
 * Without this the one catch in `main` asserted "Rolled back; the database is
 * as it was." for every failure, including one thrown *after* a transaction had
 * committed. Reading the row counts back is what made that reachable: it runs
 * after the commit, and a dropped connection there would have reported 48
 * inserted rows as nothing.
 *
 * Two of these five states are uncertainty, and they exist because the
 * uncertainty is real:
 *
 *   - `committing` -- the commit was sent and the answer never arrived. The
 *     server may have committed it; the client cannot tell. Claiming either
 *     outcome here would be a guess dressed as a fact.
 *   - `in-transaction` -- the work failed and the rollback could not be
 *     confirmed. A rollback that was *attempted* is not a rollback that
 *     *happened*, and only the confirmed case earns `rolled-back`.
 */
type Phase =
  | "read-only"
  | "in-transaction"
  | "rolled-back"
  | "committing"
  | "committed";

let phase: Phase = "read-only";

/** Where an operator should look when this tool cannot say. */
const INSPECT = "Run `npm run db:seed -- --status` to see what is there.";

/**
 * What a failure in each phase is allowed to claim.
 *
 * The reassuring sentence appears exactly once, against the one state that has
 * earned it. An operator told the database is unchanged, when it has just been
 * emptied and refilled, will act on that.
 */
const OUTCOME: Record<Phase, string> = {
  "read-only": "Nothing was written -- this command only reads.",
  "in-transaction":
    "The transaction was open and the rollback could not be confirmed, so the " +
    `database may or may not have changed. ${INSPECT}`,
  "rolled-back": "Rolled back; the database is as it was.",
  committing:
    "The commit was sent but never acknowledged, so the database may or may " +
    `not have changed. ${INSPECT}`,
  committed:
    "This failed AFTER the write was committed, so the database HAS changed. " +
    INSPECT,
};

function reportCounts(counts: Counts): void {
  for (const key of COUNT_KEYS) {
    console.log(`    ${key.padEnd(15)} ${String(counts[key]).padStart(4)}`);
  }
  console.log(
    `    ${"(migrations)".padEnd(15)} ${String(counts.Migrations).padStart(4)}` +
      `   -- history, never touched by seed or reset`,
  );
}

async function status(pool: ConnectionPool): Promise<number> {
  await requireSchema(pool);
  console.log(`db:seed --status\n\n  rows in this application's tables:`);
  reportCounts(await readCounts(pool));
  console.log("");
  return 0;
}

/**
 * Insert the fixtures, but only into an empty schema.
 *
 * The emptiness check runs inside the transaction that would do the inserting,
 * so there is no window between deciding the tables are empty and filling them.
 * A refusal is thrown from inside, which rolls back a transaction that has
 * written nothing -- seed never deletes or overwrites, whatever it finds.
 */
async function seed(pool: ConnectionPool, fixtures: Fixtures): Promise<number> {
  await requireSchema(pool);
  console.log(`db:seed\n`);

  phase = "in-transaction";
  await inTransaction(pool, async (transaction) => {
    // The event side first, before reading or writing anything that references
    // it -- the same ordering rule `reset` below follows and `lib/data/seats.ts`
    // follows for one row. Seeding inserts users before it inserts events, so
    // this looks unnecessary, and that is exactly the problem it fixes: without
    // it, seed is the only writer in the system that takes its locks in a
    // different order from everybody else.
    //
    // Concretely, against a concurrent `db:reset`: seed would hold its new
    // `Events_Users` rows and wait for `Events_Events` to insert into, while
    // reset held `Events_Events` and waited on those same user rows to delete
    // them. That is a cycle, and SQL Server resolves it by killing one of them.
    //
    // Taking this lock first means one of the two runs to the end while the
    // other waits at its first statement holding nothing, and then does the
    // right thing with what it finds: a seed that waited finds the tables
    // occupied and refuses, a reset that waited clears them and refills.
    // Neither is a deadlock and neither is a half-written database.
    //
    // It also makes the emptiness check below stronger than it was: no other
    // writer can create an event between the count and the inserts.
    await transaction.request().query(LOCK_EVENTS_TABLE);

    const counts = await readCounts(transaction);
    const occupied = COUNT_KEYS.filter((key) => counts[key] > 0);

    if (occupied.length > 0) {
      throw new SeedError(
        `db:seed refuses: this application's tables already hold data.\n\n` +
          occupied
            .map((key) => `      ${key.padEnd(15)} ${counts[key]} row(s)`)
            .join("\n") +
          `\n\n  Nothing was changed and nothing was deleted. Seeding is for an ` +
          `empty schema.\n  To replace what is there:\n\n` +
          `      ${RESET_OPT_IN_VAR}=${RESET_OPT_IN_VALUE} npm run db:reset\n`,
        1,
      );
    }

    await insertFixtures(transaction, fixtures);
  });

  phase = "committed";

  console.log(`  inserted the fixtures. rows now:`);
  reportCounts(await readCounts(pool));
  console.log("");
  return 0;
}

/**
 * Clear this application's domain data and put the fixtures back.
 *
 * One transaction around both halves: a failure anywhere leaves the database
 * exactly as it was, never emptied-but-not-refilled.
 */
async function reset(pool: ConnectionPool, fixtures: Fixtures): Promise<number> {
  await requireSchema(pool);
  console.log(`db:reset\n`);

  const before = await readCounts(pool);
  console.log(`  rows before:`);
  reportCounts(before);

  // The allowlist, printed so the output says exactly what is about to be
  // cleared -- and so a reader can check it against the statements that run.
  console.log(
    `\n  clearing (child to parent): ${DOMAIN_TABLES.join(" -> ")}\n` +
      `  not cleared: Events_SchemaMigrations`,
  );

  phase = "in-transaction";
  await inTransaction(pool, async (transaction) => {
    // The event side first, before anything that references it. This is the
    // same ordering rule `lib/data/seats.ts` follows for one row, applied to
    // the whole table because a reset clears every event: without it, a reset
    // holding the registration rows and a seat claim holding an event row each
    // wait on what the other has. The count is not the point -- acquiring the
    // lock is, and a scan is what acquires it.
    await transaction.request().query(LOCK_EVENTS_TABLE);

    for (const statement of DELETE_STATEMENTS) {
      await transaction.request().query(statement);
    }
    await insertFixtures(transaction, fixtures);
  });

  phase = "committed";

  console.log(`\n  rows after:`);
  const after = await readCounts(pool);
  reportCounts(after);

  if (after.Migrations !== before.Migrations) {
    // Nothing here can do this -- no statement in this file names the history
    // table. Checked anyway, because the one invariant worth being loud about
    // is the one that makes the schema state knowable.
    throw new SeedError(
      `Migration history changed during reset (${before.Migrations} -> ` +
        `${after.Migrations}). This should be impossible; do not trust the ` +
        `schema state until it is understood.`,
      1,
    );
  }

  console.log("");
  return 0;
}

/* --------------------------------------------------------------------- main */

function usage(): number {
  console.error(
    `usage: node lib/data/seed.mts [--reset | --status]\n\n` +
      `  (no flag)    insert the fixtures into an empty application schema\n` +
      `  --reset      clear this application's domain data, then re-seed\n` +
      `  --status     report the row counts; changes nothing\n`,
  );
  return 2;
}

function readConnectionString(): string {
  const value = process.env[CONNECTION_STRING_VAR];
  if (value === undefined || value.trim() === "") {
    throw new SeedError(
      `${CONNECTION_STRING_VAR} is not set.\n` +
        `  Copy .env.example to .env and set it to the connection string ` +
        `for the target you want to work against.`,
      2,
    );
  }
  return value;
}

async function main(): Promise<number> {
  // Before anything else, including argument parsing: if the two descriptions
  // of the reset scope disagree, nothing this tool does can be trusted.
  assertAllowlistMatchesStatements();

  const argument = process.argv[2];
  if (process.argv.length > 3) return usage();
  if (
    argument !== undefined &&
    argument !== "--reset" &&
    argument !== "--status"
  ) {
    return usage();
  }

  // Every guard is decided before a connection is opened, so a refusal never
  // reaches the database at all.
  requireEnvLayout();
  if (argument !== "--status") {
    const command = argument === "--reset" ? "db:reset" : "db:seed";
    refuseInProduction(command);
    requireFixtureDeclaration(command);
  }
  if (argument === "--reset") requireResetOptIn();

  const connectionString = readConnectionString();
  const redact = createRedactor(connectionString);
  // Constructed **inside** the try, and that placement is the point: `mssql`
  // parses the connection string in the `ConnectionPool` constructor, so a
  // malformed one throws right here. Outside the try that throw escaped this
  // function and reached Node's default handler, which prints an unredacted
  // stack -- the one path in this command that bypassed the redactor. Nothing
  // about the connection, the pool or retries changes; only where the call sits.
  let pool: ConnectionPool | undefined;

  try {
    pool = new sql.ConnectionPool(connectionString);
    await pool.connect();

    if (argument === "--status") return await status(pool);

    const fixtures = await loadFixtures();
    return argument === "--reset"
      ? await reset(pool, fixtures)
      : await seed(pool, fixtures);
  } catch (error) {
    if (error instanceof SeedError) throw error;
    console.error(`\n  FAILED -- ${describeError(error, redact)}`);
    console.error(`  ${OUTCOME[phase]}\n`);
    return 1;
  } finally {
    // `?.` because a constructor that threw leaves nothing to close.
    await pool?.close().catch(() => undefined);
  }
}

let exitCode: number;
try {
  exitCode = await main();
} catch (error) {
  if (error instanceof SeedError) {
    console.error(`\n${error.message}`);
    exitCode = error.exitCode;
  } else {
    throw error;
  }
}

process.exit(exitCode);
