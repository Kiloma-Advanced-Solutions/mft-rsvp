# Events Board — the brief

You have **80 minutes** and Claude Code. Build the events board.

Everything that is not the product has been done for you: the design system, the
UI kit, the data layer, the session, and the API conventions. Do not rebuild any
of it. Spend the time on the product.

---

## 1. What you are building

An internal events board. Two halves:

**Management.** People who are allowed to run events can create them, edit them
and delete them. An event opens up in one of three ways:

| Mode | Who can see it | What registering does |
| --- | --- | --- |
| **Open** | Everyone | Confirms them immediately |
| **Approval needed** | Everyone | Creates a request a host decides on |
| **Invite only** | Hosts and invited people only | Confirms them immediately |

**Discovery.** Everyone else browses the board — a list or a calendar of the
events they are allowed to see — and registers for the ones they want.

### Two constraints that shape the design

1. **There is no separate edit screen.** Hosts edit an event on the event's own
   detail page, where extra controls appear for them. Everyone gets the same
   screen; hosts get more of it. This is deliberate — a second, near-identical
   edit screen is exactly the kind of duplication we do not want.
2. **The board must never leak.** An invite-only event does not appear on the
   board for someone who was not invited, and it does not appear in the API
   response either. Filtering it out in the browser does not count.

---

## 2. Ground rules

- Work on your own branch: `git checkout -b <yourname>/events-board`.
- Commit as you go. We will read your history.
- Open a PR when you are done — or when the 80 minutes are up, whichever comes
  first. An honest PR that says "M4 not started" beats a broken one that claims
  everything works.
- You will not finish all of this. That is the point. Get the **musts** solid
  before you touch anything else.

---

## 3. What is already here

Since M6 the app needs a database before it will serve a page: configure,
migrate and seed it first, as README.md "The database" describes. Then run
`npm run dev` and open <http://localhost:3000>, which redirects to the board at
`/events`. Read the tokens and the components listed below before you write any
CSS.

| Where | What |
| --- | --- |
| `app/styles/tokens.css` | Colours, spacing, type, radii, shadows. Light and dark. |
| `app/globals.css` | Reset and base elements. |
| `components/ui/` | Button, Badge, Card, Chip, Field/Input/Textarea/Checkbox, Icon, Menu, Modal, ConfirmDialog, Toast, Avatar, EmptyState, SegmentedControl, PageHeader — the barrel `components/ui/index.ts` is the full list. |
| `components/events/` | `EventCard`, `EventGrid`, `DateBlock`, `AccessBadge`, `EventStatusBadge`, `RegistrationBadge`, `CapacityMeter`, `EventMetaLine`, `EventMetaDetails`. |
| `components/layout/` | The app shell, its brand link and the persona switcher. |
| `lib/types.ts` | The domain model. Read this first. |
| `lib/db.ts` | The persistence boundary, server only. Backed by SQL Server since M6. |
| `lib/seed.ts` | 12 events, 5 people, every state covered. |
| `lib/session.ts` | `getCurrentUser()` — the trusted identity on the server. |
| `lib/api.ts` | `withErrorHandling`, `ApiError`, `jsonOk`, `readJson`, `fetchJson`. |
| `lib/labels.ts` | The product's vocabulary. Import copy from here. |
| `lib/date.ts` | Date formatting and grouping. |
| `app/api/session/route.ts` | The worked example of the API house style. |

**There is no login.** Switch persona from the top right. That is how you check
your visibility rules — be Priya, and the invite-only offsite should vanish.

| Persona | Role | Use them to test |
| --- | --- | --- |
| Maya Cohen | organizer | Hosting, editing, the approval queue |
| Daniel Ross | organizer | An organizer looking at *someone else's* event |
| Priya Nair | member | The plain attendee experience |
| Tom Alvarez | member | Someone with a rejected request |
| Sara Klein | admin | Managing an event they do not host |

Data lives in SQL Server and survives a dev-server restart. Setting it up and
seeding the fixtures are command-line steps, described in README.md "The
database"; there is no reset.

---

## 4. The rules

This is the specification. Where it is silent, use your judgement — and say what
you decided in the PR.

### Roles

| Role | May |
| --- | --- |
| `member` | Browse and register |
| `organizer` | The above, plus create events and manage the ones they host |
| `admin` | Manage every event |

A **host** is the event's `organizerId` or anyone in its `coHostIds`.

### Who can see an event

| Event | member (not invited) | invited member | host | admin |
| --- | --- | --- | --- | --- |
| `draft`, any access | no | no | yes | yes |
| `published` + `open` | yes | — | yes | yes |
| `published` + `approval` | yes | — | yes | yes |
| `published` + `invite` | **no** | yes | yes | yes |
| `cancelled` | as if published | as if published | yes | yes |

An event you cannot see should **404**, not 403. A 403 confirms it exists.

