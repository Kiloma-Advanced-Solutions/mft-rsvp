/**
 * Derived event data for the screens. SERVER ONLY.
 *
 * `EventWithContext` in `lib/types.ts` is the shape every event screen wants:
 * the event plus its hosts, the counts, the viewer's own registration and
 * whether they may manage it. This module is what builds one.
 *
 * Visibility is applied here, before any context is derived, so an event the
 * viewer may not see never reaches a page or a payload at all. The rules come
 * from `lib/permissions.ts`; this file only decides what to load.
 *
 * Events and registrations are read once and indexed in memory rather than
 * queried per event, and the people a screen shows are read in one batched
 * read of just their ids (`db.users.getMany`, M13 S4) -- a per-event or
 * per-person lookup is the thing that becomes N+1.
 *
 * Never import this from a Client Component — it reaches the store.
 */

import { db } from "./db";
import {
  canManageEvent,
  canViewEvent,
  countAttendance,
  getAttendeeRemovalAvailability,
  getAttendeeRestoreAvailability,
  getHostIds,
  getInvitationListAvailability,
  getInvitationRevocationAvailability,
  getRequestDecisionAvailability,
} from "./permissions";
import type {
  EventDetailContext,
  EventInvitations,
  EventRecord,
  EventRequest,
  EventWithContext,
  ManagedAttendee,
  Registration,
  ResolvedUser,
  User,
} from "./types";

/**
 * Every event `viewer` is allowed to see, each with its board context.
 *
 * Returned in store order; ordering for display is the caller's decision.
 */
export async function getVisibleEventsWithContext(
  viewer: User,
): Promise<EventWithContext[]> {
  const [events, registrations] = await Promise.all([
    db.events.list(),
    db.registrations.list(),
  ]);

  const visible = events.filter((event) => canViewEvent(event, viewer));

  // The board shows each event's hosts and nobody else, so only they are read
  // -- one batched read for the whole board, never one per event (M13 S4).
  const hosts = await db.users.getMany(visible.flatMap(getHostIds));
  const usersById = new Map(hosts.map(({ user }) => [user.id, user]));

  const registrationsByEvent = new Map<string, Registration[]>();
  for (const registration of registrations) {
    const rows = registrationsByEvent.get(registration.eventId);
    if (rows) {
      rows.push(registration);
    } else {
      registrationsByEvent.set(registration.eventId, [registration]);
    }
  }

  return visible.map((event) =>
    toEventContext(
      event,
      registrationsByEvent.get(event.id) ?? [],
      usersById,
      viewer,
    ),
  );
}

/**
 * One event the `viewer` is allowed to see, or `null` -- the event alone, with
 * none of the context the detail screen derives.
 *
 * This is the visibility gate, and `getEventDetailForViewer()` goes through it
 * too, so the two cannot disagree about who sees what. `null` means both "no
 * such event" and "not yours", for the reason given below. For a route that
 * needs only the event -- one that would otherwise load the user list and the
 * registrations only to throw them away.
 */
export async function getEventForViewer(
  eventId: string,
  viewer: User,
): Promise<EventRecord | null> {
  const event = await db.events.get(eventId);
  return event && canViewEvent(event, viewer) ? event : null;
}

/**
 * Whether the event still exists -- not deleted, not missing.
 *
 * For an event write route -- edit, publish, cancel -- whose conditional
 * update came back `null` and which must say why: the event was deleted
 * between the route's read and its write, which is a 404, or its status moved
 * first, which stays a 409. Those updates write the event row itself, so the
 * delete and the update are ordered by that row's own lock and this re-read
 * sees the answer. (Registration transitions need no re-read: they lock the
 * event first and are told `gone` or `stale` outright.)
 *
 * It answers through the ordinary filtered read, so a deleted event is simply
 * absent -- the same answer any other read gets. It is deliberately not a
 * visibility check and must not replace one: it is only ever asked after the
 * route has already authorised the caller against an event they could see, so
 * a 409 it leads to tells them nothing they did not already know.
 */
export async function eventExists(eventId: string): Promise<boolean> {
  return (await db.events.get(eventId)) !== null;
}

