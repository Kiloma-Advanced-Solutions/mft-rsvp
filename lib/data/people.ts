/**
 * The identity read of the organization's People directory (M13-D2, D4, D7).
 * SERVER ONLY -- it reaches `client.ts`, which is `server-only`.
 *
 * Organizational sign-in reads one person, once per session, in one statement:
 * the People row or rows for the username, with the role the permissions
 * application recorded and the Events Board's own mapping row, if either
 * exists. That is the only identity read: who is signed in is never looked up
 * in People again. Showing people -- names, addresses, active state -- reads
 * People too, through `./users.ts` (M13 S4), with the same table name.
 *
 * READ-ONLY. People belongs to the organization; this module SELECTs and does
 * nothing else, and `check:tsql` refuses a write in `lib/data/` against any
 * table not named `Events_*`. The table's name comes from configuration,
 * already validated and bracket-quoted by `./peopleTable.mts`; the username is
 * always a parameter.
 *
 * TOP 2, so a username that more than one People row carries -- which People's
 * schema does not prevent -- is seen and refused rather than resolved to
 * whichever row came first (M13-D4).
 *
 * COLLATION. `WHERE p.UserName = @userName` leaves the comparison to People's
 * collation, so its index can be used. The joins to the Events tables compare
 * in this database's default collation (`COLLATE DATABASE_DEFAULT`), because
 * in production People sits in another database and the two defaults need
 * not match; on DEV both are `SQL_Latin1_General_CP1_CI_AS`, case-insensitive.
 */
import sql from "mssql";

import { getPool } from "./client";
import { PEOPLE_TABLE_VAR, parsePeopleTable } from "./peopleTable.mts";
import type { UserReadRow } from "./rows";

/** One People row for a username, with what the Events tables say about it. */
export type DirectoryEntry = {
  /** People's own spelling of the username. */
  userName: string | null;
  /** People's names as stored, or null; `employeeDisplayName` makes them a display name. */
  firstName: string | null;
  lastName: string | null;
  /**
   * People's address, trimmed, or `""`. Sign-in never reads it; the share
   * route that names its recipient by username sends to it (M13 S5). It
   * never leaves the server.
   */
  email: string;
  isActive: boolean;
  /** `Events_UserRoles.Role`, or null when no role row exists. */
  role: string | null;
  /** `Events_Users.Id` of the mapping row, or null before the first sign-in. */
  mappingId: string | null;
};

type DirectoryRow = {
  UserName: string | null;
  // NOT NULL on DEV; not assumed of the organization's People.
  FirstName: string | null;
  LastName: string | null;
  Email: string | null;
  IsActive: boolean;
  Role: string | null;
  MappingId: string | null;
};

/**
 * The configured People name, validated and bracket-quoted, or a thrown
 * `PeopleConfigError`: sign-in reports it as misconfiguration, and the user
 * reads (`./users.ts`) let it fail the request like any other database fault.
 */
export function peopleTable(): string {
  const parsed = parsePeopleTable(process.env[PEOPLE_TABLE_VAR]);
  if (!parsed.ok) throw new PeopleConfigError();
  return parsed.quoted;
}

/** `EVENTS_PEOPLE_TABLE` is not a valid two- or three-part name. */
export class PeopleConfigError extends Error {
  constructor() {
    super("EVENTS_PEOPLE_TABLE is not a valid two- or three-part table name.");
    this.name = "PeopleConfigError";
  }
}

/**
 * Every People row for `userName` -- at most two, which is enough to tell one
 * from several -- each with its role row and mapping row.
 */
export async function findDirectoryEntries(userName: string): Promise<DirectoryEntry[]> {
  const statement = `
SELECT TOP 2
       p.UserName, p.FirstName, p.LastName, p.Email, p.IsActive,
       r.Role,
       u.Id AS MappingId
FROM   ${peopleTable()} AS p
LEFT   JOIN dbo.Events_UserRoles AS r
       ON r.UserName = p.UserName COLLATE DATABASE_DEFAULT
LEFT   JOIN dbo.Events_Users AS u
       ON u.UserName = p.UserName COLLATE DATABASE_DEFAULT
WHERE  p.UserName = @userName;
`;
  const pool = await getPool();
  const result = await pool
    .request()
    .input("userName", sql.NVarChar(50), userName)
    .query<DirectoryRow>(statement);
  return result.recordset.map((row) => ({
    userName: row.UserName,
    firstName: row.FirstName,
    lastName: row.LastName,
    email: (row.Email ?? "").trim(),
    isActive: row.IsActive === true,
    role: row.Role,
    mappingId: row.MappingId === null ? null : row.MappingId.toLowerCase(),
  }));
}

