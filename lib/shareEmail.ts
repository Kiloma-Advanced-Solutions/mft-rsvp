/**
 * A host emailing one person the link to an event -- the part both share
 * routes have in common (M13 S5). SERVER ONLY.
 *
 *   POST /api/events/[id]/share-emails/[userId]     a known user, by id
 *   POST /api/events/[id]/share-emails/by-username  an employee, `{ username }`
 *
 * Each route says only how it reads who is named and finds them. Everything
 * else is here, once, in the order the refusals have always come in:
 *
 *   404  the event does not exist, or the caller may not see it -- the same
 *        answer, so this cannot confirm that a hidden event exists;
 *   403  the caller can see it but may not manage it;
 *   400  the request does not name anyone properly (the by-username body);
 *   409  sharing is closed (a draft);
 *   404  the recipient is not a person in the product, or is one nobody may
 *        start something new with (`isAddressable`): an inactive employee, one
 *        the directory cannot identify, or -- outside a development server --
 *        a development fixture (M13 S4; S5, D2);
 *   409  the recipient cannot see the event (on an invite-only event: is
 *        neither invited nor someone who manages it), or has no address on
 *        file that is a plausible one (`hasEmail`) -- the same check the
 *        transport makes, made here so the answer does not depend on how
 *        the server is configured;
 *   503  this server cannot send (no application URL or mail configuration,
 *        or an `EVENTS_MAIL_RECIPIENT_OVERRIDE` that is not one address);
 *   502  the mail service failed -- timed out, unreachable or refused;
 *   500  the email could not be rendered.
 *
 * Nothing else about the recipient is asked (M16 S2, D15): the caller may
 * email themselves, a co-host, the organizer or an admin like anyone else who
 * can see the event. Who may send is `canManageEvent()`, and only that.
 *
 * Every refusal up to the 503 comes before the mail service is contacted, and
 * nothing is written: an employee with no user row stays without one (D12).
 * Operational failures carry only a short, fixed message.
 *
 * The recipient override (M16 S1) is applied in the transport, after all of
 * the above: the checks here are always about the person named, never the
 * override address -- so the override never lets an email go to somebody
 * with no usable address of their own (M16-D16). When the email went to the
 * override instead, the audit row's subject stays the person named -- that is
 * who the host chose -- and its metadata says `mailRedirected`, so the row
 * does not claim a delivery to them that never happened.
 */

import "server-only";

import { ApiError, jsonOk } from "./api";
import { closedReason } from "./apiHandler";
import { personasEnabled } from "./auth/mode";
import { EMAIL_API_FETCH_TIMEOUT_MS } from "./emails/recipientEmail";
import type { SendEventShareEmailResult } from "./emails/types";
import { getEventForViewer } from "./events";
import {
  MANAGE_ACTION_COPY,
  SHARE_EMAIL_ACTION_COPY,
  SHARE_LABELS,
  sharingClosedNote,
} from "./labels";
import {
  canManageEvent,
  canViewEvent,
  getInvitationAvailability,
  getSharingAvailability,
  isAddressable,
} from "./permissions";
import {
  noteAuditSubjectUser,
  noteCommitted,
  noteMailRedirected,
} from "./requestContext";
import { sendEventShareEmail } from "./services/emails/sendEventShareEmail";
import { buildEventShareUrl } from "./shareLinks";
import type { EventRecord, ResolvedUser, User } from "./types";

/**
 * A failed send as a response. Fixed messages only -- `status` and `detail`
 * from the transport never reach the client.
 */