/**
 * One event the `viewer` is allowed to see, with the extra detail the event
 * screen needs, or `null`.
 *
 * `null` means both "no such event" and "not yours", and the caller cannot tell
 * which. That is deliberate: `TASKS.md` section 4 requires a 404 rather than a
 * 403, because a 403 confirms the event exists. Visibility is decided first, by
 * `getEventForViewer()`, before any context is derived, so an invisible event
 * never has its hosts, counts or attendees loaded at all.
 *
 * It returns `null` rather than calling `notFound()` itself so a route handler
 * can turn the same answer into an `ApiError` instead of a rendered page.
 */
export async function getEventDetailForViewer(
  eventId: string,
  viewer: User,
): Promise<EventDetailContext | null> {
  const event = await getEventForViewer(eventId, viewer);
  if (!event) return null;

  // Only the people this screen shows are read, in one batched read (M13 S4,
  // S5): the hosts and who is going for everyone, and for a host also
  // everyone with a registration -- the queue and the attendee list show them
  // -- and everyone invited. Nobody reads the whole directory: the invite and
  // share pickers find people through the People search instead.
  const manages = canManageEvent(event, viewer);
  const rows = await db.registrations.list({ eventId });
  const involved = rows.filter((row) => manages || row.status === "going").map((row) => row.userId);
  const directory = await db.users.getMany([
    ...getHostIds(event),
    ...involved,
    ...(manages ? event.invitedUserIds : []),
  ]);
  const usersById = new Map(directory.map(({ user }) => [user.id, user]));
  const context = toEventContext(event, rows, usersById, viewer);

  return {
    ...context,
    // The same people `attendanceCount` counts: the hosts -- organizer first,
    // then co-hosts -- and then everyone who is `going`, in registration order.
    // A row whose user has since disappeared is dropped rather than left as a
    // hole — the same treatment as a stale host.
    attendees: [
      ...context.hosts,
      ...rows
        .filter((row) => row.status === "going")
        .map((row) => usersById.get(row.userId))
        .filter((user): user is User => user !== undefined),
    ],
    // Who asked and what they wrote is host-only, so it is not assembled at all
    // for anyone else. Gating the render would be enough for the page, but this
    // way a future caller that forgets to gate has nothing to leak.
    requests: context.viewerCanManage
      ? toRequests(event, rows, usersById, context.attendanceCount)
      : [],
    // Registration ids and who was removed are host-only for the same reason,
    // and are not assembled for anyone else either.
    managedAttendees: context.viewerCanManage
      ? toManagedAttendees(event, rows, usersById, context.attendanceCount)
      : [],
    // Who is invited is host-only too -- an invitee does not get to see who
    // else was asked -- so it is `null` for everyone else.
    invitations: context.viewerCanManage
      ? toInvitations(event, rows, directory)
      : null,
  };
}

/**
 * The host's invite list: who is on it, where each of them stands, and
 * whether more may be added -- every answer from the rules in
 * `lib/permissions.ts`, so the screen derives nothing.
 *
 * Built from what the detail loader already holds: the event carries its
 * invite list, and the invitees and this event's registrations are already
 * read. Invitees are in display-name order, the id breaking ties, so the order
 * is the same on every render. An invited id with no user behind it is
 * dropped, the same treatment a stale host or attendee id gets. Everyone
 * already invited stays listed, an inactive employee or one the directory
 * cannot identify included (M13 S4).
 *
 * Who may be *added* is not listed: the picker asks the People search
 * (`lib/people.ts`, M13 S5), which applies `getInvitationAvailability()` to
 * the people it finds.
 *
 * Capacity is not consulted anywhere here. An invitation lets somebody see the
 * event; only registering takes a seat, and the seat protocol decides that.
 */
