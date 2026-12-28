/**
 * The caller giving up their own place at one event.
 *
 *   POST /api/events/[id]/registrations/withdraw  -> { registration }
 *
 * A POST to a path naming the action, like the host's `…/remove`, rather than
 * the HTTP `DELETE` it was: the organization's environment answers that method
 * with a 405. The operation is the same one.
 *
 * It decides nothing, as registering does not: see `../route.ts`. **No body**
 * is read. Whose place it is comes from the session, never from the request.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { REGISTRATION_ACTION_COPY } from "@/lib/labels";
import { noteCommitted } from "@/lib/requestContext";
import type { RegistrationAvailability } from "@/lib/types";

import { availabilityFor, closedRefusal, loadVisibleEvent } from "../ownRegistration";

type Context = RouteContext<"/api/events/[id]/registrations/withdraw">;

/** Why a withdrawal was refused. Called only when the state is not `registered`. */
function withdrawRefusal(availability: RegistrationAvailability): ApiError {
  return availability.state === "closed"
    ? closedRefusal(availability.reason)
    : ApiError.conflict(
        REGISTRATION_ACTION_COPY.nothingToWithdraw,
        "nothing_to_withdraw",
      );
}

/**
 * Withdraw: whoever is `going` or `pending` steps back out, and may register
 * again afterwards.
 *
 * The row is kept and set to `cancelled` rather than deleted, which is what
 * `TASKS.md` section 4 asks for and what keeps one registration per person per
 * event. Whether withdrawing is offered at all is `getRegistrationAvailability`'s
 * answer, so an event that has been cancelled or has already ended closes
 * this the same way it closes registering, and the screen and the route say the
 * same thing.
 */
export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const { viewer, detail } = await loadVisibleEvent(context);

    const availability = availabilityFor(detail, viewer);
    const existing = detail.viewerRegistration;

    // `registered` implies a row; the second half is what proves it to the
    // compiler rather than a case that can actually happen.
    if (availability.state !== "registered" || !existing) {
      throw withdrawRefusal(availability);
    }

    // Compare-and-set on the status this refusal check was based on, under the
    // event-row lock. Withdrawing frees a seat rather than taking one, so it
    // needs no count -- but a host approving the same row at the same moment
    // must lose cleanly (`stale`), and a delete that committed first must win
    // (`gone`: nothing written, the same 404 as an event that never existed).
    const write = await db.registrations.update(
      detail.event.id,
      existing.id,
      { status: "cancelled" },
      existing.status,
    );

    switch (write.outcome) {
      case "updated":
        noteCommitted();
        return jsonOk({ registration: write.registration });
      case "stale":
        throw ApiError.conflict(REGISTRATION_ACTION_COPY.stale, "stale");
      case "gone":
        throw ApiError.notFound(undefined, "gone");
    }
  },
  { audit: "registration.withdraw" },
);
