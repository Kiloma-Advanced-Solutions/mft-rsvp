/**
 * `EVENTS_MAIL_RECIPIENT_OVERRIDE` (M16 S1): one address that every outgoing
 * email is sent to instead of its intended recipient, so a test environment
 * can exercise the real mail service without reaching real people.
 *
 *   absent, or set to nothing    normal delivery, to the intended recipient;
 *   one valid address            delivery to that address only;
 *   anything else                no delivery at all -- never a fall-back to
 *                                the intended recipient.
 *
 * "Anything else" includes a value of only whitespace (which a quoted
 * `"  "` in an env file produces): it is not empty, so it is not "off", and
 * a variable someone set to something they cannot see is safer refused than
 * read as "send to the real people". Whitespace around a valid address is
 * trimmed, as it is for the sender address.
 *
 * Applied in one place, `sendMail()` in `lib/services/emailService.ts`, after
 * every authorisation and eligibility check has passed: it only changes where
 * an already-permitted email goes, and grants nothing. It is read on every
 * send and at start-up, never cached, so a change needs a restart and no
 * rebuild. It is the same in every authentication mode and build.
 *
 * The address itself never leaves this module's callers: it is not logged,
 * audited or returned to a client.
 *
 * Deliberately NOT `server-only` and free of `@/` paths, so `instrumentation.ts`
 * and the bare-Node self-check (`npm run check:logging`) can import it.
 */

import { isPlausibleRecipientEmail } from "./recipientEmail.ts";

export const RECIPIENT_OVERRIDE_VAR = "EVENTS_MAIL_RECIPIENT_OVERRIDE";

export type RecipientOverride =
  | { state: "off" }
  | { state: "active"; address: string }
  | { state: "invalid" };

/**
 * Characters that make a value something other than exactly one bare
 * address: list separators (`,` `;`), display-name and quoting syntax
 * (`<` `>` `"` `'` `(` `)` `[` `]` `\` `:`), and whitespace. The mail service's
 * handling of any of them is unknown, and a value that could be read as two
 * recipients must not be read as one.
 */
const NOT_ONE_ADDRESS = /[\s,;<>"'()[\]\\:]/;

/** True when `value` is exactly one plain address and nothing else. */
export function isSingleOverrideAddress(value: string): boolean {
  if (NOT_ONE_ADDRESS.test(value)) return false;
  if (value.split("@").length !== 2) return false;
  return isPlausibleRecipientEmail(value);
}

/** The override as configured now. Reads `env` afresh on every call. */
export function readRecipientOverride(
  env: Record<string, string | undefined> = process.env,
): RecipientOverride {
  const raw = env[RECIPIENT_OVERRIDE_VAR];
  if (raw === undefined || raw === "") return { state: "off" };
  const value = raw.trim();
  if (value === "" || !isSingleOverrideAddress(value)) return { state: "invalid" };
  return { state: "active", address: value };
}
