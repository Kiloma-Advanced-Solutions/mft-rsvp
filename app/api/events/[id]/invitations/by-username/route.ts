/**
 * A host inviting one employee to an event, the employee named by their People
 * username -- including one who has never opened the board (M13-D12, S5).
 *
 *   POST /api/events/[id]/invitations/by-username   body: { username }
 *     -> 201 { invitation: { eventId, userId } }
 *
 * The username travels in the JSON body, never in the URL (S5 follow-up,
 * superseding `…/by-username/[username]`): access logs keep paths, and a path
 * naming the person a host invited would put that in them. This moves it out
 * of URL-based logs only: whether a proxy or IIS logs request bodies is a
 * deployment check. Refused in the id route's order, with the body read where
 * every event route reads one:
 *
 *   404  the event does not exist, or the caller may not see it;
 *   403  the caller can see it but may not manage it;
 *   400  the body does not carry a `username` string (`readUsernameBody`) --
 *        fixed words, nothing echoed;
 *   404  not an employee who may be invited anew -- unknown to People, more
 *        than one People row, inactive, a username a session could not carry
 *        (`resolveEmployee`, sign-in's own rules); the same answer for each;
 *   409  the invitation rule refuses (closed list, already invited, someone
 *        who manages the event) -- before anything is written;
 *
 * and only then is the employee's mapping row created, if they have none
 * (M13-D1), and the invitation written under the event-row lock, which asks
 * the rule again. An invitation grants no role, and no registration is made.
 * Revoking is `…/invitations/[userId]/revoke`: an invitee always has a user row.
 *
 * The username is never in a log or an audit row: both name the route by its
 * pattern. The audit row's subject is the invitee's user id.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { closedReason, withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { getEventForViewer } from "@/lib/events";
import { MANAGE_ACTION_COPY, invitationClosedNote } from "@/lib/labels";
import { createEmployeeInvitation, readUsernameBody } from "@/lib/people";
import { canManageEvent } from "@/lib/permissions";
import { noteAuditSubjectUser, noteCommitted } from "@/lib/requestContext";
import { getCurrentUser } from "@/lib/session";

type Context = RouteContext<"/api/events/[id]/invitations/by-username">;

const inviteEmployee = createEmployeeInvitation({
  findPeople: (userName) => db.directory.find(userName),
  ensureMapping: (userName) => db.users.ensureMapping(userName),
  invite: (eventId, invitee) => db.events.invite(eventId, invitee),
});

export const POST = withErrorHandling(
  async (request: Request, context: Context) => {
    const [viewer, { id }] = await Promise.all([
      getCurrentUser(),
      context.params,
    ]);

    const event = await getEventForViewer(id, viewer);
    if (!event) throw ApiError.notFound();
    if (!canManageEvent(event, viewer)) {
      throw ApiError.forbidden(MANAGE_ACTION_COPY.cannotManage);
    }

    const username = await readUsernameBody(request);
    const result = await inviteEmployee(event, username);
    if (result.outcome === "unavailable") {
      throw ApiError.notFound(undefined, "invitee_unavailable");
    }
    if (result.outcome === "closed") {
      // The same subject the id route records, when the employee has a user row.
      if (result.userId !== null) noteAuditSubjectUser(result.userId);
      throw ApiError.conflict(
        invitationClosedNote(result.availability.reason),
        closedReason(result.availability.reason),
      );
    }
    const { invitee, write } = result;
    noteAuditSubjectUser(invitee.id);

    // The same answers as the id route: the locked re-check's refusal is the
    // reason that is true now.
    switch (write.outcome) {
      case "invited":
        noteCommitted();
        return jsonOk({ invitation: { eventId: event.id, userId: invitee.id } }, 201);
      case "refused":
        throw write.availability.state === "closed"
          ? ApiError.conflict(
              invitationClosedNote(write.availability.reason),
              closedReason(write.availability.reason),
            )
          : ApiError.conflict(MANAGE_ACTION_COPY.stale, "stale");
      case "gone":
        throw ApiError.notFound(undefined, "gone");
    }
  },
  { audit: "invitation.add" },
);
