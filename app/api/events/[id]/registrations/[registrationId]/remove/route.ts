/**
 * A host taking back somebody else's confirmed place.
 *
 *   POST /api/events/[id]/registrations/[registrationId]/remove -> { registration }
 *
 * `going -> removed`, and a route of its own with **no body**, the same shape as
 * `approve` and `reject` beside it: the session says who is acting, the URL says
 * which registration, and the route says which transition.
 *
 * Not a decision on a request. Rejecting turns down somebody who asked;
 * removing takes back a place somebody already had, so it has its own rule --
 * `getAttendeeRemovalAvailability()` -- rather than a third answer from the
 * request-decision one.
 *
 * It writes the registration row and nothing else. On an invite-only event the
 * invitation is a separate relationship and stays: the person can still see the
 * event, and sees that they were removed.
 *
 * It decides nothing itself: identity from `getCurrentUser()`, visibility from
 * `lib/events.ts`, manageability and the transition rule from
 * `lib/permissions.ts`.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { closedReason, withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { getEventDetailForViewer } from "@/lib/events";
import {
  ATTENDEE_ACTION_COPY,
  MANAGE_ACTION_COPY,
  attendeeRemovalClosedNote,
} from "@/lib/labels";
import {
  canManageEvent,
  getAttendeeRemovalAvailability,
} from "@/lib/permissions";
import { noteCommitted } from "@/lib/requestContext";
import { getCurrentUser } from "@/lib/session";

type Context =
  RouteContext<"/api/events/[id]/registrations/[registrationId]/remove">;

/**
 * Remove: the confirmed place is taken back.
 *
 * Same order of refusals as `approve` and `reject` — 404 for missing and
 * invisible alike, then 403 for a viewer who may not manage, then 404 for a row
 * that is not this event's, then 409 for the transition — and all of them
 * before the write.
 *
 * A target who may manage the event themselves is a 409 rather than a 403: the
 * caller is allowed to remove people, just not this one. They withdraw instead.
 */
export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const [viewer, { id, registrationId }] = await Promise.all([
      getCurrentUser(),
      context.params,
    ]);

    const detail = await getEventDetailForViewer(id, viewer);
    if (!detail) throw ApiError.notFound();

    if (!canManageEvent(detail.event, viewer)) {
      throw ApiError.forbidden(MANAGE_ACTION_COPY.cannotManage);
    }

    // By id and checked against this event, exactly as the decision routes do,
    // so the three cannot drift on which ids they accept or what they disclose.
    const registration = await db.registrations.get(registrationId);

    if (!registration || registration.eventId !== detail.event.id) {
      throw ApiError.notFound();
    }

    // The rule needs to know who the place belongs to, because a manager's own
    // place is not removable this way. A registration always has its person --
    // the foreign key refuses an orphan -- so a miss is the same 404. An
    // employee's role is the role table's, as for everyone the board reasons
    // about; an inactive one, or one the directory cannot identify, is a
    // member, so their place can still be taken back (M13-D14, S4).
    const resolved = await db.users.get(registration.userId);
    if (!resolved) throw ApiError.notFound();
    const attendee = resolved.user;

    const availability = getAttendeeRemovalAvailability(detail.event, {
      registration,
      attendee,
    });

    if (availability.state === "closed") {
      throw ApiError.conflict(
        attendeeRemovalClosedNote(availability.reason),
        closedReason(availability.reason),
      );
    }

    // Taking a place back only lowers the `going` count, so it cannot put the
    // event over capacity and needs no count. What it must not do is act on a
    // row that moved after this check -- a second removal, or the person
    // withdrawing -- so the write is conditional on the row still being
    // `going`, and one that lost the race is `stale` and told it changed. It
    // takes the event-row lock first, so a delete that committed before it
    // leaves it `gone`: nothing written, the same 404 as a missing event.
    //
    // Only the status moves. `message`, `decidedBy` and `decidedAt` belong to
    // the request that got them in, and stay as the record of it.
    const write = await db.registrations.update(
      detail.event.id,
      registration.id,
      { status: "removed" },
      "going",
    );

    switch (write.outcome) {
      case "updated":
        noteCommitted();
        return jsonOk({ registration: write.registration });
      case "stale":
        throw ApiError.conflict(ATTENDEE_ACTION_COPY.stale, "stale");
      case "gone":
        throw ApiError.notFound(undefined, "gone");
    }
  },
  { audit: "attendee.remove" },
);
