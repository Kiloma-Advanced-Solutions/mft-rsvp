/**
 * Who may see an event, who may manage it, who may take a place at it, what
 * a host may decide about somebody else's request, whether the event may be
 * cancelled, whether its dates may still change, whether a host may take a
 * confirmed place back or return it, whether a host may invite somebody or
 * revoke their invitation, and whether the event may be shared.
 *
 * The questions are deliberately separate: visibility is about discovery,
 * manageability is about being a host or an admin, availability is about one
 * person's own place, request decisions and attendee removal are about a row
 * somebody else owns, cancellation is about the event's own lifecycle, and
 * invitations are about who may see the event -- never about anybody's place.
 * Keeping them apart is what stops "can see" from quietly becoming "can
 * change".
 *
 * The rules themselves are specified in `TASKS.md` section 4 — those tables are
 * authoritative and are not restated here. This file is their single
 * implementation, so pages and route handlers answer every question with the
 * same code rather than re-deriving them.
 *
 * Synchronous, and with no store and no session: the caller resolves the viewer
 * through `getCurrentUser()` and passes it in along with any counts, which keeps
 * the trusted-identity boundary in one place. The only impurity is the clock,
 * read through `hasEnded` to decide whether an event is over -- except in the
 * schedule rules, which take `now` from their caller.
 *
 * An event stays active until its end time, so an event in progress is open to
 * everything a future one is. Only its start is settled once it begins.
 */

import { hasEnded } from "./date";
import type {
  AttendeeRemovalAvailability,
  AttendeeRestoreAvailability,
  CancellationAvailability,
  DirectoryStanding,
  EventRecord,
  InvitationAvailability,
  InvitationListAvailability,
  InvitationRevocationAvailability,
  Registration,
  RegistrationAvailability,
  RequestDecisionAvailability,
  ScheduleCheck,
  ScheduleLocks,
  ScheduleRefusal,
  SharingAvailability,
  User,
} from "./types";

/**
 * Everyone who hosts this event: the organizer first, then the co-hosts, each
 * once. Nothing stops the organizer also being stored as a co-host, so the
 * list is de-duplicated rather than trusted.
 *
 * The one definition of "host". `isHost` below asks it, and so does the
 * attendance count, which is what keeps "who manages this event" and "who
 * participates in it by hosting" from drifting apart.
 */
export function getHostIds(
  event: Pick<EventRecord, "organizerId" | "coHostIds">,
): string[] {
  return [...new Set([event.organizerId, ...event.coHostIds])];
}

/**
 * A host is the event's organizer or anyone in `coHostIds`. Not a role — it is
 * answered per event, which is why it takes both arguments. Exported for the
 * detail page, which shows a host the participation panel rather than the
 * registration one.
 */
export function isHost(event: EventRecord, user: User): boolean {
  return getHostIds(event).includes(user.id);
}

/**
 * The event's attendance -- the number its capacity is measured against: every
 * host, once, plus everyone with a `going` registration.
 *
 * Hosts take part by hosting and never hold a registration row, so the two
 * halves cannot overlap. That is an invariant, not something checked here: a
 * new event starts with no rows, and nothing in the product makes an existing
 * registrant a host. Anything that ever does must resolve that person's
 * registration under the event-row lock, or they are counted twice -- which
 * errs towards "full", never past capacity.
 *
 * Both places that count call this: `lib/events.ts`, from the rows it has
 * already loaded, and the seat protocol in `lib/data/seats.ts`, from
 * `countGoing` under the event-row lock.
 */
export function countAttendance(
  event: Pick<EventRecord, "organizerId" | "coHostIds">,
  goingCount: number,
): number {
  return getHostIds(event).length + goingCount;
}

/**
 * May this person see this event at all?
 *
 * A `false` here has to mean the event is absent from the response, not hidden
 * in the browser — the board must never leak an invite-only event to someone
 * who was not invited.
 */