### Who can do what

| Action | member | organizer (not a host) | host | admin |
| --- | --- | --- | --- | --- |
| Create an event | no | yes | — | yes |
| Edit / delete an event | no | no | yes | yes |
| Publish a draft | no | no | yes | yes |
| Approve or reject requests | no | no | yes | yes |
| Register | yes | yes | no — takes part as a host | yes, on an event they do not host |

A host takes part in their own event **by virtue of the role**, with no
registration: the organizer and every co-host are participants of it. A host
therefore cannot register, request a place or withdraw on an event they host.
An admin who does not host the event registers like anyone else.

### When an event is upcoming, ongoing and over

| | The time now is |
| --- | --- |
| **Upcoming** | before `startsAt` |
| **Ongoing** | at or after `startsAt`, before `endsAt` |
| **Over** (ended) | at or after `endsAt` |

These come from the event's own two times and the server's clock; none is a
stored status. A `cancelled` event is cancelled whatever the time.

An ongoing event is still active: it stays among the upcoming events on the
board, and what a host or a participant could do before the start stays open
until the **end**. Only its start is settled ("Scheduling" below).

| Action | Closes when the event is over |
| --- | --- |
| Register, request a place, withdraw | yes |
| Approve or reject a request | yes |
| Remove or restore an attendee | yes |
| Invite someone (invite-only) | yes — on a draft too |
| Cancel the event | yes |
| Edit anything but the dates | no |
| Revoke an invitation | no |
| Share the event | no |
| Delete the event | no |

"No" means the end does not close it; the other rules here still apply.

### Registering

| Access mode | Result |
| --- | --- |
| `open` | `going` |
| `approval` | `pending` → a host makes it `going` or `rejected` |
| `invite`, and they were invited | `going` |

Registration is **closed** when any of these is true:

- the event is a `draft` or is `cancelled`;
- the event is over;
- the person hosts the event;
- the event is full and its mode is `open` or `invite`.

They are checked in that order, so a draft, a cancelled event or one that is
over says so even to its hosts.

An event's **attendance** is its hosts — the organizer and each co-host,
counted once — plus everyone with a `going` registration. `pending`,
`cancelled`, `rejected` and `removed` registrations do not count. An event is
**full** when its attendance reaches `capacity`. `capacity: null` means
unlimited. Capacity may be lower than the number of hosts; such an event is
simply full.

On an `approval` event that is full, people may still request a place, but a
host cannot approve past capacity.

### Withdrawing

Anyone who is `going` or `pending` may withdraw, which sets them to `cancelled`.
A host has no registration on an event they host, so there is nothing for
them to withdraw.
They may register again afterwards. Someone who was `rejected` may not
re-request — the host can still approve them from the queue. The exception is
an event whose access is currently `open`: there they may register again like
anyone else, subject to the same closures and capacity.

### Scheduling

The start and the end lock separately. The server decides, from the stored
event and its own clock; the form only mirrors it.

| Event | Start may change | End may change |
| --- | --- | --- |
| Being created | to later than now | to later than the start |
| `draft`, any date | to later than now | to later than the start |
| `published`, upcoming | to later than now | to later than the start |
| `published`, ongoing | **no** | to later than now |
| `published`, over | **no** | **no** |
| `cancelled`, any date | **no** | **no** |

- Only a date that changes is checked. A draft whose start has passed can still
  have its other fields edited, and so can an event whose dates are locked.
- The end of an ongoing event may move earlier or later, but not to now or
  before: an event is not ended by editing it. An event that is over is not
  reopened either.
- A submitted date in the same minute as the stored one counts as unchanged,
  and the stored value is kept.
- A date and time entered in the form, or sent without a time zone, is
  Asia/Jerusalem's, whatever zone the server or the browser is in. Editing
  anything else never moves the start or the end.
- A draft whose start has passed cannot be published until its start is moved,
  even while its end is still ahead.
- A refused date is a 400 naming the field; publishing a past draft is a 409.

### Cancelling, deleting and revoking

**Cancelling** calls a published event off. It stays visible to whoever could
see it, and nothing about it opens again. **Deleting** makes the event
nonexistent for everyone, admins included: a 404 everywhere. **Revoking** an
invitation takes away the person's sight of the event and leaves any
registration they hold as it is; they may be invited again.

Deleting and revoking are logical. **No application record is ever physically
deleted**, in any environment.

### Sharing

A host or an admin may share an event that is `published` — upcoming, ongoing
or over — or `cancelled`, and never a `draft`. It may be emailed only to
someone who can already see it. A link grants nothing: whoever opens it is answered by the rules above. The
email about a cancelled event says that it was cancelled.

---

## 5. Milestones

### M1 — The board · **must**

`/events` — the events this person is allowed to see.

