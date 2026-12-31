/**
 * Proves that every date the product shows, and every date typed into the event
 * form, is Jerusalem's, whatever zone the server or the browser runs in.
 *
 *   npm run check:dates
 *
 * The same expectations run in one child process per time zone, because a
 * formatter that forgot its zone is right on a developer's machine in Israel
 * and wrong only on a server in UTC. The zones reach past a whole day either
 * side of Jerusalem's. Every expectation is a written-out value, so each step
 * of the form giving it in every zone covers each pairing of a server's zone
 * with a browser's.
 *
 * It covers `lib/date.ts`: which events span more than one day, the card's
 * times and dates, the detail page's and email's date and time, and the
 * relative labels across midnight, month, year and daylight-saving changes.
 * Expected strings are written out, invisible characters included.
 *
 * And the event form, through `lib/eventInput.ts` and the schedule rule in
 * `lib/permissions.ts`: stored dates into the inputs, typed ones into
 * timestamps, both clock changes, what an edit sends and what the `PATCH` would
 * then store, and the date formats the API accepts. The date picker's calendar
 * and typed times, through `lib/calendar.ts`: months, leap years, weeks from
 * Sunday, and which texts are a time. What the form offers and says about its
 * dates while they are chosen, through `lib/eventDates.ts`. The components themselves and the
 * database are outside it.
 *
 * And the share email's date rows, in its content and its plain text; the HTML
 * template prints the same rows.
 *
 * Node built-ins only; no database, server or environment file.
 */

import { spawnSync } from "node:child_process";
import * as nodeModule from "node:module";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";

import {
  addDays,
  addMonths,
  formatDay,
  formatFullDay,
  formatMonth,
  formatWeekday,
  monthWeeks,
  parseTypedTime,
  toDateTimeEntry,
  toDateTimeValue,
} from "../lib/calendar.ts";
import {
  daysUntil,
  eventTimingLabel,
  formatDateLong,
  formatDateRange,
  formatDateTime,
  formatDayNumber,
  formatEmailDate,
  formatEmailTimeRange,
  formatMonthShort,
  formatRelativeDay,
  formatTimeRange,
  formatWeekdayShort,
  fromDateTimeLocalValue,
  isSameDay,
  toDateTimeLocalValue,
  toDayKey,
} from "../lib/date.ts";
import type { EventFormValues } from "../lib/eventInput.ts";
import { DETAIL_LABELS, EVENT_FORM_ERRORS, scheduleRefusalNote } from "../lib/labels.ts";

// `lib/eventInput.ts` imports `./date`, and the email's modules `@/lib/date`,
// the way Next resolves them; bare Node needs the path and the extension.
// `registerHooks` is missing from `@types/node` 20, as in `check-auth.mts`.
type ResolveHook = (
  specifier: string,
  context: unknown,
  nextResolve: (specifier: string, context: unknown) => { url: string },
) => { url: string };
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { resolve: ResolveHook }) => void;
};
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    nextResolve(
      specifier.startsWith("@/")
        ? new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href
        : /^\.\/\w+$/.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    ),
});

const { keepStoredDates, parseEventBody, parseEventForm, toFormValues } =
  await import("../lib/eventInput.ts");
const {
  checkEventSchedule,
  getAttendeeRemovalAvailability,
  getAttendeeRestoreAvailability,
  getCancellationAvailability,
  getInvitationListAvailability,
  getRegistrationAvailability,
  getRequestDecisionAvailability,
  getScheduleLocks,
  getSharingAvailability,
} = await import("../lib/permissions.ts");
const { dateLimits, reviewDates, settleDateErrors } = await import("../lib/eventDates.ts");
const { toEventShareEmailContent } = await import("../lib/emails/eventShareEmailContent.ts");
const { buildEventShareEmailText } = await import("../lib/emails/buildEventShareEmailText.ts");

const ZONES = [
  "Asia/Jerusalem",
  "UTC",
  "Europe/London",
  "America/Los_Angeles",
  "Pacific/Kiritimati",
];

type Check = { name: string; ok: boolean; detail?: string };

const checks: Check[] = [];

