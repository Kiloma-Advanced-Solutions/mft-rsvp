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