function toInvitations(
  event: EventRecord,
  rows: Registration[],
  directory: ResolvedUser[],
): EventInvitations {
  const invited = new Set(event.invitedUserIds);
  const statusByUser = new Map(rows.map((row) => [row.userId, row.status]));

  return {
    active: event.access === "invite",
    inviting: getInvitationListAvailability(event),
    invitees: directory
      .filter(({ user }) => invited.has(user.id))
      .map(({ user }) => user)
      .sort((a, b) => byName.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((invitee) => ({
        invitee,
        registrationStatus: statusByUser.get(invitee.id) ?? null,
        revocation: getInvitationRevocationAvailability(event, {
          inviteeId: invitee.id,
        }),
      })),
  };
}

/** Display-name order for the invite list, as every list of people sorts. */
const byName = new Intl.Collator("he", { sensitivity: "base", numeric: true });

/**
 * The `going` and `removed` rows a host may take back or give back, in
 * registration order, each with its availability already worked out -- so the
 * attendee list, like the queue, derives nothing.
 *
 * `attendeeCanView` is informational, and comes from `canViewEvent()` like every
 * other visibility answer. Removal leaves the invitation alone and revoking an
 * invitation leaves the registration alone, so a confirmed attendee can lose
 * sight of the event and a removed one can too; the list says so, and neither
 * removing nor restoring gives access back.
 *
 * A row whose person has since disappeared is dropped, the same treatment
 * `attendees` gives a stale id.
 */
function toManagedAttendees(
  event: EventRecord,
  rows: Registration[],
  usersById: Map<string, User>,
  attendanceCount: number,
): ManagedAttendee[] {
  const managed: ManagedAttendee[] = [];

  for (const registration of rows) {
    const attendee = usersById.get(registration.userId);
    if (!attendee) continue;

    if (registration.status === "going") {
      managed.push({
        status: "going",
        registrationId: registration.id,
        attendee,
        attendeeCanView: canViewEvent(event, attendee),
        removal: getAttendeeRemovalAvailability(event, {
          registration,
          attendee,
        }),
      });
    } else if (registration.status === "removed") {
      managed.push({
        status: "removed",
        registrationId: registration.id,
        attendee,
        attendeeCanView: canViewEvent(event, attendee),
        restore: getAttendeeRestoreAvailability(event, {
          attendanceCount,
          registration,
        }),
      });
    }
  }

  return managed;
}

/**
 * The `pending` and `rejected` rows a host may act on, in registration order.
 *
 * `requesterCanView` is answered per row because a request outlives the access
 * change that hid its event: switching to `invite` keeps every registration and
 * removes visibility for anyone off the list. The queue surfaces that rather
 * than dropping the row, which would leave `pendingCount` describing requests
 * the host cannot see.
 *
 * A row whose person has since disappeared is dropped, the same treatment
 * `attendees` and `hosts` give a stale id.
 */
function toRequests(
  event: EventRecord,
  rows: Registration[],
  usersById: Map<string, User>,
  attendanceCount: number,
): EventRequest[] {
  return rows
    .filter((row) => row.status === "pending" || row.status === "rejected")
    .map((registration) => {
      const requester = usersById.get(registration.userId);
      if (!requester) return null;

      return {
        registration,
        requester,
        requesterCanView: canViewEvent(event, requester),
        decision: getRequestDecisionAvailability(event, {
          attendanceCount,
          registration,
        }),
      };
    })
    .filter((request): request is EventRequest => request !== null);
}

/**
 * The shared part of every event context. Both callers go through it so the
 * counts cannot drift apart — counting `pending` against capacity in one place
 * and not the other is exactly the bug `TASKS.md` section 6 warns about.
 */
function toEventContext(
  event: EventRecord,
  rows: Registration[],
  usersById: Map<string, User>,
  viewer: User,
): EventWithContext {
  return {
    event,
    // Organizer first, then co-hosts, skipping anyone no longer in the user
    // list so a stale id cannot put a hole in the array.
    hosts: getHostIds(event)
      .map((id) => usersById.get(id))
      .filter((user): user is User => user !== undefined),
    // Hosts plus everyone who is `going` -- the same function the seat
    // protocol counts with under the lock, so the number a screen shows is the
    // number capacity is enforced against.
    attendanceCount: countAttendance(
      event,
      rows.filter((row) => row.status === "going").length,
    ),
    pendingCount: rows.filter((row) => row.status === "pending").length,
    viewerRegistration: rows.find((row) => row.userId === viewer.id) ?? null,
    viewerCanManage: canManageEvent(event, viewer),
  };
}
