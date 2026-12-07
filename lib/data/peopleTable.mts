/**
 * Where the organization's People directory is (M13-D2, superseded in part by
 * M14-D1): two settings, validated here and nowhere else.
 *
 *   EVENTS_PEOPLE_DB_CONNECTION_STRING
 *                         The connection to People's own SQL Server -- in the
 *                         organization another instance than the Events
 *                         database, through a SELECT-only login (M14-D1, D5).
 *                         Required wherever People is read; there is no
 *                         fallback to the Events connection (M14-D2). DEV sets
 *                         it to the same value as `EVENTS_DB_CONNECTION_STRING`.
 *   EVENTS_PEOPLE_TABLE   The table on that connection: `dbo.People` (the
 *                         default when unset), or a three-part
 *                         `Database.dbo.People` naming a database on the same
 *                         People instance. Never a four-part name: no linked
 *                         server is used.
 *
 * Every part of the table name must be a plain identifier -- a letter or
 * underscore, then letters, digits and underscores, at most 128 characters --
 * and is wrapped in square brackets. Nothing else is accepted: no brackets,
 * quotes, dots inside a part, spaces, or a four-part name through a linked
 * server. So the trusted value can be placed in a statement as text, and every
 * value a request carries stays a parameter.
 *
 * READ-ONLY BY CONTRACT. People belongs to the organization. The application
 * only ever SELECTs from the name this returns, and only through the People
 * connection (`readPeople` in `./client.ts`); `check:tsql` refuses any INSERT,
 * UPDATE, DELETE or DDL in `lib/data/` against a table not named `Events_*`,
 * which People is not.
 *
 * Shared, like `./redact.mts`, by the application (`./client.ts`,
 * `./people.ts`) and the bare-Node `db:check` probe, so it imports nothing.
 */

/** The People connection string's variable (M14-D2). */
export const PEOPLE_CONNECTION_STRING_VAR = "EVENTS_PEOPLE_DB_CONNECTION_STRING";

export const PEOPLE_TABLE_VAR = "EVENTS_PEOPLE_TABLE";

/** Used when the setting is absent: the table in the People connection's database. */
export const DEFAULT_PEOPLE_TABLE = "dbo.People";

const PART = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export type PeopleTable =
  | { ok: true; quoted: string }
  | { ok: false; problem: "people_table_invalid" };

/** Parses the configured name; `quoted` is safe to put in SQL text. */
export function parsePeopleTable(raw: string | undefined): PeopleTable {
  const value = raw === undefined || raw.trim() === "" ? DEFAULT_PEOPLE_TABLE : raw.trim();
  const parts = value.split(".");
  if (parts.length < 2 || parts.length > 3 || !parts.every((part) => PART.test(part))) {
    return { ok: false, problem: "people_table_invalid" };
  }
  return { ok: true, quoted: parts.map((part) => `[${part}]`).join(".") };
}

/** What is wrong with the People configuration; also the log's `reason`. */
export type PeopleConfigProblem = "people_table_invalid" | "people_connection_missing";

/**
 * The People configuration is unusable: the table name is not a valid two- or
 * three-part name, or the People connection string is not set. Sign-in
 * reports it as misconfiguration (`/server-error`, `auth.misconfigured` with
 * `problem` as the reason); any other read lets it fail the request like any
 * database fault. Never a fallback, and never an empty answer: a People read
 * that cannot run is not "nobody found".
 */
export class PeopleConfigError extends Error {
  readonly problem: PeopleConfigProblem;

  constructor(problem: PeopleConfigProblem) {
    super(
      problem === "people_connection_missing"
        ? `${PEOPLE_CONNECTION_STRING_VAR} is not set. Set it in .env.local to the People connection string for this environment.`
        : `${PEOPLE_TABLE_VAR} is not a valid two- or three-part table name.`,
    );
    this.name = "PeopleConfigError";
    this.problem = problem;
  }
}

/** `HAS_PERMS_BY_NAME` on the People name, one result per permission: 1, 0 or NULL. */
export type PeoplePermissionResults = {
  sel: number | null;
  ins: number | null;
  upd: number | null;
  del: number | null;
};

