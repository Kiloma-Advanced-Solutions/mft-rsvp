/**
 * The words the product uses, in one place.
 *
 * Copy is part of the design. If every screen invents its own phrasing for
 * "approval needed" the app stops feeling like one product, so put user-facing
 * vocabulary here and import it rather than typing strings into JSX.
 */

import type { BadgeTone } from "@/components/ui";
import type { BoardSection } from "@/lib/board";
import type { PartOfDay } from "@/lib/date";
import type {
  AttendeeRemovalClosedReason,
  AttendeeRestoreClosedReason,
  CancellationClosedReason,
  EventAccess,
  EventCategory,
  EventLocation,
  EventStatus,
  InvitationClosedReason,
  InvitationRevocationClosedReason,
  RegistrationAvailability,
  RegistrationClosedReason,
  RegistrationStatus,
  RequestDecisionAvailability,
  RequestDecisionClosedReason,
  ScheduleRefusal,
  SharingClosedReason,
  UserRole,
} from "./types";

/* ------------------------------------------------------------------- roles */

/**
 * What a person may do, independent of any single event.
 *
 * Presentation only. The stored value, the session and every rule in
 * `lib/permissions.ts` keep reading `admin` / `organizer` / `member`; this map
 * exists so the persona switcher can say it in Hebrew without any of that
 * changing. `מארגן/ת` is the role that may create events, which is not the same
 * thing as `מארח` -- that is the per-event relationship, and it has its own
 * word in `DETAIL_LABELS.hosts`.
 */
export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "מנהל/ת",
  organizer: "מארגן/ת",
  member: "חבר/ה",
};

/* ------------------------------------------------------------------ access */

export const ACCESS_LABELS: Record<EventAccess, string> = {
  open: "פתוח",
  approval: "נדרש אישור",
  invite: "בהזמנה בלבד",
};

/** The longer explanation, for forms and the detail page. */
export const ACCESS_DESCRIPTIONS: Record<EventAccess, string> = {
  open: "כל אחד יכול לראות את האירוע ולהירשם בלחיצה אחת.",
  approval: "כל אחד יכול לראות את האירוע, אבל אתם מחליטים מי נכנס.",
  invite: "רק מי שתזמינו יוכל לראות את האירוע.",
};

/** Fixed order for access filters and pickers, so the options never shuffle. */
export const ACCESS_ORDER: EventAccess[] = ["open", "approval", "invite"];

/* ------------------------------------------------------------------ status */

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: "טיוטה",
  published: "פורסם",
  cancelled: "בוטל",
};

export const EVENT_STATUS_TONES: Record<EventStatus, BadgeTone> = {
  draft: "draft",
  published: "success",
  cancelled: "danger",
};

/* ----------------------------------------------------------- registrations */

export const REGISTRATION_LABELS: Record<RegistrationStatus, string> = {
  going: "מגיע/ה",
  pending: "ממתין לאישור",
  rejected: "לא אושר",
  cancelled: "לא מגיע/ה",
  waitlisted: "ברשימת המתנה",
  removed: "הוסר/ה",
};

export const REGISTRATION_TONES: Record<RegistrationStatus, BadgeTone> = {
  going: "success",
  pending: "warning",
  rejected: "danger",
  cancelled: "draft",
  waitlisted: "planned",
  removed: "danger",
};

/**
 * The viewer's own status as their own screens show it, or `null` for none.
 *
 * `removed` and `rejected` are a host's past decision, not where the viewer
 * stands now, and next to a closed panel they read as its reason -- an event
 * that is full would look as though it refused them. So the viewer is not shown
 * them, in any event state; the panel's action and note say what they can do.
 * Presentation only: the status is stored and enforced as before, and host
 * views still show it.
 */
export function viewerFacingStatus(
  status: RegistrationStatus | null,
): RegistrationStatus | null {
  return status === "removed" || status === "rejected" ? null : status;
}

/* -------------------------------------------------------------- categories */

export const CATEGORY_LABELS: Record<EventCategory, string> = {
  engineering: "הנדסה",
  design: "עיצוב",
  product: "מוצר",
  learning: "למידה",
  social: "חברתי",
  company: "כלל־חברה",
};

export const CATEGORY_ORDER: EventCategory[] = [
  "engineering",
  "design",
  "product",
  "learning",
  "social",
  "company",
];

/* ---------------------------------------------------------------- location */

/** "Studio B", "Zoom", "Training Room + Google Meet". */
export function locationLabel(location: EventLocation): string {
  switch (location.kind) {
    case "in_person":
      return location.venue ?? LOCATION_KIND_LABELS.in_person;
    case "online":
      return location.platform ?? LOCATION_KIND_LABELS.online;
    case "hybrid":
      return [location.venue, location.platform].filter(Boolean).join(" + ");
  }
}

export const LOCATION_KIND_LABELS: Record<EventLocation["kind"], string> = {
  in_person: "מפגש פיזי",
  online: "מקוון",
  hybrid: "היברידי",
};

/* ------------------------------------------------------------------- board */

/** The board's own words: its filters, its navigation and its empty states. */
export const BOARD_LABELS = {
  title: "לוח האירועים",
  /** The accessible name of the section navigation. */
  sectionNav: "אירועים לפי מועד",
  categoryFilter: "קטגוריה",
  accessFilter: "אופן הכניסה",
  allCategories: "כל הקטגוריות",
  /** The access filter's first option, which is no filter. */
  allAccess: "הכל",
  clearFilters: "ניקוי הסינון",
  emptyTitle: "עדיין אין כאן אירועים בשבילכם",
  emptyDescription:
    "אין כרגע אירועים שאתם יכולים לראות. אירועים יופיעו כאן ברגע שמארח יפרסם אירוע, או יזמין אתכם לאירוע.",
  noMatchesTitle: "אין אירועים שתואמים את הסינון",
  noMatchesDescription: "שום אירוע שאתם יכולים לראות לא תואם את השילוב הזה.",
  /** Under a section that is empty only because of the filters. */
  otherSectionsMatch: "יש התאמות בלשוניות אחרות.",
  /** From an empty cancelled or past section back to the default one. */
  toUpcoming: "לאירועים הקרובים",
};

/**
 * The board's greeting, by the part of the day in Jerusalem (`partOfDay`).
 * The signed-in person's first name follows it after a comma -- see
 * `BoardGreeting`.
 */
export const GREETING_LABELS: Record<PartOfDay, string> = {
  morning: "בוקר טוב",
  noon: "צוהריים טובים",
  evening: "ערב טוב",
  night: "לילה טוב",
};

/**
 * Each board section's words: its name in the navigation, the heading of its
 * list (read by screen readers, not shown), and its two empty states -- empty
 * for the viewer, and empty only under the current filters.
 */
export const BOARD_SECTION_LABELS: Record<
  BoardSection,
  {
    name: string;
    heading: string;
    emptyTitle: string;
    emptyDescription: string;
    filteredEmptyTitle: string;
  }
> = {
  upcoming: {
    name: "קרובים",
    heading: "אירועים קרובים",
    emptyTitle: "אין אירועים קרובים",
    emptyDescription:
      "אירועים יופיעו כאן ברגע שמארח יפרסם אירוע חדש, או יזמין אתכם לאירוע.",
    filteredEmptyTitle: "אין אירועים קרובים שתואמים את הסינון",
  },
  cancelled: {
    name: "בוטלו",
    heading: "אירועים שבוטלו",
    emptyTitle: "אין אירועים שבוטלו",
    emptyDescription: "אירוע שיבוטל יישאר בלוח ויופיע כאן, עם הפרטים שלו.",
    filteredEmptyTitle: "אין אירועים שבוטלו שתואמים את הסינון",
  },
  past: {
    name: "עברו",
    heading: "אירועים שעברו",
    emptyTitle: "אין אירועים שעברו",
    emptyDescription: "אירועים עוברים לכאן ברגע שהם מסתיימים.",
    filteredEmptyTitle: "אין אירועים שעברו שתואמים את הסינון",
  },
};

/**
 * "עברו · 3" -- a way to another section from an empty one, with how many
 * matching events wait there. A digit, not a counted noun, so it needs no
 * agreement.
 */
