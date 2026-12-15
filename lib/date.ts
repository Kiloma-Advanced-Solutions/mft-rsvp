/**
 * Date formatting.
 *
 * Locale is pinned to `he-IL` on purpose. Formatting with the ambient locale
 * makes the server and the browser disagree, which shows up as a React
 * hydration warning that is genuinely annoying to track down -- so this stays a
 * literal, and the fact that it is now the same language as the UI does not
 * make reading it off the request any safer.
 *
 * `he-IL` resolves to Latin digits, so a date still looks like "24" and the
 * calendar tile keeps its design.
 *
 * The `relative*` helpers read the clock, so they belong in Server Components
 * or in an effect. Calling them during a client render can also drift from what
 * the server produced.
 */

import { hebrewAnd } from "./labels";

const LOCALE = "he-IL";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const dayNumber = new Intl.DateTimeFormat(LOCALE, { day: "numeric" });
const monthShort = new Intl.DateTimeFormat(LOCALE, { month: "short" });
const weekdayShort = new Intl.DateTimeFormat(LOCALE, { weekday: "short" });
const dateLong = new Intl.DateTimeFormat(LOCALE, {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const dateWithYear = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const timeOnly = new Intl.DateTimeFormat(LOCALE, {
  hour: "2-digit",
  minute: "2-digit",
});

/** "24" — the big number on a date block. */
export function formatDayNumber(iso: string): string {
  return dayNumber.format(new Date(iso));
}

/** "אוג׳" */
export function formatMonthShort(iso: string): string {
  return monthShort.format(new Date(iso));
}

/** "יום ב׳" */
export function formatWeekdayShort(iso: string): string {
  return weekdayShort.format(new Date(iso));
}

/** "יום שני, 24 באוגוסט" */
export function formatDateLong(iso: string): string {
  return dateLong.format(new Date(iso));
}

/** "24 באוגוסט 2026" */
export function formatDateWithYear(iso: string): string {
  return dateWithYear.format(new Date(iso));
}

/** "14:00" */
export function formatTime(iso: string): string {
  return timeOnly.format(new Date(iso));
}

/** "14:00 – 15:30" */
export function formatTimeRange(startIso: string, endIso: string): string {
  /*
    Isolated left-to-right. The two times are digits either side of a neutral
    dash, and in an RTL paragraph the bidi algorithm resolves that dash to the
    paragraph direction and renders the range end-first -- "15:30 – 14:00".
    U+2066/U+2069 pin the run to LTR without affecting anything around it, which
    is what these characters are for; the alternative is a `dir` attribute at
    every one of the call sites.
  */
  return `\u2066${formatTime(startIso)} – ${formatTime(endIso)}\u2069`;
}

/** "שעה ו-30 דקות", "45 דקות", "3 שעות" */
export function formatDuration(startIso: string, endIso: string): string {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (ms <= 0) return "—";

  const hours = Math.floor(ms / HOUR_MS);
  const minutes = Math.round((ms % HOUR_MS) / MINUTE_MS);

  if (hours === 0) return minuteCount(minutes);
  if (minutes === 0) return hourCount(hours);
  return `${hourCount(hours)} ${hebrewAnd(minuteCount(minutes))}`;
}

/**
 * Hebrew counts one and two differently from everything above them -- two is a
 * dual form, not a numeral -- so a count cannot be pasted in front of a noun
 * the way `${n}h` can. Every counted phrase below goes through one of these.
 */
function hourCount(n: number): string {
  if (n === 1) return "שעה";
  if (n === 2) return "שעתיים";
  return `${n} שעות`;
}

function minuteCount(n: number): string {
  if (n === 1) return "דקה";
  if (n === 2) return "שתי דקות";
  return `${n} דקות`;
}

function dayCount(n: number): string {
  if (n === 1) return "יום";
  if (n === 2) return "יומיים";
  return `${n} ימים`;
}

function weekCount(n: number): string {
  if (n === 1) return "שבוע";
  if (n === 2) return "שבועיים";
  return `${n} שבועות`;
}

function monthCount(n: number): string {
  if (n === 1) return "חודש";
  if (n === 2) return "חודשיים";
  return `${n} חודשים`;
}

/* ------------------------------------------------------------------ email */

/*
  Email is read later, somewhere else, so it cannot borrow the formatters above:
  they use the process's own time zone, which is fine for a page rendered and
  read on the same machine and wrong for a message rendered on a server in UTC.
  These name their zone, so an email says the same time wherever it was
  rendered. Apart from the board's greeting below, they are the only ones that
  do -- the screens' formatters are unchanged.

  Daylight saving is the zone database's job: `Intl` applies whichever offset
  Jerusalem had on the event's date, so there is no offset to keep in step.
*/
const EMAIL_TIME_ZONE = "Asia/Jerusalem";

const emailDate = new Intl.DateTimeFormat(LOCALE, {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: EMAIL_TIME_ZONE,
});
const emailTime = new Intl.DateTimeFormat(LOCALE, {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: EMAIL_TIME_ZONE,
});
/** "2026-10-18" -- only compared, never shown. */
const emailDayKey = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: EMAIL_TIME_ZONE,
});

/**
 * Whether an event starts and ends on the same calendar day in Jerusalem --
 * the day the email names, not the UTC day and not "under 24 hours". 23:30 to
 * 00:30 is two days; 00:30 to 02:00 is one, though in UTC it starts the day
 * before.
 */
