/**
 * Reports what a SQL Server target can tell us about itself, read-only.
 *
 * Two jobs. Today it proves the application can reach the Azure SQL DEV
 * database with the configured connection string. Later, pointed at the real
 * SQL Server 2008 R2 deployment, it is the artifact that performs the checks
 * M6 cannot perform now -- see `docs/sql-server-2008r2-compatibility.md`, which
 * lists them as outstanding.
 *
 * STRICTLY READ-ONLY. It creates nothing, changes nothing, and deletes nothing:
 * no DDL, no DML, no temporary tables, no settings. Every type check is a scalar
 * `SELECT` over a bound parameter, so nothing is persisted to observe a value
 * round-trip. It is safe to run against a shared organizational database.
 *
 *   npm run db:check
 *
 * The connection string is read from the environment and never printed. Output
 * passes through the redactor in `lib/data/redact.mts` -- shared with the two
 * database CLIs, because all three used to carry their own copy and all three
 * therefore carried the same bug -- and driver errors are reported field by
 * field rather than dumped, because a driver error can carry connection detail.
 *
 * Node built-ins plus `mssql` and that one local module; no npm dependency of
 * its own, and it runs with bare `node` because `.mts` is always an ES module.
 */

import { randomUUID } from "node:crypto";

import sql from "mssql";
import type { ConnectionPool } from "mssql";

import {
  PEOPLE_CONNECTION_STRING_VAR,
  PEOPLE_TABLE_VAR,
  classifyPeopleCollation,
  classifyPeoplePermissions,
  parsePeopleTable,
  peopleUserNameCollationStatement,
  usernameCollationsMatch,
} from "../lib/data/peopleTable.mts";
import { createRedactor } from "../lib/data/redact.mts";
import { describeEnvLayoutProblems, envLayoutProblems } from "../lib/envFiles.ts";

/**
 * Deliberately duplicated from `lib/data/client.ts` rather than imported.
 *
 * That module is marked `server-only`, a specifier only Next's compiler
 * resolves -- a bare-Node script cannot import it. The separation is wanted
 * anyway: a CLI wants a short-lived pool it closes on the way out, and the
 * application wants a cached one that lives as long as the server. The variable
 * name is the whole of the overlap.
 */
const CONNECTION_STRING_VAR = "EVENTS_DB_CONNECTION_STRING";

/** Whatever the driver threw, reduced to fields that are safe to show. */
function describeError(error: unknown, redact: (text: string) => string): string {
  if (!(error instanceof Error)) return redact(String(error));

  const parts = [`${error.name}: ${redact(error.message)}`];

  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") parts.push(`code=${code}`);

  // `mssql` wraps the tedious error here, and that is usually where the useful
  // detail is. Only its message is taken; the object itself is never dumped.
  const original = (error as { originalError?: unknown }).originalError;
  if (original instanceof Error) {
    parts.push(`cause: ${redact(original.message)}`);
  }

  return parts.join(" | ");
}

/* ---------------------------------------------------------------- reporting */

type Outcome = "ok" | "info" | "skip" | "fail";

/**
 * Which target a result is about (M14-D1): the Events database, the People
 * directory on its own connection, or a comparison of the two. Printed as a
 * heading, so the two targets are never confused in the output.
 */
type Section = "Events" | "People" | "Cross-target";
let section: Section = "Events";

const results: Array<{ section: Section; outcome: Outcome; label: string; detail: string }> = [];

function record(outcome: Outcome, label: string, detail: string): void {
  results.push({ section, outcome, label, detail });
}

const MARK: Record<Outcome, string> = {
  ok: "  ok  ",
  info: " info ",
  skip: " skip ",
  fail: " FAIL ",
};

/* ------------------------------------------------------------------- checks */

