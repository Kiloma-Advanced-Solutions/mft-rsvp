/**
 * The identity read of the organization's People directory (M13-D2, D4, D7;
 * M14-D1). SERVER ONLY -- it reaches `client.ts`, which is `server-only`.
 *
 * Organizational sign-in reads one person, once per session: the People row
 * or rows for the username, with the role the permissions application
 * recorded and the Events Board's own mapping row, if either exists. That is
 * the only identity read: who is signed in is never looked up in People again.
 * Showing people -- names, addresses, active state -- reads People too,
 * through `./users.ts` (M13 S4), with the same table name.
 *
 * TWO SERVERS, TWO STATEMENTS (M14-D1). People is on another SQL Server
 * instance than the Events tables, so no statement here names both. Each read
 * runs a People statement on the People connection (`readPeople`) and an
 * Events statement on the Events pool, and the two are combined by a key the
 * database matched -- never by comparing usernames in JavaScript, which could
 * not reproduce SQL Server's collation rules (M14-D4):
 *
 *   `keyedNames` sends the usernames as a derived table,
 *   `(VALUES (0, @name0), (1, @name1), ...) AS v (K, UserName)`, the other
 *   side joins on `v.UserName`, and every row comes back carrying the `K` of
 *   the username it matched. A table value constructor in `FROM` is SQL Server
 *   2008 syntax (it is in the 2008 R2 floor, `check:tsql`); at most
 *   `NAME_BATCH` rows per statement, well under SQL Server's 2,100 parameters.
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
 * collation, so its index can be used. The Events lookups compare in the
 * Events database's default collation (`COLLATE DATABASE_DEFAULT`), as the
 * joins they replace did; `Events_Users.UserName` and
 * `Events_UserRoles.UserName` have that collation, because migration 0005
 * creates both without a `COLLATE` clause. The two collations must match
 * (runbook B3, M14-D4): in the organization both are `Hebrew_CI_AS`, and on
 * DEV both are `SQL_Latin1_General_CP1_CI_AS`; `db:check` compares them.
 */
import sql from "mssql";
import type { Request } from "mssql";

import { getPool, readPeople } from "./client";
import { PEOPLE_TABLE_VAR, PeopleConfigError, parsePeopleTable } from "./peopleTable.mts";
import type { UserReadRow } from "./rows";

export { PeopleConfigError };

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
};

/**
 * The configured People name, validated and bracket-quoted, or a thrown
 * `PeopleConfigError`: sign-in reports it as misconfiguration, and the user
 * reads (`./users.ts`) let it fail the request like any other database fault.
 */
export function peopleTable(): string {
  const parsed = parsePeopleTable(process.env[PEOPLE_TABLE_VAR]);
  if (!parsed.ok) throw new PeopleConfigError(parsed.problem);
  return parsed.quoted;
}

/* ------------------------------------------------ keyed username lookups */

/** The most usernames one keyed statement binds -- `ID_BATCH`'s size. */
export const NAME_BATCH = 500;

/**
 * `(VALUES (0, @name0), (1, @name1), ...) AS v (K, UserName)` for `count`
 * usernames: the derived table a keyed lookup joins on. Only the count is
 * interpolated; every username is a parameter (`bindNames`).
 */
export function keyedNames(count: number): string {
  const rows = Array.from({ length: count }, (_, index) => `(${index}, @name${index})`);
  return `(VALUES ${rows.join(", ")}) AS v (K, UserName)`;
}

/** Binds `names` as `@name0`, `@name1`, ... -- `nvarchar(50)`, as both columns are. */
export function bindNames(request: Request, names: readonly string[]): void {
  names.forEach((name, index) => request.input(`name${index}`, sql.NVarChar(50), name));
}

/** `items` in slices of at most `size`, in order. */
export function slices<T>(items: readonly T[], size = NAME_BATCH): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += size) out.push(items.slice(start, start + size));
  return out;
}

/**
 * The Events side of every People read: for each username, its mapping row's
 * id and its role row, matched in the Events database's collation as the
 * joins this replaces were. `K` is the username's position in the batch.
 * Events only -- no People name appears here.
 */
export function eventsIdentityStatement(count: number): string {
  return `
SELECT v.K, u.Id AS MappingId, r.Role
FROM   ${keyedNames(count)}
LEFT   JOIN dbo.Events_Users AS u
       ON u.UserName = v.UserName COLLATE DATABASE_DEFAULT
LEFT   JOIN dbo.Events_UserRoles AS r
       ON r.UserName = v.UserName COLLATE DATABASE_DEFAULT;
`;
}

/** What the Events tables say about one username. */
export type EventsIdentity = { mappingId: string | null; role: string | null };