function sendFailure(
  reason: Extract<SendEventShareEmailResult, { ok: false }>["reason"],
): ApiError {
  switch (reason) {
    case "invalid_target_email":
      return ApiError.conflict(
        SHARE_EMAIL_ACTION_COPY.invalidRecipientEmail,
        "invalid_recipient_email",
      );
    case "no_api_url":
    case "no_sender_config":
      return new ApiError(503, SHARE_EMAIL_ACTION_COPY.notConfigured, {
        code: "email_not_configured",
      });
    case "recipient_override_invalid":
      // The same answer as any other configuration gap (M16-D3); the audit
      // reason and the server log say which one it was.
      return new ApiError(503, SHARE_EMAIL_ACTION_COPY.notConfigured, {
        code: "email_not_configured",
        reason: "recipient_override_invalid",
      });
    case "timeout":
    case "network":
    case "bad_status":
      return new ApiError(502, SHARE_EMAIL_ACTION_COPY.deliveryFailed, {
        code: "email_delivery_failed",
      });
    case "render_failed":
      return new ApiError(500, SHARE_EMAIL_ACTION_COPY.renderFailed, {
        code: "email_render_failed",
      });
  }
}

/**
 * Runs one share request. `recipient.read` reads who the request names, once
 * the event and the caller are settled -- a body is read there, so its 400
 * comes after the 404 and 403, as on every event route. `recipient.find` is
 * asked only once the share window is open too; `null` is the 404. The
 * recipient it returns carries their address, which never leaves the server.
 */
export async function shareEvent<Named>(
  viewer: User,
  eventId: string,
  recipient: {
    read: () => Promise<Named>;
    find: (named: Named, event: EventRecord) => Promise<ResolvedUser | null>;
  },
): Promise<Response> {
  // The event alone: nothing below needs the detail screen's users,
  // registrations or derived lists, and this runs once per recipient.
  const event = await getEventForViewer(eventId, viewer);
  if (!event) throw ApiError.notFound();

  if (!canManageEvent(event, viewer)) {
    throw ApiError.forbidden(MANAGE_ACTION_COPY.cannotManage);
  }

  const named = await recipient.read();

  const sharing = getSharingAvailability(event);
  if (sharing.state === "closed") {
    throw ApiError.conflict(
      sharingClosedNote(sharing.reason),
      closedReason(sharing.reason),
    );
  }

  // Not a person, or one nobody starts something new with: the same 404, so
  // the answer does not say which it was.
  const resolved = await recipient.find(named, event);
  if (!resolved) throw ApiError.notFound();
  if (!isAddressable(resolved, { personas: personasEnabled() })) {
    throw ApiError.notFound(undefined, "recipient_unavailable");
  }
  const person = resolved.user;
  if (person.id !== "") noteAuditSubjectUser(person.id);

  if (!canViewEvent(event, person)) {
    // Inviting them first is suggested only while the host could do it.
    const invitable =
      getInvitationAvailability(event, { invitee: person }).state === "open";
    throw ApiError.conflict(
      invitable
        ? `${SHARE_EMAIL_ACTION_COPY.recipientCannotView} ${SHARE_EMAIL_ACTION_COPY.inviteRecipientFirst}`
        : SHARE_EMAIL_ACTION_COPY.recipientCannotView,
      "recipient_cannot_view",
    );
  }
  // The People search offers people with no usable address (M16-D16), so this
  // is where they are told why nothing was sent.
  if (!resolved.hasEmail) {
    throw ApiError.conflict(
      SHARE_EMAIL_ACTION_COPY.invalidRecipientEmail,
      "invalid_recipient_email",
    );
  }

  const eventUrl = buildEventShareUrl(event.id);
  if (!eventUrl) {
    throw new ApiError(503, SHARE_LABELS.unavailable, {
      code: "share_unavailable",
    });
  }

  const result = await sendEventShareEmail({
    recipientEmail: person.email,
    recipientName: person.name,
    senderName: viewer.name,
    event,
    eventUrl,
    timeoutMs: EMAIL_API_FETCH_TIMEOUT_MS,
  });

  if (result.redirected) noteMailRedirected();

  if (result.ok) {
    // Nothing is stored, but the email has gone and cannot be called back.
    noteCommitted();
    return jsonOk({ sent: true });
  }
  throw sendFailure(result.reason);
}