export function sectionJumpLabel(section: BoardSection, count: number): string {
  return `${BOARD_SECTION_LABELS[section].name} · ${count}`;
}

/**
 * The board's headline count. `shown` is what the filters left on the board,
 * `total` is everything the viewer is allowed to see.
 */
export function eventCountLabel(shown: number, total: number): string {
  if (shown === total) return `${eventCount(total)} בלוח`;
  /*
    No participle: "מוצגים" would have had to agree with `shown`, and putting
    `shown` through `eventCount()` as well to fix that says "אירועים" twice.
    Without a verb there is nothing to agree, for any count. The noun still
    follows the *total*, which is what `eventCount()` is handed.
  */
  return `${shown} מתוך ${eventCount(total)}`;
}

/**
 * "אירוע אחד", "שני אירועים", "7 אירועים".
 *
 * Hebrew counts one and two differently from everything above them -- two is a
 * dual form and not a numeral -- so a count cannot be pasted in front of a noun
 * the way `${n} events` can. Every counted phrase in this file goes through a
 * helper like this one.
 */
function eventCount(n: number): string {
  if (n === 1) return "אירוע אחד";
  if (n === 2) return "שני אירועים";
  return `${n} אירועים`;
}

/**
 * The words drawn into the application's decorative illustration, `EventBackdrop`.
 * It is hidden from assistive technology, but people still see them.
 *
 * `day` is a bare numeral on purpose: the drawing shows a date leaf, never a
 * date -- no month, no weekday, nothing calculated and nothing taken from an
 * event -- so it cannot be read as something happening on a particular day.
 */
export const BACKDROP_LABELS = {
  invitation: "הזמנה",
  rsvp: "אישור הגעה",
  day: "15",
};

/* ------------------------------------------------------------------ detail */

/** The event detail screen's own words: its sections and its host tools. */
export const DETAIL_LABELS = {
  /** The title of the card holding the date, time and place. */
  whenWhere: "מתי ואיפה",
  /** Before each end of an event that ends on a later day. */
  start: "התחלה:",
  end: "סיום:",
  /** In place of the relative day, while a published event is in progress. */
  ongoing: "מתקיים כעת",
  about: "על האירוע",
  hosts: "מארחים",
  attendees: "מי מגיע",
  /** The title of the registration panel. */
  registration: "הרשמה",
  /** The panel's status when the viewer has none of their own to show. */
  registrationOpen: "ההרשמה פתוחה",
  registrationClosed: "ההרשמה סגורה",
  /** The same panel's title for a host, who has nothing to register. */
  participation: "משתתפים",
  edit: "עריכה",
  /** The header's icon buttons: their accessible names and tooltips. */
  share: "שיתוף",
  moreActions: "פעולות נוספות",
  publish: "פרסום הטיוטה",
  cancelEvent: "ביטול האירוע",
  delete: "מחיקת האירוע",
  /** The notice across the top of a cancelled event, for every viewer. */
  cancelledNoticeTitle: "האירוע הזה בוטל",
  cancelledNoticeText:
    "הפרטים ורשימת הנרשמים נשארים כאן לעיון.",
};

/**
 * That an event was cancelled, as a sentence. True whether it was called off
 * before it started or while it was taking place, so it never says that the
 * event did not or will not happen.
 */
const CANCELLED_EVENT_SENTENCE = "האירוע הזה בוטל.";

/**
 * What the registration panel says, for one availability. The rule that
 * produced the availability lives in `lib/permissions.ts`; this only dresses it.
 */
type RegistrationCtaCopy = {
  /** The primary action's label, or `null` when there is nothing to offer. */
  action: string | null;
  /**
   * One line telling the viewer where they stand, or `null` when the action
   * says it alone -- an open event's register or request button.
   */
  note: string | null;
};

const CLOSED_NOTES: Record<RegistrationClosedReason, string> = {
  draft: "האירוע עדיין טיוטה, ולכן אי אפשר להירשם אליו.",
  cancelled: "האירוע בוטל, וההרשמה סגורה.",
  ended: "האירוע כבר עבר.",
  // Only ever an API refusal: the panel says nothing to a host -- see
  // `registrationCtaCopy()`.
  host: "אתם מארחים את האירוע, ולכן אין לכם הרשמה לשנות.",
  full: "האירוע מלא.",
  rejected:
    "הבקשה שלכם לא אושרה. מארח עדיין יכול לאשר אתכם מתוך התור שלו.",
  removed:
    "הוסרתם מהאירוע. מארח עדיין יכול להחזיר אתכם לרשימת המשתתפים.",
  not_invited: "האירוע בהזמנה בלבד, ואתם לא ברשימת המוזמנים.",
};

/**
 * What a cancelled event says to someone whose registration is still on record.
 *
 * Cancelling the event rewrites no registration, so a `going` badge stays
 * truthful -- and on its own it would read as though the event were still on.
 * This sentence is what says it is not. Anyone else, and anyone who withdrew,
 * gets the ordinary closed note.
 */
const CANCELLED_EVENT_NOTES: Partial<Record<RegistrationStatus, string>> = {
  going: `${CANCELLED_EVENT_SENTENCE} ההרשמה שלכם נשמרת ברשומות, אבל אין צורך להגיע.`,
  pending: `${CANCELLED_EVENT_SENTENCE} הבקשה שלכם כבר לא תטופל.`,
  rejected: CANCELLED_EVENT_SENTENCE,
};

/**
 * `viewerStatus` only changes the wording for a cancelled event -- see
 * `CANCELLED_EVENT_NOTES`. Everything else is decided by `availability` alone.
 */
export function registrationCtaCopy(
  availability: RegistrationAvailability,
  viewerStatus: RegistrationStatus | null,
): RegistrationCtaCopy {
  switch (availability.state) {
    case "open":
      return availability.action === "request"
        ? { action: "בקשת מקום", note: null }
        : { action: "הרשמה", note: null };

    /*
      English called both of these "Withdraw". Hebrew names what is being
      withdrawn, and the two are not the same thing to the person reading it --
      a confirmed place and a request that is still waiting. Both still send the
      same request; only the word changes.
    */
    case "registered":
      return availability.status === "going"
        ? { action: "ביטול ההשתתפות", note: "יש לכם מקום מאושר." }
        : {
            action: "ביטול הבקשה",
            note: "הבקשה שלכם ממתינה להחלטה של המארח.",
          };

    case "closed":
      // A host takes part without registering, and is offered nothing and told
      // nothing. (The detail page shows a host `hostParticipationNote()`
      // instead; this keeps the answer right for any other caller.)
      if (availability.reason === "host") return { action: null, note: null };
      return {
        action: null,
        note:
          (availability.reason === "cancelled" && viewerStatus
            ? CANCELLED_EVENT_NOTES[viewerStatus]
            : undefined) ?? CLOSED_NOTES[availability.reason],
      };
  }
}

/**
 * The registration panel's status line: where the viewer stands, or, when they
 * have no status of their own to show, whether registration is open.
 */
export function registrationHeadline(
  availability: RegistrationAvailability,
  viewerStatus: RegistrationStatus | null,
): string {
  const status = viewerFacingStatus(viewerStatus);
  if (status) return REGISTRATION_LABELS[status];
  return availability.state === "closed"
    ? DETAIL_LABELS.registrationClosed
    : DETAIL_LABELS.registrationOpen;
}

/**
 * What the participation panel says to one of the event's hosts: the event's
 * own state, worded without registration, since a host has none. `null` when
 * the event is simply open -- a host is told nothing about taking part.
 */
const HOST_STATE_NOTES: Partial<Record<RegistrationClosedReason, string>> = {
  draft: "האירוע עדיין טיוטה.",
  cancelled: CANCELLED_EVENT_SENTENCE,
  ended: "האירוע כבר עבר.",
};

export function hostParticipationNote(
  availability: RegistrationAvailability,
): string | null {
  return availability.state === "closed"
    ? (HOST_STATE_NOTES[availability.reason] ?? null)
    : null;
}

/**
 * The same sentence the panel shows for a closed registration, for a route
 * handler that has to refuse the action.
 *
 * The rule that produced the reason lives in `lib/permissions.ts`. Reading the
 * wording from here means the API and the screen cannot describe the same
 * refusal differently.
 */
