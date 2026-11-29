/**
 * Finding people and acting on an employee by username (M13 S5; decisions
 * M13-D11, D12, and S5's D1–D4). SERVER ONLY.
 *
 * THE SEARCH. A host types the beginning of a name; `createPeopleSearch` reads the
 * candidates -- the development fixtures whose stored name matches, on a
 * development server only (D2), then the active People rows whose first name,
 * last name, `first last` or username begins with the text (`searchDirectory`) --
 * and walks them in order, keeping each one the existing rules would accept
 * (`canOfferInvitation` / `canOfferShare` in `lib/permissions.ts`), until five
 * are found. The database narrows by data only; every rule is decided here, by
 * the same functions the action routes ask. At most `SEARCH_CANDIDATE_CAP`
 * People rows are walked (D4): when there are more and fewer than five were
 * accepted, the answer says `incomplete`, so the host is asked to type more
 * rather than told that nobody matches. Nothing is written, and nothing about a
 * person leaves the server but a name, initials, an accent and the identifier
 * the action needs -- a fixture's user id, an employee's username (C1). Never an
 * address.
 *
 * ACTING BY USERNAME. `resolveEmployee` applies sign-in's eligibility (M13-D4)
 * to sign-in's own People read: exactly one People row, active, a username a
 * session could carry, a usable name. `createEmployeeInvitation` then runs the
 * invitation rule **before** anything is written, creates the mapping row only
 * if the employee has none (M13-D1) -- `ensureMapping`, whose unique index makes
 * a race end with one row -- and invites through the locked write every
 * invitation uses. It never writes a role. Sharing creates no row at all.
 *
 * Built from its inputs, like `createSignIn`: the database steps are handed in,
 * so `check:auth` runs every branch against fakes.
 */

import "server-only";

import { ApiError, readJson } from "./api";
import { isUsername } from "./auth/identity";
import { isDevelopment } from "./auth/routes";
import { SEARCH_CANDIDATE_CAP, type DirectoryEntry } from "./data/people";
import { toResolvedUser, type UserReadRow } from "./data/rows";
import type { InvitationWrite } from "./data/events";
import { PERSON_REQUEST_LABELS } from "./labels";
import {
  canOfferInvitation,
  canOfferShare,
  getInvitationAvailability,
} from "./permissions";
import type {
  EventRecord,
  InvitationAvailability,
  PeopleSearchResult,
  PersonResult,
  ResolvedUser,
  SearchPurpose,
  User,
} from "./types";

/** The most people one search returns (M13-D11). */
export const SEARCH_RESULT_LIMIT = 5;
/**
 * The shortest and longest search text, counted in characters, after trimming:
 * one character is a search (S5 follow-up, superseding S5's two), while an
 * empty or all-whitespace text is not -- the field asks nothing of the server.
 */
export const SEARCH_QUERY_MIN = 1;
export const SEARCH_QUERY_MAX = 50;

/** The search text, trimmed, or `null` when it is too short, too long or not text. */
export function parseSearchQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const q = raw.trim();
  const length = [...q].length;
  if (length < SEARCH_QUERY_MIN || length > SEARCH_QUERY_MAX) return null;
  // Control characters, tabs and newlines included, are never part of a name.
  if (/\p{Cc}/u.test(q)) return null;
  return q;
}

export function parseSearchPurpose(raw: unknown): SearchPurpose | null {
  return raw === "invite" || raw === "share" ? raw : null;
}

/** A candidate as the search walks it: the resolved person and their username, if an employee. */
type Candidate = ResolvedUser & { userName: string | null };

/** A People search row, resolved -- with the sign-in username rule applied on top. */
function toCandidate(row: UserReadRow): Candidate {
  const resolved = toResolvedUser(row);
  // A username a session cannot carry is someone who could never sign in to
  // see what they were sent (M13 S3, C4): not offered, like an unknown one.
  const usable = row.UserName !== null && isUsername(row.UserName);
  return {
    ...resolved,
    standing: usable ? resolved.standing : "unavailable",
    userName: row.UserName,
  };
}

function toResult(candidate: Candidate): PersonResult {
  const { name, initials, accent, id } = candidate.user;
  return candidate.userName === null
    ? { userId: id, name, initials, accent }
    : { username: candidate.userName, name, initials, accent };
}

/**
 * The first five candidates `accept` keeps, in the order given; `incomplete`
 * when the window was cut off (`truncated`) and fewer than five were found.
 * Pure, so the boundaries are checked without a database.
 */
export function pickResults(
  candidates: readonly Candidate[],
  truncated: boolean,
  accept: (candidate: Candidate) => boolean,
): PeopleSearchResult {
  const people: PersonResult[] = [];
  for (const candidate of candidates) {
    if (people.length === SEARCH_RESULT_LIMIT) break;
    if (accept(candidate)) people.push(toResult(candidate));
  }
  return { people, incomplete: truncated && people.length < SEARCH_RESULT_LIMIT };
}

export type PeopleSearchSources = {
  /** Up to `SEARCH_CANDIDATE_CAP + 1` People rows matching the text, in order. */
  searchDirectory: (q: string) => Promise<UserReadRow[]>;
  /** The development fixtures whose name matches; asked only on a development server. */
  searchLocalUsers: (q: string) => Promise<ResolvedUser[]>;
  env?: Readonly<Record<string, string | undefined>>;
};

