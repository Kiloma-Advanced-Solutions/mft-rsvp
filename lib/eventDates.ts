/**
 * The event form's two dates while they are being chosen: what is wrong with
 * them, and how early each may be.
 *
 * It states no rule of its own. Reading and ordering are `parseSchedule()`'s,
 * an untouched date is `keepStoredDates()`'s, and what may move and to when is
 * `checkEventSchedule()`'s -- the functions a save goes through, here with the
 * browser's clock. The server runs them again, and its answer is the one that
 * counts.
 *
 * Everything is compared as instants, after Jerusalem's conversion, so the
 * nights the clocks change are judged here as they are on a save.
 */
import { parseTypedTime, toDateTimeValue } from "./calendar";
import type { DateTimeEntry } from "./calendar";
import { fromDateTimeLocalValue, toDateTimeLocalValue } from "./date";
import { keepStoredDates, parseSchedule } from "./eventInput";
import type { EventFieldErrors } from "./eventInput";
import { EVENT_FORM_ERRORS, scheduleRefusalNote } from "./labels";
import { checkEventSchedule, getScheduleLocks } from "./permissions";
import type { EventRecord } from "./types";

type DateName = "startsAt" | "endsAt";

/** Both dates as they stand in the form, finished or not. */
export type EventDates = Record<DateName, DateTimeEntry>;

/** The event as stored, or `null` while it is being created. */
type StoredSchedule = Pick<EventRecord, "status" | DateName> | null;

type DateErrors = Pick<EventFieldErrors, DateName>;

/** What each date would be saved as, and what is wrong with it by itself. */
function resolveDates(dates: EventDates, stored: StoredSchedule) {
  const values = {
    startsAt: toDateTimeValue(dates.startsAt),
    endsAt: toDateTimeValue(dates.endsAt),
  };
  if (stored === null) return parseSchedule(values);

  const initial = {
    startsAt: toDateTimeLocalValue(stored.startsAt),
    endsAt: toDateTimeLocalValue(stored.endsAt),
  };
  // A locked date cannot be edited, so it reads as it did and is kept anyway.
  return parseSchedule(
    keepStoredDates(values, { initial, stored, locks: {} }).values,
  );
}

/** Every reason these dates would be refused, one message to a date. */
export function reviewDates(
  dates: EventDates,
  stored: StoredSchedule,
  now: number,
): DateErrors {
  const { startsAt, endsAt, errors } = resolveDates(dates, stored);
  const found = { ...errors };

  if (startsAt !== null) {
    // An end that is not there yet is not judged: it stands in as unchanged.
    const schedule = checkEventSchedule(
      stored,
      { startsAt, endsAt: endsAt ?? stored?.endsAt ?? startsAt },
      now,
    );
    if (!schedule.ok) {
      const { startsAt: start, endsAt: end } = schedule.errors;
      if (start) found.startsAt ??= scheduleRefusalNote(start);
      if (end) found.endsAt ??= scheduleRefusalNote(end);
    }
  } else if (endsAt !== null && dates.startsAt.day !== "") {
    // A start with a day and no time yet: an end before that day is wrong
    // whatever the time turns out to be.
    const earliest = firstMinuteOf(dates.startsAt.day);
    found.endsAt = parseSchedule({ startsAt: earliest, endsAt }).errors.endsAt;
  }

  // A time that was typed and is not one is a mistake to correct, not a date
  // that is missing, so this replaces "choose when" rather than joining it.
  for (const name of ["startsAt", "endsAt"] as const) {
    if (hasRefusedTime(dates[name])) found[name] = EVENT_FORM_ERRORS.timeInvalid;
  }
  return found;
}

/**
 * The form's errors after one date was changed and left: the dates' errors as
 * they stand now, and every other field's untouched.
 *
 * A new end cannot put a start right or wrong, so only the end is judged again;
 * a new start judges both, for their order. What the server said about a start
 * therefore stays until the start itself changes. A date still being filled in
 * is not called missing until a save has said so.
 */
export function settleDateErrors(
  shown: EventFieldErrors,
  changed: DateName,
  dates: EventDates,
  stored: StoredSchedule,
  now: number,
): EventFieldErrors {
  const found = reviewDates(dates, stored, now);
  const next = { ...shown };
  for (const name of changed === "startsAt"
    ? (["startsAt", "endsAt"] as const)
    : (["endsAt"] as const)) {
    const unfinished =
      toDateTimeValue(dates[name]) === "" && !hasRefusedTime(dates[name]);
    if (found[name] && (!unfinished || shown[name])) next[name] = found[name];
    else delete next[name];
  }
  return next;
}

/**
 * The moment each date has to be later than, for the picker to offer nothing a
 * save is certain to refuse.
 *
 * A new start is later than now. An end is later than its start, and so later
 * than now as well -- except beside a draft's stored start that has passed,
 * which may keep an end that has passed too. Until the start has a time its day
 * is what is known, and until it has a day, only that it will be in the future.
 */
export function dateLimits(
  dates: EventDates,
  stored: StoredSchedule,
  now: number,
): Record<DateName, string> {
  const present = new Date(now).toISOString();
  const { startsAt } = resolveDates(dates, stored);

  const keptAndMovable =
    stored !== null &&
    startsAt === stored.startsAt &&
    getScheduleLocks(stored, now).startsAt === undefined;
  if (keptAndMovable) return { startsAt: present, endsAt: startsAt };

  const { day } = dates.startsAt;
  const start = startsAt ?? (day === "" ? present : firstMinuteOf(day));
  return {
    startsAt: present,
    endsAt: Date.parse(start) > now ? start : present,
  };
}

function firstMinuteOf(day: string): string {
  return fromDateTimeLocalValue(`${day}T00:00`);
}

function hasRefusedTime({ time }: DateTimeEntry): boolean {
  return time.trim() !== "" && parseTypedTime(time) === null;
}