export function registrationClosedNote(
  reason: RegistrationClosedReason,
): string {
  return CLOSED_NOTES[reason];
}

/**
 * What register, request and withdraw say once they have been attempted.
 *
 * The refusals are thrown by the registrations route; the toasts are shown by
 * `RegistrationActions` after the server has answered. They share this object
 * so a refusal is worded the same wherever it surfaces.
 */
export const REGISTRATION_ACTION_COPY = {
  /* Server refusals for the two states `RegistrationClosedReason` cannot name. */
  alreadyRegistered: "כבר יש לכם מקום באירוע הזה.",
  nothingToWithdraw: "אין לכם הרשמה לבטל.",
  /** The registration changed underneath the request. */
  stale: "ההרשמה שלכם השתנתה. רעננו את הדף ונסו שוב.",

  /* Toast titles. The server's own message goes underneath as the description. */
  registered: "אתם מגיעים",
  requested: "הבקשה נשלחה",
  withdrawn: "ההשתתפות בוטלה",
  registerFailed: "לא הצלחנו לרשום אתכם",
  requestFailed: "לא הצלחנו לשלוח את הבקשה",
  withdrawFailed: "לא הצלחנו לבטל",
};

/* --------------------------------------------------------- approval queue */

/**
 * The host's queue of requests on the event detail page.
 *
 * The group heading is the plural of the wording `REGISTRATION_LABELS.rejected`
 * uses for the status, so the heading and the requester's own badge still agree
 * -- Hebrew inflects a heading over a list of people where English did not. The
 * buttons keep the verbs from `TASKS.md` section 5 — approve and reject.
 */
export const QUEUE_LABELS = {
  title: "בקשות",
  rejectedTitle: "לא אושרו",
  emptyTitle: "אין בקשות ממתינות",
  emptyDescription:
    "בקשות להצטרף לאירוע הזה יופיעו כאן, ותוכלו לאשר או לדחות אותן.",
  approve: "אישור",
  reject: "דחייה",
  /**
   * The accepted consequence of a host switching an event to invite only under
   * somebody who had already asked to come: the row survives, their access does
   * not, and approving them does not hand it back.
   */
  requesterCannotView:
    "הם כבר לא יכולים לראות את האירוע הזה, ולכן גם אם תאשרו את הבקשה, האירוע לא יחזור ללוח שלהם.",
};

/**
 * "הבקשה הוגשה לפני 3 ימים", or with the decision alongside it.
 *
 * The relative wording is produced by `formatRelativeDay()` in `lib/date.ts`,
 * which reads the clock and belongs in a Server Component; this only joins the
 * sentence together so the phrasing stays in one place.
 *
 * The English version lower-cased the relative phrase to graft it mid-sentence.
 * Hebrew has no letter case, so there is nothing to fold and the phrase goes in
 * as it comes.
 */
export function requestTimelineLabel(
  requestedRelative: string,
  decidedRelative: string | null,
): string {
  const requested = `הבקשה הוגשה ${requestedRelative}`;
  if (!decidedRelative) return requested;

  return `${requested} · נדחתה ${decidedRelative}`;
}

/**
 * Distinguishes one row's buttons from the next row's for a screen reader —
 * a column of identical "אישור" labels says nothing about who is approved.
 */
export function approveRequestLabel(name: string): string {
  return `אישור הבקשה של ${name}`;
}

export function rejectRequestLabel(name: string): string {
  return `דחיית הבקשה של ${name}`;
}

const REQUEST_DECISION_NOTES: Record<RequestDecisionClosedReason, string> = {
  draft: "האירוע עדיין טיוטה, ולכן אין עדיין מה להחליט.",
  cancelled: "האירוע בוטל, ולכן אי אפשר עוד להחליט על בקשות.",
  ended: "האירוע כבר עבר, ולכן אי אפשר עוד להחליט על בקשות.",
  full: "האירוע מלא, ואישור יחרוג מהקיבולת.",
  not_decidable: "לא נשאר מה להחליט על הבקשה הזו.",
};

/**
 * Why a decision is unavailable, or `null` when nothing is standing in the way.
 *
 * Shared by the queue and by both decision routes, so a host reads the same
 * sentence next to a disabled button as they get back from a `curl`. `open` and
 * `approve_only` return `null`: the row is actionable, and a note explaining
 * that would be noise.
 */
export function requestDecisionNote(
  availability: RequestDecisionAvailability,
): string | null {
  switch (availability.state) {
    case "open":
    case "approve_only":
      return null;
    case "reject_only":
    case "closed":
      return REQUEST_DECISION_NOTES[availability.reason];
  }
}

/**
 * What approving and rejecting say once they have been attempted.
 *
 * Same split as `REGISTRATION_ACTION_COPY`: the refusals are thrown by the two
 * decision routes, the toast titles are shown by `RequestDecisionActions` once
 * the server has answered.
 */
export const REQUEST_ACTION_COPY = {
  /* Server refusals for the states `RequestDecisionClosedReason` cannot name. */
  alreadyRejected: "הבקשה הזו כבר נדחתה.",
  /** The request changed underneath the decision. */
  stale: "הבקשה הזו השתנתה. רעננו את הדף ונסו שוב.",

  /* Toast titles. The server's own message goes underneath as the description. */
  approved: "הבקשה אושרה",
  rejected: "הבקשה נדחתה",
  approveFailed: "לא הצלחנו לאשר את הבקשה",
  rejectFailed: "לא הצלחנו לדחות את הבקשה",
};

/* ------------------------------------------------------------- management */

/**
 * Creating, editing, publishing and deleting an event.
 *
 * The board, the create page and the detail page's edit mode all read from
 * here, so the same action is never called two different things.
 */
export const MANAGE_LABELS = {
  /** The board's entry point into creation. */
  create: "אירוע חדש",
  createTitle: "אירוע חדש",
  createDescription:
    "האירוע מתחיל כטיוטה, כך שאף אחד אחר לא יראה אותו עד שתפרסמו.",
  createSubmit: "יצירת טיוטה",
  editTitle: "עריכת האירוע",
  editSubmit: "שמירת השינויים",
  cancel: "ביטול",
};

/** The fields of the event form, and the guidance that goes with them. */
export const EVENT_FORM_LABELS = {
  title: "כותרת",
  summary: "תקציר",
  /**
   * Guidance, not a limit. Nothing enforces a length -- the card line-clamps a
   * long summary, so a host is trusted to write a sensible one.
   */
  summaryHint: "תיאור קצר שיופיע בכרטיס האירוע.",
  description: "תיאור",
  descriptionHint: "השאירו שורה ריקה בין פסקאות.",
  startsAt: "מתחיל",
  endsAt: "מסתיים",
  category: "קטגוריה",
  access: "אופן הכניסה",
  capacity: "קיבולת",
  capacityUnlimited: "ללא הגבלת משתתפים",
  capacityPlaceholder: "למשל 40",
  locationKind: "איך משתתפים",
  venue: "מקום",
  address: "כתובת",
  url: "קישור להצטרפות",
  platform: "פלטפורמה",
  platformHint: 'למשל "Zoom", "Google Meet".',
  /** Warns the host what switching to invite-only does to current attendees. */
  accessInviteWarning:
    "מעבר להזמנה בלבד מסתיר את האירוע מכל מי שלא ברשימת המוזמנים, כולל אנשים שכבר יש להם מקום.",
  sectionWhen: "מתי",
  sectionWhere: "איפה",
  sectionWho: "מי יכול להיכנס",
};

/**
 * Why a submission was refused, field by field.
 *
 * Shared by `lib/eventInput.ts` -- which both the form and the route handlers
 * run -- so a refusal is worded identically whether it was caught in the
 * browser or on the server.
 */
