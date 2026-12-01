/**
 * How a person is shown, and the two directory rules every reader of People
 * shares (M13 S4, decisions C1 and C2).
 *
 * Pure: no database, no request, no `server-only`. The session resolver
 * (`lib/auth/currentUser.ts`), organizational sign-in (`lib/auth/signIn.ts`)
 * and the user reads (`lib/data/rows.ts`) all import it, so the signed-in
 * person's avatar in the rail and the same person in a list are always
 * computed by the same functions from the same inputs, and sign-in and the
 * lists can never disagree about someone's name or role.
 *
 * Nothing here is stored. Initials and accent are worked out on every read;
 * `Events_Users` keeps only what it already held (M13-D1).
 */

import type { AccentKey, UserRole } from "./types.ts";

/**
 * The six accent tokens, in the order `app/styles/tokens.css` defines them.
 * An avatar's tint is one of these and nothing else.
 */
export const AVATAR_ACCENTS: readonly AccentKey[] = ["violet", "blue", "emerald", "amber", "rose", "cyan"];

/**
 * A People name as a person's display name: first name, a space, last name,
 * each trimmed. Exactly what sign-in puts in the session token, so the name in
 * the rail and the name in a list are the same string.
 */
export function personName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim();
}

/**
 * The longest display name a session token carries, in JavaScript string
 * length (UTF-16 code units) -- the measure `lib/auth/token.ts` checks, which
 * imports it from here. It matches `Events_Users.Name`, `nvarchar(200)`.
 */
export const MAX_NAME_LENGTH = 200;

const ELLIPSIS = "…";

/**
 * An employee's display name (Copilot review of PR #57, finding 3). Display
 * only: who may sign in, be invited or be shared with is decided elsewhere,
 * by People's `IsActive`, the username and the event rules -- never by the
 * name (TASKS.md M13, M13-D4).
 *
 *   - first and last name, each trimmed, joined by one space (`personName`);
 *     one of them alone when the other is empty or whitespace;
 *   - both empty or whitespace: the People username, as People spells it;
 *   - longer than `MAX_NAME_LENGTH`: cut between grapheme clusters, so a
 *     Hebrew letter keeps its vowel marks and no surrogate pair or emoji
 *     sequence is split, then "…" -- and the whole result, ellipsis
 *     included, is at most `MAX_NAME_LENGTH` code units, because a grapheme
 *     can be several code units and the token counts code units.
 *
 * A missing name -- NULL in People, or undefined -- counts as empty, here
 * and nowhere else, so no caller has to normalize it first (Copilot review
 * of PR #57): People's `FirstName` and `LastName` are NOT NULL on DEV, which
 * is not assumed of the organization's.
 *
 * Text is otherwise kept as it is: no normalization, no change of case.
 * Non-empty whenever `userName` is a username sign-in accepts; empty only for
 * a blank name with a blank username, which no eligible employee has.
 */
export function employeeDisplayName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  userName: string,
): string {
  const name = personName(firstName ?? "", lastName ?? "") || userName.trim();
  if (name.length <= MAX_NAME_LENGTH) return name;
  let kept = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name)) {
    if (kept.length + segment.length + ELLIPSIS.length > MAX_NAME_LENGTH) break;
    kept += segment;
  }
  kept = kept.trimEnd();
  // Only a single grapheme longer than the whole limit leaves nothing to show.
  return kept === "" ? userName.trim().slice(0, MAX_NAME_LENGTH) : `${kept}${ELLIPSIS}`;
}

/** The role rows that mean something more than a member (M13-D3). */
const ELEVATED_ROLES: ReadonlySet<string> = new Set<UserRole>(["organizer", "admin"]);

/**
 * An organizational user's role: `Events_UserRoles` when it says `organizer`
 * or `admin`, otherwise `member` -- no row, a `member` row, or anything else.
 * The same rule sign-in applies to the person signing in, applied to everyone.
 */
export function directoryRole(raw: string | null): UserRole {
  return raw !== null && ELEVATED_ROLES.has(raw) ? (raw as UserRole) : "member";
}

/** The first letter or digit of a word, by code point, so no letter is split. */
function firstSignificant(word: string): string {
  for (const character of word) {
    if (/[\p{L}\p{N}]/u.test(character)) return character;
  }
  return "";
}

/**
 * An avatar's initials: the first letter of the first word of the name and the
 * first letter of the last word -- for an employee, of the first name and of
 * the last name. Hebrew and English alike; a letter with no case is left as it
 * is. `?` when the name has no letter at all.
 */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/u).filter((word) => firstSignificant(word) !== "");
  if (words.length === 0) return "?";
  const first = firstSignificant(words[0]);
  const last = words.length > 1 ? firstSignificant(words[words.length - 1]) : "";
  return `${first}${last}`.toUpperCase();
}

/**
 * The first word of a display name, which the board's greeting addresses the
 * signed-in person by. Display only.
 *
 * An employee's display name is People's first name and then last name
 * (`employeeDisplayName`), so this is the first name -- the first word of it,
 * when the first name has more than one ("בת שבע" gives "בת"). With a blank
 * first name it is the last name, and with both blank the username, the same
 * fallbacks the name itself has. A development persona's is the first word of
 * its stored name. Empty only for an empty or all-whitespace name, which no
 * session carries.
 */
export function firstWordOf(name: string): string {
  return name.trim().split(/\s+/u)[0] ?? "";
}

/**
 * An avatar's tint from a stable key: the same key always gets the same one,
 * in every list and in the rail, and a rename does not change it. FNV-1a over
 * the lower-cased key, then one of the six.
 *
 * The key (M13 S5, D3): a development fixture's user id; an employee's People
 * username, which is theirs before they have a user row and stays theirs after,
 * so search results, lists and the rail agree.
 */
export function accentFor(id: string): AccentKey {
  let hash = 0x811c9dc5;
  for (const character of id.toLowerCase()) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return AVATAR_ACCENTS[hash % AVATAR_ACCENTS.length];
}
