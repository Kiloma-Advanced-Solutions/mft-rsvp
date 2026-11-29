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