export const EVENT_FORM_ERRORS = {
  titleRequired: "תנו לאירוע כותרת.",
  summaryRequired: "כתבו תקציר של משפט אחד.",
  descriptionRequired: "תארו את האירוע.",
  startsAtInvalid: "בחרו מתי האירוע מתחיל.",
  endsAtInvalid: "בחרו מתי האירוע מסתיים.",
  endsAtBeforeStart: "הסיום חייב להיות אחרי ההתחלה.",
  /** Only the form says this: a request carries a whole date or none. */
  timeInvalid: "הקלידו שעה בין 00:00 ל־23:59, למשל 14:30.",
  categoryInvalid: "בחרו קטגוריה.",
  accessInvalid: "בחרו איך נכנסים לאירוע.",
  capacityInvalid: "הקיבולת חייבת להיות מספר שלם של מקומות, או ללא הגבלה.",
  locationKindInvalid: "בחרו איך משתתפים.",
  venueRequired: "כתבו איפה זה קורה.",
  urlRequired: "הוסיפו את הקישור להצטרפות.",
  /** Shown when the server refuses a form the browser thought was fine. */
  formRejected: "השרת דחה את השינויים האלה.",
};

/**
 * What create, edit, publish, cancel and delete say once they have been
 * attempted.
 */
export const MANAGE_ACTION_COPY = {
  /* Server refusals. */
  cannotCreate: "אין לכם הרשאה ליצור אירועים.",
  cannotManage: "אין לכם הרשאה לנהל את האירוע הזה.",
  alreadyPublished: "האירוע הזה כבר פורסם.",
  notADraft: "אפשר לפרסם רק טיוטה.",
  /** The event moved or disappeared underneath the request. */
  stale: "האירוע הזה השתנה. רעננו את הדף ונסו שוב.",
  /** A draft whose start has already passed cannot go live as it is. */
  pastDraft:
    "אי אפשר לפרסם טיוטה שמועד ההתחלה שלה כבר עבר. עדכנו את המועד ונסו שוב.",

  /* Toast titles. The server's own message goes underneath as the description. */
  created: "הטיוטה נוצרה",
  createFailed: "לא הצלחנו ליצור את האירוע",
  saved: "השינויים נשמרו",
  saveFailed: "לא הצלחנו לשמור את השינויים",
  published: "האירוע פורסם",
  publishFailed: "לא הצלחנו לפרסם את האירוע",
  cancelled: "האירוע בוטל",
  cancelFailed: "לא הצלחנו לבטל את האירוע",
  deleted: "האירוע נמחק",
  deleteFailed: "לא הצלחנו למחוק את האירוע",
};

/**
 * Why an event cannot be cancelled, for the cancel route's refusal. The rule
 * that produced the reason is `getCancellationAvailability()`.
 */
const CANCELLATION_CLOSED_NOTES: Record<CancellationClosedReason, string> = {
  draft: "אפשר לבטל רק אירוע שפורסם.",
  cancelled: "האירוע הזה כבר בוטל.",
  ended: "האירוע כבר הסתיים, ולכן אי אפשר לבטל אותו.",
};

/**
 * Why a date was refused, for the field it belongs to. The rule that produced
 * the reason is `checkEventSchedule()`; a lock reason doubles as the hint under
 * a date input the form has disabled.
 */
const SCHEDULE_REFUSAL_NOTES: Record<ScheduleRefusal, string> = {
  start_not_future: "מועד ההתחלה חייב להיות בעתיד.",
  end_not_future: "מועד הסיום חייב להיות בעתיד.",
  started: "האירוע כבר התחיל, ולכן אי אפשר לשנות את מועד ההתחלה שלו.",
  ended: "האירוע כבר הסתיים, ולכן אי אפשר לשנות את המועדים שלו.",
  cancelled: "האירוע בוטל, ולכן אי אפשר לשנות את המועדים שלו.",
};

export function scheduleRefusalNote(reason: ScheduleRefusal): string {
  return SCHEDULE_REFUSAL_NOTES[reason];
}

/** Every refused date as its message, keyed the way the form's errors are. */
export function scheduleFieldErrors(
  errors: Partial<Record<"startsAt" | "endsAt", ScheduleRefusal>>,
): Partial<Record<"startsAt" | "endsAt", string>> {
  return {
    ...(errors.startsAt && { startsAt: scheduleRefusalNote(errors.startsAt) }),
    ...(errors.endsAt && { endsAt: scheduleRefusalNote(errors.endsAt) }),
  };
}

export function cancellationClosedNote(
  reason: CancellationClosedReason,
): string {
  return CANCELLATION_CLOSED_NOTES[reason];
}

/* ------------------------------------------------------ attendee removal */

/**
 * Why a host cannot take a confirmed place back, or give a removed one back.
 * The rules that produced the reasons are `getAttendeeRemovalAvailability()`
 * and `getAttendeeRestoreAvailability()`; the attendee list and the two routes
 * both read the wording from here, so a note beside a button and a refusal
 * from the API say the same thing.
 *
 * Worded without the attendee's name or gender, so one sentence serves every
 * row: "they" rather than a gendered verb, the way `QUEUE_LABELS` does.
 */
const ATTENDEE_REMOVAL_CLOSED_NOTES: Record<
  AttendeeRemovalClosedReason,
  string
> = {
  draft: "האירוע עדיין טיוטה, ולכן אין עדיין משתתפים להסיר.",
  cancelled: "האירוע בוטל, ולכן אי אפשר עוד להסיר משתתפים.",
  ended: "האירוע כבר עבר, ולכן אי אפשר עוד להסיר משתתפים.",
  open_access: "האירוע פתוח לכולם, ולכן אי אפשר להסיר ממנו משתתפים.",
  not_going: "ההרשמה הזו כבר לא מאושרת, ולכן אין מה להסיר.",
  manager:
    "אי אפשר להסיר מי שמנהל את האירוע. אם הם לא מגיעים, הם יכולים לבטל את ההשתתפות בעצמם.",
};

export function attendeeRemovalClosedNote(
  reason: AttendeeRemovalClosedReason,
): string {
  return ATTENDEE_REMOVAL_CLOSED_NOTES[reason];
}

const ATTENDEE_RESTORE_CLOSED_NOTES: Record<
  AttendeeRestoreClosedReason,
  string
> = {
  draft: "האירוע עדיין טיוטה, ולכן אין עדיין מה להחזיר.",
  cancelled: "האירוע בוטל, ולכן אי אפשר עוד להחזיר משתתפים.",
  ended: "האירוע כבר עבר, ולכן אי אפשר עוד להחזיר משתתפים.",
  /**
   * The current access mode wins: they can let themselves back in, but only
   * where ordinary registration would admit them -- a full open event does not.
   */
  open_access:
    "האירוע פתוח לכולם, ולכן אי אפשר להחזיר אליו משתתפים. אם יש מקום, הם יכולים להירשם שוב בעצמם.",
  not_removed: "ההרשמה הזו לא הוסרה, ולכן אין מה להחזיר.",
  full: "האירוע מלא, והחזרה תחרוג מהקיבולת.",
};

export function attendeeRestoreClosedNote(
  reason: AttendeeRestoreClosedReason,
): string {
  return ATTENDEE_RESTORE_CLOSED_NOTES[reason];
}

/**
 * Why somebody cannot be invited right now. The list-level reasons are a subset
 * of these, so the same sentence serves a refusal about one person and the note
 * a host reads in place of the picker when nobody can be invited.
 *
 * Worded without the invitee's name or gender, like the attendee notes above.
 */
const INVITATION_CLOSED_NOTES: Record<InvitationClosedReason, string> = {
  not_invite_access:
    "האירוע לא בהזמנה בלבד כרגע, ולכן רשימת המוזמנים לא פעילה ואי אפשר לשנות אותה.",
  cancelled: "האירוע בוטל, ולכן אי אפשר עוד להזמין אליו.",
  ended: "האירוע כבר עבר, ולכן אי אפשר עוד להזמין אליו.",
  manager: "מי שמנהל את האירוע כבר רואה אותו, ולא צריך הזמנה.",
  already_invited: "הם כבר ברשימת המוזמנים.",
};

export function invitationClosedNote(reason: InvitationClosedReason): string {
  return INVITATION_CLOSED_NOTES[reason];
}

/**
 * Why an invitation cannot be revoked right now. There is no lifecycle reason
 * here on purpose: revoking stays open on a cancelled event and on one that
 * has ended.
 */
const INVITATION_REVOCATION_CLOSED_NOTES: Record<
  InvitationRevocationClosedReason,
  string
> = {
  not_invite_access:
    "האירוע לא בהזמנה בלבד כרגע, ולכן רשימת המוזמנים לא פעילה ואי אפשר לשנות אותה.",
  not_invited: "הם לא ברשימת המוזמנים, ולכן אין הזמנה לבטל.",
};

