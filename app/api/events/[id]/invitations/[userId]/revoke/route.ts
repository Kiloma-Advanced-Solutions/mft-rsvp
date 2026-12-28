/**
 * A host revoking one person's invitation to an event.
 *
 *   POST /api/events/[id]/invitations/[userId]/revoke -> { revoked: true }
 *
 * A POST to a path naming the action, rather than the HTTP `DELETE` it was: the
 * organization's environment answers that method with a 405. The operation is
 * the same one. **No body** is read, and `[userId]` is the *target* of the
 * action and never the actor.
 *
 * Revoking leaves whatever registration the person holds exactly as it is, a
 * `going` place included. It decides nothing itself: see `../route.ts`.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { closedReason, withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { MANAGE_ACTION_COPY, invitationRevocationClosedNote } from "@/lib/labels";
import { getInvitationRevocationAvailability } from "@/lib/permissions";
import { noteCommitted } from "@/lib/requestContext";

import { loadInvitationTarget } from "../target";

type Context = RouteContext<"/api/events/[id]/invitations/[userId]/revoke">;

/**
 * Revoke: the person may no longer see the event, unless they manage it.
 *
 * Open on a cancelled event and on one that has ended, unlike inviting:
 * revoking only narrows who can see the event, and a host may still need to
 * take access to it back. Their registration is not touched -- removing a
 * confirmed place is the attendee list's own action.
 */
export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const {
      detail,
      invitee: { user: invitee },
    } = await loadInvitationTarget(context);

    const availability = getInvitationRevocationAvailability(detail.event, {
      inviteeId: invitee.id,
    });
    if (availability.state === "closed") {
      throw ApiError.conflict(
        invitationRevocationClosedNote(availability.reason),
        closedReason(availability.reason),
      );
    }

    const revocation = await db.events.revokeInvitation(
      detail.event.id,
      invitee,
    );

    switch (revocation.outcome) {
      case "revoked":
        noteCommitted();
        return jsonOk({ revoked: true });
      case "refused":
        throw revocation.availability.state === "closed"
          ? ApiError.conflict(
              invitationRevocationClosedNote(revocation.availability.reason),
              closedReason(revocation.availability.reason),
            )
          : ApiError.conflict(MANAGE_ACTION_COPY.stale, "stale");
      case "gone":
        throw ApiError.notFound(undefined, "gone");
    }
  },
  { audit: "invitation.revoke" },
);