async function run(): Promise<number> {
  // The layout first (M15): a stray `*.local` file or a database setting in a
  // mode file would make this check a different database from the app's.
  const layout = envLayoutProblems();
  if (layout.length > 0) {
    console.error(`${describeEnvLayoutProblems(layout)}\n`);
    return 2;
  }

  const connectionString = process.env[CONNECTION_STRING_VAR];
  if (connectionString === undefined || connectionString.trim() === "") {
    console.error(
      `${CONNECTION_STRING_VAR} is not set.\n\n` +
        `  Copy .env.example to .env and set it to the connection string\n` +
        `  for the target you want to check. This script loads .env\n` +
        `  automatically when it is present.\n`,
    );
    return 2;
  }
  const peopleConnectionString = process.env[PEOPLE_CONNECTION_STRING_VAR];
  const peopleConfigured = peopleConnectionString !== undefined && peopleConnectionString.trim() !== "";

  // One redactor over both strings, so nothing of either is printed -- and the
  // longest-first rule holds across the two (`lib/data/redact.mts`).
  const redact = peopleConfigured ? createRedactor(connectionString, peopleConnectionString) : createRedactor(connectionString);

  let eventsInfo: TargetInfo | undefined;
  let peopleInfo: TargetInfo | undefined;
  let peopleCollation: string | null = null;

  /* ------------------------------------------------------------- Events */
  section = "Events";

  // Constructed **inside** the try, for the same reason `migrate.mts` and
  // `seed.mts` do it: `mssql` parses the connection string in the
  // `ConnectionPool` constructor, so a malformed one throws here. This script
  // has no top-level handler at all, so outside the try that throw went
  // straight to Node and printed an unredacted stack. Inside, it lands on the
  // `preflight aborted` result below like every other failure.
  let pool: ConnectionPool | undefined;

  try {
    pool = new sql.ConnectionPool(connectionString);
    await connectAndPing(pool);

    /* 3, 4, 5, 6 -- server, database, collation and identity */
    const info = await describeTarget(pool);
    eventsInfo = info;


    /* Which flavour of READ COMMITTED this target runs.

       Informational, and it changes nothing about how the application is
       written: the seat-claim transaction in lib/data/seats.ts asks for its
       update lock explicitly with WITH (UPDLOCK, ROWLOCK), which is honoured
       whether or not row versioning is on. It is reported because the two
       engines differ by default -- Azure SQL creates databases with RCSI ON,
       a stock SQL Server 2008 R2 has it OFF -- and a reader should be able to
       see which one the evidence came from rather than assume.

       Nothing here sets it. ALTER DATABASE is forbidden by this project's own
       rules on a shared organizational database. */
    const rcsi = info.readCommittedSnapshot;
    record(
      "info",
      "READ COMMITTED flavour",
      rcsi === 1
        ? "READ_COMMITTED_SNAPSHOT is ON (row versioning) -- UPDLOCK is still honoured"
        : rcsi === 0
          ? "READ_COMMITTED_SNAPSHOT is OFF (locking) -- the 2008 R2 default"
          : "could not be read on this target",
    );

    // The status literals in the M6 CHECK constraints are lower case, so a
    // case-sensitive or binary collation is worth knowing about early.
    const caseSensitive = /_CS_|_BIN/i.test(info.collation);
    record(
      caseSensitive ? "fail" : "ok",
      "collation is case-insensitive",
      caseSensitive
        ? "case-sensitive or binary -- review the CHECK constraint literals"
        : "case-insensitive, as the planned CHECK constraints assume",
    );

    /* 7 -- CREATE TABLE permission, without creating anything.

       `CREATE TABLE` is a DATABASE-scoped permission, so the securable and its
       class have to say so. Called as HAS_PERMS_BY_NAME(NULL, NULL, ...) the
       default class is SERVER, where 'CREATE TABLE' is not a permission at all
       and the answer comes back NULL rather than 0 or 1. */
    const permissions = await pool.request().query<{
      canCreateTable: number | null;
      isDbOwner: number | null;
      isDdlAdmin: number | null;
    }>(`
      SELECT
        HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'CREATE TABLE') AS canCreateTable,
        IS_ROLEMEMBER('db_owner')                                AS isDbOwner,
        IS_ROLEMEMBER('db_ddladmin')                             AS isDdlAdmin
    `);
    const perms = permissions.recordset[0];
    // db_owner and db_ddladmin both carry CREATE TABLE, so either is sufficient
    // even where the explicit permission check cannot answer.
    const mayCreateTables =
      perms.canCreateTable === 1 || perms.isDbOwner === 1 || perms.isDdlAdmin === 1;
    record(
      mayCreateTables ? "ok" : "fail",
      "CREATE TABLE permission",
      `HAS_PERMS_BY_NAME=${String(perms.canCreateTable)}` +
        `, db_owner=${String(perms.isDbOwner)}` +
        `, db_ddladmin=${String(perms.isDdlAdmin)}` +
        " (permission metadata only -- nothing was created)",
    );

    /* 8 -- uniqueidentifier binding round-trip */
    const uuid = randomUUID();
    const guid = await pool
      .request()
      .input("id", sql.UniqueIdentifier, uuid)
      .query<{ roundTripped: string }>(
        "SELECT CAST(@id AS uniqueidentifier) AS roundTripped",
      );
    const returnedGuid = guid.recordset[0].roundTripped;
    const guidMatches = returnedGuid.toLowerCase() === uuid.toLowerCase();
    record(
      guidMatches ? "ok" : "fail",
      "uniqueidentifier round-trip",
      `value preserved: ${String(guidMatches)}; returned ` +
        `${returnedGuid === returnedGuid.toUpperCase() ? "UPPERCASE" : "as sent"}` +
        " -- the data layer lower-cases on read",
    );

    /* 9 -- datetime2(3) binding round-trip */
    const sent = new Date();
    const stamp = await pool
      .request()
      .input("t", sql.DateTime2(3), sent)
      .query<{ roundTripped: Date }>(
        "SELECT CAST(@t AS datetime2(3)) AS roundTripped",
      );
    const returned = stamp.recordset[0].roundTripped;
    const isoMatches = returned.toISOString() === sent.toISOString();
    // A failure, not a note. An exact round trip is a contract the application
    // relies on rather than a property it would like: `datetime2(3)` is exactly
    // JavaScript's millisecond precision, and on the strength of that
    // `db.events.create` and `claimSeat` both return the record they just wrote
    // instead of re-reading it. If this target does not preserve the value, the
    // API hands a client a timestamp the database does not hold -- silently,
    // and on a write path. A conforming target cannot fail this, so reporting
    // it as `info` only ever hid a target that should have been rejected.
    record(
      isoMatches ? "ok" : "fail",
      "datetime2(3) round-trip",
      isoMatches
        ? "millisecond precision and UTC preserved exactly"
        : `sent ${sent.toISOString()}, got back ${returned.toISOString()}` +
          " -- lib/data/rows.ts and the two create paths assume this is lossless",
    );

    /* 10 -- representative parameter binding, including NULL */
    const bound = await pool
      .request()
      .input("text", sql.NVarChar(sql.MAX), "unicode ✓ שלום")
      .input("number", sql.Int, 42)
      .input("nothing", sql.NVarChar(sql.MAX), null)
      .query<{ text: string; number: number; nothing: string | null }>(
        "SELECT @text AS [text], @number AS [number], @nothing AS [nothing]",
      );
    const row = bound.recordset[0];
    const bindingOk =
      row.text === "unicode ✓ שלום" && row.number === 42 && row.nothing === null;
    record(
      bindingOk ? "ok" : "fail",
      "parameter binding (nvarchar / int / NULL)",
      `unicode preserved: ${String(row.text === "unicode ✓ שלום")}` +
        `, int: ${String(row.number === 42)}` +
        `, SQL NULL arrives as JS null: ${String(row.nothing === null)}`,
    );

    /* 13 -- the Events username columns (M14-D4). Migration 0005 creates
       `Events_Users.UserName` and `Events_UserRoles.UserName` without a
       COLLATE clause, so they take the database default, which the
       cross-target check compares with People's. Metadata only; a fresh
       installation, where the tables do not exist yet, is a skip. */
    const usernameColumns = await pool.request().query<{ tableName: string; collation: string | null; dbCollation: string }>(`
      SELECT OBJECT_NAME(c.object_id) AS tableName,
             c.collation_name         AS collation,
             CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) AS dbCollation
      FROM   sys.columns AS c
      WHERE  c.name = N'UserName'
        AND  c.object_id IN (OBJECT_ID(N'dbo.Events_Users'), OBJECT_ID(N'dbo.Events_UserRoles'))
    `);
    if (usernameColumns.recordset.length === 0) {
      record(
        "skip",
        "Events username collation",
        "neither Events_Users.UserName nor Events_UserRoles exists yet -- before migration 0005, as on a fresh installation",
      );
    } else {
      const off = usernameColumns.recordset.filter((column) => column.collation !== column.dbCollation);
      record(
        off.length === 0 ? "ok" : "fail",
        "Events username collation",
        off.length === 0
          ? `${usernameColumns.recordset.map((column) => `${column.tableName}.UserName`).sort().join(", ")} in the database collation`
          : `${off.map((column) => `${column.tableName}.UserName is ${String(column.collation)}`).join("; ")}, not the database's ${off[0].dbCollation}`,
      );
    }

    /* 11 -- transport encryption */
    await checkTransport(pool, redact);

    /* 12 -- pool reuse: a second request must not open a second connection */
    const before = { size: pool.size, borrowed: pool.borrowed };
    const first = await pool.request().query<{ spid: number }>("SELECT @@SPID AS spid");
    const second = await pool.request().query<{ spid: number }>("SELECT @@SPID AS spid");
    record(
      pool.size <= 1 ? "ok" : "info",
      "connection pool reuse",
      `pool size ${before.size} -> ${pool.size}, available ${pool.available}` +
        `, connected=${String(pool.connected)}` +
        `; SPIDs ${first.recordset[0].spid}/${second.recordset[0].spid}` +
        (first.recordset[0].spid === second.recordset[0].spid
          ? " (same connection reused)"
          : " (different connections -- allowed)"),
    );
  } catch (error) {
    record("fail", "preflight aborted", describeError(error, redact));
  } finally {
    // Let the CLI exit rather than sitting on an idle pool. `?.` because a
    // constructor that threw leaves nothing to close.
    await pool?.close().catch(() => undefined);
  }

  /* ------------------------------------------------------------- People */
  section = "People";

  // Its own connection, always -- even where, as on DEV, the string is the
  // same as the Events one -- because that is what the application does
  // (`lib/data/client.ts`). There is no fallback to the Events string
  // (M14-D2): unset is a failure, and nothing is read from People through the
  // Events connection.
  if (!peopleConfigured) {
    record(
      "fail",
      "People connection",
      `${PEOPLE_CONNECTION_STRING_VAR} is not set -- the board cannot sign anyone in or show anyone; there is no fallback to ${CONNECTION_STRING_VAR}`,
    );
  } else {
    let peoplePool: ConnectionPool | undefined;
    try {
      peoplePool = new sql.ConnectionPool(peopleConnectionString);
      await connectAndPing(peoplePool);
      peopleInfo = await describeTarget(peoplePool);
      await checkTransport(peoplePool, redact);
      peopleCollation = await checkPeople(peoplePool, redact);
    } catch (error) {
      record("fail", "preflight aborted", describeError(error, redact));
    } finally {
      await peoplePool?.close().catch(() => undefined);
    }
  }

  /* ------------------------------------------------------- Cross-target */
  section = "Cross-target";

  if (eventsInfo === undefined || peopleInfo === undefined) {
    record("skip", "cross-target checks", "not run: one of the two targets could not be read");
  } else {
    // Same or different is information, never a failure: DEV points both at
    // one database on purpose, and the organization at two instances.
    const sameServer = eventsInfo.serverName !== null && eventsInfo.serverName === peopleInfo.serverName;
    const sameDatabase = sameServer && eventsInfo.currentDatabase === peopleInfo.currentDatabase;
    record(
      "info",
      "targets",
      sameDatabase
        ? "both connections reach the same server and database (the DEV arrangement)"
        : sameServer
          ? "the same server, different databases"
          : "different servers" +
            (eventsInfo.serverName === null || peopleInfo.serverName === null ? " (or @@SERVERNAME is not set on one of them)" : ""),
    );
    record(
      "info",
      "connection strings",
      connectionString === peopleConnectionString ? "identical (the DEV arrangement)" : "different",
    );

    // M14-D4: a People username and one the board stored must compare by one
    // set of rules. The People lookups compare in People.UserName's
    // collation, the Events lookups in the Events database's default -- the
    // collation migration 0005 gives Events_Users.UserName and
    // Events_UserRoles.UserName (checked above) -- so the two must be the same.
    const matches = usernameCollationsMatch(peopleCollation, eventsInfo.collation);
    record(
      matches ? "ok" : "fail",
      "username collation",
      matches
        ? `People.UserName and the Events database are both ${eventsInfo.collation}`
        : `People.UserName is ${peopleCollation ?? "unknown"}, the Events database ${eventsInfo.collation} -- they must match (runbook B3); neither is changed by the board`,
    );
  }

  return results.some((result) => result.outcome === "fail") ? 1 : 0;
}

