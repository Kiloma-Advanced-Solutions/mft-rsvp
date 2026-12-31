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
 * The time zone is pinned too, to Asia/Jerusalem: the people reading are in
 * Israel, and neither the server's own zone nor the browser's is assumed.
 * Every calendar day, date and time shown comes from it -- on the screens, in
 * the email and in the relative labels -- so none of them can disagree about
 * which day it is, and the event form's `datetime-local` values are read and
 * written in it too. Daylight saving is the zone database's job: `Intl` applies
 * whichever offset Jerusalem had on the date, so there is no offset here to
 * keep in step.
 *
 * The `relative*` helpers read the clock, so they belong in Server Components
 * or in an effect. Calling them during a client render can also drift from what
 * the server produced.
 */

const LOCALE = "he-IL";
const TIME_ZONE = "Asia/Jerusalem";

const DAY_MS = 24 * 60 * 60 * 1000;

const dayNumber = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  timeZone: TIME_ZONE,
});
const monthShort = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  timeZone: TIME_ZONE,
});
const weekdayShort = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  timeZone: TIME_ZONE,
});
const dayAndMonth = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "long",
  timeZone: TIME_ZONE,
});
const dateLong = new Intl.DateTimeFormat(LOCALE, {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: TIME_ZONE,
});
const dateWithYear = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});
const dateLongWithYear = new Intl.DateTimeFormat(LOCALE, {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});
const timeOnly = new Intl.DateTimeFormat(LOCALE, {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});
/** An instant's clock reading in Jerusalem, field by field, for the form. */
const wallClock = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: TIME_ZONE,
});
/** "2026-08-24" -- compared and counted with, never shown. */
const dayKey = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: TIME_ZONE,
});

/**
 * An instant's calendar day in Jerusalem, for grouping and comparing:
 * "2026-08-24". `toISOString()` would be wrong here — it shifts into UTC and
 * can move an evening event to the next day.
 */
export function toDayKey(iso: string): string {
  return dayKey.format(new Date(iso));
}

/**
 * Whether an event starts and ends on the same calendar day in Jerusalem --
 * the day people call it, not the UTC day and not "under 24 hours". 23:30 to
 * 00:30 is two days; 00:30 to 02:00 is one, though in UTC it starts the day
 * before. The board, the detail page and the email all decide through this.
 */
export function isSameDay(startIso: string, endIso: string): boolean {
  return toDayKey(startIso) === toDayKey(endIso);
}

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

/**
 * "16–17 בדצמבר", "31 בינואר עד 2 בפברואר", "30 בדצמבר עד 2 בינואר 2027": the
 * dates of an event that ends on a later day (`isSameDay` is false), without
 * its times -- for the board's card, where the detail page has the rest.
 *
 * The two day numbers are isolated left-to-right for the reason
 * `formatTimeRange` gives. The longer forms are joined by a Hebrew word, which
 * pins their order by itself.
 *
 * Across a new year the end carries its year, and the start's is the one
 * before it. That only holds while the range is shorter than a year, and
 * nothing limits an event's length, so a longer one names both:
 * "16 בדצמבר 2026 עד 17 בדצמבר 2027".
 */
export function formatDateRange(startIso: string, endIso: string): string {
  const [startYear, startMonth, startDay] = toDayKey(startIso).split("-");
  const [endYear, endMonth, endDay] = toDayKey(endIso).split("-");
  const start = new Date(startIso);
  const end = new Date(endIso);

  if (startYear === endYear) {
    const endDate = dayAndMonth.format(end);
    if (startMonth !== endMonth) return `${dayAndMonth.format(start)} עד ${endDate}`;
    return endDate.replace(
      /^\d+/,
      (day) => `\u2066${dayNumber.format(start)}–${day}\u2069`,
    );
  }

  const underAYear =
    Number(endYear) - Number(startYear) === 1 &&
    `${startMonth}-${startDay}` > `${endMonth}-${endDay}`;
  const startDate = (underAYear ? dayAndMonth : dateWithYear).format(start);
  return `${startDate} עד ${dateWithYear.format(end)}`;
}

/**
 * "יום רביעי, 16 בדצמבר 2026 בשעה 15:02": one end of an event that spans more
 * than one day, complete on its own. The detail page and the email both show
 * it.
 *
 * The space after "בשעה" is U+00A0, so a narrow screen never leaves the time
 * alone on the next line. The organization's Outlook shows no gap for it, so
 * the email swaps it for a plain space (`emailWhen()` in
 * `lib/emails/eventShareEmailContent.ts`).
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return `${dateLongWithYear.format(date)} בשעה\u00A0${timeOnly.format(date)}`;
}

/**
 * Hebrew counts one and two differently from everything above them -- two is a
 * dual form, not a numeral -- so a count cannot be pasted in front of a noun
 * the way `${n}d` can. Every counted phrase below goes through one of these.
 */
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

