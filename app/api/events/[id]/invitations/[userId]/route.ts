/**
 * A host inviting one existing person to an event.
 *
 *   POST /api/events/[id]/invitations/[userId] -> 201 { invitation: { eventId, userId } }
 *
 * An invitation is one `(event, person)` row, so it is addressed by that pair.
 * Revoking it is `POST …/invitations/[userId]/revoke`; what the two share is in
 * `target.ts`, beside this file. The handler reads **no body**: the session says
 * who is acting, the URL says which event and which person. `[userId]` is the
 * *target* of the action and never the actor.
 *
 * An invitation is not a registration. Inviting writes no registration -- the
 * person can now see the event and register through the ordinary flow.
 *
 * It decides nothing itself: identity from `getCurrentUser()`, visibility from
 * `lib/events.ts`, manageability and both rules from `lib/permissions.ts`.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { closedReason, withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { MANAGE_ACTION_COPY, invitationClosedNote } from "@/lib/labels";
import { getInvitationAvailability, isAddressable } from "@/lib/permissions";
import { noteCommitted } from "@/lib/requestContext";
import { personasEnabled } from "@/lib/auth/mode";

import { loadInvitationTarget } from "./target";

type Context = RouteContext<"/api/events/[id]/invitations/[userId]">;

/**
 * Invite: the person may see the event from now on, and register like anyone
 * else who can.
 *
 * The rule is asked twice, as the seat claims ask theirs. Here on the event
 * this request loaded, for the words a refusal should carry; then by
 * `db.events.invite` again with the event row locked, which is the answer that
 * counts -- a request that loses a race to another invite, an access change or
 * a cancellation is refused with the reason that is true now.
 */
export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const { detail, invitee: resolved } = await loadInvitationTarget(context);

    // An inactive employee, or one the directory cannot identify, is not
    // invited anew (M13 S4, C3 and C4), nor -- outside a development server --
    // a development fixture (S5, D2). The same 404 as nobody at all, so the
    // answer does not say which it was. Revoking stays open to them.
    if (!isAddressable(resolved, { personas: personasEnabled() })) {
      throw ApiError.notFound(undefined, "invitee_unavailable");
    }
    const invitee = resolved.user;

    const availability = getInvitationAvailability(detail.event, { invitee });
    if (availability.state === "closed") {
      throw ApiError.conflict(
        invitationClosedNote(availability.reason),
        closedReason(availability.reason),
      );
    }

    const write = await db.events.invite(detail.event.id, invitee);

    switch (write.outcome) {
      case "invited":
        noteCommitted();
        return jsonOk(
          { invitation: { eventId: detail.event.id, userId: invitee.id } },
          201,
        );
      case "refused":
        // Every refused outcome carries a closed availability; the fallback is
        // what proves that to the compiler rather than a case that can happen.
        throw write.availability.state === "closed"
          ? ApiError.conflict(
              invitationClosedNote(write.availability.reason),
              closedReason(write.availability.reason),
            )
          : ApiError.conflict(MANAGE_ACTION_COPY.stale, "stale");
      case "gone":
        // Deleted while this request was in flight -- the same 404 as an event
        // that never existed.
        throw ApiError.notFound(undefined, "gone");
    }
  },
  { audit: "invitation.add" },
);