export function invitationRevocationClosedNote(
  reason: InvitationRevocationClosedReason,
): string {
  return INVITATION_REVOCATION_CLOSED_NOTES[reason];
}

/* ----------------------------------------------------------------- sharing */

/**
 * Why an event cannot be shared right now. The rule that produced the reason
 * is `getSharingAvailability()`; the host's sharing controls and the email
 * route both read the wording from here, so a note beside a button and a
 * refusal from the API say the same thing.
 */
const SHARING_CLOSED_NOTES: Record<SharingClosedReason, string> = {
  draft: "אפשר לשתף רק אירוע שפורסם.",
};

export function sharingClosedNote(reason: SharingClosedReason): string {
  return SHARING_CLOSED_NOTES[reason];
}

/**
 * The host's Copy Link control. The hint says what the link is *not*: it is
 * the event's own address and admits nobody, so a host sharing an invite-only
 * event knows the recipient still has to be on the list.
 */
export const SHARE_LABELS = {
  copyLink: "העתקת הקישור לאירוע",
  hint: "הקישור פותח את האירוע רק למי שכבר רשאי לראות אותו.",
  copied: "הקישור הועתק",
  copyFailed: "לא הצלחנו להעתיק את הקישור",
  copyFailedHint: "אפשר להעתיק את הקישור ידנית מהחלון שנפתח.",
  /** The dialog, and its read-only field, shown when the clipboard refuses. */
  linkField: "הקישור לאירוע",
  /** `EVENTS_APP_BASE_URL` is missing or invalid on the server. */
  unavailable: "שיתוף האירוע לא זמין כרגע: כתובת האתר לא הוגדרה בשרת.",
};

/**
 * The host's "send by email" control: pick people who can already see the
 * event and email them its link. Kept apart from `INVITATION_LABELS` on
 * purpose -- this adds nobody to anything, and the hint says so.
 */
export const SHARE_EMAIL_LABELS = {
  /** The Share menu's item that opens the picker. */
  menuItem: "שליחת הקישור במייל…",
  hint: "המייל כולל את הקישור לאירוע. הוא לא מזמין, לא רושם ולא נותן גישה.",
  pickerTitle: "בחירת נמענים",
  pickerDescription: "החיפוש מציג רק מי שכבר יכולים לראות את האירוע.",
  done: "סיום",
  /** The button while nobody is selected -- disabled, so it never counts zero. */
  send: "שליחה במייל",
};

/** "שליחה לאדם אחד", "שליחה לשני אנשים", "שליחה ל־5 אנשים" -- a maqaf only before digits. */
export function sendShareEmailsLabel(n: number): string {
  return `שליחה ל${n > 2 ? "־" : ""}${personCount(n)}`;
}

/** One summary toast for a batch: every send succeeded. */
export function shareEmailsSentLabel(n: number): string {
  return n === 1 ? "המייל נשלח" : `נשלחו ${n} מיילים`;
}

/** Some succeeded and some did not -- never reported as a plain success. */
export function shareEmailsPartlySentLabel(sent: number, tried: number): string {
  return `מיילים שנשלחו: ${sent} מתוך ${tried}`;
}

export function shareEmailsFailedLabel(tried: number): string {
  return tried === 1 ? "המייל לא נשלח" : "המיילים לא נשלחו";
}

/**
 * What the share-email route answers when it will not or could not send. Short
 * and safe: nothing here repeats the mail service's own response, its address
 * or the sender configuration, which stay in the server log.
 */
export const SHARE_EMAIL_ACTION_COPY = {
  /** Agrees with the noun "האדם", not with anybody's gender. */
  recipientCannotView:
    "האדם הזה לא יכול לראות את האירוע, ולכן אי אפשר לשלוח אליו את הקישור.",
  /** Follows it, only while the person can in fact be invited. */
  inviteRecipientFirst: "באירוע בהזמנה בלבד צריך להזמין אותו קודם.",
  /** Missing and malformed alike: either way there is no address to send to. */
  invalidRecipientEmail:
    "לאדם הזה אין כתובת מייל תקינה במערכת, ולכן אי אפשר לשלוח אליו את המייל.",
  notConfigured: "שליחת מיילים לא מוגדרת בשרת הזה.",
  deliveryFailed: "שירות הדואר לא זמין כרגע. אפשר לנסות שוב מאוחר יותר.",
  renderFailed: "לא הצלחנו להכין את המייל.",
};

/* ------------------------------------------------------------------- email */

/**
 * The words the shared email shell renders around every message, in
 * `emails/BaseEmail/BaseEmail.tsx`. The footer is the organization's standard
 * line, kept as the reference implementation has it; the alt text is what a
 * client shows for the organization's logo while it is blocking images. The
 * application logo beside the header label is decorative and has none.
 */
export const EMAIL_LABELS = {
  autoSentFooter: "הודעה זו נשלחה אוטומטית, אין להשיב למייל זה.",
  organizationLogoAlt: "לוגו הארגון",
};

/**
 * The email a host sends to share an event, in HTML and in plain text.
 *
 * It is a message carrying the event's own link, not an invitation: it adds
 * nobody to the invite list, registers nobody and grants no access -- the
 * route only sends it to someone who can already see the event. So the copy
 * says "shared", never "invited", and the subject names the event rather than
 * an invitation. The sharer's verb takes the `/ה` form, the way the rest of
 * the product writes a verb whose subject's gender it does not know.
 */
export const EVENT_SHARE_EMAIL_LABELS = {
  date: "תאריך",
  time: "שעה",
  /** The two rows that replace date and time for an event over several days. */
  start: "התחלה",
  end: "סיום",
  location: "מיקום",
  openEvent: "לצפייה באירוע",
  linkFallback: "אם הכפתור אינו עובד, ניתן ללחוץ על הקישור.",
  /** The plain-text part's stand-in for the button. */
  linkLine: "קישור לאירוע:",
};

/**
 * The subject is a mail header, and a title is host-authored text the event
 * API stores as given -- so any run of whitespace, a line break included, is
 * folded to one space. A newline in a header could start another one.
 */
export function eventShareEmailSubject(eventTitle: string): string {
  return `אירוע בלוח האירועים: ${eventTitle.replace(/\s+/g, " ").trim()}`;
}

export function eventShareEmailGreeting(recipientName: string): string {
  return `שלום ${recipientName},`;
}

/**
 * The opening line, which is also the inbox preview. A cancelled event says so
 * here: nothing else in the message would, and it still shows a date and place.
 */
export function eventShareEmailIntro(
  senderName: string,
  cancelled: boolean,
): string {
  const intro = `${senderName} שיתף/ה איתך אירוע מלוח האירועים.`;
  return cancelled ? `${intro} ${CANCELLED_EVENT_SENTENCE}` : intro;
}

/**
 * The host's side of "who is going": the action beside each attendee, and the
 * group of people who were removed and may be returned.
 *
 * The group heading is a plural past tense like the queue's "לא אושרו", so it
 * reads as a list of people rather than a status.
 */
export const ATTENDEE_LABELS = {
  remove: "הסרה",
  restore: "החזרה",
  removedTitle: "הוסרו מהאירוע",
  /**
   * Removal never touches an invitation, but an access change afterwards can
   * hide the event from somebody who was removed. Returning them gives their
   * place back and not their access -- the same caveat the queue states.
   */
  attendeeCannotView:
    "הם כבר לא יכולים לראות את האירוע הזה, ולכן גם אם תחזירו אותם, האירוע לא יחזור ללוח שלהם.",
  /**
   * A confirmed attendee who can no longer see the event -- their invitation
   * was revoked, or the event became invite-only without them. It names the
   * cause ("not on the invite list") rather than the act, so it is true either
   * way, and it promises neither a live seat nor that access can be given back,
   * so it stays true once the event has ended or been cancelled. It only
   * surfaces the mismatch, without deciding anything for the host.
   */
  goingCannotView:
    "רשומים לאירוע אבל לא ברשימת המוזמנים, ולכן כבר לא יכולים לראות אותו. ההרשמה שלהם לא השתנתה.",
};

