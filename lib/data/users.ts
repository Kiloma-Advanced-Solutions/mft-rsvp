/**
 * User reads, and the one user write. SERVER ONLY -- it reaches `client.ts`,
 * which is `server-only`.
 *
 * THE READS (M13 S4). Every user the application shows or reasons about is
 * read here, in one statement shape: the `Events_Users` row, the People row
 * its username names, and its `Events_UserRoles` row. `toResolvedUser()` in
 * `./rows.ts` turns each into a `User` -- People for an employee's name,
 * email and active state, the role table for their role, the stored columns
 * for a development fixture -- so every page, list and route sees the same
 * person the same way. People is only read, and nothing read from it is
 * written anywhere.
 *
 *   - `getUsers(ids)`   just the people a screen needs, any number of ids, in
 *                       statements of at most `ID_BATCH` parameters each --
 *                       SQL Server 2008 R2 accepts 2,100, and has neither
 *                       table-valued JSON nor `STRING_SPLIT` to pass a list.
 *                       No ids, no statement.
 *   - `getUser(id)`     one person, the same read -- the only one that keeps
 *                       the email address, for the routes that act on one
 *                       person (the share route sends to it).
 *   - `searchLocalUsers(q)` the development fixtures whose name matches, for
 *                       the People search on a development server (M13 S5).
 *
 * Nothing reads every user any more: S4's whole-directory read for the
 * pickers was replaced by the People search in S5 (`./people.ts`).
 *
 * Per mapping row the People table is reached twice through its username
 * index: the first row by `PersonID`, and how many there are, so a username
 * more than one People row carries is seen and shown as nobody rather than as
 * whichever row came first (M13-D4, S4 C3). The joins compare in this
 * database's default collation, as sign-in's do (`./people.ts`). On DEV,
 * where People's `UserName` is `nvarchar` in that same collation, both are
 * index seeks on `IX_People_UserName` (plan checked 2026-11-25). A People
 * column in another collation, or `varchar`, would turn them into scans --
 * a deployment check, not something this code can see.
 *
 * THE WRITE (M13 S3, M13-D1): an employee's first organizational sign-in
 * creates their mapping row -- an id the Events tables can point at, and the
 * People username it stands for. Every display column stays NULL, as
 * migration 0005's `CK_Events_Users_LocalComplete` allows for a row with a
 * username: People is the only source of names and addresses, and nothing is
 * copied from it. There is no update or delete; a mapping row is permanent.
 */

import sql from "mssql";

import { getPool } from "./client";
import { isDuplicateKey } from "./errors";
import { peopleTable, prefixPattern } from "./people";
import { isUuid, toResolvedUser, type UserReadRow } from "./rows";
import type { ResolvedUser } from "../types";

/** The most ids one statement binds; well under SQL Server's 2,100 parameters. */
export const ID_BATCH = 500;

/**
 * The one user read, with `where` appended. The People name is the validated,
 * bracket-quoted setting (`./peopleTable.mts`); everything else in `where` is
 * a parameter.
 */
export function userReadStatement(people: string, where: string): string {
  return `
SELECT u.Id, u.UserName, u.Name, u.Email, u.Title, u.Role,
       m.PeopleMatches,
       p.FirstName, p.LastName, p.Email AS PeopleEmail, p.IsActive,
       r.Role AS DirectoryRole
FROM   dbo.Events_Users AS u
OUTER  APPLY (SELECT TOP 1 x.FirstName, x.LastName, x.Email, x.IsActive
              FROM   ${people} AS x
              WHERE  x.UserName = u.UserName COLLATE DATABASE_DEFAULT
              ORDER  BY x.PersonID ASC) AS p
OUTER  APPLY (SELECT COUNT(*) AS PeopleMatches
              FROM   ${people} AS y
              WHERE  y.UserName = u.UserName COLLATE DATABASE_DEFAULT) AS m
LEFT   JOIN dbo.Events_UserRoles AS r
       ON r.UserName = u.UserName
${where};
`;
}

/**
 * The distinct, well-formed ids among `ids`, lower-cased, in first-seen order,
 * cut into batches of `size`. A malformed id is dropped: it names nobody, and
 * `mssql` would refuse it rather than match nothing.
 */
