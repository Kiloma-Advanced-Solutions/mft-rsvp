/**
 * What registering and withdrawing share: who is asking, whether they may see
 * the event, and the answer for a registration that is closed. SERVER ONLY,
 * for the two routes beside it.
 */

import { ApiError } from "@/lib/api";
import { closedReason } from "@/lib/apiHandler";
import { getEventDetailForViewer } from "@/lib/events";
import { registrationClosedNote } from "@/lib/labels";
import { getRegistrationAvailability } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import type {
  EventDetailContext,
  RegistrationAvailability,
  RegistrationClosedReason,
  User,
} from "@/lib/types";

type Context = { params: Promise<{ id: string }> };

/**
 * The viewer, and the event if they are allowed to see it.
 *
 * `getEventDetailForViewer` returns `null` for an event that does not exist and
 * for one the viewer may not see alike, so both leave here as the same 404 with
 * the same message -- `TASKS.md` section 4 requires that, because a 403 would
 * confirm the event exists. It runs before anything reads the request, so a
 * malformed or empty body cannot produce a different answer for a hidden event
 * than for a missing one.
 */
export async function loadVisibleEvent(
  context: Context,
): Promise<{ viewer: User; detail: EventDetailContext }> {
  const [viewer, { id }] = await Promise.all([
    getCurrentUser(),
    context.params,
  ]);

  const detail = await getEventDetailForViewer(id, viewer);
  if (!detail) throw ApiError.notFound();

  return { viewer, detail };
}

/**
 * Re-derived from the store on every request, so a stale page, a disabled
 * button or a hand-written `curl` all get the same answer.
 */
export function availabilityFor(
  detail: EventDetailContext,
  viewer: User,
): RegistrationAvailability {
  return getRegistrationAvailability(detail.event, viewer, {
    attendanceCount: detail.attendanceCount,
    viewerRegistration: detail.viewerRegistration,
  });
}

/**
 * A closed registration is a conflict with the event's current state rather
 * than a missing permission -- except `not_invited`, which is the one genuine
 * permission gap. It is only reachable by someone who can already see the
 * event, so a 403 there reveals nothing a 404 would have hidden.
 */
export function closedRefusal(reason: RegistrationClosedReason): ApiError {
  return reason === "not_invited"
    ? ApiError.forbidden(registrationClosedNote(reason), closedReason(reason))
    : ApiError.conflict(registrationClosedNote(reason), closedReason(reason));
}