export function canViewEvent(event: EventRecord, user: User): boolean {
  // Hosts and admins see everything about their own events, including drafts.
  if (user.role === "admin" || isHost(event, user)) return true;

  // Drafts are host-only, whatever their access mode.
  if (event.status === "draft") return false;

  // `published` and `cancelled` both follow the access mode from here: a
  // cancelled event stays visible to whoever could see it before.
  if (event.access === "invite") return event.invitedUserIds.includes(user.id);

  return true;
}

/**
 * May this person edit, delete, publish, cancel, or decide requests on this
 * event?
 */
export function canManageEvent(event: EventRecord, user: User): boolean {
  return user.role === "admin" || isHost(event, user);
}

/**
 * May this person be offered, or accepted, as a new invitee or a new share
 * recipient (M13 S4, C3 and C4; S5, D2)? An employee with exactly one active
 * People row: yes. A development fixture: only in personas mode -- the same
 * rule that confines signing in as one (M13-D9; M15) -- so a production build,
 * or a development server working with real People data, never starts
 * anything new with a fixture, whatever reaches the database.
 * An inactive employee, or one the directory cannot identify, keeps every
 * invitation, registration and place they already have, and is shown wherever
 * they already appear -- but nobody starts something new with them. The
 * search and every invite and share route ask this.
 */
export function isAddressable(
  person: { standing: DirectoryStanding },
  { personas }: { personas: boolean },
): boolean {
  return person.standing === "active" || (person.standing === "fixture" && personas);
}

/**
 * May the People search offer this person for a new invitation (M13-D11)?
 * Somebody `isAddressable()` and whom `getInvitationAvailability()` would let
 * in -- not already invited, not someone who manages the event. The invite
 * routes ask the same two questions before they write, and the write asks the
 * second again under the event-row lock.
 */
export function canOfferInvitation(
  event: EventRecord,
  person: { user: User; standing: DirectoryStanding },
  environment: { personas: boolean },
): boolean {
  return isAddressable(person, environment) && getInvitationAvailability(event, { invitee: person.user }).state === "open";
}

/**
 * May the People search offer this person for a share email (M13-D11, D12;
 * M16 S2)? Somebody `isAddressable()` who can already see the event -- people
 * already invited included, and, on an invite-only event, whoever sees it by
 * managing it, so nobody has to be invited to receive a link to an event they
 * host. Nothing else about the recipient matters (M16-D15): not who is
 * sharing -- the sender may pick themselves -- nor the recipient's role, nor
 * whether they host or manage the event. Whether the sender may share at all
 * is `canManageEvent()`, a separate question the route asks first.
 *
 * Deliberately not whether they have a usable address (M16-D16): somebody
 * with none is still found and picked, and the share routes refuse the send
 * with a 409 that says so, rather than the search hiding them without a word.
 * The share routes ask everything here again before they send.
 */
export function canOfferShare(
  event: EventRecord,
  person: { user: User; standing: DirectoryStanding },
  environment: { personas: boolean },
): boolean {
  return isAddressable(person, environment) && canViewEvent(event, person.user);
}

/**
 * May this person create an event at all?
 *
 * The only one of these questions that is not about a particular event, so it
 * takes just the user. Whoever creates one becomes its organizer and therefore
 * its host, which is what `canManageEvent()` answers from then on.
 */
export function canCreateEvent(user: User): boolean {
  return user.role === "admin" || user.role === "organizer";
}

/**
 * Is this event full? Attendance -- its hosts plus everyone who is `going`,
 * `countAttendance()` -- is what counts against capacity, and a `null`
 * capacity is unlimited. A capacity below the number of hosts is allowed, and
 * such an event is simply full. Private: every caller — one person's own
 * availability, a host's decision on somebody else's request, and a host
 * restoring a removed attendee — is in this file, and `TASKS.md` section 7 does
 * not want unused exports.
 */
function isEventFull(
  event: Pick<EventRecord, "capacity">,
  attendanceCount: number,
): boolean {
  return event.capacity !== null && attendanceCount >= event.capacity;
}

/**
 * What, if anything, may this person do about their own place at this event?
 *
 * The one implementation of the "Registering" and "Withdrawing" rules in
 * `TASKS.md` section 4, so the detail screen and the registration routes cannot
 * reach different answers. It reads the clock through `hasEnded` — still no store
 * and no session, so the caller keeps supplying both the viewer and the counts.
 *
 * Order matters and is the specification's own: an event-level closure beats
 * anyone's personal state, and being already in beats a capacity check.
 */
