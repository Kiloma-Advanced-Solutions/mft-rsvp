/**
 * User reads, and the one user write. SERVER ONLY -- it reaches `client.ts`,
 * which is `server-only`.
 *
 * The write (M13 S3, M13-D1): an employee's first organizational sign-in
 * creates their mapping row -- an id the Events tables can point at, and the
 * People username it stands for. Every display column stays NULL, as
 * migration 0005's `CK_Events_Users_LocalComplete` allows for a row with a
 * username: People is the only source of names and addresses, and nothing is
 * copied from it. There is no update or delete; a mapping row is permanent.
 */

import sql from "mssql";

import { getPool } from "./client";
import { isDuplicateKey } from "./errors";
import { isUuid, toUser, type UserRow } from "./rows";
import type { User } from "../types";

/**
 * Deterministic, and deliberately not persona order.
 *
 * `PERSONA_ORDER` in `lib/seed.ts` is display order, applied by
 * `listPersonas()` in `lib/session.ts`; where a row sits in a list is not a
 * fact about the row. This stays a general-purpose read, so it only needs an
 * order that never changes between calls -- SQL guarantees none without
 * `ORDER BY`, whatever a clustered index might suggest.
 */
const SELECT_USERS = `
SELECT Id, Name, Email, Title, Role, Initials, Accent
FROM   dbo.Events_Users
ORDER  BY Name ASC, Id ASC;
`;

const SELECT_USER = `
SELECT Id, Name, Email, Title, Role, Initials, Accent
FROM   dbo.Events_Users
WHERE  Id = @id;
`;

export async function listUsers(): Promise<User[]> {
  const pool = await getPool();
  const result = await pool.request().query<UserRow>(SELECT_USERS);
  return result.recordset.map(toUser);
}

export async function getUser(id: string): Promise<User | null> {
  // A malformed id means "no such user", not a failure -- `getCurrentUser()`
  // hands this whatever happens to be in the persona cookie.
  if (!isUuid(id)) return null;

  const pool = await getPool();
  const result = await pool
    .request()
    .input("id", sql.UniqueIdentifier, id)
    .query<UserRow>(SELECT_USER);

  const row = result.recordset[0];
  return row === undefined ? null : toUser(row);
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