/**
 * What `db:check` may conclude about the login's People permissions (M13-D16,
 * runbook B2). Pure, so every combination is checked without a database.
 *
 *   select_only  SELECT is exactly 1 and INSERT, UPDATE and DELETE exactly 0:
 *                the only result that satisfies B2.
 *   writes       SELECT is 1 and at least one write is exactly 1, the rest
 *                known: confirmed write permission. Reported as information --
 *                the DEV login is `db_owner` -- but a production blocker (B2).
 *   unknown      anything else: a NULL ("the query failed", per Microsoft), or
 *                a SELECT that is not 1 although the table has just been read,
 *                which means the check did not evaluate the real object (Azure
 *                SQL answers 0, not NULL, for a name it cannot resolve). Never
 *                a pass: the effective permissions were not determined.
 */
export type PeoplePermissionVerdict =
  | { kind: "select_only" }
  | { kind: "writes"; writes: string[] }
  | { kind: "unknown"; unknown: string[] };

export function classifyPeoplePermissions(results: PeoplePermissionResults): PeoplePermissionVerdict {
  const checks: Array<[string, number | null]> = [
    ["SELECT", results.sel],
    ["INSERT", results.ins],
    ["UPDATE", results.upd],
    ["DELETE", results.del],
  ];
  const unknown = checks.filter(([, value]) => value !== 0 && value !== 1).map(([name]) => name);
  if (results.sel === 0) unknown.unshift("SELECT");
  if (unknown.length > 0) return { kind: "unknown", unknown };
  const writes = checks.slice(1).filter(([, value]) => value === 1).map(([name]) => name);
  return writes.length === 0 ? { kind: "select_only" } : { kind: "writes", writes };
}

/**
 * `People.UserName`'s collation, read from the catalog of the database that
 * holds the configured table (PR #59 review). Never from a data row: a
 * People table with no row, or with no username yet, still has a column
 * collation, and that is what the cross-target comparison (M14-D4) needs.
 *
 * `quoted` is `parsePeopleTable`'s output, so every part is a validated,
 * bracketed identifier. A three-part name reads `[database].sys.columns`; a
 * two-part one the People connection's own database. `OBJECT_ID` takes the
 * same name, bound as `@name`. SQL Server 2005 and later (2008 R2 included):
 * `sys.columns`, `collation_name` and a three-part `OBJECT_ID`. Read-only,
 * and visible to a login that holds only SELECT on the table -- catalog rows
 * are shown for objects the login has any permission on.
 */
export function peopleUserNameCollationStatement(quoted: string): string {
  const parts = quoted.match(/\[[^\]]+\]/g) ?? [];
  const catalog = parts.length === 3 ? `${parts[0]}.sys.columns` : "sys.columns";
  return `SELECT c.collation_name AS collation FROM ${catalog} AS c WHERE c.object_id = OBJECT_ID(@name) AND c.name = N'UserName';`;
}

/**
 * What `db:check` may conclude from that catalog read. Pure, like
 * `classifyPeoplePermissions`.
 *
 *   known       exactly one row with a collation: the column's own collation.
 *   unreadable  no row -- the table or column is not visible to this login,
 *               or does not exist -- or a row without a collation (not a
 *               character type). Never a pass, and never replaced by the
 *               database default: a column may carry its own collation.
 */
export type PeopleCollationVerdict =
  | { kind: "known"; collation: string }
  | { kind: "unreadable"; reason: "metadata_not_visible" | "not_character_type" };

export function classifyPeopleCollation(rows: readonly { collation: string | null }[]): PeopleCollationVerdict {
  if (rows.length !== 1) return { kind: "unreadable", reason: "metadata_not_visible" };
  const [row] = rows;
  if (row.collation === null || row.collation.trim() === "") return { kind: "unreadable", reason: "not_character_type" };
  return { kind: "known", collation: row.collation };
}

/**
 * The cross-target rule (M14-D4): People's username column and the Events
 * database must use the same collation. An unknown People collation is a
 * mismatch, never a match.
 */
export function usernameCollationsMatch(people: string | null, events: string): boolean {
  return people !== null && people === events;
}