export function getRegistrationAvailability(
  event: EventRecord,
  user: User,
  {
    attendanceCount,
    viewerRegistration,
  }: { attendanceCount: number; viewerRegistration: Registration | null },
): RegistrationAvailability {
  // A draft, a cancellation or an end time that has passed closes registration
  // for everybody, hosts included.
  if (event.status === "draft") return { state: "closed", reason: "draft" };
  if (event.status === "cancelled") {
    return { state: "closed", reason: "cancelled" };
  }
  if (hasEnded(event.endsAt)) return { state: "closed", reason: "ended" };

  // Hosts take part without a registration -- `countAttendance()` already
  // counts them -- so there is nothing for them to register, request or
  // withdraw. Being a host of this event, not being an admin, is what closes
  // it: an admin who does not host it registers like anyone else.
  if (isHost(event, user)) return { state: "closed", reason: "host" };

  // Whoever is `going` or `pending` may withdraw. Nothing else may.
  const status = viewerRegistration?.status;
  if (status === "going" || status === "pending") {
    return { state: "registered", action: "withdraw", status };
  }

  // A rejected request cannot be sent again while a host decides who gets in --
  // only a host can revive it, from the queue. An `open` event has no host
  // decision to respect, so there the row falls through and is reclaimed like a
  // withdrawn (`cancelled`) one, as a new cycle.
  if (status === "rejected" && event.access !== "open") {
    return { state: "closed", reason: "rejected" };
  }

  // Someone a host removed may not put themselves back while a host decides
  // who gets in -- only a host can restore them. The current access mode wins,
  // though: an `open` event admits anyone, so their row falls through and is
  // reclaimed like a withdrawn one.
  if (status === "removed" && event.access !== "open") {
    return { state: "closed", reason: "removed" };
  }

  // Invite-only admits the invite list plus whoever may manage the event. Hosts
  // were answered above, so in practice that is an admin who is not on the list.
  if (
    event.access === "invite" &&
    !event.invitedUserIds.includes(user.id) &&
    !canManageEvent(event, user)
  ) {
    return { state: "closed", reason: "not_invited" };
  }

  // A full `approval` event still takes requests; a host just cannot approve
  // past capacity. `open` and `invite` close.
  if (event.access !== "approval" && isEventFull(event, attendanceCount)) {
    return { state: "closed", reason: "full" };
  }

  return event.access === "approval"
    ? { state: "open", action: "request" }
    : { state: "open", action: "register" };
}

/**
 * What may a host decide about one request right now?
 *
 * The fourth question, and again a separate one. It deliberately takes no user:
 * *whether* the actor may decide at all is `canManageEvent()`, and every host
 * gets the same answer here, so folding the two together would give the rule
 * two reasons to say no and make the refusal ambiguous.
 *
 * It answers about a registration row, not about the event's current access
 * mode. A request outlives an access change — a host who switches an
 * `approval` event to `open` still has to resolve the requests already sitting
 * there — so the row's own status is what decides, not how people get in today.
 *
 * Order matters and mirrors `getRegistrationAvailability()`: an event-level
 * closure beats the row's state, and the row's state is read before capacity.
 *
 * Two rules from `TASKS.md` section 4 meet here. A host "cannot approve past
 * capacity", which closes approving on a full event while leaving rejection
 * alone; and someone rejected "may not re-request — the host can still approve
 * them from the queue", which keeps a `rejected` row approvable. On an `open`
 * event the person may also register again on their own; the row stays
 * approvable here either way, and whichever lands first under the event lock
 * wins.
 */