/* ------------------------------------------------------- the People search */

/**
 * The most candidates one search reads (M13 S5, D4). The statement asks for
 * one more, so `searchDirectory` can tell a full window from a cut-off one.
 */
export const SEARCH_CANDIDATE_CAP = 500;

/**
 * `q` as a LIKE pattern that matches what *begins* with it (S5 follow-up: a
 * prefix search, superseding S5's contains search): every character LIKE gives
 * a meaning to -- `%`, `_` and `[` -- bracketed, so it only matches itself, and
 * one `%` after it. The pattern is always a parameter; this only stops the
 * person typing from writing wildcards.
 */
export function prefixPattern(q: string): string {
  return `${q.replace(/[[%_]/g, (character) => `[${character}]`)}%`;
}

/**
 * The search statement: active People rows with a username whose first name,
 * last name, `first last` (each trimmed, as `personName` shows it, so padded
 * columns still match) or username begins with the text -- "dan" finds
 * Daniel, "niel" does not -- each with how
 * many People rows carry that username and the board's own mapping and role
 * rows. Deterministic order -- first name, last name, `PersonID` -- and
 * `TOP (SEARCH_CANDIDATE_CAP + 1)`. Read-only; the pattern is a parameter and
 * the People name the validated setting.
 *
 * It narrows by data only. Who may actually be offered is decided afterwards,
 * in `lib/people.ts`, by the rules in `lib/permissions.ts`.
 */
export function directorySearchStatement(people: string): string {
  return `
SELECT TOP (${SEARCH_CANDIDATE_CAP + 1})
       p.UserName, p.FirstName, p.LastName, p.Email AS PeopleEmail,
       (SELECT COUNT(*) FROM ${people} AS d WHERE d.UserName = p.UserName) AS PeopleMatches,
       u.Id AS MappingId,
       r.Role AS DirectoryRole
FROM   ${people} AS p
LEFT   JOIN dbo.Events_Users AS u
       ON u.UserName = p.UserName COLLATE DATABASE_DEFAULT
LEFT   JOIN dbo.Events_UserRoles AS r
       ON r.UserName = p.UserName COLLATE DATABASE_DEFAULT
WHERE  p.IsActive = 1
  AND  p.UserName IS NOT NULL
  AND  (LTRIM(p.FirstName) LIKE @pattern
        OR LTRIM(p.LastName) LIKE @pattern
        OR (LTRIM(RTRIM(p.FirstName)) + N' ' + LTRIM(RTRIM(p.LastName))) LIKE @pattern
        OR p.UserName LIKE @pattern)
ORDER  BY p.FirstName ASC, p.LastName ASC, p.PersonID ASC;
`;
}

type DirectoryCandidateRow = {
  UserName: string;
  FirstName: string;
  LastName: string;
  PeopleEmail: string | null;
  PeopleMatches: number;
  MappingId: string | null;
  DirectoryRole: string | null;
};

/**
 * Up to `SEARCH_CANDIDATE_CAP + 1` People rows matching `q`, in order, each
 * shaped as the user read (`UserReadRow`) so `toResolvedUser` resolves it by
 * the same rules as everyone else. An employee with no mapping row yet comes
 * back with an empty `Id`.
 */
export async function searchDirectory(q: string): Promise<UserReadRow[]> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input("pattern", sql.NVarChar(160), prefixPattern(q))
    .query<DirectoryCandidateRow>(directorySearchStatement(peopleTable()));
  return result.recordset.map((row) => ({
    Id: row.MappingId ?? "",
    UserName: row.UserName,
    Name: null,
    Email: null,
    Title: null,
    Role: null,
    PeopleMatches: row.PeopleMatches,
    FirstName: row.FirstName,
    LastName: row.LastName,
    PeopleEmail: row.PeopleEmail,
    IsActive: true,
    DirectoryRole: row.DirectoryRole,
  }));
}
