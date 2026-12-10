/**
 * The shape of a username this application accepts (M13 S2; moved here in
 * M15). Deliberately NOT `server-only` and free of anything else: `./mode.ts`
 * validates `EVENTS_LOCAL_USERNAME` with it, and `proxy.ts` imports that
 * module. `./identity.ts` re-exports it, so the rest of the code keeps
 * importing it from there.
 *
 * A letter or digit, then letters, digits, `.`, `_` or `-`, 50 characters at
 * most -- the width of `People.UserName`.
 */

const USERNAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;

/** True when `value` has the shape of a username. */
export function isUsername(value: unknown): value is string {
  return typeof value === "string" && USERNAME.test(value);
}