/**
 * Tells one row's button from the next for a screen reader — a column of
 * identical "הסרה" labels says nothing about who is removed.
 */
export function removeAttendeeLabel(name: string): string {
  return `הסרת ${name} מהאירוע`;
}

export function restoreAttendeeLabel(name: string): string {
  return `החזרת ${name} לרשימת המשתתפים`;
}

/**
 * The remove confirmation. `ConfirmDialog` renders it.
 *
 * The dismiss label is not "ביטול", for the reason `CANCEL_DIALOG` gives: next
 * to a destructive confirm it would read as the destructive choice.
 */
export const REMOVE_ATTENDEE_DIALOG = {
  title: "להסיר מהאירוע?",
  confirm: "הסרה מהאירוע",
  cancel: "השארה ברשימה",
};

/**
 * What removing does, naming the person. Worded around "ההרשמה" so no verb has
 * to agree with the attendee's gender.
 *
 * Returning them depends on there still being a place, which is why the dialog
 * exists at all -- somebody else may take it in the meantime. On an invite-only
 * event it also says the invitation stays, because that is the other thing a
 * host might expect removal to take away -- but only when the person can still
 * see the event: after a revoked invitation there is none left to keep.
 */
export function removeAttendeeDialogMessage(
  name: string,
  inviteOnly: boolean,
): string {
  const message = `ההרשמה של ${name} תוסר מרשימת המשתתפים, והמקום באירוע יתפנה. אפשר יהיה להחזיר את ההרשמה מאוחר יותר, כל עוד יש מקום באירוע.`;
  return inviteOnly
    ? `${message} ההזמנה לאירוע נשארת בתוקף, והאירוע ימשיך להופיע אצלם.`
    : message;
}

/**
 * What removing and restoring say once they have been attempted. Same split as
 * `REQUEST_ACTION_COPY`: the refusals are thrown by the routes, the toast titles
 * are shown by `AttendeeActions` once the server has answered.
 */
export const ATTENDEE_ACTION_COPY = {
  /** The attendee's registration changed underneath the host's action. */
  stale: "ההרשמה הזו השתנתה. רעננו את הדף ונסו שוב.",

  /* Toast titles. The server's own message goes underneath as the description. */
  removed: "ההרשמה הוסרה",
  restored: "ההרשמה הוחזרה",
  removeFailed: "לא הצלחנו להסיר את ההרשמה",
  restoreFailed: "לא הצלחנו להחזיר את ההרשמה",
};

/**
 * The host's invitation list. An invitation decides who may *see* an
 * invite-only event; it is not a place, so nothing here talks about seats.
 *
 * "לא נרשם/ה" uses the slash form the registration statuses use, so it reads
 * as one more value of the same badge.
 */
export const INVITATION_LABELS = {
  title: "מוזמנים",
  /**
   * A dormant list: the event is not invite-only, so the rows decide nothing,
   * but they are kept as they were and count again if it becomes invite-only.
   * An active list has no description.
   */
  dormantDescription:
    "האירוע לא בהזמנה בלבד כרגע, ולכן הרשימה הזו לא פעילה ולא משפיעה על מי שרואה אותו. היא נשמרת כמו שהיא, ותחזור לתוקף אם האירוע יחזור להיות בהזמנה בלבד.",
  emptyTitle: "עוד לא הוזמנו אנשים",
  emptyDescription:
    "כל עוד הרשימה ריקה, רק המארחים ומנהלי המערכת רואים את האירוע.",
  notRegistered: "לא נרשם/ה",
  pickerLabel: "את מי להזמין?",
  /** Opens the dialog the candidates are picked in; the page stays short. */
  choosePeople: "בחירת אנשים",
  pickerTitle: "בחירת אנשים להזמנה",
  pickerDescription: "אפשר לחפש ולבחור אדם אחד או כמה אנשים.",
  done: "סיום",
  /** The button while nobody is selected -- disabled, so it never counts zero. */
  invite: "הזמנה",
  revoke: "ביטול הזמנה",
};

/**
 * The People search inside the invite and share dialogs (M13 S5). The host
 * types the beginning of a name; the server answers with at most five people.
 */
export const PEOPLE_SEARCH_LABELS = {
  fieldLabel: "חיפוש",
  placeholder: "שם או שם משתמש",
  searching: "מחפשים…",
  noMatches: "אף אחד לא מתאים לחיפוש.",
  /** More people matched than were read: never shown as "no matches". */
  incomplete: "יש יותר מדי התאמות. כדאי להקליד עוד כדי לצמצם את החיפוש.",
  failed: "החיפוש לא הצליח. אפשר לנסות שוב.",
  /** Everyone this search found is already ticked: there may be more. */
  allSelected: "כל מי שנמצא כבר נבחר. אפשר להקליד עוד כדי למצוא אנשים נוספים.",
  selected: "נבחרו",
  results: "תוצאות החיפוש",
  /** The route's 400: the same words whatever was wrong, never the text typed. */
  invalidSearch: "החיפוש צריך להיות באורך של 1 עד 50 תווים.",
};

/**
 * The by-username invite and share routes' 400: the body does not name an
 * employee by a `username` string. Fixed words -- never what was sent.
 */
export const PERSON_REQUEST_LABELS = {
  invalidUsername: "הבקשה לא מציינת שם משתמש תקין.",
};

/** Tells one row's button from the next for a screen reader. */
export function revokeInvitationLabel(name: string): string {
  return `ביטול ההזמנה של ${name}`;
}

/**
 * The revoke confirmation. The dismiss label is not "ביטול", for the reason
 * `CANCEL_DIALOG` gives -- here the confirm button itself says "ביטול".
 */
export const REVOKE_INVITATION_DIALOG = {
  title: "לבטל את ההזמנה?",
  confirm: "ביטול ההזמנה",
  cancel: "השארת ההזמנה",
};

/**
 * What revoking does, naming the person once and then never needing a pronoun
 * for them, so nothing has to agree with their gender. "הגישה לאירוע תוסר"
 * rather than "the event disappears from their board", because a draft can be
 * invited to and was never on anybody's board. It says what it does *not* do as
 * plainly as what it does: the registration stays, and a reserved place stays
 * taken. It deliberately says nothing about removing them from the attendee
 * list -- that is a separate action with its own rule, closed on a cancelled
 * event and one that has ended, where revoking stays open; the attendee list
 * offers it exactly where it is allowed. When the list is closed to new
 * invitations (the event has ended or was cancelled) it also says the
 * invitation cannot be given back.
 */
export function revokeInvitationDialogMessage(
  name: string,
  reinviteClosed: boolean,
): string {
  const message = `ההזמנה של ${name} תבוטל והגישה לאירוע תוסר. הביטול לא ישפיע על ההרשמה, ואם כבר שמור מקום באירוע, הוא יישמר.`;
  return reinviteClosed
    ? `${message} אי אפשר יהיה להזמין שוב, כי ההזמנות לאירוע הזה כבר סגורות.`
    : message;
}

/** What revoking says once it has been attempted. */
export const INVITATION_ACTION_COPY = {
  /* Toast titles. The server's own message goes underneath as the description. */
  revoked: "ההזמנה בוטלה",
  revokeFailed: "לא הצלחנו לבטל את ההזמנה",
};

/** "אדם אחד", "שני אנשים", "5 אנשים". */
function personCount(n: number): string {
  if (n === 1) return "אדם אחד";
  if (n === 2) return "שני אנשים";
  return `${n} אנשים`;
}

/** "הזמנה אחת", "שתי הזמנות", "5 הזמנות". */
function invitationCount(n: number): string {
  if (n === 1) return "הזמנה אחת";
  if (n === 2) return "שתי הזמנות";
  return `${n} הזמנות`;
}

/**
 * How many people are ticked in the invitation picker. The verb agrees with
 * the noun, not with anybody's gender, so "נבחר" for one and "נבחרו" for more.
 */
export function selectedCountLabel(n: number): string {
  if (n === 0) return "עוד לא נבחר אף אחד";
  return n === 1 ? `נבחר ${personCount(n)}` : `נבחרו ${personCount(n)}`;
}

/** The picker's button with a selection: "הזמנת שני אנשים". */
export function inviteSelectedLabel(n: number): string {
  return `הזמנת ${personCount(n)}`;
}