/** Builds the search the `/api/events/[id]/people` route runs. */
export function createPeopleSearch(sources: PeopleSearchSources) {
  return async function searchPeople(
    event: EventRecord,
    viewer: User,
    { q, purpose }: { q: string; purpose: SearchPurpose },
  ): Promise<PeopleSearchResult> {
    const development = isDevelopment(sources.env);
    const environment = { development };

    const fixtures: Candidate[] = development
      ? (await sources.searchLocalUsers(q)).map((person) => ({ ...person, userName: null }))
      : [];
    const rows = await sources.searchDirectory(q);
    const truncated = rows.length > SEARCH_CANDIDATE_CAP;
    const employees = rows.slice(0, SEARCH_CANDIDATE_CAP).map(toCandidate);

    const accept =
      purpose === "invite"
        ? (candidate: Candidate) => canOfferInvitation(event, candidate, environment)
        : (candidate: Candidate) => canOfferShare(event, candidate, viewer, environment);

    return pickResults([...fixtures, ...employees], truncated, accept);
  };
}

/* ------------------------------------------------- acting on an employee */

/** The longest `username` a by-username body may carry; far above any real one. */
export const USERNAME_FIELD_MAX = 256;

/**
 * The `username` of a by-username request body, or `null` when the body does
 * not carry one: not an object, no `username`, not a string, empty or all
 * whitespace, or absurdly long. Returned as sent -- whether it is a username
 * anyone could have is `resolveEmployee`'s question, answered with the same 404
 * as an unknown employee, so a malformed request (400) stays distinguishable
 * from one that names nobody the route may act on (404).
 */
export function parseUsernameField(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const raw = (body as { username?: unknown }).username;
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > USERNAME_FIELD_MAX) return null;
  return raw;
}

/**
 * Reads a by-username request's body (S5 follow-up: the username travels in
 * the body, never in the URL, where access logs keep it). Malformed JSON, and
 * a body `parseUsernameField` refuses, are a 400 with fixed words; nothing that
 * was sent is echoed. Call it once the event and the caller are settled, as
 * every event route reads its body.
 */
export async function readUsernameBody(request: Request): Promise<string> {
  const username = parseUsernameField(await readJson<unknown>(request));
  if (username === null) {
    throw ApiError.badRequest(PERSON_REQUEST_LABELS.invalidUsername, undefined, "invalid_username");
  }
  return username;
}

/** An employee a route may act on: who they are, and their mapping row if any. */
export type EmployeeTarget = {
  /** Resolved as everyone is; `user.id` is `""` until they have a mapping row. */
  person: ResolvedUser;
  /** People's own spelling of the username. */
  userName: string;
  mappingId: string | null;
};

/**
 * The employee `requested` names, by sign-in's own rules (M13-D4): exactly one
 * People row, active, a username a session could carry and that is the one
 * asked for, a usable name. `null` for anyone else -- unknown, ambiguous,
 * inactive or unusable alike, so a route answers them all the same way.
 */
export function resolveEmployee(entries: readonly DirectoryEntry[], requested: string): EmployeeTarget | null {
  if (entries.length !== 1) return null;
  const [entry] = entries;
  if (!entry.isActive || !isUsername(entry.userName)) return null;
  if (entry.userName.toLowerCase() !== requested.toLowerCase()) return null;
  const person = toResolvedUser({
    Id: entry.mappingId ?? "",
    UserName: entry.userName,
    Name: null,
    Email: null,
    Title: null,
    Role: null,
    PeopleMatches: 1,
    FirstName: entry.firstName,
    LastName: entry.lastName,
    PeopleEmail: entry.email,
    IsActive: true,
    DirectoryRole: entry.role,
  });
  if (person.standing !== "active") return null;
  return { person, userName: entry.userName, mappingId: entry.mappingId };
}

export type EmployeeInvitationSources = {
  /** Sign-in's People read: at most two rows, with the role and mapping rows. */
  findPeople: (userName: string) => Promise<DirectoryEntry[]>;
  /** The mapping row's id, creating the row if there is none. */
  ensureMapping: (userName: string) => Promise<string>;
  /** The locked invitation write every invitation uses. */
  invite: (eventId: string, invitee: User) => Promise<InvitationWrite>;
};

export type EmployeeInvitation =
  /** Not an employee who may be invited anew: the route's 404. */
  | { outcome: "unavailable" }
  /**
   * The invitation rule refused before anything was written. `userId` is the
   * employee's user row, if they have one, for the audit row's subject.
   */
  | { outcome: "closed"; availability: Extract<InvitationAvailability, { state: "closed" }>; userId: string | null }
  /** The write ran; its own outcome says what happened. */
  | { outcome: "written"; invitee: User; write: InvitationWrite };

/** Builds the invitation `POST …/invitations/by-username/[username]` runs. */
export function createEmployeeInvitation(sources: EmployeeInvitationSources) {
  return async function inviteEmployee(event: EventRecord, username: string): Promise<EmployeeInvitation> {
    if (!isUsername(username)) return { outcome: "unavailable" };
    const target = resolveEmployee(await sources.findPeople(username), username);
    if (target === null) return { outcome: "unavailable" };

    // Every rule first, so a refusal leaves nothing behind -- not even a
    // mapping row. An employee with no row yet is invited by nobody and hosts
    // nothing, so only their role can make them someone who manages it.
    const availability = getInvitationAvailability(event, { invitee: target.person.user });
    if (availability.state === "closed") return { outcome: "closed", availability, userId: target.mappingId };

    const id = target.mappingId ?? (await sources.ensureMapping(target.userName));
    const invitee: User = { ...target.person.user, id };
    // The write asks the rule again under the event-row lock, now with the id.
    return { outcome: "written", invitee, write: await sources.invite(event.id, invitee) };
  };
}