export function isSameEmailDay(startIso: string, endIso: string): boolean {
  return (
    emailDayKey.format(new Date(startIso)) ===
    emailDayKey.format(new Date(endIso))
  );
}

/** "יום ראשון, 18 באוקטובר 2026", in Jerusalem time. */
export function formatEmailDate(iso: string): string {
  return emailDate.format(new Date(iso));
}

/**
 * "יום רביעי, 16 בדצמבר 2026 בשעה 15:02", in Jerusalem time: one end of an
 * event that spans more than one day, complete on its own.
 *
 * The space after "בשעה" is U+00A0, so a narrow screen never leaves the time
 * alone on the next line. It follows a Hebrew word, so it is not the space
 * after digits that needs an RLM in `formatEmailTimeRange`; the line starts
 * with Hebrew, not with a number, for the same reason.
 */
export function formatEmailDateTime(iso: string): string {
  const date = new Date(iso);
  return `${emailDate.format(date)} בשעה\u00A0${emailTime.format(date)}`;
}

/**
 * "09:30 עד 17:00", in Jerusalem time. Only for an event that starts and ends
 * on the same day (`isSameEmailDay`); a longer event is shown as two
 * `formatEmailDateTime` rows instead.
 *
 * Joined by a word rather than a dash, which is what lets it drop the bidi
 * isolates `formatTimeRange` relies on: a dash between two numbers is neutral,
 * so a right-to-left paragraph reorders the range end-first, while a Hebrew
 * word pins the order in either direction. The isolates themselves are not an
 * option in mail -- Outlook 2016 cannot be counted on to honour them, and in
 * the plain-text part they are invisible characters in a copied time.
 *
 * One mark is still added: U+200F (RLM) straight after the start time. In the
 * organization the range was reported as "11:40עד 13:40", although the string
 * has a plain space on both sides of "עד" and a browser draws both. A browser
 * shows the same lost space when the space after the start time is forced into
 * the number's left-to-right run. The suspected cause is that the reporting
 * client -- probably Outlook's Word engine -- splits the text that way; this
 * is not confirmed. The RLM is a right-to-left character, so the space falls
 * between two right-to-left characters whichever run it is given to. Whether
 * it fixes the organization's Outlook has not been verified.
 */
export function formatEmailTimeRange(startIso: string, endIso: string): string {
  const startTime = emailTime.format(new Date(startIso));
  const endTime = emailTime.format(new Date(endIso));
  return `${startTime}\u200F עד ${endTime}`;
}

/* --------------------------------------------------------------- greeting */

/** The four parts of the day the board's greeting knows. */
export type PartOfDay = "morning" | "noon" | "evening" | "night";

/*
  The one screen value in Jerusalem time rather than the process's own zone,
  for the reason the email formatters give: the people greeted are in Israel,
  and the server's zone is not assumed. Daylight saving is the zone database's
  job here too.
*/
const jerusalemHour = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  hourCycle: "h23",
  timeZone: EMAIL_TIME_ZONE,
});

/**
 * The part of the day in Jerusalem: morning 05:00-11:59, noon 12:00-16:59,
 * evening 17:00-21:59 and night 22:00-04:59. Reads the clock unless given a
 * moment, so -- like the `relative*` helpers -- call it from a Server
 * Component, never during a client render.
 */
export function partOfDay(now: Date = new Date()): PartOfDay {
  const hour = Number(jerusalemHour.formatToParts(now).find((part) => part.type === "hour")?.value);
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "noon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}


export function isPast(iso: string): boolean {
  return new Date(iso).getTime() < Date.now();
}

/** Whole calendar days between today and the given date. Negative is the past. */
export function daysUntil(iso: string): number {
  const target = new Date(iso);
  target.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / DAY_MS);
}

/** "היום", "מחר", "בעוד 4 ימים", "לפני 3 ימים", "בעוד 3 שבועות". */
export function formatRelativeDay(iso: string): string {
  const days = daysUntil(iso);

  if (days === 0) return "היום";
  if (days === 1) return "מחר";
  if (days === -1) return "אתמול";

  // Same buckets as before; only the wording is Hebrew.
  if (days > 0) {
    if (days < 7) return `בעוד ${dayCount(days)}`;
    if (days < 14) return "בשבוע הבא";
    if (days < 31) return `בעוד ${weekCount(Math.round(days / 7))}`;
    return `בעוד ${monthCount(Math.round(days / 30))}`;
  }

  const ago = Math.abs(days);
  if (ago < 7) return `לפני ${dayCount(ago)}`;
  if (ago < 14) return "בשבוע שעבר";
  if (ago < 31) return `לפני ${weekCount(Math.round(ago / 7))}`;
  return `לפני ${monthCount(Math.round(ago / 30))}`;
}

/**
 * Key for grouping events into calendar days: "2026-08-24" in local time.
 * `toISOString()` would be wrong here — it shifts into UTC and can move an
 * evening event to the next day.
 */
export function toDayKey(iso: string): string {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** ISO string trimmed to what `<input type="datetime-local">` expects. */
export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** The inverse: a `datetime-local` value back to a full ISO timestamp. */
export function fromDateTimeLocalValue(value: string): string {
  return new Date(value).toISOString();
}
