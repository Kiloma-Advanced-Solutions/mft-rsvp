/**
 * What inviting and revoking share: the event and the person the caller is
 * acting on, or the refusal. SERVER ONLY, for the two routes beside it.
 */

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { getEventDetailForViewer } from "@/lib/events";
import { MANAGE_ACTION_COPY } from "@/lib/labels";
import { canManageEvent } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import type { EventDetailContext, ResolvedUser } from "@/lib/types";

type Context = { params: Promise<{ id: string; userId: string }> };

/**
 * The event and the person the caller is acting on, in the order `remove` and
 * `restore` refuse in -- and the order is the security property:
 *
 *   - 404 for an event that does not exist and for one the caller may not see
 *     alike, so this endpoint cannot confirm that an invite-only event exists;
 *   - 403 for a caller who can see the event but may not manage it;
 *   - 404 for a target who is not a person in the product -- a malformed id
 *     included, which `db.users.get` answers with `null` rather than a driver
 *     error -- and, for a new invitation, for one nobody may invite anew: an
 *     inactive employee or one the directory cannot identify (M13 S4). Who the people are is no secret (`GET /api/session` lists them),
 *     but this is only reached by a manager anyway.
 *
 * Every refusal comes before any write, and nothing reads a body.
 */
export async function loadInvitationTarget(
  context: Context,
): Promise<{ detail: EventDetailContext; invitee: ResolvedUser }> {
  const [viewer, { id, userId }] = await Promise.all([
    getCurrentUser(),
    context.params,
  ]);

  const detail = await getEventDetailForViewer(id, viewer);
  if (!detail) throw ApiError.notFound();

  if (!canManageEvent(detail.event, viewer)) {
    throw ApiError.forbidden(MANAGE_ACTION_COPY.cannotManage);
  }

  const invitee = await db.users.get(userId);
  if (!invitee) throw ApiError.notFound();

  return { detail, invitee };
}
