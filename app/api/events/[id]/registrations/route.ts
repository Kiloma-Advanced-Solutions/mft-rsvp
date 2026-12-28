/**
 * The caller's own place at one event: taking it.
 *
 *   POST /api/events/[id]/registrations  -> { registration }   register, or request a place
 *
 * Withdrawing is `POST /api/events/[id]/registrations/withdraw`. What the two
 * share is in `ownRegistration.ts`, beside this file.
 *
 * Follows the house style in `app/api/session/route.ts`: every export wrapped
 * in `withErrorHandling`, an `ApiError` for anything the caller got wrong, a
 * plain object on success.
 *
 * This file decides nothing. Identity comes from `getCurrentUser()`, visibility
 * from `lib/events.ts`, and the registration rules from `lib/permissions.ts` --
 * the same three answers the detail page gets, so a screen and a route cannot
 * drift apart. What is left here, and lives nowhere else, is the mapping from a
 * `RegistrationAvailability` onto an HTTP status.
 *
 * Nothing in the request body is read. The caller cannot choose who is acting,
 * what status results, or whether the action is allowed: the acting user is the
 * session cookie, and the resulting status is decided by the event's access
 * mode. The handler is safe to call with no body at all.
 *
 * This collection is the caller's own row. A host deciding somebody *else's*
 * request is the other half, and lives in the item routes beneath it --
 * `[registrationId]/approve` and `[registrationId]/reject` -- which authorise on
 * `canManageEvent()` rather than on registration availability.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { REGISTRATION_ACTION_COPY } from "@/lib/labels";
import { noteCommitted } from "@/lib/requestContext";
import type { RegistrationAvailability } from "@/lib/types";

import { availabilityFor, closedRefusal, loadVisibleEvent } from "./ownRegistration";

type Context = RouteContext<"/api/events/[id]/registrations">;

/** Why a register attempt was refused. Called only when the state is not `open`. */
function registerRefusal(availability: RegistrationAvailability): ApiError {
  return availability.state === "closed"
    ? closedRefusal(availability.reason)
    : ApiError.conflict(
        REGISTRATION_ACTION_COPY.alreadyRegistered,
        "already_registered",
      );
}

/**
 * Register, or request a place on an `approval` event.
 *
 * The access mode decides which of the two happens; the caller does not get a
 * say. Someone who withdrew earlier keeps their original row rather than
 * gaining a second one -- but reviving it is gated on the same availability
 * rule, so a row left over from before the event filled up, was cancelled or
 * ended buys no way back in.
 *
 * That rule is asked twice, and the second time is the one that counts. The
 * check here is on the snapshot this request loaded, which is what the refusal
 * message should describe; the write goes through `db.registrations.claimSeat`,
 * which asks it again with the event row locked. Everything that decides who
 * gets in still lives in `lib/permissions.ts` -- see `lib/data/seats.ts` for
 * why the answer has to be taken twice.
 */
export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const { viewer, detail } = await loadVisibleEvent(context);

    // The check the caller sees. It runs on the snapshot this request loaded,
    // which is the right basis for the message but not for the write: between
    // this line and the row landing, somebody else may take the last seat. So
    // it refuses early where it can, and the authority is the line below.
    const availability = availabilityFor(detail, viewer);
    if (availability.state !== "open") throw registerRefusal(availability);

    // The check that is true. `claimSeat` locks the event row, re-reads the
    // count and this person's row under that lock, and re-runs the same rule --
    // so a request that loses a race is refused with the same words it would
    // have got by arriving a moment later, rather than overfilling the event.
    const claim = await db.registrations.claimSeat(detail.event.id, viewer);

    switch (claim.outcome) {
      case "claimed":
        noteCommitted();
        return jsonOk({ registration: claim.registration });
      case "refused":
        throw registerRefusal(claim.availability);
      case "duplicate":
        // Two of this person's own requests arrived together and the unique
        // constraint kept the second one out. They have a place either way.
        throw ApiError.conflict(
          REGISTRATION_ACTION_COPY.alreadyRegistered,
          "duplicate",
        );
      case "stale":
        throw ApiError.conflict(REGISTRATION_ACTION_COPY.stale, "stale");
      case "gone":
        // Deleted while this request was in flight. The same 404 a request for
        // an event that never existed gets.
        throw ApiError.notFound(undefined, "gone");
    }
  },
  { audit: "registration.register" },
);
