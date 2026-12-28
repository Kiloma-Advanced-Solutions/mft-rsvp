/**
 * Development fixtures for the SQL database. A CLI, not part of the application.
 *
 *   npm run db:seed     # insert the fixtures into an empty application schema
 *   npm run db:seed -- --status    # read-only: what is in our tables right now
 *
 * It lives under `lib/data/` for the same reason `migrate.mts` does: that
 * directory is a scan root of `npm run check:tsql`, so every statement written
 * here is held to the SQL Server 2008 R2 feature floor *and* to the ownership
 * rules that keep this project's writes inside its own tables.
 *
 * The application does not use any of this. It reads and writes SQL through
 * `lib/db.ts` -- product persistence and database administration are different
 * jobs. Nothing in `app/`, `components/` or `lib/*.ts` imports this module,
 * which `npm run lint` enforces (see `eslint.config.mjs`), so no request can
 * reach the code below.
 *
 * IT ONLY EVER INSERTS. Application records are never physically deleted, in
 * development either, so there is no reset: seeding fills an empty schema, and
 * on one that holds anything it refuses and changes nothing. `npm run
 * check:tsql` refuses a physical deletion written anywhere in the repository.
 *
 * THE SHARED DATABASE. This runs against an organizational database full of
 * tables that are not ours, with an account that holds `db_owner`. Every
 * safeguard is therefore application-side:
 *
 *   - every table is named as a literal in its statement. There is no
 *     `LIKE 'Events_%'` sweep, no catalog lookup, and no table name that is ever
 *     computed -- a dynamic name would also trip this project's own `check:tsql`
 *     ownership rule, which is the point of having it;
 *   - `Events_SchemaMigrations` is read, because the row counts report it, and
 *     never written;
 *   - nothing here issues DDL. It cannot create, alter or drop anything;
 *   - seeding needs `.env` to declare the target a disposable fixture database
 *     (`EVENTS_FIXTURE_DATABASE=yes`, M15). Being able to connect is not that
 *     declaration.
 *
 * Written to the SQL Server 2008 R2 feature floor and statically enforced;
 * runtime execution has been verified against Azure SQL DEV only.
 */

import sql from "mssql";
import type { ConnectionPool, Transaction } from "mssql";

import {
  SHARED_ENV_FILE,
  describeEnvLayoutProblems,
  envLayoutProblems,
  fileValue,
} from "../envFiles.ts";
import { createRedactor } from "./redact.mts";

/**
 * Duplicated from `lib/data/client.ts` rather than imported, because that
 * module is `server-only` and a bare-Node process cannot resolve it.
 */
const CONNECTION_STRING_VAR = "EVENTS_DB_CONNECTION_STRING";

/**
 * The guard seeding needs (M15): `.env` has to say that the Events database it
 * points at is a disposable fixture database.
 *
 * It replaces the role `NODE_ENV=production` in the env file used to play.
 * That line protected only the hosts whose file carried it, and the three-file
 * layout keeps `NODE_ENV` out of the files altogether, so an organizational
 * database would otherwise not be guarded at all. The default is refusal: a
 * database is fixture data only where somebody wrote so.
 *
 * Two conditions, both required:
 *
 *   - the value in the environment is exactly `yes` (presence is not enough --
 *     `=no` is somebody saying no);
 *   - `.env` itself declares it. It describes the database, so it lives beside
 *     the connection string, and a value typed into the shell for one command
 *     does not count: it would describe the command, not the database.
 *
 * A mode file may not set it either; `lib/envFiles.ts` refuses that layout
 * before this guard is reached.
 */
const FIXTURE_DECLARATION_VAR = "EVENTS_FIXTURE_DATABASE";
const FIXTURE_DECLARATION_VALUE = "yes";

/* ---------------------------------------------------------- the statements */

/**
 * The event-side lock, **taken before touching anything else.**
 *
 * `TABLOCKX` because seeding decides on the whole table being empty, so there
 * is no single row to lock; `HOLDLOCK` so it is held to the end of the
 * transaction rather than the end of the statement -- released early, it would
 * let another writer in between the emptiness check and the inserts.
 *
 * It also puts seeding on the lock order every writer in this application
 * follows: the event side, then whatever references it. `lib/data/seats.ts`
 * does the same for one row with `UPDLOCK, ROWLOCK`.
 *
 * Both hints predate SQL Server 2008 R2. The isolation level is untouched.
 */
const LOCK_EVENTS_TABLE = `
SELECT COUNT(*) AS Locked
FROM   dbo.Events_Events WITH (TABLOCKX, HOLDLOCK);
`;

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
 * each seeding of an empty schema produces a fresh spread.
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
 * Seeding may not run against a production database.
 *
 * Kept from before M15 as a second line: the env files no longer set
 * `NODE_ENV`, but a shell or service that does still stops the command.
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
 * Seeding needs `.env` to declare a fixture database. The value found is not
 * echoed back: the operator knows what they set, and saying it invites pasting
 * a connection-adjacent value into a terminal.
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
 * that is the only one seeding may use. `--env-file` never overrides a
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

/** Our schema has to exist before there is anything to count or fill. */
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
 * filled, will act on that.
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
      `   -- history, never touched by seeding`,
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
    // it -- the ordering rule `lib/data/seats.ts` follows for one row. Seeding
    // inserts users before it inserts events, so without this it would be the
    // only writer in the system that takes its locks in a different order.
    //
    // It is also what makes the emptiness check below hold: no other writer can
    // create an event between the count and the inserts, and of two concurrent
    // seeds the second waits here holding nothing, then finds the tables
    // occupied and refuses.
    await transaction.request().query(LOCK_EVENTS_TABLE);

    const counts = await readCounts(transaction);
    const occupied = COUNT_KEYS.filter((key) => counts[key] > 0);

    if (occupied.length > 0) {
      throw new SeedError(
        `db:seed refuses: this application's tables already hold data.\n\n` +
          occupied
            .map((key) => `      ${key.padEnd(15)} ${counts[key]} row(s)`)
            .join("\n") +
          `\n\n  Nothing was changed. Seeding only fills an empty schema, and there ` +
          `is no command\n  that empties one: application records are never ` +
          `physically deleted. For a fresh\n  set of fixtures, point .env at an ` +
          `empty disposable database, run\n  \`npm run db:migrate\` and seed ` +
          `that.\n`,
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

/* --------------------------------------------------------------------- main */

function usage(): number {
  console.error(
    `usage: node lib/data/seed.mts [--status]\n\n` +
      `  (no flag)    insert the fixtures into an empty application schema\n` +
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
  const argument = process.argv[2];
  if (process.argv.length > 3) return usage();
  if (argument !== undefined && argument !== "--status") return usage();

  // Every guard is decided before a connection is opened, so a refusal never
  // reaches the database at all.
  requireEnvLayout();
  if (argument !== "--status") {
    refuseInProduction("db:seed");
    requireFixtureDeclaration("db:seed");
  }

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

    return await seed(pool, await loadFixtures());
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
