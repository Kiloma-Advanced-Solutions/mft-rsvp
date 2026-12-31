/**
 * Calendar arithmetic for the date picker: which days a month shows, which day
 * is a week or a month away, and how a day is written.
 *
 * A day here is the text "2026-12-31" and nothing more -- no time, no zone, not
 * an instant. That is why none of it is in `lib/date.ts`, whose every function
 * turns an instant into Jerusalem's reading of it or back. `Date` is used below
 * only as a calendar, always in UTC, where every day has 24 hours, so neither
 * the machine's zone nor a clock change can move a day.
 *
 * Fixed-width text also sorts by date, so two days compare with `<`.
 */

const DAYS_IN_WEEK = 7;

const monthAndYear = new Intl.DateTimeFormat("he-IL", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const fullDay = new Intl.DateTimeFormat("he-IL", {
  dateStyle: "full",
  timeZone: "UTC",
});
const shortWeekday = new Intl.DateTimeFormat("he-IL", {
  weekday: "short",
  timeZone: "UTC",
});

function toDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** A moved date as text, or `from` when it left the four-digit years. */
function toDay(date: Date, from: string): string {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? date.toISOString().slice(0, 10) : from;
}

export function addDays(day: string, count: number): string {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return toDay(date, day);
}

/**
 * The same day of another month, or that month's last day when it is shorter:
 * a month after 31 January is 28 February, or 29 in a leap year.
 */
export function addMonths(day: string, count: number): string {
  const date = toDate(day);
  const dayOfMonth = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + count);
  date.setUTCDate(Math.min(dayOfMonth, daysInMonth(date)));
  return toDay(date, day);
}

/** Day 0 of the next month is the last of this one, leap years included. */
function daysInMonth(date: Date): number {
  const last = new Date(date);
  last.setUTCMonth(date.getUTCMonth() + 1, 0);
  return last.getUTCDate();
}

/** 0 for Sunday, which starts the week, to 6 for Saturday. */
export function weekdayOf(day: string): number {
  return toDate(day).getUTCDay();
}

/**
 * The month `day` is in, as weeks from Sunday to Saturday. The places before
 * the first of the month and after its last are `null`.
 */
export function monthWeeks(day: string): Array<Array<string | null>> {
  const month = day.slice(0, 8);
  const places: Array<string | null> = Array.from(
    { length: weekdayOf(`${month}01`) },
    () => null,
  );
  for (let number = 1; number <= daysInMonth(toDate(`${month}01`)); number += 1) {
    places.push(month + String(number).padStart(2, "0"));
  }
  while (places.length % DAYS_IN_WEEK !== 0) places.push(null);

  return Array.from({ length: places.length / DAYS_IN_WEEK }, (_, week) =>
    places.slice(week * DAYS_IN_WEEK, (week + 1) * DAYS_IN_WEEK),
  );
}

/** "דצמבר 2026" */
export function formatMonth(day: string): string {
  return monthAndYear.format(toDate(day));
}

/** "יום ה׳" */
export function formatWeekday(day: string): string {
  return shortWeekday.format(toDate(day));
}

/** "31/12/2026", as the picker shows the chosen day. */
export function formatDay(day: string): string {
  const [year, month, dayOfMonth] = day.split("-");
  return `${dayOfMonth}/${month}/${year}`;
}

/** "יום חמישי, 31 בדצמבר 2026", for a screen reader. */
export function formatFullDay(day: string): string {
  return fullDay.format(toDate(day));
}

/**
 * A typed time as "HH:mm", or `null` when it is not one. The colon may be left
 * out, or be a dot, and an hour may be one digit: "930" and "9:30" are 09:30.
 * Nothing is rounded or corrected: 24:00, 12:60 and "9" are refused.
 */
export function parseTypedTime(text: string): string | null {
  const match = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const [, hour, minute] = match;
  if (Number(hour) > 23 || Number(minute) > 59) return null;
  return `${hour.padStart(2, "0")}:${minute}`;
}

/**
 * A day and a time as they stand in the date picker, either of them perhaps
 * unfinished. The time is the text as typed.
 */
export type DateTimeEntry = { day: string; time: string };

/** "2026-12-31T14:30", or empty, as its two halves. */
export function toDateTimeEntry(value: string): DateTimeEntry {
  return { day: value.slice(0, 10), time: value.slice(11, 16) };
}

/** The halves back together, or empty while one is missing or is not a time. */
export function toDateTimeValue({ day, time }: DateTimeEntry): string {
  const typed = parseTypedTime(time);
  return day === "" || typed === null ? "" : `${day}T${typed}`;
}
