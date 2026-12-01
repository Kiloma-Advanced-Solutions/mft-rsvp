/**
 * The translation between a SQL row and a domain object.
 *
 * One module, because the rules are small, exact, and easy to get subtly wrong
 * in three places instead of one. Nothing above `lib/data/` should ever know
 * that `uniqueidentifier` comes back uppercase or that an absent location field
 * is a NULL column -- that is this file's whole job.
 *
 * Pure. It holds no SQL, opens no connection and imports no driver, so it can
 * be read and reasoned about on its own. Its only imports are other pure
 * modules: the display helpers, the labels and the address check.
 *
 * The three rules worth stating out loud, because each one is a bug if broken:
 *
 *   1. Ids are lower-cased on the way out. SQL Server returns
 *      `uniqueidentifier` as `F1AEB57F-...` while everything in the application
 *      -- fixtures, `crypto.randomUUID()`, the persona cookie -- is lower case.
 *   2. A NULL behind an optional property produces an **absent** property, not
 *      `null`. `EventLocation.venue` and `Registration.message` are declared
 *      `?: string`, and `parseLocation()` in `lib/eventInput.ts` deletes the
 *      fields a location kind does not use. `capacity` is the one exception:
 *      there `null` is the domain value, meaning unlimited.
 *   3. Timestamps become ISO strings. Every function in `lib/date.ts` takes
 *      `iso: string`, and `datetime2(3)` is exactly JavaScript's millisecond
 *      precision, so the round trip is lossless.
 */

import { isPlausibleRecipientEmail } from "../emails/recipientEmail.ts";
import { USER_LABELS } from "../labels.ts";
import { accentFor, directoryRole, employeeDisplayName, initialsFor } from "../userDisplay.ts";
import type {
  AccentKey,
  EventAccess,
  EventCategory,
  EventLocation,
  EventRecord,
  EventStatus,
  Registration,
  RegistrationStatus,
  ResolvedUser,
  UserRole,
} from "../types";

/* ------------------------------------------------------------------ the rows */

/**
 * One user read (`lib/data/users.ts`): the `dbo.Events_Users` row, the People
 * row its username names -- the first by `PersonID`, with how many there are
 * -- and its `Events_UserRoles` row, exactly as the driver hands them back.
 *
 * A development fixture has no `UserName` and every display column; an
 * organizational mapping row has a `UserName` and NULL display columns
 * (migration 0005, M13-D1). The People and role columns are NULL wherever
 * there is no such row.
 */
export type UserReadRow = {
  Id: string;
  UserName: string | null;
  Name: string | null;
  Email: string | null;
  Title: string | null;
  Role: string | null;
  PeopleMatches: number | null;
  FirstName: string | null;
  LastName: string | null;
  PeopleEmail: string | null;
  IsActive: boolean | null;
  DirectoryRole: string | null;
};

/** `dbo.Events_Events`. Nullable columns arrive as `null`, dates as `Date`. */
export type EventRow = {
  Id: string;
  Title: string;
  Summary: string;
  Description: string;
  StartsAt: Date;
  EndsAt: Date;
  LocationKind: string;
  LocationVenue: string | null;
  LocationAddress: string | null;
  LocationUrl: string | null;
  LocationPlatform: string | null;
  Category: string;
  Accent: string;
  Capacity: number | null;
  Access: string;
  Status: string;
  OrganizerId: string;
  CreatedAt: Date;
  UpdatedAt: Date;
};

/** `dbo.Events_Registrations`. */
export type RegistrationRow = {
  Id: string;
  EventId: string;
  UserId: string;
  Status: string;
  Message: string | null;
  CreatedAt: Date;
  UpdatedAt: Date;
  DecidedBy: string | null;
  DecidedAt: Date | null;
};

/** Either junction table: `dbo.Events_EventCoHosts`, `dbo.Events_EventInvites`. */
export type MembershipRow = { EventId: string; UserId: string };

