/**
 * A host emailing one person the link to an event, the person named by id.
 *
 *   POST /api/events/[id]/share-emails/[userId] -> { sent: true }
 *
 * One person per request, addressed by the URL like an invitation is, and with
 * **no body**: the session says who is sending, the URL says which event and
 * to whom, and everything the email carries -- the address, the names, the
 * link -- is read on the server; an employee's address and name from People.
 * Nothing the client says is believed.
 *
 * It is not an invitation and changes nothing. No invite list, registration,
 * request or seat is touched; the email carries the event's canonical URL,
 * and whoever opens it is answered by `canViewEvent()` as they would be anyway.
 * That is why it only goes to somebody who can already see the event.
 *
 * An employee is normally named by username instead (`../by-username/`, M13
 * S5); this route keeps answering for anyone with a user row. Every rule and
 * the order of the refusals is `shareEvent()` in `lib/shareEmail.ts`, which
 * both routes run.
 */

import { withErrorHandling } from "@/lib/apiHandler";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { shareEvent } from "@/lib/shareEmail";

type Context = RouteContext<"/api/events/[id]/share-emails/[userId]">;

export const POST = withErrorHandling(
  async (_request: Request, context: Context) => {
    const [viewer, { id, userId }] = await Promise.all([
      getCurrentUser(),
      context.params,
    ]);

    // A malformed id is answered with `null` by the store, like an unknown one.
    return shareEvent(viewer, id, { read: async () => userId, find: (named) => db.users.get(named) });
  },
  { audit: "share.email" },
);
