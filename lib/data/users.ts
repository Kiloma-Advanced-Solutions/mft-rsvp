/**
 * User reads, and the one user write. SERVER ONLY -- it reaches `client.ts`,
 * which is `server-only`.
 *
 * THE READS (M13 S4). Every user the application shows or reasons about is
 * read here, by one read: the `Events_Users` row, the People row its
 * username names, and its `Events_UserRoles` row. `toResolvedUser()` in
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
 * TWO SERVERS (M14-D1). People is on another SQL Server instance than the
 * Events tables, so the read is two statements per batch: the Events rows --
 * `Events_Users` and its `Events_UserRoles` row, one server, one join -- and
 * then, only when the batch holds an organizational username, the People rows
 * for those usernames, matched by the database through the keyed derived
 * table of `./people.ts` (`keyedNames`) and ordered by key and `PersonID`.
 * `withPeople` combines them: how many People rows carry the username, so one
 * more than one row carries is shown as nobody rather than as whichever came
 * first (M13-D4, S4 C3), and the first by `PersonID` for the name, address and
 * active state. A batch of fixtures only -- every development persona --
 * reads no People at all, and needs no People configuration.
 *
 * COLLATION. The People statement compares `People.UserName` with the bound
 * usernames in People's own column collation, so `IX_People_UserName` (or
 * whatever index the organization has) can seek; the joins this replaces
 * compared in the Events database's default collation. Runbook B3 and
 * `db:check` require the two to be the same (M14-D4) -- `Hebrew_CI_AS` on both
 * in the organization -- so the answer is the same.
 *
 * THE WRITE (M13 S3, M13-D1): an employee's first organizational sign-in
 * creates their mapping row -- an id the Events tables can point at, and the
 * People username it stands for. Every display column stays NULL, as
 * migration 0005's `CK_Events_Users_LocalComplete` allows for a row with a
 * username: People is the only source of names and addresses, and nothing is
 * copied from it. There is no update or delete; a mapping row is permanent.
 */

import sql from "mssql";

import { getPool, readPeople } from "./client";
import { isDuplicateKey } from "./errors";
import { bindNames, keyedNames, peopleTable, prefixPattern } from "./people";
import { isUuid, toResolvedUser, type UserReadRow } from "./rows";
import type { ResolvedUser } from "../types";

/** The most ids one statement binds; well under SQL Server's 2,100 parameters. */
export const ID_BATCH = 500;

/** An `Events_Users` row and its role row: the Events half of a user read. */
export type EventsUserRow = Pick<UserReadRow, "Id" | "UserName" | "Name" | "Email" | "Title" | "Role" | "DirectoryRole">;

/**
 * The People summary for one of the usernames sent, by its position `K`: how
 * many People rows carry it, and the fields of the lowest-`PersonID` one.
 */
export type PeopleUserRow = {
  K: number;
  PeopleMatches: number;
  FirstName: string | null;
  LastName: string | null;
  Email: string | null;
  IsActive: boolean | null;
};

/**
 * The Events half of the user read, with `where` appended: the mapping row and
 * its role row, both Events tables on the one Events server. Everything in
 * `where` is a parameter.
 */
export function userReadStatement(where: string): string {
  return `
SELECT u.Id, u.UserName, u.Name, u.Email, u.Title, u.Role,
       r.Role AS DirectoryRole
FROM   dbo.Events_Users AS u
LEFT   JOIN dbo.Events_UserRoles AS r
       ON r.UserName = u.UserName
${where};
`;
}

/**
 * The People half: **at most one row per username sent** (PR #59 review),
 * however many People rows carry it -- the count of every matching row,
 * active or not, and the lowest-`PersonID` row's fields, both computed on the
 * People server, as the pre-M14 read did with the same two `APPLY`s. A
 * username no People row carries returns no row. `CROSS APPLY` over an
 * aggregate always yields exactly one row and `OUTER APPLY ... TOP 1` at most
 * one, so the result is bounded by `count`. People only. The People name is
 * the validated, bracket-quoted setting (`./peopleTable.mts`); the usernames
 * are parameters, matched in `People.UserName`'s own collation.
 */
