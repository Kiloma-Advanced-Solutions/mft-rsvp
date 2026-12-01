/**
 * Where the organization's People directory is (M13-D2): one setting,
 * validated here and nowhere else, turned into the only text about People that
 * ever reaches SQL.
 *
 *   EVENTS_PEOPLE_TABLE   `dbo.People` (DEV, the default when unset) or a
 *                         three-part `Database.dbo.People` (production, where
 *                         People lives in another database on the same
 *                         instance).
 *
 * Every part must be a plain identifier -- a letter or underscore, then
 * letters, digits and underscores, at most 128 characters -- and is wrapped in
 * square brackets. Nothing else is accepted: no brackets, quotes, dots inside a
 * part, spaces, or a four-part name through a linked server. So the trusted
 * value can be placed in a statement as text, and every value a request
 * carries stays a parameter.
 *
 * READ-ONLY BY CONTRACT. People belongs to the organization. The application
 * only ever SELECTs from the name this returns; `check:tsql` refuses any
 * INSERT, UPDATE, DELETE or DDL in `lib/data/` against a table not named
 * `Events_*`, which People is not.
 *
 * Shared, like `./redact.mts`, by the application (`./people.ts`) and the
 * bare-Node `db:check` probe, so it imports nothing.
 */

export const PEOPLE_TABLE_VAR = "EVENTS_PEOPLE_TABLE";

/** Used when the setting is absent: the DEV database's own table. */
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