export function idBatches(ids: Iterable<string>, size = ID_BATCH): string[][] {
  const distinct = [...new Set([...ids].filter(isUuid).map((id) => id.toLowerCase()))];
  const batches: string[][] = [];
  for (let start = 0; start < distinct.length; start += size) {
    batches.push(distinct.slice(start, start + size));
  }
  return batches;
}

/** `WHERE u.Id IN (@id0, @id1, ...)` for one batch. */
export function idFilter(batch: readonly string[]): string {
  return `WHERE  u.Id IN (${batch.map((_, index) => `@id${index}`).join(", ")})`;
}

/**
 * A user for a screen: the same person without their address. Screens show
 * names, never addresses, and these lists reach the browser -- the host's
 * pickers carry every employee -- so the address stays on the server. Whether
 * there is a usable one is kept (`hasEmail`). Only `getUser`, which the share
 * route sends with, returns the address itself.
 */
function withoutEmail(resolved: ResolvedUser): ResolvedUser {
  return { ...resolved, user: { ...resolved.user, email: "" } };
}

/**
 * The people `ids` name, each once, in no particular order, without their
 * addresses; ids that name nobody are simply absent. One statement per
 * `ID_BATCH` distinct ids, run one after another, and none at all for an
 * empty list.
 */
export async function getUsers(ids: Iterable<string>): Promise<ResolvedUser[]> {
  return (await readUsers(ids)).map(withoutEmail);
}

async function readUsers(ids: Iterable<string>): Promise<ResolvedUser[]> {
  const batches = idBatches(ids);
  if (batches.length === 0) return [];

  const people = peopleTable();
  const pool = await getPool();
  const users: ResolvedUser[] = [];
  for (const batch of batches) {
    const request = pool.request();
    batch.forEach((id, index) => request.input(`id${index}`, sql.UniqueIdentifier, id));
    const result = await request.query<UserReadRow>(userReadStatement(people, idFilter(batch)));
    users.push(...result.recordset.map(toResolvedUser));
  }
  return users;
}

/**
 * One person, address included, or `null` -- a malformed id included, which
 * names nobody. For the routes that act on one person.
 */
export async function getUser(id: string): Promise<ResolvedUser | null> {
  const [user] = await readUsers([id]);
  return user ?? null;
}

/**
 * The development fixtures whose stored name begins with `q`, or has a word
 * that does -- a fixture has one `Name`, so "first last" and the last name are
 * both found, as they are for an employee -- by name, then id (M13 S5). Only a
 * development server asks (D2); the People search covers employees.
 */
export async function searchLocalUsers(q: string): Promise<ResolvedUser[]> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input("pattern", sql.NVarChar(160), prefixPattern(q))
    .query<UserReadRow>(
      userReadStatement(
        peopleTable(),
        "WHERE  u.UserName IS NULL\n  AND  (LTRIM(u.Name) LIKE @pattern OR u.Name LIKE N'% ' + @pattern)\nORDER  BY u.Name ASC, u.Id ASC",
      ),
    );
  return result.recordset.map((row) => withoutEmail(toResolvedUser(row)));
}

const INSERT_MAPPING = `
INSERT INTO dbo.Events_Users (Id, UserName)
VALUES (@id, @userName);
`;

const SELECT_MAPPING_ID = `
SELECT Id
FROM   dbo.Events_Users
WHERE  UserName = @userName;
`;

/**
 * Creates the mapping row for `userName`. `false` when one already exists --
 * the filtered unique index `IX_Events_Users_UserName` refused a second, which
 * is how two first sign-ins racing each other end up with one row. Any other
 * failure propagates.
 */
export async function insertUserMapping(id: string, userName: string): Promise<boolean> {
  const pool = await getPool();
  try {
    await pool
      .request()
      .input("id", sql.UniqueIdentifier, id)
      .input("userName", sql.NVarChar(50), userName)
      .query(INSERT_MAPPING);
    return true;
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
}

/** The mapping row's id for `userName`, compared as the column's collation does. */
export async function findUserIdByUserName(userName: string): Promise<string | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input("userName", sql.NVarChar(50), userName)
    .query<{ Id: string }>(SELECT_MAPPING_ID);
  const row = result.recordset[0];
  return row === undefined ? null : row.Id.toLowerCase();
}
