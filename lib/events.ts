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
  getInvitationAvailability,
  getInvitationListAvailability,
  getInvitationRevocationAvailability,
  getRequestDecisionAvailability,
  getSharingAvailability,
  isAddressable,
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
  { pickers = false }: { pickers?: boolean } = {},
): Promise<EventDetailContext | null> {
  const event = await getEventForViewer(eventId, viewer);
  if (!event) return null;

  // Who is read depends on who is looking, and for what (M13 S4). Only the
  // event page, for a host, shows the invite and share pickers, which choose
  // from everyone -- so only it asks for `pickers` and reads the whole
  // directory, until S5 replaces the pickers with a search. Everything else,
  // the API routes that load this for its counts and rules included, reads
  // just the people involved: the hosts and who is going, plus -- for a host
  // -- everyone with a registration, whom the queue and attendee list show.
  const manages = canManageEvent(event, viewer);
  const withPickers = manages && pickers;
  const [directory, rows] = withPickers
    ? await Promise.all([db.users.list(), db.registrations.list({ eventId })])
    : await db.registrations.list({ eventId }).then(async (registrations) => {
        const involved = registrations
          .filter((row) => manages || row.status === "going")
          .map((row) => row.userId);
        return [await db.users.getMany([...getHostIds(event), ...involved]), registrations] as const;
      });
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
    // Who is invited and who could be is host-only too -- an invitee does not
    // get to see who else was asked -- so it is `null` for everyone else. It
    // is also `null` unless the caller asked for the pickers: it is built
    // from the whole directory, which is otherwise not read.
    invitations: withPickers
      ? toInvitations(event, rows, directory)
      : null,
    // Who the event may be emailed to is a slice of the whole directory, so
    // it is host-only as well, and `null` for everyone else or without
    // `pickers`.
    shareRecipients: withPickers
      ? toShareRecipients(event, directory, viewer)
      : null,
  };
}

/**
 * Who a host may email this event to: everybody who can already see it,
 * except the host themselves -- `canViewEvent()` for each person, the same
 * answer the event page gives them. On an invite-only event that is the invite
 * list plus the hosts and admins; nobody else is offered, because the email
 * grants nothing and would only lead them to a 404.
 *
 * Only people a new email may go to (`isAddressable`, M13 S4 C3 and C4) and
 * who have a usable address: an inactive employee, one the directory cannot
 * identify, or one with no address on record is not offered.
 *
 * Empty whenever sharing is closed, so a draft, a cancelled event or one that
 * has started offers nobody. The share-email route asks every one of these
 * questions again before it sends; this list is what the picker shows, not
 * what makes a send allowed.
 */
function toShareRecipients(
  event: EventRecord,
  directory: ResolvedUser[],
  viewer: User,
): User[] {
  if (getSharingAvailability(event).state === "closed") return [];
  return directory
    .filter(
      (person) =>
        isAddressable(person) &&
        person.hasEmail &&
        person.user.id !== viewer.id &&
        canViewEvent(event, person.user),
    )
    .map(({ user }) => user);
}

/**
 * The host's invite list: who is on it, where each of them stands, and who may
 * be added -- every answer from the rules in `lib/permissions.ts`, so the
 * screen derives nothing.
 *
 * Built from what the detail loader already holds: the event carries its
 * invite list, and the directory and this event's registrations are already
 * read. Both lists follow the directory, which `db.users.list()` returns in
 * display-name order, so the order is the same on every render. An invited id
 * with no user behind it is dropped, the same treatment a stale host or
 * attendee id gets.
 *
 * Everyone already invited stays on the list, an inactive employee or one the
 * directory cannot identify included. Only people `isAddressable()` may be
 * added (M13 S4, C3 and C4).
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
      .map(({ user: invitee }) => ({
        invitee,
        registrationStatus: statusByUser.get(invitee.id) ?? null,
        revocation: getInvitationRevocationAvailability(event, {
          inviteeId: invitee.id,
        }),
      })),
    // The per-person rule asks the list-level one first, so this is empty
    // whenever nobody may be invited, without restating why here.
    candidates: directory
      .filter(
        (person) =>
          isAddressable(person) &&
          getInvitationAvailability(event, { invitee: person.user }).state === "open",
      )
      .map(({ user }) => user),
  };
}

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