export function getRequestDecisionAvailability(
  event: EventRecord,
  {
    attendanceCount,
    registration,
  }: { attendanceCount: number; registration: Registration },
): RequestDecisionAvailability {
  // The same closure that stops people registering stops a host deciding: a
  // place at an event that is over or cancelled is worth nothing to give away.
  if (event.status === "draft") return { state: "closed", reason: "draft" };
  if (event.status === "cancelled") {
    return { state: "closed", reason: "cancelled" };
  }
  if (hasEnded(event.endsAt)) return { state: "closed", reason: "ended" };

  // `going`, `cancelled`, `waitlisted` and `removed` are not a host's to
  // decide. A withdrawn row in particular is the person's own answer, not a
  // request.
  const { status } = registration;
  if (status !== "pending" && status !== "rejected") {
    return { state: "closed", reason: "not_decidable" };
  }

  const full = isEventFull(event, attendanceCount);

  // Already turned down: approving is the only way left, and only if there is
  // a seat. Rejecting it a second time would change nothing.
  if (status === "rejected") {
    return full ? { state: "closed", reason: "full" } : { state: "approve_only" };
  }

  return full ? { state: "reject_only", reason: "full" } : { state: "open" };
}

/**
 * May this event be cancelled right now?
 *
 * Like the request decision it takes no user: *whether* the actor may cancel
 * is `canManageEvent()`, and every host gets the same answer here.
 *
 * `TASKS.md` section 4 does not cover cancelling; this is M7's rule. Only a
 * published event that has not ended may be cancelled, one in progress
 * included, and nothing moves an event back out of `cancelled`. A draft is not
 * exposed to anyone who could be told it was cancelled, a cancelled event stays
 * cancelled, and one that has ended has nothing left to call off. Its end can
 * no longer be moved either (`checkEventSchedule()`), so it stays uncancellable.
 */
export function getCancellationAvailability(
  event: Pick<EventRecord, "status" | "endsAt">,
): CancellationAvailability {
  if (event.status === "draft") return { state: "closed", reason: "draft" };
  if (event.status === "cancelled") {
    return { state: "closed", reason: "cancelled" };
  }
  if (hasEnded(event.endsAt)) return { state: "closed", reason: "ended" };
  return { state: "open" };
}

/**
 * Which of this event's dates may no longer be changed, and why?
 *
 * Takes no user, like cancellation: *whether* the actor may edit at all is
 * `canManageEvent()`. A cancelled event keeps its dates whatever they are. A
 * published one keeps its start from the moment it starts -- when it began
 * stays on record -- and its end from the moment it ends, so an event that is
 * over cannot be reopened. In between, the end may still move. A draft has no
 * audience yet, so it stays movable at any date, including a past one that
 * needs correcting.
 *
 * `now` is passed in rather than read here so one request decides against one
 * clock reading.
 */
export function getScheduleLocks(
  event: Pick<EventRecord, "status" | "startsAt" | "endsAt">,
  now: number,
): ScheduleLocks {
  if (event.status === "cancelled") {
    return { startsAt: "cancelled", endsAt: "cancelled" };
  }
  if (event.status === "published") {
    if (hasEnded(event.endsAt, now)) return { startsAt: "ended", endsAt: "ended" };
    if (Date.parse(event.startsAt) <= now) return { startsAt: "started" };
  }
  return {};
}

/** A new or changed start has to be strictly later than now. */
export function isStartInFuture(startsAt: string, now: number): boolean {
  return Date.parse(startsAt) > now;
}

/**
 * May an event be written with these dates?
 *
 * `stored` is the event as it is, or `null` when it is being created. `next`
 * is the start and end that would be written -- already through
 * `parseEventBody`, which keeps a stored value wherever the request sent the
 * same minute back, so "changed" here is an exact comparison.
 *
 * Only a date that changes is judged. An unchanged past start does not stop a
 * draft's title being fixed, and an unchanged end is never refused. While a
 * published event is in progress a new end has to be later than now, so moving
 * it cannot end the event in the past; before that, end-after-start already
 * makes sure of it, and a draft may hold any dates until it is published.
 *
 * Kept apart from `parseEventForm` on purpose: a `PATCH` fills omitted fields
 * from the stored event, so "start must be in the future" there would refuse
 * every edit of an event that has started.
 */