/**
 * The summary toast after a batch of invitations, one per batch rather than one
 * per person. Each title counts invitations, a feminine noun, so the verb
 * agrees with that and never with a person.
 */
export function invitationsAddedLabel(n: number): string {
  return n === 1 ? `נוספה ${invitationCount(n)}` : `נוספו ${invitationCount(n)}`;
}

/**
 * Some went through and some did not: "הזמנות שנוספו: 1 מתוך 5". The verb
 * agrees with "הזמנות" and the numbers stand on their own, so nothing has to
 * agree with a count -- the reason `eventCountLabel()` has no verb either.
 */
export function invitationsPartlyAddedLabel(added: number, tried: number): string {
  return `הזמנות שנוספו: ${added} מתוך ${tried}`;
}

/** None went through: one invitation or several. */
export function invitationsFailedLabel(tried: number): string {
  return tried === 1
    ? "לא הצלחנו להוסיף את ההזמנה"
    : "לא הצלחנו להוסיף את ההזמנות";
}

/**
 * The toast's description for whoever was not invited: each refusal the server
 * sent, once, after the names it applies to -- "Daniel Ross, Tom Alvarez: הם
 * כבר ברשימת המוזמנים." The wording is the server's, so a refusal reads the same
 * here as anywhere else; it is grouped for reading, never inspected.
 */
export function invitationFailuresLabel(
  failures: { name: string; message: string }[],
): string {
  const byMessage = new Map<string, string[]>();
  for (const { name, message } of failures) {
    byMessage.set(message, [...(byMessage.get(message) ?? []), name]);
  }
  return [...byMessage]
    .map(([message, names]) => `${names.join(", ")}: ${message}`)
    .join(" ");
}

/**
 * The cancel confirmation. `ConfirmDialog` renders it.
 *
 * The dismiss label is deliberately not "ביטול": next to a confirm button that
 * reads "ביטול האירוע" the two would say the same word for opposite things.
 */
export const CANCEL_DIALOG = {
  title: "לבטל את האירוע?",
  confirm: "ביטול האירוע",
  cancel: "השארת האירוע",
};

/**
 * What cancelling does, and that it cannot be undone. Says nothing about
 * registrations: hosts take part without one, and cancelling rewrites none.
 */
const CANCEL_DIALOG_DETAILS =
  "לאחר הביטול, האירוע יישאר גלוי אך לא ניתן יהיה להירשם אליו או לנהל בקשות. לא ניתן להחזיר אירוע מבוטל לפעילות.";

/**
 * A cancel or delete confirmation, in two parts so the dialog can put the
 * first one first.
 *
 * `summary` states who is taking part right now -- `attendanceCount`, hosts
 * included -- and, separately, any requests still waiting, because that is
 * the fact a host most needs before an action that ends them. `details` says
 * what the action does. There is no "nobody" case: the organizer always takes
 * part.
 */
type ConfirmDialogCopy = {
  summary: string;
  details: string;
};

/** "באירוע יש כרגע 3 משתתפים ושתי בקשות ממתינות." -- one line, both dialogs. */
function attendanceSummary(attendanceCount: number, pendingCount: number): string {
  const parts = [
    attendeeCount(attendanceCount),
    ...(pendingCount > 0 ? [requestCount(pendingCount)] : []),
  ];
  return `באירוע יש כרגע ${joinWithAnd(parts)}.`;
}

export function cancelDialogCopy(
  attendanceCount: number,
  pendingCount: number,
): ConfirmDialogCopy {
  return {
    summary: attendanceSummary(attendanceCount, pendingCount),
    details: CANCEL_DIALOG_DETAILS,
  };
}

/** The delete confirmation. `ConfirmDialog` renders it. */
export const DELETE_DIALOG = {
  title: "למחוק את האירוע?",
  confirm: "מחיקת האירוע",
  cancel: "ביטול",
};

/**
 * What deleting does, for the people using the board: the event is gone for
 * all of them, for good. Deliberately says nothing about rows -- deletion is
 * soft (`IsActive`), so nothing is physically erased.
 */
const DELETE_DIALOG_DETAILS =
  "מחיקת האירוע תסיר אותו מהמערכת עבור כל המשתמשים. לא ניתן לשחזר אירוע שנמחק.";

/**
 * The delete warning, laid out as the cancel one is. Deleting takes every
 * place and every pending request out of reach with the event, so both are
 * counted -- a host looking at "Awaiting approval 2" in the same card must be
 * told about those two.
 */
export function deleteDialogCopy(
  attendanceCount: number,
  pendingCount: number,
): ConfirmDialogCopy {
  return {
    summary: attendanceSummary(attendanceCount, pendingCount),
    details: DELETE_DIALOG_DETAILS,
  };
}

/** "א ו-ב", or just "א" when there is only the one. */
function joinWithAnd(parts: string[]): string {
  return parts.length < 2 ? (parts[0] ?? "") : `${parts[0]} ${hebrewAnd(parts[1])}`;
}

/**
 * "and", which in Hebrew is a prefix rather than a word -- and which takes a
 * hyphen before a digit, so "ו-3 בקשות" and not "ו3 בקשות".
 *
 * Exported because `lib/date.ts` joins "שעה" to "30 דקות" by the same rule.
 */
export function hebrewAnd(phrase: string): string {
  return /^\d/.test(phrase) ? `ו-${phrase}` : `ו${phrase}`;
}

/** "בקשה ממתינה אחת", "שתי בקשות ממתינות", "5 בקשות ממתינות". */
function requestCount(n: number): string {
  if (n === 1) return "בקשה ממתינה אחת";
  if (n === 2) return "שתי בקשות ממתינות";
  return `${n} בקשות ממתינות`;
}


/* ----------------------------------------------------------------- the app */

/**
 * The app frame: the brand and the document title.
 *
 * These had been typed into `AppShell` and `app/layout.tsx`. They are the same
 * kind of thing as everything above -- words the product says -- so they live
 * here for the same reason.
 */
export const APP_LABELS = {
  brand: "לוח האירועים",
  /** `metadata.title.default` and `.template` in the root layout. */
  documentTitle: "לוח האירועים",
  documentTitleTemplate: "%s · לוח האירועים",
  documentDescription:
    "יצירה, פרסום והרשמה לאירועי החברה — פתוחים, באישור מארח או בהזמנה בלבד.",
  /** The navigation rail's landmark name. */
  mainNavigation: "ניווט ראשי",
  /** The organization's logo at the bottom of the rail (M16-D21). */
  organizationLogoAlt: "לוגו הארגון",
};

/**
 * How a person is shown when the board cannot say who they are (M13 S4, C3):
 * an organizational user whose username no People row carries any more, or
 * more than one does. Never a guess at which of them it is.
 */
export const USER_LABELS = {
  unavailable: "משתמש לא זמין",
};

/** The persona switcher: development servers only (M13-D9). */
export const PERSONA_LABELS = {
  menuLabel: "צפייה בלוח בתור:",
  footnote:
    "פרסונות קיימות רק בסביבת הפיתוח. בחירה בפרסונה פותחת התחברות חתומה לשעה אחת.",
  switchFailed: "לא הצלחנו להחליף פרסונה",
};

/**
 * "החלפת פרסונה, כרגע מיה כהן" — the switcher's accessible name. It says what
 * the control does as well as who is current, which the avatar alone cannot.
 */
export function switchPersonaLabel(name: string): string {
  return `החלפת פרסונה, כרגע ${name}`;
}

/**
 * "מחובר/ת בתור" — opens the signed-in account's accessible text outside
 * development, followed by the name (in its own `dir="auto"` span) and the
 * role: "מחובר/ת בתור מיה כהן, מארגן/ת".
 */
export const SIGNED_IN_AS_LABEL = "מחובר/ת בתור";

/** "צופים עכשיו בתור מיה כהן" — the toast after a successful switch. */
export function nowViewingAsLabel(name: string): string {
  return `צופים עכשיו בתור ${name}`;
}