type EventsIdentityRow = { K: number; MappingId: string | null; Role: string | null };

const NO_IDENTITY: EventsIdentity = { mappingId: null, role: null };

/**
 * The mapping id and role of each of `names`, in the same order -- one entry
 * per name, `null` names and names with no rows alike answered with nulls.
 * One Events statement per `NAME_BATCH` names, run one after another; none at
 * all when there is no name to look up. A username is unique in both tables
 * (`IX_Events_Users_UserName`, `PK_Events_UserRoles`, in the same collation the
 * lookup uses), so each `K` comes back once.
 */
export async function findEventsIdentities(names: readonly (string | null)[]): Promise<EventsIdentity[]> {
  const answers: EventsIdentity[] = names.map(() => NO_IDENTITY);
  const wanted = names.flatMap((name, index) => (name === null ? [] : [{ name, index }]));
  if (wanted.length === 0) return answers;

  const pool = await getPool();
  for (const batch of slices(wanted)) {
    const request = pool.request();
    bindNames(
      request,
      batch.map(({ name }) => name),
    );
    const result = await request.query<EventsIdentityRow>(eventsIdentityStatement(batch.length));
    for (const row of result.recordset) {
      const target = batch[row.K];
      if (target === undefined) continue;
      answers[target.index] = {
        mappingId: row.MappingId === null ? null : row.MappingId.toLowerCase(),
        role: row.Role,
      };
    }
  }
  return answers;
}

/* ------------------------------------------------------------- the sign-in */

/** Sign-in's People statement: at most two rows for the username. People only. */
export function directoryEntryStatement(people: string): string {
  return `
SELECT TOP 2
       p.UserName, p.FirstName, p.LastName, p.Email, p.IsActive
FROM   ${people} AS p
WHERE  p.UserName = @userName;
`;
}

/**
 * Every People row for `userName` -- at most two, which is enough to tell one
 * from several -- each with its role row and mapping row. Two statements: the
 * People rows, then, only if there are any, their Events identities.
 *
 * No row is `[]`, a successful answer that nobody has the username. A People
 * server that cannot be reached, or an Events lookup that fails, throws --
 * never `[]`, so sign-in cannot mistake an outage for an unknown user.
 */
export async function findDirectoryEntries(userName: string): Promise<DirectoryEntry[]> {
  const statement = directoryEntryStatement(peopleTable());
  const rows = await readPeople<DirectoryRow>(statement, (request) => {
    request.input("userName", sql.NVarChar(50), userName);
  });
  if (rows.length === 0) return [];

  const identities = await findEventsIdentities(rows.map((row) => row.UserName));
  return rows.map((row, index) => ({
    userName: row.UserName,
    firstName: row.FirstName,
    lastName: row.LastName,
    email: (row.Email ?? "").trim(),
    isActive: row.IsActive === true,
    role: identities[index].role,
    mappingId: identities[index].mappingId,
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
 * Daniel, "niel" does not -- each with how many People rows carry that
 * username. Deterministic order -- first name, last name, `PersonID` -- and
 * `TOP (SEARCH_CANDIDATE_CAP + 1)`. Read-only, People only; the pattern is a
 * parameter and the People name the validated setting. The board's own
 * mapping and role rows come from the Events side afterwards
 * (`findEventsIdentities`).
 *
 * It narrows by data only. Who may actually be offered is decided afterwards,
 * in `lib/people.ts`, by the rules in `lib/permissions.ts`.
 */
export function directorySearchStatement(people: string): string {
  return `
SELECT TOP (${SEARCH_CANDIDATE_CAP + 1})
       p.UserName, p.FirstName, p.LastName, p.Email AS PeopleEmail,
       (SELECT COUNT(*) FROM ${people} AS d WHERE d.UserName = p.UserName) AS PeopleMatches
FROM   ${people} AS p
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
};

/**
 * Up to `SEARCH_CANDIDATE_CAP + 1` People rows matching `q`, in People's
 * order, each shaped as the user read (`UserReadRow`) so `toResolvedUser`
 * resolves it by the same rules as everyone else. An employee with no mapping
 * row yet comes back with an empty `Id`. One People statement, then the
 * candidates' Events identities in `NAME_BATCH` slices; the order is People's
 * and is kept.
 */
export async function searchDirectory(q: string): Promise<UserReadRow[]> {
  const rows = await readPeople<DirectoryCandidateRow>(directorySearchStatement(peopleTable()), (request) => {
    request.input("pattern", sql.NVarChar(160), prefixPattern(q));
  });
  const identities = await findEventsIdentities(rows.map((row) => row.UserName));
  return rows.map((row, index) => ({
    Id: identities[index].mappingId ?? "",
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
    DirectoryRole: identities[index].role,
  }));
}