export function checkEventSchedule(
  stored: Pick<EventRecord, "status" | "startsAt" | "endsAt"> | null,
  next: Pick<EventRecord, "startsAt" | "endsAt">,
  now: number,
): ScheduleCheck {
  const startChanged =
    stored === null || Date.parse(next.startsAt) !== Date.parse(stored.startsAt);
  const endChanged =
    stored !== null && Date.parse(next.endsAt) !== Date.parse(stored.endsAt);

  const locks = stored === null ? {} : getScheduleLocks(stored, now);
  const errors: Partial<Record<"startsAt" | "endsAt", ScheduleRefusal>> = {};

  if (startChanged) {
    if (locks.startsAt) errors.startsAt = locks.startsAt;
    else if (!isStartInFuture(next.startsAt, now)) errors.startsAt = "start_not_future";
  }
  if (endChanged) {
    if (locks.endsAt) errors.endsAt = locks.endsAt;
    // A locked start with an open end is an event in progress.
    else if (locks.startsAt && hasEnded(next.endsAt, now)) errors.endsAt = "end_not_future";
  }

  if (errors.startsAt || errors.endsAt) return { ok: false, errors };
  return { ok: true };
}

/**
 * May a host take this confirmed place back right now?
 *
 * Like the request decision it takes no actor: *whether* the caller may remove
 * anyone is `canManageEvent()`. It does take the `attendee` the row belongs to,
 * because who the target is decides it -- someone who may manage the event is
 * not removable this way, whether that is the caller themselves, another host
 * or an admin. They step back out through withdrawing, like anyone else.
 *
 * Order mirrors the other availability rules: an event-level closure beats the
 * row's state. An `open` event admits anyone, so a host has no say over who
 * attends it and nothing to take back. Removing frees a place and never takes
 * one, so capacity is not consulted.
 */
export function getAttendeeRemovalAvailability(
  event: EventRecord,
  { registration, attendee }: { registration: Registration; attendee: User },
): AttendeeRemovalAvailability {
  if (event.status === "draft") return { state: "closed", reason: "draft" };
  if (event.status === "cancelled") {
    return { state: "closed", reason: "cancelled" };
  }
  if (hasEnded(event.endsAt)) return { state: "closed", reason: "ended" };

  if (event.access === "open") return { state: "closed", reason: "open_access" };

  if (registration.status !== "going") {
    return { state: "closed", reason: "not_going" };
  }

  if (canManageEvent(event, attendee)) {
    return { state: "closed", reason: "manager" };
  }

  return { state: "open" };
}

/**
 * May a host give this removed attendee their place back right now?
 *
 * Takes no user at all, so the seat protocol can re-run it under the event-row
 * lock exactly as it re-runs `getRequestDecisionAvailability()`. Restoring
 * raises the `going` count, which is why capacity closes it: the same "cannot
 * admit past capacity" that closes approving a request.
 *
 * The current access mode wins. On an `open` event a removed person may
 * register again on their own -- `getRegistrationAvailability()` lets them --
 * so there is nothing for a host to restore, and one way back per mode.
 */
export function getAttendeeRestoreAvailability(
  event: EventRecord,
  {
    attendanceCount,
    registration,
  }: { attendanceCount: number; registration: Registration },
): AttendeeRestoreAvailability {
  if (event.status === "draft") return { state: "closed", reason: "draft" };
  if (event.status === "cancelled") {
    return { state: "closed", reason: "cancelled" };
  }
  if (hasEnded(event.endsAt)) return { state: "closed", reason: "ended" };

  if (event.access === "open") return { state: "closed", reason: "open_access" };

  if (registration.status !== "removed") {
    return { state: "closed", reason: "not_removed" };
  }

  if (isEventFull(event, attendanceCount)) {
    return { state: "closed", reason: "full" };
  }

  return { state: "open" };
}

/**
 * May anybody be added to this event's invite list right now?
 *
 * About the event alone, like `getCancellationAvailability()`: *whether* the
 * actor may manage invitations is `canManageEvent()`, and *who* may be invited
 * is `getInvitationAvailability()`, which asks this first.
 *
 * The access mode comes first. A list on an event that is not invite-only
 * decides nothing, so it is kept untouched but closed to changes. A draft is
 * open: nobody but its hosts can see it yet, so inviting widens nothing until
 * it is published, and it is where a host builds the list. A cancelled event
 * and one that has ended close it, because inviting someone to either only
 * shows them something they can no longer join.
 */