/**
 * The People section (M13 S3, M13-D2, D4, D16; M14-D1, D4, D5), on the People
 * connection. READ-ONLY: SELECTs and permission lookups only. Counts are
 * printed, never a name or a username. Returns People.UserName's collation,
 * for the cross-target comparison, or null when it could not be read.
 */
async function checkPeople(pool: ConnectionPool, redact: (text: string) => string): Promise<string | null> {
  let peopleCollation: string | null = null;

  const people = parsePeopleTable(process.env[PEOPLE_TABLE_VAR]);
  if (!people.ok) {
    record("fail", "People table name", `${PEOPLE_TABLE_VAR} is not a valid two- or three-part name`);
  } else {
    const dotted = people.quoted.replace(/[[\]]/g, "");
    record("info", "People table name", dotted);
    try {
      // Every People column the application reads: `lib/data/people.ts` and
      // `lib/data/users.ts` select the first five and order by `PersonID`.
      // One `TOP 0` per column reads no row, needs SELECT on that column
      // only -- People may grant no more -- and names a missing column
      // (error 207) instead of failing on the first; any other error is the
      // FAIL below.
      const required = ["UserName", "FirstName", "LastName", "Email", "IsActive", "PersonID"];
      const missing: string[] = [];
      let isActiveType: string | undefined;
      let userNameType: { declaration?: string; length?: number } | undefined;
      for (const name of required) {
        try {
          const shape = await pool.request().query(`SELECT TOP 0 ${name} FROM ${people.quoted}`);
          if (name === "IsActive") {
            isActiveType = (shape.recordset.columns.IsActive?.type as { declaration?: string } | undefined)?.declaration;
          }
          if (name === "UserName") {
            const column = shape.recordset.columns.UserName as { type?: { declaration?: string }; length?: number } | undefined;
            userNameType = { declaration: column?.type?.declaration, length: column?.length };
          }
        } catch (error) {
          if ((error as { number?: unknown }).number !== 207) throw error;
          missing.push(name);
        }
      }
      record(
        missing.length === 0 ? "ok" : "fail",
        "People readable",
        missing.length === 0 ? `columns ${required.join(", ")} present` : `missing ${missing.join(", ")}`,
      );
      // The driver returns `bit` as true/false and any integer type as a
      // number; the application treats only `true` as active, so with an
      // integer `IsActive` every sign-in would be refused as inactive.
      if (!missing.includes("IsActive")) {
        record(
          isActiveType === "bit" ? "ok" : "fail",
          "People.IsActive type",
          isActiveType === "bit"
            ? "bit, read as true/false"
            : `${isActiveType ?? "unknown"}, not bit -- the application would treat every person as inactive`,
        );
      }

      const perms = await pool
        .request()
        .input("name", sql.NVarChar(400), dotted)
        .query<{ sel: number | null; ins: number | null; upd: number | null; del: number | null }>(
          `SELECT HAS_PERMS_BY_NAME(@name, N'OBJECT', N'SELECT') AS sel,
                  HAS_PERMS_BY_NAME(@name, N'OBJECT', N'INSERT') AS ins,
                  HAS_PERMS_BY_NAME(@name, N'OBJECT', N'UPDATE') AS upd,
                  HAS_PERMS_BY_NAME(@name, N'OBJECT', N'DELETE') AS del`,
        );
      // Only an explicit 1/0/0/0 is "SELECT only"; an unknown or
      // contradictory answer is a FAIL, never a pass (runbook B2).
      const verdict = classifyPeoplePermissions(perms.recordset[0]);
      record(
        verdict.kind === "select_only" ? "ok" : verdict.kind === "writes" ? "info" : "fail",
        "People permissions",
        verdict.kind === "select_only"
          ? "SELECT only"
          : verdict.kind === "writes"
            ? `this login can also ${verdict.writes.join(", ")} -- the application never does; production should grant SELECT only (M13-D16)`
            : `could not be determined for ${verdict.unknown.join(", ")} -- the DBA confirms the effective permissions (B2)`,
      );

      // `UserName` is bound as nvarchar(50) by every People statement
      // (`lib/data/people.ts`); another type turns the comparison into an
      // implicit conversion that cannot seek the username index, and a
      // shorter or longer one says the deployment differs from what was
      // verified (the organization: nvarchar(50)).
      if (!missing.includes("UserName")) {
        // The driver's column length is TDS's, in bytes: two per character
        // for the national types, so nvarchar(50) arrives as 100.
        const declaration = userNameType?.declaration ?? "unknown";
        const bytes = userNameType?.length;
        const characters = bytes === undefined ? undefined : /^n/i.test(declaration) ? bytes / 2 : bytes;
        const fits = declaration === "nvarchar" && characters === 50;
        record(
          fits ? "ok" : "fail",
          "People.UserName type",
          fits
            ? "nvarchar(50), as the board binds it"
            : `${declaration}(${String(characters ?? "?")}), not nvarchar(50) -- the board binds usernames as nvarchar(50)`,
        );
      }

      // The column's collation, from the catalog -- not from a row, so an
      // empty People table or one with no username yet is still judged by
      // its column (PR #59 review). Unreadable is a FAIL, never the
      // database default in its place. Its own try: a catalog that cannot be
      // queried at all fails this line and leaves the data checks below to run.
      if (!missing.includes("UserName")) {
        try {
          const catalog = await pool
            .request()
            .input("name", sql.NVarChar(400), people.quoted)
            .query<{ collation: string | null }>(peopleUserNameCollationStatement(people.quoted));
          const collation = classifyPeopleCollation(catalog.recordset);
          peopleCollation = collation.kind === "known" ? collation.collation : null;
          record(
            collation.kind === "known" ? "info" : "fail",
            "People.UserName collation",
            collation.kind === "known"
              ? collation.collation
              : collation.reason === "not_character_type"
                ? "the catalog gives no collation -- UserName is not a character column"
                : "could not be read from the catalog -- the login cannot see the column's metadata",
          );
        } catch (error) {
          record("fail", "People.UserName collation", `could not be read from the catalog: ${describeError(error, redact)}`);
        }
      }

      // The facts below query `UserName` and `IsActive`; with a column
      // missing they would only repeat the failure above as a SQL error.
      if (missing.length > 0) {
        record("skip", "People data checks", "not run: required columns are missing");
      } else {
        const facts = await pool.request().query<{
          eligible: number;
          duplicateGroups: number;
          outsidePattern: number;
        }>(`
  SELECT
  (SELECT COUNT(*) FROM ${people.quoted}
   WHERE IsActive = 1 AND UserName IS NOT NULL AND UserName <> N'') AS eligible,
  (SELECT COUNT(*) FROM (SELECT UserName FROM ${people.quoted} WHERE UserName IS NOT NULL
                         GROUP BY UserName HAVING COUNT(*) > 1) AS d) AS duplicateGroups,
  (SELECT COUNT(*) FROM ${people.quoted}
   WHERE IsActive = 1 AND UserName IS NOT NULL AND UserName <> N''
     AND (UserName COLLATE Latin1_General_BIN LIKE N'%[^A-Za-z0-9._-]%'
          OR LEFT(UserName, 1) COLLATE Latin1_General_BIN LIKE N'[^A-Za-z0-9]'
          OR LEN(UserName) > 50)) AS outsidePattern`);
        const f = facts.recordset[0];
        record("info", "People eligible for sign-in", `${f.eligible} active rows with a username (M13-D4)`);
        record(
          f.duplicateGroups === 0 ? "ok" : "info",
          "People duplicate usernames",
          f.duplicateGroups === 0 ? "none" : `${f.duplicateGroups} usernames on more than one row -- each is refused at sign-in`,
        );
        record(
          f.outsidePattern === 0 ? "ok" : "info",
          "People usernames the sign-in accepts",
          f.outsidePattern === 0
            ? "every eligible username fits the pattern"
            : `${f.outsidePattern} eligible usernames fall outside the accepted pattern and are refused as not eligible -- a data question for People's owner`,
        );
      }
    } catch (error) {
      record("fail", "People readable", describeError(error, redact));
    }
  }
  return peopleCollation;
}