- Uses `EventCard` in an `EventGrid`. Do not write a new card.
- Upcoming events first, soonest first. Past events are separate and de-emphasised.
- Each card shows the viewer's own registration status when they have one.
- Filter by category and by access mode.
- A real empty state — not a blank page.

**Done when:** switching from Maya to Priya removes the two invite-only events
from the board, and the count changes.

### M2 — The event detail screen · **must**

`/events/[id]` — one screen, three audiences.

- Everything about the event: when, where, description, hosts, capacity, who is going.
- 404 for anyone who is not allowed to see it.
- A clear call to action that reflects the viewer's actual state — register,
  request a place, withdraw, "awaiting approval", "this event is full",
  "this event has passed".
- Host-only controls appear here, and only for hosts.

**Done when:** opening an invite-only event's URL directly as Tom gives a 404.

### M3 — Register and respond · **must**

- `POST` / `DELETE` (or `PATCH`) under `/api/events/[id]/registrations`, following
  the house style in `app/api/session/route.ts`.
- Every rule in section 4 is enforced **on the server**. Assume the client lies.
- The UI updates without a full page reload, and shows errors from the server.

**Done when:** `curl`-ing the register endpoint as a member for an invite-only
event you were not invited to fails with a sensible status.

### M4 — Create and edit in place · **should**

- Hosts edit the event on the detail page. No second screen.
- Creating an event is your design call — a `/events/new` page, a modal, or
  creating a draft and landing on its detail page. Justify it in the PR.
- Deleting asks first. `ConfirmDialog` is already built.

### M5 — The approval queue · **should**

- Hosts see pending requests on the event detail page, with the requester's
  message, and can approve or reject each one.
- The counts and the attendee list update immediately.

### Stretch, in the order we would pick them up

1. **Calendar view** — a month grid on `/events`, toggled with `SegmentedControl`.
   `toDayKey()` in `lib/date.ts` is there for the grouping.
2. **Waitlist** — `waitlisted` already exists in `RegistrationStatus`. Auto-promote
   when someone withdraws.
3. **Managing invitations** — hosts add and remove invited people.
   *Promoted to M9 below.*
4. **Search** across title, summary and description.
5. **"My events"** — hosting, going, and awaiting approval.
6. **Optimistic UI** on the register button.
7. **A theme toggle.** The tokens already support `data-theme` on `<html>`.

### Post-assignment extensions — chosen after the original brief was completed

Everything above is the original assignment. The milestones below are **not** part
of it: they were chosen after M1–M5 were delivered, to take the product further.

They are stated as product behaviour on purpose. Each one names what it has to
achieve and what it has to decide, and deliberately stops short of the technical
choices — those belong to that milestone's own planning step, once the behaviour
is agreed.

#### M6 — Real database and UUIDs

**Goal.** Replace the in-memory persistence layer with a real database, while
preserving the product behaviour and the API contracts that already exist.

- Persist users, events and registrations in the database.
- Persistent entity identifiers use UUIDs rather than sequential numeric ids.
- Preserve the existing visibility, manageability, registration, approval,
  capacity and lifecycle rules. M6 changes where data lives, not what the rules
  are.
- Keep the data-access boundary clean, so product code is not coupled to the
  database implementation any more than it has to be.
- Define a development, seed and reset workflow that works against a persistent
  database.

**Status: delivered.** The database, the ORM question, the schema design, the
migration strategy and the UUID implementation were all decided during M6 and
are implemented. The requirement above is kept as it was set; what was built is
described in README.md "The database", the SQL contract in
`docs/sql-server-2008r2-compatibility.md`, and the reasoning in
`memory/dec_log.md`.

#### M7 — Event cancellation

**Goal.** Let hosts and admins cancel an event without deleting it.

- Cancellation is an event lifecycle transition, separate from deletion.
- Define what happens to existing registrations when an event is cancelled.
- A cancelled event keeps following the appropriate visibility rules.
- Registration and request decisions are closed for a cancelled event.
- The UI says clearly that the event is cancelled.

**Status: delivered.** The transition's shape, what happens to existing
registrations, and the rule for when an event may be cancelled were all decided
during M7 and are implemented. The requirement above is kept as it was set; the
rule is `getCancellationAvailability()` in `lib/permissions.ts`, the transition
is `POST /api/events/[id]/cancel`, and the reasoning is in
`memory/dec_log.md`. (Since 2026-12-27 an event may be cancelled until it
ends, not only until it starts: §4.)

#### M8 — Remove attendees

**Goal.** Let hosts and admins remove a confirmed attendee from an event.

- Removing a confirmed attendee is a separate capability from rejecting an
  approval request, not another decision on one.
- Define what registration state results from removal, and whether the person
  may register again afterwards.
- Capacity and attendee counts update correctly.
- Authorisation and transition validation are enforced on the server.