/* ----------------------------------------------------------------- the atoms */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Is this string something the driver will accept as a `uniqueidentifier`?
 *
 * Asked before *every* id is bound, and the reason is not tidiness. `mssql`
 * rejects a malformed value with `Validation failed for parameter 'id'. Invalid
 * GUID.` rather than returning no rows, so without this a lookup that used to
 * answer "no such thing" would throw instead:
 *
 *   - `/events/garbage` would turn a 404 into a 500;
 *   - and worse, a user id that reached `db.users.get()` from outside -- the
 *     persona cookie did, before M13 -- would take down every page in the
 *     application rather than answering "no such user".
 *
 * Callers use it to return `null` early, which is exactly what the in-memory
 * store did when its `find` matched nothing.
 */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/**
 * An id as the domain writes it.
 *
 * SQL Server returns `uniqueidentifier` upper-cased. Lower-casing here, at the
 * single point where a row becomes a domain object, is what keeps
 * `.toLowerCase()` out of routes, pages and permission checks -- none of which
 * should know the storage engine has an opinion about case.
 */
function toId(value: string): string {
  return value.toLowerCase();
}

/** A `datetime2(3)` as the domain writes it. */
function toIso(value: Date): string {
  return value.toISOString();
}

/* --------------------------------------------------------------- the mappers */

/**
 * The enum-like columns are cast rather than re-validated.
 *
 * Each one is covered by a `CHECK` constraint created in
 * `migrations/0001_create_events_tables.sql` -- `CK_Events_Events_Access`,
 * `CK_Events_Registrations_Status` and the rest, the last redefined by `0002`
 * to admit `removed` -- so the database cannot hold a value outside the union.
 * Re-checking it in TypeScript would be a second, weaker copy of a rule the
 * schema already guarantees.
 */

const ROLES: ReadonlySet<string> = new Set<UserRole>(["admin", "organizer", "member"]);

/**
 * One user read as the application sees them (M13 S4). The single place a
 * user is put together, for every list, page and route:
 *
 *   - a development fixture (no `UserName`): its stored name, email, title and
 *     role, as before;
 *   - an employee whose username exactly one People row carries: name
 *     (`employeeDisplayName`: the username when People's is blank) and
 *     email from People, no job title (M13-D14), role from `Events_UserRoles`
 *     by the sign-in rule (`directoryRole`) -- but only while that row is
 *     active: an inactive employee cannot sign in and has no elevated role,
 *     so a host can still take back their place (M13-D14);
 *   - an employee whose username no People row carries, or more than one
 *     does: a fixed label, no email, `member`, and never a guess at which
 *     row is theirs (C3).
 *
 * Initials and accent are computed for everybody, fixtures included, by the
 * same functions the session resolver uses for the signed-in person (C1, C2),
 * so a person looks the same in the rail and in a list. The accent is keyed
 * by the user id for a fixture and by the lower-cased username for an
 * employee (M13 S5, D3): an employee found by the People search before they
 * have a user row, invited, listed and later signed in keeps one colour.
 * Nothing is written back.
 *
 * The People search (`lib/people.ts`) resolves an employee who has no user
 * row yet through this same function, with an empty `Id`: such a person is
 * on no list and hosts nothing, so no rule can match the empty id. The role here decides what other people's rules say about this
 * person; it is never the signed-in person's own role, which comes only from
 * their session token.
 */