export function getInvitationListAvailability(
  event: Pick<EventRecord, "access" | "status" | "endsAt">,
): InvitationListAvailability {
  if (event.access !== "invite") {
    return { state: "closed", reason: "not_invite_access" };
  }
  if (event.status === "cancelled") {
    return { state: "closed", reason: "cancelled" };
  }
  if (hasEnded(event.endsAt)) return { state: "closed", reason: "ended" };
  return { state: "open" };
}

/**
 * May this person be invited to this event right now?
 *
 * Takes no actor, like the attendee rules, but takes the `invitee`, because
 * who they are decides it: someone who may manage the event already sees it,
 * so they are not a valid target, and someone already on the list cannot be
 * added twice. The list-level closure is asked first, so every target gets the
 * same answer while the list is closed.
 *
 * It never reads the person's registration. Being invited makes the event
 * visible and lets them register through the ordinary flow; it neither depends
 * on nor changes where they stand.
 */
export function getInvitationAvailability(
  event: EventRecord,
  { invitee }: { invitee: User },
): InvitationAvailability {
  const list = getInvitationListAvailability(event);
  if (list.state === "closed") return list;

  if (canManageEvent(event, invitee)) {
    return { state: "closed", reason: "manager" };
  }

  if (event.invitedUserIds.includes(invitee.id)) {
    return { state: "closed", reason: "already_invited" };
  }

  return { state: "open" };
}

/**
 * May this person's invitation be revoked right now?
 *
 * Only while the event is invite-only: a dormant list is read-only, kept
 * exactly as it was in case the event goes back to `invite`. Deliberately *not*
 * closed by a cancellation or an end time that has passed. Inviting widens who
 * can see the event and closes with registration; revoking only narrows it, and
 * a host may still need to take access to a confidential event back afterwards.
 *
 * Takes the target's id rather than the person: nothing about who they are
 * decides it, only whether they are on the list. Like inviting, it never reads
 * or changes their registration.
 */
export function getInvitationRevocationAvailability(
  event: Pick<EventRecord, "access" | "invitedUserIds">,
  { inviteeId }: { inviteeId: string },
): InvitationRevocationAvailability {
  if (event.access !== "invite") {
    return { state: "closed", reason: "not_invite_access" };
  }

  if (!event.invitedUserIds.includes(inviteeId)) {
    return { state: "closed", reason: "not_invited" };
  }

  return { state: "open" };
}

/**
 * May this event be shared right now -- its link copied, or emailed to somebody
 * who can already see it?
 *
 * M10's rule; `TASKS.md` section 4 does not cover sharing. Like cancelling it
 * takes no user: *whether* the actor may share is `canManageEvent()`, and every
 * host gets the same answer here.
 *
 * Only a draft closes it, because sharing grants nothing. The link is the
 * event's canonical URL, so whoever opens it is still answered by
 * `canViewEvent()`, and an invite-only event stays a 404 for anyone not on its
 * list. A draft is invisible to every recipient. An event that has ended or was
 * cancelled is still there to look at, so it can be shared -- which reopens
 * nothing: registration, inviting and cancelling each ask their own rule.
 */
export function getSharingAvailability(
  event: Pick<EventRecord, "status">,
): SharingAvailability {
  if (event.status === "draft") return { state: "closed", reason: "draft" };
  return { state: "open" };
}

/**
 * Whether each decision is on offer, read off the availability that
 * `getRequestDecisionAvailability()` returns.
 *
 * The queue and the two route handlers all ask through these rather than
 * matching on the state themselves, so the mapping from "what state is this
 * request in" to "which button may act" has one home and the screen cannot
 * offer something the API will refuse.
 */
export function requestCanBeApproved(
  availability: RequestDecisionAvailability,
): boolean {
  return availability.state === "open" || availability.state === "approve_only";
}

export function requestCanBeRejected(
  availability: RequestDecisionAvailability,
): boolean {
  return availability.state === "open" || availability.state === "reject_only";
}
