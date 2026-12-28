/**
 * Everything the event-share email says, worked out once.
 *
 * The HTML template (`emails/eventShareEmail.tsx`) and the plain-text part
 * (`buildEventShareEmailText.ts`) both render this, and neither formats
 * anything itself -- so the two parts of one message cannot disagree about a
 * date, a sentence or a link.
 *
 * Pure: no store, no session, no environment. The link arrives already built,
 * by `buildEventShareUrl()` in `lib/shareLinks.ts`, which stays the only place
 * an event's URL is made; nothing on the email side knows the base URL.
 *
 * It takes only the fields the message shows. The description, the attendees,
 * capacity, the meeting link and who else is invited stay on the event page:
 * the email is there to let somebody recognise the event and open it.
 */

import {
  formatDateTime,
  formatEmailDate,
  formatEmailTimeRange,
  isSameDay,
} from "@/lib/date";
import {
  EVENT_SHARE_EMAIL_LABELS,
  LOCATION_KIND_LABELS,
  eventShareEmailGreeting,
  eventShareEmailIntro,
  eventShareEmailSubject,
  locationLabel,
} from "@/lib/labels";
import type { EventLocation, EventRecord } from "@/lib/types";

/** One labelled line of the details: a row in the HTML, a line in the text. */
export type EventShareEmailDetail = { label: string; value: string };

export type EventShareEmailContent = {
  subject: string;
  greeting: string;
  intro: string;
  eventTitle: string;
  eventSummary: string;
  /** When: date and time, or start and end -- see `emailWhen()`. */
  when: EventShareEmailDetail[];
  location: string;
  eventUrl: string;
};

export function toEventShareEmailContent(
  event: Pick<
    EventRecord,
    "title" | "summary" | "startsAt" | "endsAt" | "location" | "status"
  >,
  {
    recipientName,
    senderName,
    eventUrl,
  }: { recipientName: string; senderName: string; eventUrl: string },
): EventShareEmailContent {
  return {
    subject: eventShareEmailSubject(event.title),
    greeting: eventShareEmailGreeting(recipientName),
    intro: eventShareEmailIntro(senderName, event.status === "cancelled"),
    eventTitle: event.title,
    eventSummary: event.summary,
    when: emailWhen(event.startsAt, event.endsAt),
    location: emailLocation(event.location),
    eventUrl,
  };
}

/**
 * When, as two labelled lines. A same-day event is one date and a time range;
 * an event that ends on a later day in Jerusalem is a start and an end, each a
 * complete date and time with its year, so no part of either has to be
 * inferred from the other.
 */
function emailWhen(startsAt: string, endsAt: string): EventShareEmailDetail[] {
  if (isSameDay(startsAt, endsAt)) {
    return [
      {
        label: EVENT_SHARE_EMAIL_LABELS.date,
        value: formatEmailDate(startsAt),
      },
      {
        label: EVENT_SHARE_EMAIL_LABELS.time,
        value: formatEmailTimeRange(startsAt, endsAt),
      },
    ];
  }
  // A plain space before the time, on purpose: the organization's Outlook shows
  // no gap for the no-break space `formatDateTime` puts there.
  return [
    {
      label: EVENT_SHARE_EMAIL_LABELS.start,
      value: formatDateTime(startsAt).replace("\u00A0", " "),
    },
    {
      label: EVENT_SHARE_EMAIL_LABELS.end,
      value: formatDateTime(endsAt).replace("\u00A0", " "),
    },
  ];
}

/**
 * Where, as one line: the place the board's card would name, then the street
 * address when there is one. `locationLabel()` can come back empty for a
 * hybrid event with neither a venue nor a platform, so the kind is the floor --
 * the row is never blank. An online meeting link is deliberately left out; it
 * lives on the event page with everything else.
 */
function emailLocation(location: EventLocation): string {
  const place = locationLabel(location) || LOCATION_KIND_LABELS[location.kind];
  const address = location.kind === "online" ? undefined : location.address;
  return address ? `${place}, ${address}` : place;
}
