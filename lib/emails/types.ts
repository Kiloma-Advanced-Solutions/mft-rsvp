/**
 * What sending an email can come back with.
 *
 * Results rather than exceptions, as the organization's reference does: an
 * expected failure -- the mail service is not configured, slow, unreachable or
 * refusing -- is a value the caller maps to a response, and only a genuine
 * programming error escapes as a throw.
 *
 * `status` and `detail` are for the server log. Nothing on this side of the
 * route may send them to a client: `detail` can quote the mail service's own
 * response body.
 */

/**
 * The organization's `SendMailResult`, plus `no_sender_config` and
 * `recipient_override_invalid`. The reference wrote its sender identity into
 * the transport; here it is configuration, so "not configured" has a second
 * form -- and a third when `EVENTS_MAIL_RECIPIENT_OVERRIDE` is set to something
 * that is not exactly one address (M16 S1), which refuses the send before any
 * request rather than fall back to the intended recipient.
 *
 * `redirected` is true when the request went to the override address instead
 * of the intended recipient -- on success and on a failure the mail service
 * caused alike -- so the audit row can say so. It never carries the address.
 */
export type SendMailResult =
  | { ok: true; redirected: boolean }
  | {
      ok: false;
      reason: "no_api_url" | "no_sender_config" | "recipient_override_invalid";
      redirected?: undefined;
      status?: undefined;
      detail?: undefined;
    }
  | {
      ok: false;
      reason: "timeout" | "network" | "bad_status";
      redirected: boolean;
      status?: number;
      detail?: string;
    };

/**
 * Sending the event-share email: the transport's results, or a refusal before
 * the transport was reached.
 *
 * `invalid_target_email` is the reference's own reason for an address that
 * fails `isPlausibleRecipientEmail()`. `render_failed` is new: the reference
 * reported a template that failed to render as `network`, and a broken
 * template is not something the mail service can be blamed for, nor something
 * retrying will fix.
 */
export type SendEventShareEmailResult =
  | SendMailResult
  | { ok: false; reason: "invalid_target_email" | "render_failed"; redirected?: undefined };