function equal(name: string, actual: unknown, expected: unknown): void {
  checks.push({
    name,
    ok: actual === expected,
    detail: `${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
  });
}

if (!process.env.CHECK_DATES_CHILD) {
  let failed = false;
  for (const TZ of ZONES) {
    const child = spawnSync(
      process.execPath,
      [...process.execArgv, fileURLToPath(import.meta.url)],
      { env: { ...process.env, TZ, CHECK_DATES_CHILD: "1" }, stdio: "inherit" },
    );
    if (child.status !== 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
equal("the child really runs in the zone it was given", zone, process.env.TZ);

/* ------------------------------------- 1. one day or several, and the card */

/** `[name, start, end, the card's text]`. +02:00 is winter, +03:00 summer. */
const EVENTS: Array<[string, string, string, string]> = [
  ["same day", "2026-12-16T15:02+02:00", "2026-12-16T17:00+02:00", "⁦15:02 – 17:00⁩"],
  ["same day, two UTC dates", "2026-12-17T00:30+02:00", "2026-12-17T02:30+02:00", "⁦00:30 – 02:30⁩"],
  ["next day", "2026-12-16T15:02+02:00", "2026-12-17T15:03+02:00", "⁦16–17⁩ בדצמבר"],
  ["an hour across midnight, one UTC date", "2026-12-16T23:30+02:00", "2026-12-17T00:30+02:00", "⁦16–17⁩ בדצמבר"],
  ["ends exactly at midnight", "2026-12-16T18:00+02:00", "2026-12-17T00:00+02:00", "⁦16–17⁩ בדצמבר"],
  ["several days", "2026-12-20T09:00+02:00", "2026-12-23T16:00+02:00", "⁦20–23⁩ בדצמבר"],
  ["one-digit days", "2026-12-01T09:00+02:00", "2026-12-03T16:00+02:00", "⁦1–3⁩ בדצמבר"],
  ["across a month", "2027-01-31T09:00+02:00", "2027-02-02T16:00+02:00", "31 בינואר עד 2 בפברואר"],
  ["across a year", "2026-12-30T09:00+02:00", "2027-01-02T16:00+02:00", "30 בדצמבר עד 2 בינואר 2027"],
  ["across a year, a day short of one", "2026-12-16T09:00+02:00", "2027-12-15T16:00+02:00", "16 בדצמבר עד 15 בדצמבר 2027"],
  ["exactly a year", "2026-12-16T09:00+02:00", "2027-12-16T16:00+02:00", "16 בדצמבר 2026 עד 16 בדצמבר 2027"],
  ["over a year, the same month", "2026-12-16T09:00+02:00", "2027-12-17T16:00+02:00", "16 בדצמבר 2026 עד 17 בדצמבר 2027"],
  ["two new years", "2026-12-30T09:00+02:00", "2028-01-02T16:00+02:00", "30 בדצמבר 2026 עד 2 בינואר 2028"],
  ["clocks go forward", "2027-03-25T18:00+02:00", "2027-03-26T18:00+03:00", "⁦25–26⁩ במרץ"],
  ["within the day the clocks go forward", "2027-03-26T00:30+02:00", "2027-03-26T23:30+03:00", "⁦00:30 – 23:30⁩"],
  ["clocks go back", "2027-10-30T18:00+03:00", "2027-10-31T18:00+02:00", "⁦30–31⁩ באוקטובר"],
  ["within the day the clocks go back", "2027-10-31T00:30+03:00", "2027-10-31T23:30+02:00", "⁦00:30 – 23:30⁩"],
];

for (const [name, start, end, card] of EVENTS) {
  const sameDay = isSameDay(start, end);
  equal(`${name}: one day or several`, sameDay, card.includes(":"));
  equal(
    `${name}: card`,
    sameDay ? formatTimeRange(start, end) : formatDateRange(start, end),
    card,
  );
}

/* --------------------------------------------- 2. one instant, every format */

// Half past midnight in Jerusalem: still the day before in UTC.
const instant = "2026-12-16T22:30:00.000Z";
equal("day key", toDayKey(instant), "2026-12-17");
equal("tile: day", formatDayNumber(instant), "17");
equal("tile: month", formatMonthShort(instant), "דצמ׳");
equal("tile: weekday", formatWeekdayShort(instant), "יום ה׳");
equal("detail: date", formatDateLong(instant), "יום חמישי, 17 בדצמבר");
equal(
  "detail and email: date and time",
  formatDateTime(instant),
  "יום חמישי, 17 בדצמבר 2026 בשעה 00:30",
);
equal("email: date", formatEmailDate(instant), "יום חמישי, 17 בדצמבר 2026");
equal(
  "email: time range",
  formatEmailTimeRange(instant, "2026-12-17T00:00:00.000Z"),
  "00:30‏ עד 02:00",
);

// The share email's rows. Over several days, the space before the time is a
// plain one: the organization's Outlook shows no gap for `formatDateTime`'s.
const emailRows = (name: string, startsAt: string, endsAt: string, expected: string) => {
  const content = toEventShareEmailContent(
    { title: "", summary: "", startsAt, endsAt, location: { kind: "in_person", venue: "", address: "" }, status: "published" },
    { recipientName: "", senderName: "", eventUrl: "" },
  );
  equal(name, content.when.map(({ label, value }) => `${label}: ${value}`).join("\n"), expected);
  equal(`${name}, in the text part`, buildEventShareEmailText(content).includes(`\n${expected}\n`), true);
};
emailRows(
  "email: rows over several days",
  "2026-12-20T11:18:00.000Z",
  "2026-12-21T12:18:00.000Z",
  "התחלה: יום ראשון, 20 בדצמבר 2026 בשעה\u002013:18\nסיום: יום שני, 21 בדצמבר 2026 בשעה\u002014:18",
);
emailRows(
  "email: rows on one day",
  "2026-12-20T11:30:00.000Z",
  "2026-12-20T12:00:00.000Z",
  "תאריך: יום ראשון, 20 בדצמבר 2026\nשעה: 13:30\u200F עד 14:00",
);

// Only a cancelled event says so: once, in the line that is also the preview.
for (const [status, expected] of [
  ["published", "דנה שיתף/ה איתך אירוע מלוח האירועים."],
  ["cancelled", "דנה שיתף/ה איתך אירוע מלוח האירועים. האירוע הזה בוטל."],
] as const) {
  const content = toEventShareEmailContent(
    { title: "כותרת", summary: "", startsAt: "2020-12-20T11:30:00.000Z", endsAt: "2020-12-20T12:00:00.000Z", location: { kind: "online" }, status },
    { recipientName: "", senderName: "דנה", eventUrl: "" },
  );
  equal(`email: the opening line, ${status}`, content.intro, expected);
  equal(`email: the opening line, ${status}, in the text part`, buildEventShareEmailText(content).split("\n").includes(expected), true);
}

/* ------------------------------------------------------ 3. relative labels */

/** `[name, now, event, days, label]`. */
const RELATIVE: Array<[string, string, string, number, string]> = [
  ["today, after Jerusalem's midnight and before UTC's", "2026-12-17T01:00+02:00", "2026-12-17T10:00+02:00", 0, "היום"],
  ["today, already started", "2026-12-17T20:00+02:00", "2026-12-17T10:00+02:00", 0, "היום"],
  ["tomorrow, a minute away", "2026-12-16T23:59+02:00", "2026-12-17T00:00+02:00", 1, "מחר"],
  ["tomorrow, on today's UTC date", "2026-12-16T12:00+02:00", "2026-12-17T00:30+02:00", 1, "מחר"],
  ["tomorrow, 47 hours away", "2026-12-16T00:30+02:00", "2026-12-17T23:30+02:00", 1, "מחר"],
  ["yesterday, a minute ago", "2026-12-17T00:00+02:00", "2026-12-16T23:59+02:00", -1, "אתמול"],
  ["two days", "2026-12-14T10:00+02:00", "2026-12-16T15:02+02:00", 2, "בעוד יומיים"],
  ["six days", "2026-12-14T10:00+02:00", "2026-12-20T09:00+02:00", 6, "בעוד 6 ימים"],
  ["seven days", "2026-12-14T10:00+02:00", "2026-12-21T09:00+02:00", 7, "בשבוע הבא"],
  ["two weeks", "2026-12-14T10:00+02:00", "2026-12-28T09:00+02:00", 14, "בעוד שבועיים"],
  ["two months", "2026-12-14T10:00+02:00", "2027-02-12T09:00+02:00", 60, "בעוד חודשיים"],
  ["three days ago", "2026-12-14T10:00+02:00", "2026-12-11T23:00+02:00", -3, "לפני 3 ימים"],
  ["last week", "2026-12-14T10:00+02:00", "2026-12-06T09:00+02:00", -8, "בשבוע שעבר"],
  ["across a month", "2027-01-31T23:30+02:00", "2027-02-01T00:30+02:00", 1, "מחר"],
  ["across a year", "2026-12-31T23:30+02:00", "2027-01-01T00:30+02:00", 1, "מחר"],
  ["back across a year", "2027-01-01T00:30+02:00", "2026-12-30T12:00+02:00", -2, "לפני יומיים"],
  ["over the 23-hour day", "2027-03-25T12:00+02:00", "2027-03-27T00:30+03:00", 2, "בעוד יומיים"],
  ["within the 23-hour day", "2027-03-26T00:30+02:00", "2027-03-26T23:30+03:00", 0, "היום"],
  ["back over the 23-hour day", "2027-03-27T00:30+03:00", "2027-03-25T23:30+02:00", -2, "לפני יומיים"],
  ["over the 25-hour day", "2027-10-30T12:00+03:00", "2027-11-01T00:30+02:00", 2, "בעוד יומיים"],
  ["within the 25-hour day", "2027-10-31T00:30+03:00", "2027-10-31T23:30+02:00", 0, "היום"],
  ["back over the 25-hour day", "2027-11-01T00:30+02:00", "2027-10-30T23:30+03:00", -2, "לפני יומיים"],
];

for (const [name, now, event, days, label] of RELATIVE) {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  equal(`${name}: days`, daysUntil(event), days);
  equal(`${name}: label`, formatRelativeDay(event), label);
  mock.timers.reset();
}

/* ------------------------------------------- 4. the form's dates, both ways */

/** `[name, what is typed and shown, the instant]`, the same in both directions. */
const FORM_DATES: Array<[string, string, string]> = [
  ["winter", "2027-01-20T15:00", "2027-01-20T13:00:00.000Z"],
  ["summer", "2027-07-01T15:00", "2027-07-01T12:00:00.000Z"],
  ["midnight", "2027-01-20T00:00", "2027-01-19T22:00:00.000Z"],
  ["a minute before midnight", "2027-07-01T23:59", "2027-07-01T20:59:00.000Z"],
  ["the first of a month", "2027-02-01T00:30", "2027-01-31T22:30:00.000Z"],
  ["the first of a year", "2027-01-01T00:30", "2026-12-31T22:30:00.000Z"],
  ["a leap day", "2028-02-29T12:00", "2028-02-29T10:00:00.000Z"],
  ["the minute before the clocks go forward", "2027-03-26T01:59", "2027-03-25T23:59:00.000Z"],
  ["the minute they have gone forward", "2027-03-26T03:00", "2027-03-26T00:00:00.000Z"],
  ["that evening", "2027-03-26T20:00", "2027-03-26T17:00:00.000Z"],
  ["the minute before the repeated hour", "2027-10-31T00:59", "2027-10-30T21:59:00.000Z"],
  ["the repeated hour, typed: the earlier", "2027-10-31T01:00", "2027-10-30T22:00:00.000Z"],
  ["inside it, typed: the earlier", "2027-10-31T01:30", "2027-10-30T22:30:00.000Z"],
  ["the minute after it", "2027-10-31T02:00", "2027-10-31T00:00:00.000Z"],
  ["London's own spring gap, ordinary here", "2027-03-28T01:30", "2027-03-27T22:30:00.000Z"],
  ["Los Angeles's own spring gap, ordinary here", "2027-03-14T02:30", "2027-03-14T00:30:00.000Z"],
  ["the last year of four digits", "9999-12-31T23:59", "9999-12-31T21:59:00.000Z"],
];

for (const [name, local, instantIso] of FORM_DATES) {
  equal(`form, ${name}: typed`, fromDateTimeLocalValue(local), instantIso);
  equal(`form, ${name}: shown`, toDateTimeLocalValue(instantIso), local);
}

// One direction only: no instant shows a skipped time, and the second of the
// repeated hours is shown as the first is.
equal("form, a skipped time moves forward", fromDateTimeLocalValue("2027-03-26T02:30"), "2027-03-26T00:30:00.000Z");
equal("form, and is then shown as", toDateTimeLocalValue("2027-03-26T00:30:00.000Z"), "2027-03-26T03:30");
equal("form, the second 01:30 is shown", toDateTimeLocalValue("2027-10-30T23:30:00.000Z"), "2027-10-31T01:30");
equal("form, seconds are typed in too", fromDateTimeLocalValue("2027-01-20T15:00:37.250"), "2027-01-20T13:00:37.250Z");

// Every quarter of an hour for four years. The only instants that do not come
// back are the four in each autumn's second hour; they come back an hour early.
let lost = 0;
let repeated = 0;
for (let time = Date.UTC(2026, 0, 1); time < Date.UTC(2030, 0, 1); time += 15 * 60_000) {
  const back = Date.parse(fromDateTimeLocalValue(toDateTimeLocalValue(new Date(time).toISOString())));
  if (back === time - 60 * 60_000) repeated += 1;
  else if (back !== time) lost += 1;
}
equal("form, four years of quarter hours: lost", lost, 0);
equal("form, four years of quarter hours: the second hour", repeated, 16);

/* ------------------------------------------------- 5. what an edit changes */

const CONTENT = {
  title: "Title",
  summary: "Summary",
  description: "Description",
  location: { kind: "in_person", venue: "Venue" },
  category: "learning",
  access: "open",
  capacity: null,
} as const;
const NOW = Date.parse("2026-12-16T12:00+02:00");

type Dates = { startsAt: string; endsAt: string };
type Status = "draft" | "published" | "cancelled";

/**
 * One save, from the stored event to what the `PATCH` route would write: the
 * form's own steps, the JSON between them, then the route's. Returns the two
 * dates, or the fields that were refused and by whom.
 */
function save(
  stored: Dates,
  edit: Partial<EventFormValues>,
  { status = "published", openedAt = NOW }: { status?: Status; openedAt?: number } = {},
): string {
  const event = { ...CONTENT, ...stored };
  const initial = toFormValues(event);
  // Decided when the form was opened, which may be before the save. A disabled
  // input submits nothing, which `readForm` reads as blank.
  const locks = getScheduleLocks({ ...stored, status }, openedAt);
  const typed = { ...initial, ...edit, ...(locks.startsAt && { startsAt: "" }), ...(locks.endsAt && { endsAt: "" }) };
  const { values, kept } = keepStoredDates(typed, { initial, stored, locks });
  const form = parseEventForm(values);
  if (!form.ok) return `form refused ${Object.keys(form.errors)}`;

  const payload: Partial<typeof form.value> = { ...form.value };
  for (const name of kept) delete payload[name];
  return patch(stored, JSON.parse(JSON.stringify(payload)), status);
}

/** What the `PATCH` route decides about a body. */
function patch(stored: Dates, body: unknown, status: Status = "published"): string {
  const parsed = parseEventBody(body, { ...CONTENT, ...stored });
  if (!parsed.ok) return `refused ${Object.keys(parsed.errors)}`;
  const schedule = checkEventSchedule({ ...stored, status }, parsed.value, NOW);
  if (!schedule.ok) return `refused ${JSON.stringify(schedule.errors)}`;
  return `${parsed.value.startsAt} ${parsed.value.endsAt}`;
}

/** `[name, start, end]`: events whose dates must survive any other edit. */
const STORED: Array<[string, string, string]> = [
  ["winter", "2027-01-20T13:00:00.000Z", "2027-01-20T14:00:00.000Z"],
  ["summer", "2027-07-01T12:00:00.000Z", "2027-07-01T13:00:00.000Z"],
  ["across midnight", "2027-01-19T21:30:00.000Z", "2027-01-19T22:30:00.000Z"],
  ["several days", "2027-01-31T07:00:00.000Z", "2027-02-02T14:00:00.000Z"],
  ["across the spring change", "2027-03-25T16:00:00.000Z", "2027-03-27T15:00:00.000Z"],
  ["from the first 01:30", "2027-10-30T22:30:00.000Z", "2027-10-31T08:00:00.000Z"],
  ["from the second 01:30", "2027-10-30T23:30:00.000Z", "2027-10-31T08:00:00.000Z"],
  ["from one repeated hour into the other", "2027-10-30T22:30:00.000Z", "2027-10-30T23:15:00.000Z"],
  ["with seconds and milliseconds", "2027-01-20T13:00:37.123Z", "2027-01-20T14:00:12.456Z"],
  ["within one minute", "2027-01-20T13:00:10.000Z", "2027-01-20T13:00:40.000Z"],
  ["starting in an hour", "2026-12-16T11:00:00.000Z", "2026-12-16T12:00:00.000Z"],
];

for (const [name, startsAt, endsAt] of STORED) {
  const stored = { startsAt, endsAt };
  const unchanged = `${startsAt} ${endsAt}`;
  equal(`edit, ${name}: the title`, save(stored, { title: "New" }), unchanged);
  equal(`edit, ${name}: the description`, save(stored, { description: "New" }), unchanged);
  equal(`edit, ${name}: the location`, save(stored, { locationVenue: "New" }), unchanged);
}

const precise = { startsAt: "2027-01-20T13:00:37.123Z", endsAt: "2027-01-20T14:00:12.456Z" };
equal("edit, only the start: the end keeps its milliseconds", save(precise, { startsAt: "2027-01-20T14:30" }), "2027-01-20T12:30:00.000Z 2027-01-20T14:00:12.456Z");
equal("edit, only the end: the start keeps its milliseconds", save(precise, { endsAt: "2027-01-21T17:00" }), "2027-01-20T13:00:37.123Z 2027-01-21T15:00:00.000Z");
equal("edit, both dates", save(precise, { startsAt: "2027-07-01T15:00", endsAt: "2027-07-02T15:00" }), "2027-07-01T12:00:00.000Z 2027-07-02T12:00:00.000Z");
const preciseShown = toFormValues({ ...CONTENT, ...precise });
equal("edit, a date changed and put back", save(precise, { title: "New", startsAt: preciseShown.startsAt }), `${precise.startsAt} ${precise.endsAt}`);
const second = { startsAt: "2027-10-30T23:30:00.000Z", endsAt: "2027-10-31T08:00:00.000Z" };
equal("edit, the end of an event from the second 01:30", save(second, { endsAt: "2027-10-31T12:00" }), "2027-10-30T23:30:00.000Z 2027-10-31T10:00:00.000Z");

// The rules still judge the event as it would be: one typed date, one stored.
equal("edit, a start moved past the stored end", save(precise, { startsAt: "2027-01-20T17:00" }), "form refused endsAt");
equal("edit, an end moved before the stored start", save(precise, { endsAt: "2027-01-20T14:00" }), "form refused endsAt");
equal("edit, the same refused by the route", patch(precise, { startsAt: "2027-01-20T15:00:00.000Z" }), "refused endsAt");
equal("edit, a start moved into the past", save(precise, { startsAt: "2026-12-16T11:59" }), 'refused {"startsAt":"start_not_future"}');
equal("edit, a start moved a minute ahead", save(precise, { startsAt: "2026-12-16T12:01" }), "2026-12-16T10:01:00.000Z 2027-01-20T14:00:12.456Z");
equal("edit, a cleared date", save(precise, { startsAt: "" }), "form refused startsAt");

// In progress at NOW: the start is settled, the end moves, but never to the past.
const HOUR = 60 * 60 * 1000;
const started = { startsAt: "2026-12-16T09:00:37.123Z", endsAt: "2026-12-17T13:00:00.000Z" };
equal("edit, in progress: the title", save(started, { title: "New" }), `${started.startsAt} ${started.endsAt}`);
equal("edit, in progress: a later end", save(started, { endsAt: "2026-12-18T15:00" }), `${started.startsAt} 2026-12-18T13:00:00.000Z`);
equal("edit, in progress: an earlier end, still ahead", save(started, { endsAt: "2026-12-16T12:01" }), `${started.startsAt} 2026-12-16T10:01:00.000Z`);
equal("edit, in progress: an end that is now", save(started, { endsAt: "2026-12-16T12:00" }), 'refused {"endsAt":"end_not_future"}');
equal("edit, in progress: an end in the past", save(started, { endsAt: "2026-12-16T11:59" }), 'refused {"endsAt":"end_not_future"}');
equal("edit, in progress: an end before the start", save(started, { endsAt: "2026-12-16T10:00" }), "form refused endsAt");
equal("edit, in progress: the start, by hand", patch(started, { startsAt: "2026-12-17T10:00:00.000Z" }), 'refused {"startsAt":"started"}');
equal("edit, in progress: both by hand", patch(started, { startsAt: "2026-12-16T08:00:00.000Z", endsAt: "2026-12-16T09:30:00.000Z" }), 'refused {"startsAt":"started","endsAt":"end_not_future"}');

const ended = { startsAt: "2026-12-16T08:00:00.000Z", endsAt: "2026-12-16T09:00:00.000Z" };
equal("edit, ended: the title", save(ended, { title: "New" }), `${ended.startsAt} ${ended.endsAt}`);
equal("edit, ended: a later end does not reopen it", patch(ended, { endsAt: "2026-12-18T13:00:00.000Z" }), 'refused {"endsAt":"ended"}');
equal("edit, ended: nor do two new dates", patch(ended, { startsAt: "2026-12-18T12:00:00.000Z", endsAt: "2026-12-18T13:00:00.000Z" }), 'refused {"startsAt":"ended","endsAt":"ended"}');

// A form opened earlier than it was saved: what it did not touch stays, and
// what it did is judged as things stand now.
const beforeStart = Date.parse(started.startsAt) - HOUR;
equal("edit, a form from before the start: the title", save(started, { title: "New" }, { openedAt: beforeStart }), `${started.startsAt} ${started.endsAt}`);
equal("edit, a form from before the start: the start", save(started, { startsAt: "2026-12-17T10:00" }, { openedAt: beforeStart }), 'refused {"startsAt":"started"}');
equal("edit, a form from before the end: the end", save(ended, { endsAt: "2026-12-18T15:00" }, { openedAt: Date.parse(ended.endsAt) - 1 }), 'refused {"endsAt":"ended"}');

equal("edit, a draft's end may be in the past, as before", save(started, { endsAt: "2026-12-16T11:30" }, { status: "draft" }), `${started.startsAt} 2026-12-16T09:30:00.000Z`);
equal("edit, a cancelled event, dates locked", save(precise, { title: "New" }, { status: "cancelled" }), `${precise.startsAt} ${precise.endsAt}`);
equal("edit, a cancelled event's start", patch(precise, { startsAt: "2027-01-20T12:30:00.000Z" }, "cancelled"), 'refused {"startsAt":"cancelled"}');
equal("edit, a past draft's title", save(started, { title: "New" }, { status: "draft" }), `${started.startsAt} ${started.endsAt}`);

/* --------------------------------------- 6. active until the end, not the start */

/** Every rule that asks about time, as one word each, for an event at a moment. */
function rulesAt(now: string | number, dates: Dates, status: Status): string {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const event = {
    ...CONTENT, ...dates, access: "invite", status, id: "e", accent: "blue", organizerId: "host",
    coHostIds: [], invitedUserIds: ["guest"], createdAt: "", updatedAt: "",
  } as Parameters<typeof getRegistrationAvailability>[0];
  const guest = { id: "guest", role: "member" } as Parameters<typeof getRegistrationAvailability>[1];
  const row = (state: string) =>
    ({ id: "r", eventId: "e", userId: "guest", status: state }) as Parameters<typeof getAttendeeRemovalAvailability>[1]["registration"];
  const answers = [
    getRegistrationAvailability(event, guest, { attendanceCount: 1, viewerRegistration: null }),
    getRequestDecisionAvailability(event, { attendanceCount: 1, registration: row("pending") }),
    getAttendeeRemovalAvailability(event, { registration: row("going"), attendee: guest }),
    getAttendeeRestoreAvailability(event, { attendanceCount: 1, registration: row("removed") }),
    getInvitationListAvailability(event),
    getCancellationAvailability(event),
    getSharingAvailability(event),
  ].map((answer) => ("reason" in answer ? answer.reason : answer.state));
  const locks = getScheduleLocks(event, Date.now());
  mock.timers.reset();
  // Six that close together, then sharing, then the two dates.
  const six = new Set(answers.slice(0, 6));
  return `${six.size === 1 ? [...six][0] : answers.slice(0, 6).join()} | ${answers[6]} | ${locks.startsAt ?? "-"} ${locks.endsAt ?? "-"}`;
}

const meeting = { startsAt: "2026-12-16T10:00:00.000Z", endsAt: "2026-12-16T12:00:00.000Z" };
const conference = { startsAt: "2026-12-14T07:00:00.000Z", endsAt: "2026-12-17T15:00:00.000Z" };
const ACTIVE = "open | open | - -";
const IN_PROGRESS = "open | open | started -";
const OVER = "ended | open | ended ended";
for (const [name, now, dates, expected] of [
  ["an hour before", "2026-12-16T09:00:00.000Z", meeting, ACTIVE],
  ["a millisecond before the start", Date.parse(meeting.startsAt) - 1, meeting, ACTIVE],
  ["at the start", meeting.startsAt, meeting, IN_PROGRESS],
  ["in the middle", "2026-12-16T11:00:00.000Z", meeting, IN_PROGRESS],
  ["a millisecond before the end", Date.parse(meeting.endsAt) - 1, meeting, IN_PROGRESS],
  ["at the end", meeting.endsAt, meeting, OVER],
  ["the third day of four", "2026-12-16T03:00:00.000Z", conference, IN_PROGRESS],
  ["after the fourth", conference.endsAt, conference, OVER],
] as const) {
  equal(`active: ${name}`, rulesAt(now, dates, "published"), expected);
  equal(`active: ${name}, cancelled`, rulesAt(now, dates, "cancelled"), "cancelled | open | cancelled cancelled");
}

// The event page's relative label: by the start, but "on now" while it is.
const timingAt = (now: string | number, dates: Dates, status: Status = "published") => {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const label = eventTimingLabel({ ...dates, status }, DETAIL_LABELS.ongoing);
  mock.timers.reset();
  return label;
};
const thirdDay = "2026-12-16T03:00:00.000Z";
for (const [name, now, dates, status, expected] of [
  ["days before", "2026-12-12T10:00:00.000Z", meeting, "published", "בעוד 4 ימים"],
  ["a millisecond before the start", Date.parse(meeting.startsAt) - 1, meeting, "published", "היום"],
  ["at the start", meeting.startsAt, meeting, "published", "מתקיים כעת"],
  ["a millisecond before the end", Date.parse(meeting.endsAt) - 1, meeting, "published", "מתקיים כעת"],
  ["at the end", meeting.endsAt, meeting, "published", "היום"],
  ["the third day of four", thirdDay, conference, "published", "מתקיים כעת"],
  ["at the end of the fourth", conference.endsAt, conference, "published", "לפני 3 ימים"],
  ["the third day of four, cancelled", thirdDay, conference, "cancelled", "לפני יומיים"],
  ["the third day of four, a draft", thirdDay, conference, "draft", "לפני יומיים"],
] as const) {
  equal(`event page: ${name}`, timingAt(now, dates, status), expected);
}

equal("active: a draft in progress", rulesAt("2026-12-16T11:00:00.000Z", meeting, "draft"), "draft,draft,draft,draft,open,draft | draft | - -");
equal("active: a draft that is over", rulesAt(meeting.endsAt, meeting, "draft"), "draft,draft,draft,draft,ended,draft | draft | - -");

/* ------------------------------------------------ 7. what the API accepts */

/** `[what is sent, the instant, or null where it is refused]`. */
const API_DATES: Array<[string, string | null]> = [
  ["2027-01-20T13:00:00.000Z", "2027-01-20T13:00:00.000Z"],
  ["2027-01-20T13:00:37.123Z", "2027-01-20T13:00:37.123Z"],
  ["2027-01-20T15:00+02:00", "2027-01-20T13:00:00.000Z"],
  ["2027-07-01T08:00-04:00", "2027-07-01T12:00:00.000Z"],
  ["2027-10-31T01:30:00+02:00", "2027-10-30T23:30:00.000Z"],
  ["2027-01-20T15:00", "2027-01-20T13:00:00.000Z"],
  [" 2027-07-01T15:00 ", "2027-07-01T12:00:00.000Z"],
  ["2027-01-20T15:00:37.123", "2027-01-20T13:00:37.123Z"],
  ["2027-01-20 15:00", "2027-01-20T13:00:00.000Z"],
  ["2027-03-26T02:30", "2027-03-26T00:30:00.000Z"],
  ["2027-10-31T01:30", "2027-10-30T22:30:00.000Z"],
  // A bare date is midnight UTC in JavaScript, in every zone. Unchanged.
  ["2027-01-20", "2027-01-20T00:00:00.000Z"],
  ["", null],
  ["soon", null],
  ["2027-13-01T10:00", null],
  ["2027-01-20T25:00", null],
];

for (const [sent, expected] of API_DATES) {
  const parsed = parseEventBody({ ...CONTENT, startsAt: sent, endsAt: "2030-01-01T00:00:00.000Z" });
  equal(
    `API, ${JSON.stringify(sent)}`,
    parsed.ok ? parsed.value.startsAt : Object.keys(parsed.errors).join(),
    expected ?? "startsAt",
  );
}
equal("API, a local time in the stored minute keeps the stored date", patch(precise, { startsAt: "2027-01-20T15:00" }), `${precise.startsAt} ${precise.endsAt}`);

/* --------------------------------------------- 8. the picker's calendar */

/** `[from, days or months, count, the day reached]`. */
const MOVES: Array<[string, "days" | "months", number, string]> = [
  ["2026-12-31", "days", 1, "2027-01-01"],
  ["2027-01-01", "days", -1, "2026-12-31"],
  ["2028-02-28", "days", 1, "2028-02-29"],
  ["2027-02-28", "days", 1, "2027-03-01"],
  // Across both of Jerusalem's clock changes, and London's.
  ["2027-03-25", "days", 7, "2027-04-01"],
  ["2027-10-30", "days", 2, "2027-11-01"],
  ["2026-12-15", "months", 1, "2027-01-15"],
  ["2027-01-15", "months", -1, "2026-12-15"],
  ["2027-01-31", "months", 1, "2027-02-28"],
  ["2028-01-31", "months", 1, "2028-02-29"],
  ["2027-05-31", "months", -1, "2027-04-30"],
  ["2028-02-29", "months", 12, "2029-02-28"],
  // The ends of the years a form value can hold.
  ["9999-12-31", "days", 1, "9999-12-31"],
  ["9999-12-31", "months", 1, "9999-12-31"],
  ["0001-01-01", "days", -1, "0001-01-01"],
];
for (const [from, unit, count, expected] of MOVES) {
  const move = unit === "days" ? addDays : addMonths;
  equal(`calendar, ${from} and ${count} ${unit}`, move(from, count), expected);
}

/** `[a day, places before the first, days, weeks]`. */
const MONTHS: Array<[string, number, number, number]> = [
  ["2026-12-31", 2, 31, 5],
  ["2027-01-01", 5, 31, 6],
  ["2027-02-10", 1, 28, 5],
  ["2028-02-10", 2, 29, 5],
  ["2100-02-10", 1, 28, 5],
  // Starts on a Sunday and fills four weeks exactly.
  ["2026-02-10", 0, 28, 4],
];
for (const [day, before, days, weeks] of MONTHS) {
  const month = monthWeeks(day);
  const shown = month.flat().filter((place) => place !== null);
  equal(`calendar, ${day}: places before the first`, month[0].indexOf(`${day.slice(0, 8)}01`), before);
  equal(`calendar, ${day}: days`, `${shown.length} ${new Set(shown).size}`, `${days} ${days}`);
  equal(`calendar, ${day}: weeks of seven`, month.map((week) => week.length).join(), Array(weeks).fill(7).join());
}

equal("calendar, the chosen day", formatDay("2026-12-31"), "31/12/2026");
equal("calendar, the chosen day, two digits", formatDay("2027-01-03"), "03/01/2027");
equal("calendar, its weekday", formatWeekday("2026-12-31"), "יום ה׳");
equal("calendar, the month", formatMonth("2026-12-31"), "דצמבר 2026");
equal("calendar, the day in full", formatFullDay("2026-12-31"), "יום חמישי, 31 בדצמבר 2026");

/** `[what is typed, the time, or null where it is refused]`. */
const TYPED: Array<[string, string | null]> = [
  ["14:30", "14:30"],
  ["09:07", "09:07"],
  ["14:43", "14:43"],
  ["9:07", "09:07"],
  ["907", "09:07"],
  ["1443", "14:43"],
  ["14.30", "14:30"],
  [" 14:30 ", "14:30"],
  ["00:00", "00:00"],
  ["23:59", "23:59"],
  ["24:00", null],
  ["12:60", null],
  ["9", null],
  ["12", null],
  ["9:7", null],
  ["12:", null],
  ["-1:30", null],
  ["soon", null],
  ["", null],
];
for (const [typed, expected] of TYPED) {
  equal(`typed time, ${JSON.stringify(typed)}`, parseTypedTime(typed), expected);
}

/* ------------------------------- 9. the form's dates while they are chosen */

const entries = (startsAt: string, endsAt: string) => ({
  startsAt: toDateTimeEntry(startsAt),
  endsAt: toDateTimeEntry(endsAt),
});
const as = (status: Status, dates: Dates) => ({ status, ...dates });
const SAY = { ...EVENT_FORM_ERRORS, past: scheduleRefusalNote("start_not_future"), endPast: scheduleRefusalNote("end_not_future") };
/** The two messages, by the names above, or "-". */
const said = (errors: { startsAt?: string; endsAt?: string }) =>
  [errors.startsAt, errors.endsAt]
    .map((text) => Object.entries(SAY).find(([, words]) => words === text)?.[0] ?? text ?? "-")
    .join(" ");

for (const value of ["", "2027-01-20T14:43", "2027-10-31T01:30"]) {
  equal(`picker, ${value || "nothing"} there and back`, toDateTimeValue(toDateTimeEntry(value)), value);
}

/** `[name, stored, start in the form, end in the form, start limit, end limit]`, now being 12:00 on 16/12. */
const PAST_DRAFT = { startsAt: "2026-12-14T08:00:00.000Z", endsAt: "2026-12-14T09:00:00.000Z" };
const LIMITS: Array<[string, ReturnType<typeof as> | null, string, string, string]> = [
  ["new, nothing chosen", null, "", "", "2026-12-16T12:00"],
  ["new, a start", null, "2027-01-05T10:00", "", "2027-01-05T10:00"],
  ["new, a start with no time yet", null, "2027-01-05", "", "2027-01-05T00:00"],
  ["new, today with no time yet", null, "2026-12-16", "", "2026-12-16T12:00"],
  ["upcoming", as("published", precise), preciseShown.startsAt, preciseShown.endsAt, "2027-01-20T15:00"],
  ["upcoming, the start moved", as("published", precise), "2027-01-31T23:00", preciseShown.endsAt, "2027-01-31T23:00"],
  ["ongoing: now, not its past start", as("published", started), "2026-12-16T11:00", "2026-12-17T15:00", "2026-12-16T12:00"],
  ["a past draft: its own start", as("draft", PAST_DRAFT), "2026-12-14T10:00", "2026-12-14T11:00", "2026-12-14T10:00"],
  ["a past draft, the start moved", as("draft", PAST_DRAFT), "2027-01-05T10:00", "2026-12-14T11:00", "2027-01-05T10:00"],
];
for (const [name, stored, startsAt, endsAt, expected] of LIMITS) {
  const limits = dateLimits(entries(startsAt, endsAt), stored, NOW);
  equal(`limit, ${name}: the start`, limits.startsAt, new Date(NOW).toISOString());
  equal(`limit, ${name}: the end`, toDateTimeLocalValue(limits.endsAt), expected);
}

// What is on offer is what a save would take: every quarter hour of the days
// around each limit, and around both of the clock changes.
const SWEEPS: Array<[string, ReturnType<typeof as> | null, string, string]> = [
  ["new", null, "2026-12-16T13:07", "2026-12-16"],
  ["upcoming", as("published", precise), preciseShown.startsAt, "2027-01-20"],
  ["ongoing", as("published", started), "2026-12-16T11:00", "2026-12-16"],
  ["a past draft", as("draft", PAST_DRAFT), "2026-12-14T10:00", "2026-12-14"],
  ["across a year", null, "2026-12-31T23:30", "2027-01-01"],
  ["the skipped hour", null, "2027-03-26T03:15", "2027-03-26"],
  ["the repeated hour", null, "2027-10-31T01:30", "2027-10-31"],
  ["the second of the repeated hours", as("published", second), "2027-10-31T01:30", "2027-10-31"],
];
for (const [name, stored, startsAt, around] of SWEEPS) {
  const storedEnd = stored ? toDateTimeLocalValue(stored.endsAt) : "";
  let differ = "";
  for (let quarter = -96; quarter < 192; quarter += 1) {
    const day = addDays(around, Math.floor(quarter / 96));
    const minutes = ((quarter + 96) % 96) * 15;
    const typed = `${day}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const later = (limit: string) => Date.parse(fromDateTimeLocalValue(typed)) > Date.parse(limit);
    const end = entries(startsAt, typed);
    // A date put back to the stored one is unchanged, and is never refused.
    if (typed !== storedEnd && later(dateLimits(end, stored, NOW).endsAt) !== !reviewDates(end, stored, NOW).endsAt) differ += ` end ${typed}`;
    const start = entries(typed, "2028-01-01T10:00");
    const locked = stored && getScheduleLocks(stored, NOW).startsAt;
    if (!locked && typed !== startsAt && later(dateLimits(start, stored, NOW).startsAt) !== !reviewDates(start, stored, NOW).startsAt) differ += ` start ${typed}`;
  }
  equal(`offered is what is accepted, ${name}`, differ, "");
}

/** `[name, stored, start, end, what is said]`. */
const REVIEWS: Array<[string, ReturnType<typeof as> | null, string, string, string]> = [
  ["both missing", null, "", "", "startsAtInvalid endsAtInvalid"],
  ["a day with no time", null, "2027-01-05", "2027-01-05T10:00", "startsAtInvalid -"],
  ["a time that is not one", null, "2027-01-05T25:99", "2027-01-06T10:00", "timeInvalid -"],
  ["a time that is not one, on a day after the end", null, "2027-01-10T25:99", "2027-01-05T10:00", "timeInvalid endsAtBeforeStart"],
  ["a day with no time, after the end", null, "2027-01-10", "2027-01-05T10:00", "startsAtInvalid endsAtBeforeStart"],
  ["half a time", null, "2027-01-05T10:00", "2027-01-06T9", "- timeInvalid"],
  ["the end first", null, "2027-01-10T10:00", "2027-01-06T10:00", "- endsAtBeforeStart"],
  ["the same minute", null, "2027-01-05T10:07", "2027-01-05T10:07", "- endsAtBeforeStart"],
  ["a minute later", null, "2027-01-05T10:07", "2027-01-05T10:08", "- -"],
  ["a start today, passed", null, "2026-12-16T11:59", "2026-12-17T10:00", "past -"],
  ["ongoing, untouched", as("published", started), "2026-12-16T11:00", "2026-12-17T15:00", "- -"],
  ["ongoing, an end that has passed", as("published", started), "2026-12-16T11:00", "2026-12-16T11:30", "- endPast"],
  ["ended, untouched", as("published", ended), "2026-12-16T10:00", "2026-12-16T11:00", "- -"],
  ["cancelled, untouched", as("cancelled", ended), "2026-12-16T10:00", "2026-12-16T11:00", "- -"],
  ["a past draft, untouched", as("draft", PAST_DRAFT), "2026-12-14T10:00", "2026-12-14T11:00", "- -"],
  ["stored within one minute, untouched", as("published", { startsAt: "2027-01-20T13:00:10.000Z", endsAt: "2027-01-20T13:00:40.000Z" }), "2027-01-20T15:00", "2027-01-20T15:00", "- -"],
];
for (const [name, stored, startsAt, endsAt, expected] of REVIEWS) {
  equal(`said, ${name}`, said(reviewDates(entries(startsAt, endsAt), stored, NOW)), expected);
}

// One change after another, on a form that also has an error elsewhere.
let shown: ReturnType<typeof settleDateErrors> = { title: "t" };
const step = (name: string, changed: "startsAt" | "endsAt", startsAt: string, endsAt: string, expected: string) => {
  shown = settleDateErrors(shown, changed, entries(startsAt, endsAt), null, NOW);
  equal(`settled, ${name}`, `${said(shown)} ${shown.title}`, `${expected} t`);
};
step("a start alone does not ask for the end", "startsAt", "2027-01-05T10:00", "", "- -");
step("a day alone does not ask for its time", "endsAt", "2027-01-05T10:00", "2027-01-06", "- -");
step("a good end", "endsAt", "2027-01-05T10:00", "2027-01-06T10:00", "- -");
step("a start moved past the end", "startsAt", "2027-01-10T10:00", "2027-01-06T10:00", "- endsAtBeforeStart");
step("an end still too early", "endsAt", "2027-01-10T10:00", "2027-01-07T10:00", "- endsAtBeforeStart");
step("the end corrected", "endsAt", "2027-01-10T10:00", "2027-01-11T10:00", "- -");
step("a start moved past it again", "startsAt", "2027-01-12T10:00", "2027-01-11T10:00", "- endsAtBeforeStart");
step("the start moved back", "startsAt", "2027-01-10T10:00", "2027-01-11T10:00", "- -");
step("a time that is not one", "startsAt", "2027-01-10T25:99", "2027-01-11T10:00", "timeInvalid -");
step("then emptied, still to be corrected", "startsAt", "2027-01-10", "2027-01-11T10:00", "startsAtInvalid -");
step("then a time", "startsAt", "2027-01-10T14:43", "2027-01-11T10:00", "- -");
shown = { title: "t", startsAt: scheduleRefusalNote("started") };
shown = settleDateErrors(shown, "endsAt", entries("2027-01-10T10:00", "2027-01-11T10:00"), null, NOW);
equal("settled, a new end leaves what the server said of the start", shown.startsAt, scheduleRefusalNote("started"));

/* ------------------------------------------------------------------ report */

const failed = checks.filter((check) => !check.ok);
for (const check of failed) {
  console.error(`FAIL  [${zone}] ${check.name}  (${check.detail})`);
}
console.log(
  `check:dates -- ${zone}: ${checks.length - failed.length}/${checks.length} checks passed`,
);

process.exit(failed.length === 0 ? 0 : 1);
