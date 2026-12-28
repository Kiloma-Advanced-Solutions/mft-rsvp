/**
 * Publishing a draft.
 *
 *   POST /api/events/[id]/publish  -> { event }
 *
 * A route of its own rather than a `status` field on `PATCH`, which is what
 * keeps the content editor free of lifecycle logic. Two consequences worth
 * naming: `status` is not in the patchable field set at all, so no request body
 * can move an event's lifecycle sideways; and this handler reads **no body**, so
 * it is safe to call with none, exactly like the registration handlers.
 *
 * This route performs `draft -> published` and nothing else, so there is no
 * transition table here -- only a precondition. Cancelling is its own route,
 * `POST /api/events/[id]/cancel`, and nothing un-publishes an event.
 *
 * It decides nothing itself: identity from `getCurrentUser()`, visibility from
 * `lib/events.ts`, manageability from `lib/permissions.ts`.
 */

import { ApiError, jsonOk } from "@/lib/api";
import { withErrorHandling } from "@/lib/apiHandler";
import { isPast } from "@/lib/date";
import { db } from "@/lib/db";
import { eventExists, getEventDetailForViewer } from "@/lib/events";
import { MANAGE_ACTION_COPY } from "@/lib/labels";
import { canManageEvent } from "@/lib/permissions";
import { noteCommitted } from "@/lib/requestContext";
import { getCurrentUser } from "@/lib/session";

type Context = RouteContext<"/api/events/[id]/publish">;

/**
 * Publish.
 *
 * The refusals are in the order that matters: a missing event and one the
 * caller may not see answer identically with a 404, so this endpoint cannot be
 * used to discover that somebody else has a draft. Manageability is a 403 only
 * afterwards, when the caller can already see the event anyway.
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

    // A conflict with the event's current state rather than a missing
    // permission: whoever asked is allowed to publish, there is just nothing
    // here to publish.
    if (detail.event.status !== "draft") {
      throw detail.event.status === "published"
        ? ApiError.conflict(
            MANAGE_ACTION_COPY.alreadyPublished,
            "already_published",
          )
        : ApiError.conflict(MANAGE_ACTION_COPY.notADraft, "not_draft");
    }

    // A draft may be edited at any date, but it cannot go live already in the
    // past. A conflict, like the status check: the host may publish, this
    // draft just has to be moved first. It is the start that counts here, not
    // the end: an event goes live before it begins.
    if (isPast(detail.event.startsAt)) {
      throw ApiError.conflict(MANAGE_ACTION_COPY.pastDraft, "past_start");
    }

    // Conditional on the row still being a draft, so two requests that both
    // read this event as one cannot both publish it. The second writes nothing
    // and is told it changed, rather than re-stamping `UpdatedAt` on an event
    // somebody else already published.
    const event = await db.events.update(
      detail.event.id,
      { status: "published" },
      "draft",
    );
    if (!event) {
      // Nothing written. Either the event was deleted between the read above
      // and this write -- the same 404 as an event that never existed -- or it
      // is still there and the row moved first, which stays a conflict.
      throw (await eventExists(detail.event.id))
        ? ApiError.conflict(MANAGE_ACTION_COPY.stale, "stale")
        : ApiError.notFound(undefined, "gone");
    }
    noteCommitted();

    return jsonOk({ event });
  },
  { audit: "event.publish" },
);