type TargetInfo = {
  version: string;
  productVersion: string;
  productLevel: string;
  edition: string;
  engineEdition: number;
  serverName: string | null;
  currentDatabase: string;
  collation: string;
  currentUser: string;
  readCommittedSnapshot: number | null;
};

/**
 * Checks 1 to 6 for one target: connect, a round trip, and what the server
 * says about itself. Shared by the Events and People sections, which each
 * have their own connection -- even where, as on DEV, the two strings are the
 * same.
 */
async function describeTarget(pool: ConnectionPool): Promise<TargetInfo> {
  const about = await pool.request().query<{
      version: string;
      serverName: string | null;
      productVersion: string;
      productLevel: string;
      edition: string;
      engineEdition: number;
      currentDatabase: string;
      collation: string;
      currentUser: string;
      readCommittedSnapshot: number | null;
    }>(`
      SELECT
        @@VERSION                                            AS version,
        @@SERVERNAME                                         AS serverName,
        CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS productVersion,
        CAST(SERVERPROPERTY('ProductLevel')   AS nvarchar(128)) AS productLevel,
        CAST(SERVERPROPERTY('Edition')        AS nvarchar(128)) AS edition,
        CAST(SERVERPROPERTY('EngineEdition')  AS int)           AS engineEdition,
        DB_NAME()                                            AS currentDatabase,
        CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) AS collation,
        CURRENT_USER                                         AS currentUser,
        -- The catalog view answers where DATABASEPROPERTYEX does not: on Azure
        -- SQL the 'IsReadCommittedSnapshotOn' property comes back NULL, while
        -- sys.databases has it. Both predate the 2008 R2 floor, and the
        -- DB_ID() filter is what makes one query work on either engine --
        -- Azure SQL shows only the current database here, 2008 R2 shows all.
        COALESCE(
            (SELECT CAST(is_read_committed_snapshot_on AS int)
             FROM   sys.databases WHERE database_id = DB_ID()),
            CAST(DATABASEPROPERTYEX(DB_NAME(), 'IsReadCommittedSnapshotOn') AS int)
        )                                                    AS readCommittedSnapshot
    `);
  const info = about.recordset[0];

  record("info", "server product", `${info.edition} (EngineEdition ${info.engineEdition})`);
  record(
    "info",
    "server version",
    `${info.productVersion}${info.productLevel ? ` ${info.productLevel}` : ""}`,
  );
  record("info", "@@VERSION", info.version.split("\n")[0].trim());
  record("info", "current database", info.currentDatabase);
  record("info", "database collation", info.collation);
  record("info", "current database user", info.currentUser);
  return info;
}

