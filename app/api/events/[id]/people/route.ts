/**
 * The People search behind the invite and share pickers (M13-D11; S5, D1).
 *
 *   POST /api/events/[id]/people   body: { q, purpose: "invite" | "share" }
 *     -> { people: [{ userId? | username?, name, initials, accent }], incomplete }
 *
 * A POST so the text a host types -- part of somebody's name -- is never in a
 * URL, where access logs keep it. It reads and never writes, so it declares no
 * audit operation and writes no audit row (C5); the application's log names
 * the route by its pattern and never carries the body.
 *
 * Refused in the order every event route refuses:
 *
 *   404  the event does not exist, or the caller may not see it;
 *   403  the caller can see it but may not manage it;
 *   400  `purpose` is not `invite` or `share`, or `q` is not 1–50 characters
 *        of text -- a fixed message, never the text itself;
 *   409  inviting or sharing is closed for this event.
 *
 * Who is offered is `createPeopleSearch` in `lib/people.ts`: at most five
 * people, by the same rules the invite and share routes apply before they
 * act. A picker is an affordance -- those routes ask everything again.
 */

import { ApiError, jsonOk, readJson } from "@/lib/api";
import { closedReason, withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { getEventForViewer } from "@/lib/events";
import {
  MANAGE_ACTION_COPY,
  PEOPLE_SEARCH_LABELS,
  invitationClosedNote,
  sharingClosedNote,
} from "@/lib/labels";
import { createPeopleSearch, parseSearchPurpose, parseSearchQuery } from "@/lib/people";
import {
  canManageEvent,
  getInvitationListAvailability,
  getSharingAvailability,
} from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

type Context = RouteContext<"/api/events/[id]/people">;

const searchPeople = createPeopleSearch({
  searchDirectory: (q) => db.directory.search(q),
  searchLocalUsers: (q) => db.users.searchLocal(q),
});

export const POST = withErrorHandling(async (request: Request, context: Context) => {
  const [viewer, { id }] = await Promise.all([getCurrentUser(), context.params]);

  const event = await getEventForViewer(id, viewer);
  if (!event) throw ApiError.notFound();
  if (!canManageEvent(event, viewer)) {
    throw ApiError.forbidden(MANAGE_ACTION_COPY.cannotManage);
  }

  // Any JSON may arrive -- `null`, a string -- and is the same 400 as a bad field.
  const body = await readJson<unknown>(request);
  const fields = (typeof body === "object" && body !== null ? body : {}) as { q?: unknown; purpose?: unknown };
  const purpose = parseSearchPurpose(fields.purpose);
  const q = parseSearchQuery(fields.q);
  if (purpose === null || q === null) {
    throw ApiError.badRequest(PEOPLE_SEARCH_LABELS.invalidSearch, undefined, "invalid_search");
  }

  if (purpose === "invite") {
    const inviting = getInvitationListAvailability(event);
    if (inviting.state === "closed") {
      throw ApiError.conflict(invitationClosedNote(inviting.reason), closedReason(inviting.reason));
    }
  } else {
    const sharing = getSharingAvailability(event);
    if (sharing.state === "closed") {
      throw ApiError.conflict(sharingClosedNote(sharing.reason), closedReason(sharing.reason));
    }
  }

  return jsonOk(await searchPeople(event, viewer, { q, purpose }));
});