export function toResolvedUser(row: UserReadRow): ResolvedUser {
  const id = toId(row.Id);

  if (row.UserName === null) {
    const name = row.Name ?? "";
    const email = row.Email ?? "";
    return {
      user: {
        id,
        name,
        email,
        title: row.Title ?? "",
        role: row.Role !== null && ROLES.has(row.Role) ? (row.Role as UserRole) : "member",
        initials: initialsFor(name),
        accent: accentFor(id),
      },
      standing: "fixture",
      hasEmail: isPlausibleRecipientEmail(email),
    };
  }

  const accent = accentFor(row.UserName);
  // Unavailable means no People row, or more than one -- never a blank name,
  // which is shown as the username instead (`employeeDisplayName`).
  const name = row.PeopleMatches === 1 ? employeeDisplayName(row.FirstName ?? "", row.LastName ?? "", row.UserName) : "";
  if (name === "") {
    return {
      user: { id, name: USER_LABELS.unavailable, email: "", title: "", role: "member", initials: "?", accent },
      standing: "unavailable",
      hasEmail: false,
    };
  }

  const active = row.IsActive === true;
  const email = (row.PeopleEmail ?? "").trim();
  return {
    user: {
      id,
      name,
      email,
      title: "",
      role: active ? directoryRole(row.DirectoryRole) : "member",
      initials: initialsFor(name),
      accent,
    },
    standing: active ? "active" : "inactive",
    hasEmail: isPlausibleRecipientEmail(email),
  };
}

/**
 * Five flat columns back into one location.
 *
 * Each optional field is **added only when its column is not NULL**, so a
 * column that does not apply to this kind leaves no property behind at all.
 * Assigning `null` instead would not typecheck against `venue?: string`, and
 * would round-trip through the edit form as a different value.
 */
function toLocation(row: EventRow): EventLocation {
  const location: EventLocation = {
    kind: row.LocationKind as EventLocation["kind"],
  };

  if (row.LocationVenue !== null) location.venue = row.LocationVenue;
  if (row.LocationAddress !== null) location.address = row.LocationAddress;
  if (row.LocationUrl !== null) location.url = row.LocationUrl;
  if (row.LocationPlatform !== null) location.platform = row.LocationPlatform;

  return location;
}

/**
 * One event row plus the ids from its two junction tables.
 *
 * The arrays are passed in rather than fetched here: the caller has already
 * read every co-host and invite in one query and grouped them, which is what
 * keeps a list of events from becoming a list of queries.
 */
export function toEvent(
  row: EventRow,
  coHostIds: string[],
  invitedUserIds: string[],
): EventRecord {
  return {
    id: toId(row.Id),
    title: row.Title,
    summary: row.Summary,
    description: row.Description,
    startsAt: toIso(row.StartsAt),
    endsAt: toIso(row.EndsAt),
    location: toLocation(row),
    category: row.Category as EventCategory,
    accent: row.Accent as AccentKey,
    // `null` is the domain value here, not a missing one: it means unlimited.
    capacity: row.Capacity,
    access: row.Access as EventAccess,
    status: row.Status as EventStatus,
    organizerId: toId(row.OrganizerId),
    coHostIds,
    invitedUserIds,
    createdAt: toIso(row.CreatedAt),
    updatedAt: toIso(row.UpdatedAt),
  };
}

/**
 * One registration row.
 *
 * `message`, `decidedBy` and `decidedAt` follow rule 2: NULL leaves the
 * property off. That is what makes a revived registration -- one the write path
 * cleared on re-registering -- come back as a row with no message and no
 * decision, rather than one carrying three nulls.
 */
export function toRegistration(row: RegistrationRow): Registration {
  const registration: Registration = {
    id: toId(row.Id),
    eventId: toId(row.EventId),
    userId: toId(row.UserId),
    status: row.Status as RegistrationStatus,
    createdAt: toIso(row.CreatedAt),
    updatedAt: toIso(row.UpdatedAt),
  };

  if (row.Message !== null) registration.message = row.Message;
  if (row.DecidedBy !== null) registration.decidedBy = toId(row.DecidedBy);
  if (row.DecidedAt !== null) registration.decidedAt = toIso(row.DecidedAt);

  return registration;
}

/** Junction rows grouped by event, ids lower-cased, order as the query gave. */
export function groupByEvent(rows: MembershipRow[]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();

  for (const row of rows) {
    const eventId = toId(row.EventId);
    const existing = grouped.get(eventId);
    if (existing) existing.push(toId(row.UserId));
    else grouped.set(eventId, [toId(row.UserId)]);
  }

  return grouped;
}