/** The date and time picker. The words around it are the form's. */
export const DATE_TIME_LABELS = {
  date: "תאריך",
  chooseDate: "בחירת תאריך",
  time: "שעה",
  timePlaceholder: "--:--",
  previousYear: "שנה קודמת",
  previousMonth: "חודש קודם",
  nextMonth: "חודש הבא",
  nextYear: "שנה הבאה",
  /** From Sunday, which starts the week. */
  weekdays: [
    { short: "א׳", long: "יום ראשון" },
    { short: "ב׳", long: "יום שני" },
    { short: "ג׳", long: "יום שלישי" },
    { short: "ד׳", long: "יום רביעי" },
    { short: "ה׳", long: "יום חמישי" },
    { short: "ו׳", long: "יום שישי" },
    { short: "ש׳", long: "יום שבת" },
  ],
};

/**
 * The words the UI kit says on its own behalf.
 *
 * A primitive in `components/ui/` knows nothing about events, but it still has
 * to say "close" and "optional" somewhere. These are its defaults; anything
 * event-specific is still passed in by the caller.
 */
export const UI_LABELS = {
  /** The accessible name of a page's breadcrumb trail. */
  breadcrumbs: "פירורי לחם",
  close: "סגירה",
  confirm: "אישור",
  cancel: "ביטול",
  optional: "אופציונלי",
  notifications: "התראות",
  dismissNotification: "סגירת ההתראה",
  /** The avatar stack's accessible name when there is nobody in it. */
  nobodyRegistered: "אף אחד עוד לא נרשם",
};

/** "3 משתתפים: מיה כהן, דניאל לוי" — the avatar stack's accessible name. */
export function attendingLabel(names: string[]): string {
  return `${attendeeCount(names.length)}: ${names.join(", ")}`;
}

/** "משתתף אחד", "שני משתתפים", "7 משתתפים". */
function attendeeCount(n: number): string {
  if (n === 1) return "משתתף אחד";
  if (n === 2) return "שני משתתפים";
  return `${n} משתתפים`;
}

/** The 404 screen, which is also what an event you may not see looks like. */
export const NOT_FOUND_LABELS = {
  title: "הדף הזה לא קיים",
  description: "ייתכן שהקישור כבר לא בתוקף, או שהאירוע נמחק.",
  back: "חזרה ללוח",
};

/**
 * `/unauthorized`: the board could not tell who is asking (M13-D6). One
 * text per `reason`, and a generic one for a link with no known reason.
 */
export const UNAUTHORIZED_LABELS = {
  documentTitle: "נדרשת התחברות",
  sessionExpiredTitle: "ההתחברות אינה בתוקף",
  sessionExpiredDescription: "ההתחברות הסתיימה או שאינה תקינה, ולכן לא ניתן להציג את הלוח.",
  identityUnavailableTitle: "לא ניתן לזהות את המשתמש",
  identityUnavailableDescription:
    "השרת לא קיבל את זהות המשתמש המחובר לרשת הארגונית. אם הבעיה נמשכת, יש לפנות לתמיכה.",
  noSessionTitle: "בחירת משתמש",
  noSessionDescription: "אין התחברות פעילה בדפדפן הזה. בסביבת הפיתוח בוחרים פרסונה כדי להמשיך.",
  notEligibleTitle: "אין גישה ללוח האירועים",
  notEligibleDescription:
    "המשתמש המחובר אינו מופיע כעובד פעיל במערכת הארגונית, או ששם המשתמש שלו אינו נתמך. אם לדעתך זו טעות, יש לפנות לתמיכה.",
  sessionNotStoredTitle: "ההתחברות לא נשמרה",
  sessionNotStoredDescription:
    "ניסינו להתחבר כמה פעמים, אבל הדפדפן לא שמר את ההתחברות. יש לוודא שעוגיות מותרות לאתר הזה ולנסות שוב בעוד דקה.",
  genericTitle: "נדרשת התחברות",
  genericDescription: "לא ניתן לזהות את המשתמש המחובר.",
  retry: "חזרה ללוח",
  /** Development only: choosing a persona starts a new session. */
  choosePersona: "בחירת פרסונה להמשך:",
  personaFailed: "לא הצלחנו לפתוח התחברות לפרסונה הזו",
};

/** `/server-error`: the board cannot run, through nobody's fault but the server's. */
export const SERVER_ERROR_LABELS = {
  documentTitle: "שגיאת שרת",
  title: "השירות אינו זמין כרגע",
  description: "אירעה תקלה בהגדרות השרת. יש לנסות שוב מאוחר יותר.",
  retry: "ניסיון חוזר",
};

/* ------------------------------------------------------- generic refusals */

/**
 * The refusals `lib/api.ts` produces when a handler has not named its own.
 *
 * A specific refusal belongs next to the rule that caused it -- those are in
 * `MANAGE_ACTION_COPY` and friends above. These are the fallbacks, and they
 * reach the viewer through the same toasts, so they are copy too.
 *
 * Only the `message` is Hebrew. The `code` on an `ApiError` is part of the API
 * contract and stays as it is.
 */
export const API_ERRORS = {
  forbidden: "אין לכם הרשאה לעשות את זה.",
  notFound: "לא נמצא.",
  internal: "משהו השתבש.",
  invalidJson: "גוף הבקשה חייב להיות JSON תקין.",
  /** 415: a POST that did not declare `Content-Type: application/json`. */
  unsupportedMediaType: "סוג התוכן של הבקשה אינו נתמך.",
  missingUserId: "חסר `userId`.",
  /** 401 `session_expired`: the session is missing, expired or not this person's. */
  sessionExpired: "ההתחברות אינה בתוקף עוד. יש לטעון את הדף מחדש.",
  /** 401 `identity_unavailable`: the server could not tell who is signed in. */
  identityUnavailable: "לא ניתן לזהות את המשתמש המחובר.",
};

/** "בקשה נכשלה עם סטטוס 500." — when the server sent no message of its own. */
export function requestFailedLabel(status: number): string {
  return `הבקשה נכשלה עם סטטוס ${status}.`;
}

/** "אין פרסונה עם המזהה "u-maya"." */
export function noSuchPersonaLabel(userId: string): string {
  return `אין פרסונה עם המזהה "${userId}".`;
}

/* ------------------------------------------------------ counts on a card */

/**
 * The attendance line on a card: how many are taking part, and how many places
 * are left.
 *
 * `capacity: null` is unlimited, so there is nothing to subtract and the line
 * is just the headcount. There is no zero case: `going` is the attendance,
 * which counts the hosts, so it is at least one.
 */
export function attendanceLabel(
  going: number,
  capacity: number | null,
  full: boolean,
): string {
  if (full) return CAPACITY_LABELS.full;
  if (capacity === null) return goingCountLabel(going);
  return `${goingCountLabel(going)} · ${placesLeftLabel(capacity - going)}`;
}

/**
 * The attendance line of an event nobody can join any more -- cancelled, or
 * already over: a headcount and nothing that invites anyone to register --
 * no places left. Never zero, for the same reason as `attendanceLabel()`.
 */
export function closedAttendanceLabel(going: number): string {
  return goingCountLabel(going);
}

/** The same counts, for the meter on the detail page. */
export const CAPACITY_LABELS = {
  full: "מלא",
  noLimit: "ללא הגבלה",
  /** The badge on a published event that has ended. */
  past: "עבר",
  /** The fallback text of an online event's joining link. */
  joinLink: "קישור להצטרפות",
};

/** "משתתף אחד", "שני משתתפים", "7 משתתפים". */
export function goingCountLabel(going: number): string {
  return attendeeCount(going);
}

/**
 * "3 מתוך 40 משתתפים" — the meter's headline when there is a cap.
 *
 * Same agreement rule as `eventCountLabel()`: the noun follows the capacity, so
 * the capacity goes through `attendeeCount()` rather than being pasted in front
 * of a hardcoded plural.
 */
export function capacityCountLabel(going: number, capacity: number): string {
  return `${going} מתוך ${attendeeCount(capacity)}`;
}

/** "נותר מקום אחד", "נותרו שני מקומות", "נותרו 7 מקומות". */
export function placesLeftLabel(left: number): string {
  if (left === 1) return "נותר מקום אחד";
  if (left === 2) return "נותרו שני מקומות";
  return `נותרו ${left} מקומות`;
}

/** "מארח: מיה כהן" — bottom-right of a card with no avatar stack. */
export function hostedByLabel(name: string): string {
  return `מארח: ${name}`;
}
