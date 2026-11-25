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

/** One People row for a username, with what the Events tables say about it. */
export type DirectoryEntry = {
  /** People's own spelling of the username. */
  userName: string | null;
  firstName: string;
  lastName: string;
  isActive: boolean;
  /** `Events_UserRoles.Role`, or null when no role row exists. */
  role: string | null;
  /** `Events_Users.Id` of the mapping row, or null before the first sign-in. */
  mappingId: string | null;
};

type DirectoryRow = {
  UserName: string | null;
  FirstName: string;
  LastName: string;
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
       p.UserName, p.FirstName, p.LastName, p.IsActive,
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
    isActive: row.IsActive === true,
    role: row.Role,
    mappingId: row.MappingId === null ? null : row.MappingId.toLowerCase(),
  }));
}