/** "יום ראשון, 18 באוקטובר 2026" */
export function formatEmailDate(iso: string): string {
  return dateLongWithYear.format(new Date(iso));
}

/**
 * "09:30 עד 17:00". Only for an event that starts and ends on the same day
 * (`isSameDay`); a longer event is shown as two `formatDateTime` rows instead.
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
 * between two right-to-left characters whichever run it is given to. With it,
 * the organization's Outlook shows the range correctly.
 */
export function formatEmailTimeRange(startIso: string, endIso: string): string {
  const startTime = timeOnly.format(new Date(startIso));
  const endTime = timeOnly.format(new Date(endIso));
  return `${startTime}\u200F עד ${endTime}`;
}

/* --------------------------------------------------------------- greeting */

/** The four parts of the day the board's greeting knows. */
export type PartOfDay = "morning" | "noon" | "evening" | "night";

const jerusalemHour = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  hourCycle: "h23",
  timeZone: TIME_ZONE,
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

/**
 * Whether an event with this end time is over: at the end itself, and after it.
 * Until then an event that has started is still active. Pass `now` where
 * several answers have to agree on one clock reading.
 */
export function hasEnded(endsAt: string, now: number = Date.now()): boolean {
  return Date.parse(endsAt) <= now;
}

/**
 * Whole calendar days between today and the given date, in Jerusalem. Negative
 * is the past.
 *
 * Counted between the two days' keys, which parse as UTC midnights and so are
 * always a multiple of 24 hours apart. Jerusalem's own midnights are not: the
 * day the clocks change has 23 or 25 hours.
 */
export function daysUntil(iso: string): number {
  const today = toDayKey(new Date().toISOString());
  return (Date.parse(toDayKey(iso)) - Date.parse(today)) / DAY_MS;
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
 * When an event is, relative to now: "היום", "בעוד 4 ימים", "לפני 3 ימים" by
 * its start -- except that a published one in progress gets `ongoingLabel`,
 * however long ago it started. The caller passes that word from
 * `lib/labels.ts`. Reads the clock, so call it from a Server Component.
 */
export function eventTimingLabel(
  event: { status: string; startsAt: string; endsAt: string },
  ongoingLabel: string,
): string {
  const now = Date.now();
  const ongoing =
    event.status === "published" &&
    Date.parse(event.startsAt) <= now &&
    !hasEnded(event.endsAt, now);
  return ongoing ? ongoingLabel : formatRelativeDay(event.startsAt);
}

/* ------------------------------------------------------------- event form */

/** What a clock in Jerusalem reads at an instant, as numbers. */
function jerusalemWallClock(time: number) {
  const parts = wallClock.formatToParts(time);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

/** How far ahead of UTC Jerusalem is at an instant, in milliseconds. */
function jerusalemOffset(time: number): number {
  const wholeSecond = Math.floor(time / 1000) * 1000;
  const { year, month, day, hour, minute, second } = jerusalemWallClock(wholeSecond);
  // Set field by field: `Date.UTC` reads a year under 100 as 19xx.
  const asUtc = new Date(0);
  asUtc.setUTCFullYear(year, month - 1, day);
  asUtc.setUTCHours(hour, minute, second);
  return asUtc.getTime() - wholeSecond;
}

/**
 * An instant as a `datetime-local` value, which the form works in: Jerusalem's
 * date and time, to the minute, whatever zone this runs in.
 */
export function toDateTimeLocalValue(iso: string): string {
  const { year, month, day, hour, minute } = jerusalemWallClock(Date.parse(iso));
  const pad = (n: number, length = 2) => String(n).padStart(length, "0");
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

/**
 * The inverse: a date and time with no zone, read as Jerusalem's, as a full ISO
 * timestamp. The same value is the same instant on any server and in any
 * browser.
 *
 * Two local times a year have no single answer, and both follow what
 * `new Date()` does for a computer in Israel. A time the clocks skip in spring
 * moves forward -- 02:30 becomes 03:30 -- and a time that happens twice in
 * autumn is the earlier one. So an instant in the second of the repeated hours
 * does not survive a round trip, which is one reason the form never re-sends a
 * date nobody changed.
 */
export function fromDateTimeLocalValue(value: string): string {
  // The typed digits as though they were UTC; what is left is the offset. A day
  // either side is always clear of a clock change on the date itself.
  const typed = Date.parse(`${value}Z`);
  const before = jerusalemOffset(typed - DAY_MS);
  const after = jerusalemOffset(typed + DAY_MS);

  // The offset from before a change answers both odd cases: it picks the
  // earlier of two, and carries a skipped time forward. The later offset is
  // right only where the time really is on the far side of the change.
  const usesLater =
    jerusalemOffset(typed - before) !== before &&
    jerusalemOffset(typed - after) === after;
  return new Date(typed - (usesLater ? after : before)).toISOString();
}
