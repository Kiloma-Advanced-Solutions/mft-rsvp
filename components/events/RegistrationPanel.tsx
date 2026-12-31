import { Card, Icon } from "@/components/ui";
import type { IconName } from "@/components/ui";
import { cx } from "@/lib/cx";
import { hasEnded } from "@/lib/date";
import {
  DETAIL_LABELS,
  closedAttendanceLabel,
  hostParticipationNote,
  registrationCtaCopy,
  registrationHeadline,
} from "@/lib/labels";
import type {
  EventRecord,
  Registration,
  RegistrationAvailability,
} from "@/lib/types";

import { CapacityMeter } from "./EventMeta";
import { RegistrationActions } from "./RegistrationActions";
import styles from "./RegistrationPanel.module.css";

/**
 * Where the viewer stands with this event, and the one thing they can do about
 * it: register, request a place, withdraw — or nothing, with a line saying why.
 *
 * Led by its status: a band across the top, tinted by where the viewer stands,
 * says it in words, with the note under it; the headcount and the action follow
 * below. The band keeps room for a short note, and the action stays last, so
 * registering and withdrawing move nothing.
 *
 * It derives nothing. `availability` is worked out by
 * `getRegistrationAvailability()` in `lib/permissions.ts` and passed in, the
 * same contract `EventCard` follows, so the rule has one home and this file
 * only chooses how to say it.
 *
 * A Server Component. The one interactive part is `RegistrationActions`, which
 * gets the label chosen here rather than choosing its own, so the wording still
 * comes from `lib/labels.ts` alone.
 *
 * A cancelled event keeps the viewer's status -- cancelling rewrites no
 * registration -- and the note says the event was cancelled. It drops the
 * capacity meter: places left, or "full", describe an event people can still
 * join. The headcount stays in the page's attendee section.
 *
 * An event that has ended drops the meter for the same reason, but
 * keeps a plain headcount in its place -- the same words a closed event's card
 * uses.
 *
 * For one of the event's hosts -- `viewerIsHost`, from `isHost()` -- it is a
 * participation panel instead, whatever closed registration: titled for that,
 * with no status and no action, only the headcount and, for a draft, cancelled
 * or past event, the line that says so. A host has no registration, so nothing
 * here mentions one. The headcount stays on a cancelled event too, as a plain
 * count: the panel is about who takes part, and has nothing else to say.
 */
export function RegistrationPanel({
  event,
  availability,
  attendanceCount,
  viewerRegistration,
  viewerIsHost,
}: {
  event: Pick<EventRecord, "id" | "capacity" | "status" | "endsAt">;
  availability: RegistrationAvailability;
  attendanceCount: number;
  viewerRegistration: Registration | null;
  viewerIsHost: boolean;
}) {
  const viewerStatus = viewerRegistration?.status ?? null;
  const copy = viewerIsHost
    ? { action: null, note: hostParticipationNote(availability) }
    : registrationCtaCopy(availability, viewerStatus);

  const cancelled = event.status === "cancelled";
  // Everyone but a host loses the headcount on a cancelled event. It has no
  // action either, so the panel is then the status band alone.
  const showCount = viewerIsHost || !cancelled;

  return (
    <Card padding="none" elevation="md" className={styles.panel}>
      <section>
        <div className={cx(styles.status, statusTone(availability))}>
          <span className={styles.statusIcon}>
            <Icon name={viewerIsHost ? "userCheck" : statusIcon(availability)} />
          </span>
          <div className={styles.statusText}>
            {viewerIsHost ? (
              <h2 className={styles.headline}>{DETAIL_LABELS.participation}</h2>
            ) : (
              // One heading, so out of context it still says what the status
              // is about.
              <h2>
                <span className={styles.title}>
                  {DETAIL_LABELS.registration}
                </span>{" "}
                <span className={styles.headline}>
                  {registrationHeadline(availability, viewerStatus)}
                </span>
              </h2>
            )}
            {copy.note && <p className={styles.note}>{copy.note}</p>}
          </div>
        </div>

        {showCount && (
          <div className={styles.body}>
            {cancelled || hasEnded(event.endsAt) ? (
              <p className={styles.count}>
                {closedAttendanceLabel(attendanceCount)}
              </p>
            ) : (
              <CapacityMeter
                going={attendanceCount}
                capacity={event.capacity}
              />
            )}

            {copy.action && (
              <RegistrationActions
                eventId={event.id}
                availability={availability}
                label={copy.action}
              />
            )}
          </div>
        )}
      </section>
    </Card>
  );
}

/** The band's tint. Colour only: the headline says the same in words. */
function statusTone(availability: RegistrationAvailability): string {
  switch (availability.state) {
    case "open":
      return styles.open;
    case "registered":
      return availability.status === "going" ? styles.going : styles.pending;
    case "closed":
      return styles.closed;
  }
}

function statusIcon(availability: RegistrationAvailability): IconName {
  switch (availability.state) {
    case "open":
      return "calendar";
    case "registered":
      return availability.status === "going" ? "userCheck" : "clock";
    case "closed":
      return "lock";
  }
}
