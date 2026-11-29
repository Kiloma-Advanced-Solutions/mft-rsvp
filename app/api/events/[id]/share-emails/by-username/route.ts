/**
 * A host emailing one employee the link to an event, the employee named by
 * their People username (M13-D12, S5).
 *
 *   POST /api/events/[id]/share-emails/by-username   body: { username }
 *     -> { sent: true }
 *
 * The username travels in the JSON body, never in the URL (S5 follow-up,
 * superseding `…/by-username/[username]`): access logs keep paths, and a path
 * naming the person a host acted on would put that in them. A body that does
 * not carry a `username` string is a 400 with fixed words, after the 404 and
 * 403 (`readUsernameBody`). This moves it out of URL-based logs only: whether
 * a proxy or IIS logs request bodies is a deployment check.
 *
 * The employee is read with sign-in's own People read and eligibility
 * (`resolveEmployee`): exactly one active People row with a username a session
 * could carry -- anyone else is the same 404 as nobody. **Nothing is
 * written**: an employee who has never opened the board stays without a user
 * row, and their address is read from People for this one email. Every other
 * rule, and the order of the refusals, is `shareEvent()`, which the id route
 * runs too. The audit row names the route by its pattern, and its subject is
 * the employee's user id when they have one -- never the username.
 */

import { withErrorHandling } from "@/lib/apiHandler";
import { isUsername } from "@/lib/auth/identity";
import { db } from "@/lib/db";
import { readUsernameBody, resolveEmployee } from "@/lib/people";
import { getCurrentUser } from "@/lib/session";
import { shareEvent } from "@/lib/shareEmail";

type Context = RouteContext<"/api/events/[id]/share-emails/by-username">;

export const POST = withErrorHandling(
  async (request: Request, context: Context) => {
    const [viewer, { id }] = await Promise.all([getCurrentUser(), context.params]);

    return shareEvent(viewer, id, {
      read: () => readUsernameBody(request),
      find: async (username) => {
        if (!isUsername(username)) return null;
        return resolveEmployee(await db.directory.find(username), username)?.person ?? null;
      },
    });
  },
  { audit: "share.email" },
);