**Status: delivered.** The resulting state, when the person may come back, and
the API shape were all decided during M8 and are implemented. The requirement
above is kept as it was set. Removal produces a new `removed` registration
status, added to the schema by
`migrations/0002_add_removed_registration_status.sql`, and a host can also
restore a removed attendee. The rules are `getAttendeeRemovalAvailability()`
and `getAttendeeRestoreAvailability()` in `lib/permissions.ts`; the transitions
are `POST /api/events/[id]/registrations/[registrationId]/remove` and
`.../restore`; the host's controls are on the attendee list of the detail page;
and the reasoning is in `memory/dec_log.md`.

#### M9 — Invitation management

**Goal.** Give hosts and admins a real way to decide who is invited to an
event, so that an invite-only event can actually admit somebody.

Invite-only access already works: hosts can create and publish an invite-only
event, and the invite list is already enforced on the server for both
visibility and registration. What is missing is managing that list. A new
event starts with an empty one, and nothing in the product writes to it, so a
new invite-only event stays visible only to its hosts and admins.

- Hosts and admins can see who is invited, invite existing people, and revoke
  an invitation.
- An invitation and a registration stay separate. Being invited makes the
  event visible and lets the person register through the ordinary flow; it
  does not register them.
- Define what revoking an invitation does to the person's existing
  registration, whatever its status.
- Removing or restoring an attendee (M8) does not change the invite list.
- Invite-only visibility stays enforced on the server, and managing the list
  must not weaken the never-leak constraint in section 1.

**Not in scope.** Shareable links, which are M10. Inviting anyone who is not
already a user — the product has no way to create one. Co-host management.

**Done when:** a host invites an existing member to an invite-only event, that
member sees it on the board and registers through the ordinary flow, and an
uninvited member still gets a 404 for it — checked by switching persona.

**Status: delivered.** Who may be invited, when the list may change, what
revoking does to a registration, and how a change to the list stays safe
against a concurrent registration were all decided during M9 and are
implemented. The requirement above is kept as it was set. Inviting writes no
registration and revoking leaves whatever registration the person holds as it
is; the list is managed only while the event's access is `invite`, and is kept
unchanged otherwise. The rules are `getInvitationListAvailability()`,
`getInvitationAvailability()` and `getInvitationRevocationAvailability()` in
`lib/permissions.ts`; the changes are `POST`
`/api/events/[id]/invitations/[userId]` and `POST`
`/api/events/[id]/invitations/[userId]/revoke` (an HTTP `DELETE` until
2026-12-27), one person at a time; the host's
invitation list is on the detail page; there was no schema change in M9; and
the reasoning is in `memory/dec_log.md`.

#### M10 — Shareable event links

**Goal.** Let an organizer publish a link that another person can open to reach
the event and register.

- Define how holding a share link interacts with the existing visibility and
  access rules.
- Define the experience for a recipient who is not signed in.
- Decide whether links can be revoked or regenerated.
- A share link must not accidentally weaken invite-only visibility.
- Registration reached through a share link still obeys the event's normal
  registration, lifecycle, approval and capacity rules.

**Not yet decided.** Whether this uses the event id, a token, a slug, a separate
record, or something else.

**Status: delivered.** The link's form, how it interacts with visibility, and
whether it can be revoked were all decided during M10 and are implemented. The
requirement above is kept as it was set. A share link is the event's canonical
URL, `/events/[id]`, on the origin configured as `EVENTS_APP_BASE_URL` — no
token, slug or record — and it grants nothing: whoever opens it is answered by
the ordinary visibility rules, so an invite-only event stays a 404 for anyone
not on its list, there is nothing to revoke or regenerate, and registering goes
through the event's normal rules. The product had no sign-in at M10, so a
recipient saw the event as their browser's persona; since M13 they sign in
first. Hosts and admins share from the detail page — copying the link, or
emailing it to people who can already see the event — at any time once the
event is published, cancelled events included (§4; until 2026-12-27 only before
the start). The rule is `getSharingAvailability()` in
`lib/permissions.ts`; the link is built in `lib/shareLinks.ts`; emailing is
`POST /api/events/[id]/share-emails/[userId]`, one person at a time; there was
no schema change; and the reasoning is in `memory/dec_log.md`.

#### M11 — System redesign

**Goal.** Redesign the application's user interface to follow an external Style
Guide, which will be supplied separately.

The Style Guide has not been provided yet. Until it has been received and
inspected, this milestone records only what is already known; its detailed
scope, and what counts as done, are set in M11's own planning step.

- The redesign follows the external Style Guide — a separate document from the
  in-app `/styleguide` page, which rendered the existing component kit and was
  removed before M11 by the pre-M11 stabilization branch C1.