/** Opens `pool` and proves a round trip: checks 1 and 2. */
async function connectAndPing(pool: ConnectionPool): Promise<void> {
  /* 1 -- connection and authentication */
  await pool.connect();
  record("ok", "connect / authenticate", "connection established");

  /* 2 -- a statement round-trip */
  const ping = await pool.request().query<{ ok: number }>("SELECT 1 AS ok");
  record(
    ping.recordset[0]?.ok === 1 ? "ok" : "fail",
    "SELECT 1",
    `returned ${String(ping.recordset[0]?.ok)}`,
  );
}

/**
 * Check 11 for one target. Best effort: the DMV needs a permission the
 * account may not have -- the SELECT-only People login, certainly -- and that
 * is not a failure.
 */
async function checkTransport(pool: ConnectionPool, redact: (text: string) => string): Promise<void> {
  try {
    const transport = await pool.request().query<{
      encryptOption: string;
      protocolType: string;
      netTransport: string;
    }>(`
      SELECT
        encrypt_option AS encryptOption,
        protocol_type  AS protocolType,
        net_transport  AS netTransport
      FROM sys.dm_exec_connections
      WHERE session_id = @@SPID
    `);
    const connection = transport.recordset[0];
    if (connection === undefined) {
      record("skip", "transport encryption", "DMV returned no row for this session");
    } else {
      const encrypted = String(connection.encryptOption).toUpperCase() === "TRUE";
      record(
        encrypted ? "ok" : "fail",
        "transport encryption",
        `encrypt_option=${connection.encryptOption}` +
          `, protocol=${connection.protocolType}` +
          `, transport=${connection.netTransport}`,
      );
    }
  } catch (error) {
    record(
      "skip",
      "transport encryption",
      `sys.dm_exec_connections unavailable: ${describeError(error, redact)}`,
    );
  }

}

/* --------------------------------------------------------------------- main */

const exitCode = await run();

// Nothing ran -- the configuration error has already been reported on its own.
if (results.length > 0) {
  console.log(`\ntarget compatibility preflight -- ${CONNECTION_STRING_VAR} and ${PEOPLE_CONNECTION_STRING_VAR}\n`);
  let heading: Section | undefined;
  for (const { section: where, outcome, label, detail } of results) {
    if (where !== heading) {
      heading = where;
      console.log(`\n${where}\n`);
    }
    console.log(`[${MARK[outcome]}] ${label}\n            ${detail}`);
  }

  console.log(
    "\nScope of this result: it says what THESE targets reported. Success against\n" +
      "Azure SQL is not evidence about a real SQL Server deployment -- People's\n" +
      "SQL Server 2008 R2 or the Events SQL Server 2022: their TLS handshake,\n" +
      "certificate, TDS negotiation, driver behaviour, migration execution and\n" +
      "locking semantics remain unverified until this script is run against\n" +
      "them. See docs/sql-server-2008r2-compatibility.md.\n",
  );
}

process.exit(exitCode);