export function peopleForUsersStatement(people: string, count: number): string {
  return `
SELECT v.K, m.PeopleMatches, p.FirstName, p.LastName, p.Email, p.IsActive
FROM   ${keyedNames(count)}
CROSS  APPLY (SELECT COUNT(*) AS PeopleMatches
              FROM   ${people} AS y
              WHERE  y.UserName = v.UserName) AS m
OUTER  APPLY (SELECT TOP 1 x.FirstName, x.LastName, x.Email, x.IsActive
              FROM   ${people} AS x
              WHERE  x.UserName = v.UserName
              ORDER  BY x.PersonID ASC) AS p
WHERE  m.PeopleMatches > 0
ORDER  BY v.K ASC;
`;
}

/**
 * Combines the two halves into the rows `toResolvedUser` reads. `names` is
 * what was sent, in order -- position `K` -- and `people` what came back: one
 * summary per key that People has. Per Events row: the count of People rows
 * with its username (0 for a fixture, or a username People does not have),
 * and the lowest-`PersonID` row's fields, both as the People server computed
 * them. Pure, so every case is checked without a database.
 */
export function withPeople(
  rows: readonly EventsUserRow[],
  names: readonly string[],
  people: readonly PeopleUserRow[],
): UserReadRow[] {
  const byKey = new Map<number, PeopleUserRow>();
  for (const row of people) {
    // One summary per key by the statement's construction; should a second
    // ever arrive, the first stands.
    if (!byKey.has(row.K)) byKey.set(row.K, row);
  }
  const keyOf = new Map(names.map((name, index) => [name, index]));

  return rows.map((row) => {
    const key = row.UserName === null ? undefined : keyOf.get(row.UserName);
    const match = key === undefined ? undefined : byKey.get(key);
    return {
      ...row,
      PeopleMatches: match?.PeopleMatches ?? 0,
      FirstName: match?.FirstName ?? null,
      LastName: match?.LastName ?? null,
      PeopleEmail: match?.Email ?? null,
      IsActive: match?.IsActive ?? null,
    };
  });
}

/**
 * The organizational usernames among `rows`, each once, in first-seen order --
 * the names a People statement is sent. Exact strings: each is the username
 * as `Events_Users` stores it, and the database does the matching.
 */
export function usernamesOf(rows: readonly EventsUserRow[]): string[] {
  return [...new Set(rows.flatMap((row) => (row.UserName === null ? [] : [row.UserName])))];
}

/**
 * The People half for one batch's Events rows, combined. No People statement,
 * and no People configuration read, when the batch has no username.
 */
async function withDirectory(rows: readonly EventsUserRow[]): Promise<UserReadRow[]> {
  const names = usernamesOf(rows);
  if (names.length === 0) return withPeople(rows, [], []);
  const people = await readPeople<PeopleUserRow>(peopleForUsersStatement(peopleTable(), names.length), (request) =>
    bindNames(request, names),
  );
  return withPeople(rows, names, people);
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

  const pool = await getPool();
  const users: ResolvedUser[] = [];
  for (const batch of batches) {
    const request = pool.request();
    batch.forEach((id, index) => request.input(`id${index}`, sql.UniqueIdentifier, id));
    const result = await request.query<EventsUserRow>(userReadStatement(idFilter(batch)));
    users.push(...(await withDirectory(result.recordset)).map(toResolvedUser));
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
    .query<EventsUserRow>(
      userReadStatement(
        "WHERE  u.UserName IS NULL\n  AND  (LTRIM(u.Name) LIKE @pattern OR u.Name LIKE N'% ' + @pattern)\nORDER  BY u.Name ASC, u.Id ASC",
      ),
    );
  // Fixtures only, by the filter: no username, so no People read.
  return withPeople(result.recordset, [], []).map((row) => withoutEmail(toResolvedUser(row)));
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
