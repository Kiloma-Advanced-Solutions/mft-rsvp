/**
 * Deleting an event.
 *
 *   POST /api/events/[id]/delete  -> { deleted: true }
 *
 * A POST to a path naming the action, like publish and cancel, rather than the
 * HTTP `DELETE` it was: the organization's environment answers that method with
 * a 405. The operation is the same one.
 *
 * It reads **no body**, so it is safe to call with none, and decides nothing
 * itself: identity from `getCurrentUser()`, visibility from `lib/events.ts`,
 * manageability from `lib/permissions.ts`.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { getEventDetailForViewer } from "@/lib/events";
import { MANAGE_ACTION_COPY } from "@/lib/labels";
import { canManageEvent } from "@/lib/permissions";
import { noteCommitted } from "@/lib/requestContext";
import { getCurrentUser } from "@/lib/session";

type Context = RouteContext<"/api/events/[id]/delete">;

/**
 * Delete the event.
 *
 * `db.events.remove()` soft-deletes it: the event becomes nonexistent to every
 * reader, and its registrations go out of reach with it -- kept in the
 * database, but no longer anybody's place -- which is why the dialog in front
 * of this says how many people lose a place. A second delete finds no live
 * event and is a 404.
 *
 * The refusals are in the order that matters: a missing event and one the
 * caller may not see answer identically with a 404, and only somebody who can
 * already see the event learns, as a 403, that they may not manage it.
 */
export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const [viewer, { id }] = await Promise.all([
      getCurrentUser(),
      context.params,
    ]);

    const detail = await getEventDetailForViewer(id, viewer);
    if (!detail) throw ApiError.notFound();

    if (!canManageEvent(detail.event, viewer)) {
      throw ApiError.forbidden(MANAGE_ACTION_COPY.cannotManage);
    }

    const deleted = await db.events.remove(detail.event.id);
    // Only reachable if it disappeared between the load and here, which is the
    // same answer as never having existed.
    if (!deleted) throw ApiError.notFound(undefined, "gone");
    noteCommitted();

    return jsonOk({ deleted: true });
  },
  { audit: "event.delete" },
);