- Preserve the existing behaviour: the rules in section 4, visibility and the
  never-leak constraint in section 1, registration, capacity and lifecycle
  behaviour, and every capability delivered in M1–M10. M11 changes how the
  application looks, not what the rules are — unless the Style Guide or an
  explicitly approved redesign decision requires otherwise.

**Approved for M11, not yet implemented.** Deferred here from the pre-M11
stabilization work, because each depends on the Style Guide:

- **Category colours.** Each event category has one consistent colour on the
  board's cards. The palette and the implementation approach are chosen after
  the Style Guide has been reviewed. Implementing this supersedes the
  `memory/dec_log.md` entry "An event's accent is assigned by the server"
  (2026-09-01), which says an accent encodes nothing; that needs a new entry.
- **Redundant explanatory notes.** Review the explanatory notes in the UI and
  remove the ones that are purely redundant. Preserve every message that
  explains a registration restriction, a permission or a meaningful business
  state, and every message the API reuses to explain a refusal. There is no
  broad copy cleanup before M11.

**Not yet decided — pending the Style Guide.**

- The detailed scope: which screens, components and states change.
- What happens to the UI components and types that are retained, but no longer
  used by any page, now that the in-app `/styleguide` page has been removed —
  expected to include `SegmentedControl`, `Spinner`, `Radio`, `CardFooter` and
  the `BadgeVariant` type, to be verified against the repository when M11
  starts. M11 reviews each and decides whether to keep, adapt, replace or
  remove it.
- How the Style Guide relates to the current styling conventions in
  `CLAUDE.md`, the tokens in `app/styles/tokens.css` and the `components/ui/`
  kit — kept, extended or replaced.
- How it applies to the Hebrew, right-to-left interface and to both themes.
- The definition of done for this milestone.

**Status: complete — the last PR merged as PR #53.** The text above is kept
as it was set before the Style Guide arrived. The Style Guide — the Iron Numbers design system — was supplied
and reviewed in M11's planning step, which approved a design and a sequence of
PRs; each item left open above is now decided:

- **Scope.** Every screen: the tokens, the `components/ui/` kit and the app
  shell; the board; the detail page and host management; the create and edit
  forms; and the email templates.
- **The Style Guide and the conventions.** The conventions in `CLAUDE.md` stand.
  The tokens took the Style Guide's values under their existing names, with new
  tokens added beside them, and the kit was extended rather than replaced.
- **Hebrew, RTL and themes.** The existing RTL conventions are kept
  (`memory/a_system.md` "Language and direction"), and light and dark are both
  required.
- **The retained components.** Removed: `Spinner` with `LoadingBlock`, `Radio`,
  `CardFooter` with `CardHeader` and `CardBody`, the `BadgeVariant` export, and
  `Select`, which the form no longer uses. Kept: `SegmentedControl`, which the
  board's access filter and the event form now use.
- **Category colours** are implemented, and the accent entry is superseded in
  `memory/dec_log.md`.
- **Explanatory notes.** The review removed only the sentences approved one by
  one. Every note that explains a closed registration, and every message the
  API reuses as a refusal, is kept.
- **Definition of done**, for every M11 PR: section 7 and the `CLAUDE.md`
  command chain, plus checks as an organizer and a member (all five personas
  for detail-page work), in light and dark, at 375–1920px, and by keyboard for
  menus and dialogs.

Merged: the foundations, kit and shell; the board; the detail page and host
management; the forms, the copy review, the viewer's own status badges and the
kit cleanup; and the **email templates** — the approved mockup's "Variant C",
with the approval event's access note removed. The email's rendering, RTL,
links and content were checked against the mockup in browsers; Outlook 2016
itself was not available. Then the first of two approved follow-ups: the
board's section navigation slides its bar to a new section, as the segmented
control slides its pill — only the selection, not the content.

Then the second follow-up, the background visual identity, which completed
M11 (PR #53). The exploration ended with an approved design, "Option G": a
decorative illustration of an invitation and of planning an event, behind the
**Events Board only**, purely decorative and drawn from no data. Showing it on
other screens is a possible later enhancement, not part of M11 and not
scheduled.

#### M12 — Application logging

**Goal.** Add developer-facing logging and observability for meaningful product
activity.

- Define the logging and event taxonomy before implementing anything.
- Consider activity such as board visits, event views, event-management actions,
  and registration and request actions.
- Decide what context belongs on each entry.
- Do not log sensitive or unnecessary information about people.
- Choose the logging, storage and provider approach only once the events that
  matter and the people who will read them are known.

**Decided.** Two logs, joined by a request id: an audit log in SQL Server for
the three page views and the fourteen mutating API actions, and a dependency-free
application log on stdout/stderr for technical failures, collected by PM2. No
external logging provider. The taxonomy, the decisions and their status are in
[memory/dec_log.md](memory/dec_log.md) (the M12 decision register, 2026-11-17);
how it works is in [memory/a_system.md](memory/a_system.md) "Audit log" and
"Application log".

#### M13 — Organizational users and sign-in

**Goal.** People reach the Events Board as themselves, through the
organization's Windows sign-in on IIS and its one-hour session pattern,
instead of picking a demo persona.

- **Who may use it.** Every active employee in the organization's People
  directory — `IsActive = 1`, with a username — may use the board as a
  `member`. Inactive employees and People rows without a username have no
  access. No other People field decides eligibility.
- **Roles.** `organizer` and `admin` are granted only by the organization's
  permissions-management application, which writes them into a role table the
  Events Board owns. An employee with no role row is a `member`. The §4 rules
  are unchanged; they apply to whatever role the session carries.
- **People stays the organization's.** It is the only source of names, email
  addresses and whether someone is active. The Events Board copies none of
  them, and never writes to People or to any other organization-owned object.
- **Sessions.** A session lasts one hour, fixed rather than sliding. A change
  of role or of active status takes effect when the next session starts. The
  identity IIS authenticated is checked against the session on every request;
  a session that is missing, expired, forged or belongs to somebody else is
  never trusted.
- **An expired session never half-acts.** An action attempted after the
  session has expired is refused before anything is written, the page reloads
  to start a new session, and the person repeats the action. Nothing is
  replayed automatically.
- **Finding people.** Hosts find employees with a server-side search that
  returns at most five people and never exposes the directory. It has two
  purposes, with different eligibility:
  - **inviting** — active employees, leaving out anyone who may not be invited
    under the existing rule: people already invited, and people who already
    manage the event. Inviting someone twice stays impossible.
  - **email sharing** — active employees, **including people already
    invited**: someone invited yesterday can still be sent the event today.
    The existing sharing rules still decide whether the email may go — not to
    yourself, and only to someone who can see the event, at a plausible
    address.

  What the search offers and what the invite and share actions accept are
  decided by the same rules.
- **Inviting newcomers.** An active employee who has never opened the board
  can be invited. An invitation grants no role.
- **Nothing is lost.** Existing events, registrations, invitations, co-hosts,
  the five fixture people and the audit history keep their identifiers, and
  nothing is deleted. An employee who becomes inactive keeps their
  registrations, a `going` one still counts toward capacity, and hosts can
  remove them with the existing controls.
- **Display.** Organizational users show no job title, because People has
  none; the fixture people keep theirs.
- **Where it lives.** The board is served at
  `http://company/MFT_EventsBoard/events`. Links, redirects, API calls, cookies,
  share links and email links carry the `/MFT_EventsBoard` prefix exactly once.
  Local development runs without it.
- **Personas are for development only.** Persona switching works under
  `next dev` and is impossible in a production build. (Since M15 personas
  also need `EVENTS_AUTH_MODE=personas`; `next dev` alone no longer implies
  them.)
- **M12 keeps working.** Request ids, the application log and the audit log
  are unchanged; the actor becomes the signed-in employee.

**Not in scope.** A login screen or another identity provider; a
role-management UI; HTTPS, which is a later configuration change; cleaning up
inactive employees' registrations; co-host management; any change to People,
to IIS or to other applications' database objects. What People's
`AllowEmails` field means is an open business question to settle before
production; M13 does not read it.

**Done when:**

- the command chain in [CLAUDE.md](CLAUDE.md) passes, together with the
  authentication self-test M13 adds;
- under `next dev`, the board works as all five personas;
- on a production build, with the IIS identity simulated: a missing,
  malformed, unknown or inactive identity is refused; a valid one gets a
  session after a single directory read, with no identity read per request
  after that; and a session presented under a different identity is refused;
- an action on an expired session reloads the page and writes nothing;
- a host can search for both purposes, invite and share with People users;
- the organization's deployment checklist has been run, in the organization's
  environment.

**Status: implemented in local slices; not complete.** The decisions — the
database shape, the session token, the trusted-identity check, the hosting
path and the two search purposes — are in the M13 decision register in
[memory/dec_log.md](memory/dec_log.md) (2026-11-22), with each slice's own
entry after it. The slice plan, its approval boundaries and the verification
matrix — what has and has not been verified, and where — are in
[memory/s_status.md](memory/s_status.md). The deployment checklist is
[docs/deployment.md](docs/deployment.md). The criteria above are unchanged:
M13 is complete only when they are all met, including running that checklist
in the organization's environment.
#### M14 — People and Events on two SQL Server instances

**Goal.** People on the organization's SQL Server 2008 R2 and the board's
own tables on a SQL Server 2022 work as two separate connections, with no
statement joining them.

**Status: merged** into the integration branch (PR #59, `6ea74bc`); verified
on DEV with both connections pointing at one database. The two-server checks
are open in the verification matrix in [memory/s_status.md](memory/s_status.md);
the decisions are in [memory/dec_log.md](memory/dec_log.md), 2026-12-07.

#### M15 — Environment configuration and authentication modes

**Goal.** Configuration is split the way Next.js reads it, and where a
person's identity comes from is a setting rather than a consequence of how
the server was started.

- **Three env files, all git-ignored:** `.env` (shared by every command: both
  connection strings, the People table, the fixture declaration, the session
  secret and the other shared settings), `.env.development` (`next dev`) and
  `.env.production` (`next build`, `next start`), each from its tracked
  template (`.env.example`, `.env.development.example`,
  `.env.production.example`). Database settings live in `.env` only; the
  database scripts read only `.env`, with Node's own loader. No `.local`
  files.
- **Authentication modes** (`EVENTS_AUTH_MODE`): `iis`, the default, under
  `next dev` and production builds alike; `local`, a configured development
  override that signs in as `EVENTS_LOCAL_USERNAME` through the normal People
  rules; `personas`, the five fixtures. `personas` works only on a genuine
  development server — a production build refuses it, even when started with
  `NODE_ENV=development`. (As set in M15 this applied to `local` too; M16 S3
  allows `local` under a local production build, M16-D8.) Nothing falls back
  from one mode to another.
- **In the organization** the development file uses `local`; outside it,
  `personas`. DEV, QA and production use `iis` with `/MFT_EventsBoard`.
- **Seed and reset** run only against a database `.env` declares disposable
  (`EVENTS_FIXTURE_DATABASE=yes`). (The reset was removed on 2026-12-27; the
  seed keeps the rule.)
- **Not in scope:** local identity on a production build, separate launch
  commands, binding to `127.0.0.1`, network restrictions (the
  infrastructure's), running a local development server beside the IIS
  application on the DEV server, any change to the pools, schemas, People,
  the permission model or session length.

**Done when** the command chain in [CLAUDE.md](CLAUDE.md), with `check:env`,
passes; each mode behaves as above under `next dev` and on a production
build; the app and every database script refuse a wrong env-file layout
before connecting; and the runbook, README, templates and Memory Bank
describe the three files and the modes.

**Status: merged** into the integration branch (PR #60, `e5fc182`);
implemented and approved on 2026-12-10. Verified locally and against the shared
DEV database, including a real employee's `local`-mode sign-in; nothing in
the organization's IIS, PM2 or Windows environment. After the merge every
existing checkout moves from `.env.local` as [README.md](README.md)
describes. Decisions:
[memory/dec_log.md](memory/dec_log.md), 2026-12-09; verification (V34–V36):
[memory/s_status.md](memory/s_status.md).

#### M16 — Local testing, email configuration and branding

**Goal.** Email can be tested safely outside the organization, and the board
looks like itself in the browser tab, the emails it sends and its sidebar.

Two PRs, each with its own slices. The slice numbers restart in each PR, so
they are always written with their PR: **PR1-S1** to **PR1-S3** and
**PR2-S1** to **PR2-S3**. Older text that says "M16 S1" means PR1-S1.

- **PR 1, "Local Testing & Email Configuration":**
  - **PR1-S1:** the email recipient override (`EVENTS_MAIL_RECIPIENT_OVERRIDE`).
  - **PR1-S2:** Email Recipient Eligibility. Anyone who may share may email
    any addressable person who can see the event.
  - **PR1-S3:** `local` authentication under a production build.
- **PR 2, "feat: M16 application and email branding":**
  - **PR2-S1:** the application logo and favicon. There is one SVG master,
    [`docs/brand/events-board-logo.svg`](docs/brand/events-board-logo.svg),
    and `app/favicon.ico` is replaced in place with 16, 32, 48 and 256 px
    images of the same design.
  - **PR2-S2:** the logo in BaseEmail's `logoSrc` slot as its default, and
    the HTML fallback-link wording.
  - **PR2-S3:** the white Tohen logo at the bottom of the desktop sidebar.
- **Not in scope:** a separate dark-mode or simplified small-size logo,
  `icon.*` files, a proxy-matcher change, new dependencies or committed
  generation scripts.

**Done when** each PR's slices pass the command chain in
[CLAUDE.md](CLAUDE.md) and their own checks: the favicon under the root path
and under `/MFT_Events`, the email in a preview, the sidebar in both themes.

**Status:**
- **PR 1:** merged (PR #61, `1864825`).
- **PR 2:**
  - PR2-S1 (with the final +25% logo) is implemented, verified locally and
    approved by the owner after a check in their own Chrome (2026-12-14).
  - PR2-S2 is complete. The email logo is 32×32 from a 64×64 PNG and
    decorative (`alt=""`), and the fallback wording is updated; the owner
    approved it on 2026-12-14. It was verified at the template and
    mock-transport levels; the share route end to end and the
    organization's Outlook are not verified.
  - PR2-S3 is complete and visually approved by the owner (2026-12-14). The
    white Tohen logo, reused from `emails/images/tohenWhite.ts`, is at 52×46
    at the bottom of the desktop rail, with alt "לוגו הארגון". It is hidden
    at 760 px wide and below, and at 404 px tall and below (M16-D28): the
    navigation comes first. It was verified in the running application in
    both themes.
  - The comprehensive review of PR 2 is done. Its findings were
    documentation fixes only, and the final verification passed. **The
    owner approved PR 2 for commit on 2026-12-14**, accepting:
    - the 404 px threshold for every role;
    - the residual case of names that wrap to two lines;
    - about 17.6 KB of initial page overhead;
    - the organizational limits: the organization's Outlook, mail delivery,
      IIS and browsers remain unverified.

    It was committed on `yardenah/application-email-branding` and merged
    as PR #62 into `yardenah/events-board` (`53cdcf1`, 2026-12-14).
- **Branding refinements** ("fix: refine application and email branding",
  `yardenah/branding-refinements`), approved by the owner on 2026-12-15:
  - **Approved and implemented:**
    - the link fallback sentence "אם הכפתור אינו עובד, ניתן ללחוץ על הקישור.";
    - `docs/brand/events-board-logo-transparent.svg`, which is the master
      without its tile, with a 445×445 viewBox;
    - the favicon and the email's application logo, both regenerated
      from it.
  - The final review and verification are done. They merge through their
    own pull request into `yardenah/events-board`, whose review and merge
    are pending.

M16 is not complete. Decisions:
[memory/dec_log.md](memory/dec_log.md), 2026-12-13, 2026-12-14 and 2026-12-15.

---

## 6. Edge cases we will look for

Not a checklist to grind through — a hint at where the interesting decisions
are. Handling three of these well is worth more than handling all of them badly.

- The API returns invite-only events to people who were not invited.
- Authorisation checked in the component but not in the route handler.
- The client sends its own `userId` and the server believes it.
- Capacity counting `pending` or `cancelled` rows.
- Registration open on a past event, a draft, or a cancelled event.
- Switching an event from `invite` to `open` — what happens to the invite list,
  and to the people who were already going?
- Deleting an event that has registrations.
- A host approving a request that would push the event over capacity.
- A member's registration state after they withdraw and register again.
- Dates formatted differently on the server and the client (hydration warnings).

---

## 7. Definition of done

- `npm run typecheck` and `npm run lint` are clean.
- `npm run build` succeeds.
- No `any`. No unused exports. No commented-out code.
- Styling is CSS Modules using tokens — no inline colours, no new global CSS.
- New components you genuinely needed live next to the ones already there and
  look like them.
- The app works as all five personas, not just as the one you developed with.

---

## 8. Your pull request

Keep it short. We will read every one of them.

```markdown
## What I built
Which milestones, and what state each is in.

## Decisions
The two or three calls you made that someone else would have made differently.
Where creating an event lives, and why. Where the permission logic went, and why.

## What I did not do
Honest list. "M5 not started" is a fine line to have in a PR.

## How to check it
The three clicks a reviewer should make to see it working, including which
personas to switch between.
```

---

## 9. Working with Claude Code on this

The session you just sat through, applied to this task.

**Brief.** Do not paste this whole file in and say "go". Give Claude the goal and
the constraints for *one milestone*, point it at `lib/types.ts` and
`app/api/session/route.ts` as the shape to follow, and ask for a plan before any
code. A wrong plan costs thirty seconds to fix; wrong code costs ten minutes.

**Session.** Work in slices you can verify. Build M1, look at it in the browser,
switch persona, *then* move on. When you catch yourself saying "and also" for the
fourth time in one prompt, stop and split it.

**PR.** Ask Claude to write the PR description from the actual diff, then fix
what it got wrong about your intent. It knows what changed; only you know why.

**Review.** Before you open the PR, ask for a review against section 4 of this
file and section 6 above. Being specific about the standard is what makes the
answer useful — "review this" gets you a list of nitpicks; "check every route
handler enforces the visibility table in TASKS.md" finds the real bug.

**Memory.** When you correct Claude on something that will come up again — the
house API style, where permission logic belongs, that we use CSS Modules and not
Tailwind — put it in `CLAUDE.md` so you do not have to say it a third time.

---

## 10. What we will compare afterwards

Roughly in this order:

1. **Correctness of the rules.** Does the board leak? Is the API safe on its own?
2. **Where the logic lives.** Is there one place that answers "can this person
   see this event", or is that question re-answered in six files?
3. **Reuse.** Did you build on the kit, or reinvent buttons and cards?
4. **The detail screen.** How well does one screen serve an attendee and a host?
5. **How you drove Claude Code.** Your commits and your PR show this more
   clearly than you would expect.
6. **Honesty.** Whether the PR matches what the code actually does.
