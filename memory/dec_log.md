# Decision Log

Append-only record of cross-cutting implementation decisions and the reasoning
behind them, for decisions whose rationale would otherwise be lost.

## When a decision belongs here

Add an entry when all three are true:

- several reasonable options existed;
- one was deliberately chosen;
- understanding *why* will matter to a later milestone or review.

Do not add:

- architecture facts that already have a home — those belong in
  [a_system.md](a_system.md) or the code;
- routine implementation detail with no real alternative;
- a **planned** decision written up as though it were done. An entry is added
  after the decision is implemented, not when it is proposed.

## Where decisions live instead

Much of this project's rationale is already written where it applies, and stays
there:

- the persistence boundary, the application's ownership of ids and
  timestamps, and the narrowed registration writes →
  [lib/db.ts](../lib/db.ts) header;
- the seat-claim protocol, its locking and why no range lock is needed →
  [lib/data/seats.ts](../lib/data/seats.ts) header;
- a duplicate key as a domain outcome, and a deadlock deliberately not →
  [lib/data/errors.ts](../lib/data/errors.ts) header;
- the cached application pool and its lifecycle →
  [lib/data/client.ts](../lib/data/client.ts) header;
- the SQL Server feature floor, the rejected constructs and the shared-database
  rules → [docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md);
- cookie personas instead of authentication →
  [lib/session.ts](../lib/session.ts) header;
- the locale pinned to `he-IL` to avoid hydration mismatch →
  [lib/date.ts](../lib/date.ts) header;
- route handlers rather than Server Actions, and the styling rules →
  [CLAUDE.md](../CLAUDE.md).

This log links to those rather than restating them. Per-change narrative belongs
in the pull request description ([TASKS.md](../TASKS.md) §8).

## Entry format

```text
## YYYY-MM-DD — Decision title

Context:
Decision:
Rationale:
Consequences:
```

Entries are appended newest-last. Existing entries are never edited; if a
decision is reversed, add a new entry that references the one it supersedes.

---

## 2026-08-20 — Memory Bank as MEMORY.md plus a four-file `memory/`

Context: the repository has four strong authoritative files (`TASKS.md`,
`CLAUDE.md`, `README.md`, and a heavily commented `lib/`), but nothing that routes
a fresh session to the right one, and nowhere to record volatile project position.
Three structures were on the table: a single `MEMORY.md` holding everything; the
full `a_/c_/d_/dec_/s_/r_/u_` taxonomy; or a reduced middle ground.

Decision: one root `MEMORY.md` for navigation, plus `memory/` holding exactly
`a_system.md`, `d_glossary.md`, `dec_log.md` and `s_status.md`. The taxonomy files
that would have been mostly links were not created — conventions stay in
`CLAUDE.md`, the backlog stays in `TASKS.md`, references are the navigation index
itself, and environment facts stay in `.claude/*`, `README.md` and `TASKS.md`.

Rationale: the single-file version mixes stable orientation with volatile status,
so routine status edits would churn the whole file. The full taxonomy creates
files whose content is a paraphrase of an existing authoritative file, which is
how documentation goes stale. Four files draw the line at the four kinds of memory
the repository genuinely lacks: system shape, terminology, rationale, and current
state.

Consequences: `s_status.md` is the only file expected to change routinely, and it
is rewritten in place rather than appended to. Everything else changes only when
the thing it describes changes. Adding a fifth memory file needs a reason that
`MEMORY.md`, an existing memory file, or a repository file cannot already serve.

---

## 2026-08-23 — Complete taxonomy and move MEMORY.md into memory/

Context: after reviewing the Memory Bank methodology, we decided to represent all
seven taxonomy categories rather than only the four the previous entry selected.
The concern that drove that earlier choice — files whose content is a paraphrase of
an authoritative source — is answered by keeping the additional files lightweight
and routing-oriented rather than by omitting them.

Decision: `MEMORY.md` lives inside `memory/`, so the Memory Bank is one directory
with a single entry point and no root-level duplicate. All seven taxonomy
categories are represented: `a_system.md`, `c_conventions.md`, `d_glossary.md`,
`dec_log.md`, `s_status.md`, `r_references.md` and `u_environment.md`.
`c_conventions.md`, `r_references.md` and `u_environment.md` are intentionally
lightweight and primarily point to authoritative repository sources rather than
explaining anything themselves.

Rationale: this preserves the full Memory Bank taxonomy while still enforcing the
principles that made the reduced structure attractive — one home per fact,
references over duplication, progressive disclosure in the reading order, and
existing repository files as the authoritative sources of truth. A category earns
a file; it does not earn content it does not own.

Consequences: this entry supersedes the Memory Bank structure described in the
2026-08-20 entry above, which does not invalidate that entry's historical
rationale — the reasoning about paraphrase and staleness still governs how the
three added files are kept small. `MEMORY.md` is referenced as `memory/MEMORY.md`
from here on, and the three lightweight files are held to a routing-only standard:
if one starts explaining rather than pointing, the explanation belongs in its
authoritative source instead.

---

## 2026-08-24 — Permission rules kept separate from event loading

Context: M1 was the first code that had to answer "may this viewer see this
event". The check could have lived in the board page, in the module that loads
events, or in a module of its own.

Decision: [lib/permissions.ts](../lib/permissions.ts) holds `canViewEvent()` and
`canManageEvent()` as pure functions of (event, viewer).
[lib/events.ts](../lib/events.ts) loads data and calls them; it decides nothing
itself.

Rationale: every later milestone asks the same two questions from somewhere else
— the detail-page 404, host-only controls, the registration routes — and
[CLAUDE.md](../CLAUDE.md) requires a single shared answer for both pages and API
routes. Keeping the rules free of the store and the session lets them be read
against [TASKS.md](../TASKS.md) §4 on their own, and stops a route handler from
reaching a different answer than a page.

Consequences: M2 and M3 extend these functions instead of writing their own
checks, and a rule change has one place to land. Anything that needs the store
belongs in `lib/events.ts`, not here.

---

## 2026-08-24 — Board filters in the URL, applied on the server, with no `/api/events`

Context: M1 needs category and access filters. The alternatives were client-side
filtering over a fetched list, local component state, or filter values in the
query string applied during the server render.

Decision: filters live in the URL and are applied on the server to the set the
viewer is already authorised to see. No `/api/events` endpoint was added;
`BoardFilters` is a client leaf that only navigates.

Rationale: filtering in the browser would mean sending events the viewer may not
see and hiding them there — exactly the leak [TASKS.md](../TASKS.md) §1 forbids.
Applying filters after authorisation means the query string can only narrow what
the viewer could already see, never widen it. The URL also keeps the page a
Server Component, and makes a filtered board shareable and the Back button
meaningful. No M1 requirement needed an endpoint, and adding one early would have
created a second place for visibility to be enforced.

Consequences: route handlers arrive in M3, when mutations genuinely need them,
reusing `lib/permissions.ts`. If a later board feature does need an endpoint, it
goes through the same permission helpers rather than re-deriving visibility.

---

## 2026-08-26 — The detail loader returns `null`; the caller chooses the response

Context: M2 needed the detail route to answer for an event that does not exist
and for one the viewer may not see. [TASKS.md](../TASKS.md) §4 settles what the
answer is; what was open was who decides it. The loader could throw
`notFound()` itself, return a discriminated error describing which case it hit,
or return `null` and leave the response to its caller.

Decision: `getEventDetailForViewer()` in [lib/events.ts](../lib/events.ts)
returns `null` for missing and invisible alike, and the page calls `notFound()`.

Rationale: the two cases have to be indistinguishable, so collapsing them in the
loader is the honest shape — a discriminated error would invite a caller to
report which one it was. Leaving the response to the caller is what keeps the
module free of `next/navigation`, so M3's route handlers can turn the same
answer into an `ApiError` instead of a rendered page, from the same single
authorisation decision. Throwing from the loader would have forced M3 either to
re-check visibility or to write a second loader.

Consequences: the visibility check has one home for both the page and the future
routes, and this is the 2026-08-24 entry's principle — permission rules separate
from event loading — applied to a second loader rather than a new decision.
`null` now carries meaning at that boundary; a caller that treats it as "not
found" only is still correct, and a caller that leaks the difference is not.

---

## 2026-08-26 — Registration availability lives in the shared rules layer

Context: M2 had to render "register", "request a place", "withdraw", "this event
is full" and "this event has passed" correctly, which meant implementing
§4's registering and withdrawing rules for the first time. They could have gone
inline in the detail page, into a new `lib/registration.ts`, or alongside the
existing checks in [lib/permissions.ts](../lib/permissions.ts).

Decision: `getRegistrationAvailability()` joined the existing two functions in
`lib/permissions.ts`, returning a union of the states rather than a set of
booleans. The page calls it and chooses wording from
[lib/labels.ts](../lib/labels.ts); it derives nothing.

Rationale: M3 has to enforce the same rules on the server, and a page-local copy
is exactly the duplication [CLAUDE.md](../CLAUDE.md) and §10 warn about — the
question would then be answered twice and could diverge. A separate module would
have split one section of the specification across two files for no gain. The
union shape is what makes it impossible to render an action and a reason not to
act at the same time. This is also the 2026-08-24 entry's stated expectation
arriving: later milestones extend these functions rather than writing their own.

Consequences: the module is no longer strictly pure — availability reads the
clock through `isPast` to decide whether an event has started. Still no store
and no session, so the trusted-identity boundary is unmoved, but the "no I/O,
no side inputs" description it once had is not accurate any more. M3 reuses
this function rather than restating the rules.

---

## 2026-08-26 — Invite-only registration admits invited users or managers

Context: [TASKS.md](../TASKS.md) §4 is genuinely ambiguous for a host of an
invite-only event who is not on its invite list. Its action table grants hosts
"register: yes"; its registering table confirms people who were invited. The
seeded leadership offsite is exactly this case — its organizer is not among its
invited users.

Decision: for `invite` access, registration is available to an explicitly
invited user **or** to anyone `canManageEvent()` allows. A host or admin may
therefore take a place at an invite-only event without appearing on its invite
list.

Rationale: the alternative reading — that a host must add themselves to the
invite list first — makes the organizer of an event unable to attend it until
they edit it, which reads as a bug rather than a rule. Whoever may manage the
event could add themselves to that list anyway, so refusing them is a formality
with no protection behind it. This is a product decision taken where the
specification is silent, which §4 explicitly permits.

Consequences: M3's registration route must enforce the same reading, and M4's
access-mode editing should not assume the invite list is the only path in. The
availability union keeps a `not_invited` state that the current UI cannot reach:
an uninvited non-manager cannot see the event at all, so the route 404s before
availability is ever computed. It is kept deliberately — it is the negative half
of the same rule, and without it the function would answer "register" if it were
ever called without a prior visibility check. M4 makes it reachable, when hosts
can change an event's access mode under people who were already registered.

---

## 2026-08-30 — One registration row per person and event, transitioned rather than replaced

Context: M3 had to make withdrawal and re-registration work.
[TASKS.md](../TASKS.md) §4 settles the statuses — withdrawing sets `cancelled`,
and someone who withdrew may register again — but not what happens to the row.
`db.registrations` offers `remove()` as well as `update()`, so deleting and
recreating was available, as was leaving the withdrawn row alone and creating a
second one on the way back in.

Decision: a person has at most one registration per event, and it is transitioned
in place. Withdrawing updates the row to `cancelled` instead of deleting it, and
registering again revives that same row rather than adding another. A revived row
starts a new cycle, so the previous cycle's `decidedBy`, `decidedAt` and `message`
are cleared as part of the same update.

Rationale: `db.registrations.find()` is built on "at most one per event", and a
second row would break the invariant every count and lookup already assumes —
`goingCount`, the viewer's own status, the attendee list. Deleting instead of
transitioning would throw away the fact that the person was once going, which is
history a host may want and which §4 does not ask us to discard. Clearing the
carried-over fields is what makes the revived row honest: a stale decision would
show M5's queue a request as already decided when it has only just been made, and
a stale message would put words the requester wrote for the previous cycle under a
request they have not written one for.

Consequences: capacity and the attendee list stay correct across any number of
withdraw/re-register cycles without special cases. M5 reads `decidedBy`/`decidedAt`
and the message to build its queue, and can trust that anything present belongs to
the current cycle.

---

## 2026-08-30 — Mutations in a focused client leaf, with the server-rendered view as the truth

Context: M2 left the registration call to action inert and server-rendered. Making
it act needed a client boundary somewhere. `RegistrationPanel` could have become a
Client Component — its own M2 comment anticipated exactly that — or the boundary
could be pushed down to the control itself.

Decision: [components/events/RegistrationActions.tsx](../components/events/RegistrationActions.tsx)
is a small Client Component holding interaction only; `RegistrationPanel` and the
detail page stay server-rendered. After a mutation the leaf calls
`router.refresh()` so the server re-renders and becomes authoritative again, and
it does so after a failure as well as a success. The control stays busy until that
refresh has landed. No optimistic state.

Rationale: [CLAUDE.md](../CLAUDE.md) puts `"use client"` at the leaf that needs it,
and marking the panel would have pushed the whole panel and its imports across the
boundary for one `onClick`. Refreshing on failure matters as much as on success: a
refusal usually means the page it was clicked from is out of date, and the refresh
is what replaces it with the truth rather than leaving a wrong page on screen.
Staying busy through the refresh closes the window between the response arriving
and the new state rendering, in which the control would be clickable while still
showing an action the store had already moved past — a second click there sends
something the viewer has already done. Optimistic state would mean the client
predicting an authorisation outcome, which is the opposite of what this milestone
is for.

Consequences: M4's editing and publishing controls and M5's approve/reject
controls follow this shape — a focused leaf, the server re-derives and decides,
the view refreshes, the control stays busy until it has. The pattern is described
in [a_system.md](a_system.md); `PersonaSwitcher` remains the simpler example of
the same path without an authorisation step.

---

## 2026-08-30 — Withdrawal is closed by the same event-level rules that close registering

Context: [TASKS.md](../TASKS.md) §4 states the withdrawing rule without an
event-state qualifier — anyone `going` or `pending` may withdraw — while
separately closing registration on draft, cancelled and already-started events.
Whether that closure also covers withdrawal is genuinely not stated, and the
seeded fixtures reach it: Tom is `going` on a cancelled event, and Priya on one
that has passed.

Decision: withdrawal follows the same closure. `getRegistrationAvailability()`
checks the event's state before the viewer's own, so a draft, a cancelled event or
one that has already started refuses both directions, and the route inherits that
by reusing the function.

Rationale: the alternative reading needs a second, withdrawal-specific rule, and
then the same question has two implementations that can drift — the exact
duplication the 2026-08-26 entry created the shared rules layer to prevent. It is
also what the M2 screen already showed: a past event you attended reads "This event
has passed" and offers no Withdraw button, so the API agreeing with it costs
nothing and disagreeing would be a bug. Freeing a place on an event that is over or
cancelled achieves nothing anyway.

Consequences: a stale `going` row on a cancelled or past event cannot be cleared by
its owner; if that is ever wanted it is a host-side action, not a withdrawal. The
UI and the API cannot disagree about whether withdrawal is offered, because one
function answers for both. This is a product decision taken where the specification
is silent, which §4 explicitly permits.

---

## 2026-08-30 — The final-seat capacity race is accepted, not solved

Context: the registration route reads the `going` count and writes the row with
`await` points in between, because [lib/db.ts](../lib/db.ts) is async by design so
it can be swapped for a real database. Two requests for the last seat can
therefore both pass the capacity check before either writes.

Decision: M3 accepts the race and does not redesign the data layer. Two options
were considered and rejected: re-reading the count immediately before the write,
and adding a check-and-write store method that completes in one tick.

Rationale: re-reading narrows the window without closing it — there is still an
`await` in between — which is worse than leaving it alone, because it looks like a
fix and would discourage a real one. A store-level reservation would close it, but
it pushes a business rule into the storage layer that
[lib/permissions.ts](../lib/permissions.ts) exists to keep out, and it means
rewriting a supplied module that [TASKS.md](../TASKS.md) §3 says not to rebuild. In
a real database this is a constraint or a transaction, not application code, so the
honest position is to name the limitation rather than paper over it.

Consequences: the limitation is documented rather than hidden, and a later session
should not treat it as a newly discovered bug or quietly redesign the store to
"fix" it. M5 meets the same question from the other side when it enforces that a
host cannot approve past capacity, and should decide it deliberately rather than by
accident. If the store is ever swapped for a real database, this is the first thing
a constraint should cover.

---

## 2026-09-01 — Creating an event has its own route; editing one does not

Context: [TASKS.md](../TASKS.md) §5 leaves M4's creation flow open and names three
candidates — a `/events/new` page, a modal, or creating a draft immediately and
landing on its detail page. §1 separately forbids a second edit screen.

Decision: creation lives at `/events/new` and produces a `draft`, after which the
host continues on `/events/[id]` like any other event. Editing an existing event
stays on `/events/[id]`.

Rationale: the no-second-screen constraint is about *editing*, and it is met — an
event that exists is only ever edited in place. Creation is a different case,
because there is no detail page to edit until the event exists. Unlike creating a
draft up front, the route writes nothing until the host has given valid data:
that option would have to invent `startsAt` and `endsAt` for an event nobody has
described, and would leave abandoned untitled drafts behind. A modal would put
creation state on a board whose state deliberately lives in the URL, and would
give the permission no address to test —
whereas `/events/new` is checkable the way every other rule here is, by opening
it as a member and getting a 404.

Consequences: `/events/new` is the only route outside `/events/[id]` that renders
an event form, and it must stay that way; anything that edits an existing event
belongs on the detail page. Both use one `EventForm`, so a new field is added
once.

---

## 2026-09-01 — Edit mode is URL state on the detail page

Context: the detail page had to grow an editing mode without becoming a Client
Component or gaining a sibling route. The mode could have been a client
`useState` flag with the read view passed in as children, or a query parameter.

Decision: `?edit=1` on `/events/[id]`, gated on `canManageEvent()` during the
server render.

Rationale: this is the 2026-08-24 board-filters decision applied again — state in
the URL, applied on the server. It keeps the page a Server Component, so the
form's initial values come from the same render that authorises it; Cancel is a
plain link; and refresh and Back behave. Most importantly the mode is authorised
on the server rather than toggled in the browser: a member appending `?edit=1`
gets the ordinary read view, and the form is absent from the markup rather than
hidden in it.

Consequences: leaving edit mode is a navigation, and Cancel discards unsaved
input by design. A future mode on this page (M5's queue, say) should ask whether
it is URL state before reaching for a client flag.

---

## 2026-09-01 — Content, lifecycle and ownership are separate write paths

Context: M4 needed create, edit, publish and delete. Publishing is a one-field
change and could have been a `status` value accepted by the content `PATCH`.

Decision: `PATCH /api/events/[id]` edits content only. Publishing is its own
bodyless `POST /api/events/[id]/publish`. Ownership and system fields —
`status`, `accent`, `organizerId`, `coHostIds`, `invitedUserIds` — are **absent
from the shared input parser**, so no request body can reach them.

Rationale: the registrations route already established the shape — a sub-resource
route performing one authorised transition, reading no body at all — and
publishing is the same shape. Keeping it separate means the content editor holds
no lifecycle logic, and one status code keeps one meaning per endpoint. The
stronger property is structural: a field that the parser does not read cannot be
smuggled through, which is a better guarantee than a field that is read and then
validated.

Consequences: adding a host-editable field means adding it to the parser
deliberately, which is the point. Any further lifecycle transition — cancelling,
for one, which M4 did not build — gets its own route rather than a `status`
argument.

---

## 2026-09-01 — An event's accent is assigned by the server

Context: `EventRecord.accent` is required, so creation had to produce one, and the
obvious move was to let the host pick.

Decision: the server derives it when the event is created, and it is not
editable afterwards.

Rationale: an accent is a tint on the board card and date block. It is absent
from [TASKS.md](../TASKS.md) entirely, has no entry in
[lib/labels.ts](../lib/labels.ts) alongside the access modes, statuses and
categories, and the fixtures deliberately give the same category different
accents, so it encodes nothing. Decisively, it is not rendered anywhere on
`/events/[id]`: a host editing there would be choosing a colour whose effect they
cannot see on that screen. Deriving it deterministically keeps the board's
variety without adding a control, or a vocabulary entry, for a decoration.

Consequences: if accent ever gains meaning, that is the point at which it earns a
picker and a place in the product's vocabulary — not before.

---

## 2026-09-01 — Host edits never destroy a registration; deleting deliberately does

Context: [TASKS.md](../TASKS.md) §6 raises two of these without settling them —
what happens to the invite list and to existing attendees when access changes,
and what deleting an event with registrations should do. Reducing capacity below
the number already confirmed is a third, unmentioned case.

Decision: editing leaves registration rows alone. Switching away from `invite`
keeps `invitedUserIds`; switching *to* `invite` keeps every row while removing
visibility for people not on the list; lowering capacity below the `going` count
is allowed and evicts nobody, the event simply reading as full. Deleting is the
exception, and it removes the event's registrations through
`db.events.remove()` — so the UI puts a confirmation in front of it that says how
many confirmed places and pending requests go with it.

Rationale: silently cancelling somebody's confirmed place is a worse outcome than
an over-subscribed number or a temporarily invisible event, and none of these
edits is *asking* to remove anyone. Deletion is the one action whose stated
purpose is removal, so there the destruction is honest and the dialog's job is to
name it — a confirmation that undercounts what is lost is a formality rather than
a safeguard. The invite-only case is the one the 2026-08-26 entry predicted:
`not_invited` becomes reachable when a host changes access under people who are
already registered.

Consequences: a row can outlive the viewer's ability to see its event, and
re-inviting the person restores it. M5 will meet the same principle from the
other side when it decides requests, and should not assume the person behind a
pending row can still see the event they requested a place at.

---

## 2026-09-06 — The request decision is a fourth rule, returning a four-state union

Context: M5 had to answer "may this host approve or reject this request", and
that answer was needed twice — once to render the queue's buttons, once to
enforce the write. It could have lived in the queue component with the routes
re-deriving it, in each route handler, or alongside the three existing questions
in [lib/permissions.ts](../lib/permissions.ts).

Decision: `getRequestDecisionAvailability()` joined the shared rules layer, and
returns a union with four states — both decisions available, approve only,
reject only, or neither with a reason. Two exported predicates read the answer,
and the queue and both routes decide through them rather than matching on the
state themselves — the reject route additionally inspects the state to pick its
refusal wording, because capacity is never why a rejection is unavailable and
must not become the reason given for one. The function takes no user, and reads
the registration row rather than the event's access mode.

Rationale: this is the 2026-08-24 and 2026-08-26 entries applied a third time —
a rule with one home cannot let a screen offer something the API refuses. The
union shape needed more care than `RegistrationAvailability`'s, because
approving and rejecting close for *different* reasons: "full, so reject only"
and "already rejected, so approve only" are real states rather than
contradictions, and a pair of booleans would have lost the reason. Taking no
user keeps the refusal unambiguous — manageability already answers whether the
actor may act, so folding them together would give one rule two ways to say no.
Reading the row rather than the access mode is what stops a request becoming
undecidable when a host switches an `approval` event to `open` or `invite`;
keying on access would have stranded those rows forever, with `pendingCount`
reporting requests nobody could clear.

Consequences: the predicates are the only place that maps a state onto a
permitted action, so a new state has one place to be handled. The write path
follows the 2026-09-01 entry — two bodyless routes, one per transition, rather
than one endpoint taking a decision — and the roughly twelve lines of
authorise preamble they share were left duplicated rather than extracted, the
same duplication already accepted between the event and publish routes.

---

## 2026-09-06 — A rejected request stays approvable, and approval is the only decision that clears the queue

Context: [TASKS.md](../TASKS.md) §4 says a rejected person "may not re-request —
the host can still approve them from the queue", while §5 describes the queue as
showing *pending* requests. Whether rejected rows belonged in it was genuinely
open, and the answer decided two further things: whether rejecting needs a
confirmation, and what a host can do about somebody already confirmed.

Decision: the queue keeps rejected requests in a group of their own, offering
approval and nothing else. Rejecting has no confirmation dialog. Approving is
the only decision that takes a row out of the queue — a requester withdrawing
also removes theirs — and there is no host action that takes a confirmed place
back.

Rationale: §4 is the authoritative rules section and states the rejected case
outright, and the product had already shipped that promise to users — the note a
rejected person reads says a host can still approve them. A queue of pending
rows only would have contradicted a sentence the app was already displaying.
Because a host can undo a rejection, rejecting is reversible, and a
confirmation in front of a reversible action is ceremony; deletion earns its
dialog by being irreversible, this does not. Rejecting an already-rejected row
is refused rather than re-stamped, since it would change nothing. Removing a
confirmed attendee was deliberately not built: it is not a third decision on a
request but a different capability — attendee management — and inventing it
inside M5 would have meant deciding, with no specification, whether the place is
freed, whether the person may return, and what they are told.

Consequences: `going` is terminal as far as the queue is concerned, and a host
who approves somebody by mistake has no in-product way back. If that is ever
wanted it is a new capability with its own rules, not another button on this
row. See "Deliberately absent" in [s_status.md](s_status.md).

---

## 2026-09-06 — Decisions close with registration, and capacity closes only approving

Context: §4 closes registration on a draft, a cancelled event and one that has
already started, and separately forbids a host to approve past capacity. It says
nothing about whether those closures also stop a host *deciding* a request that
already exists.

Decision: a draft, a cancelled event or one that has started refuses both
decisions, and the queue renders its rows read-only with the reason. Capacity
closes approving alone: a full `approval` event keeps taking requests, keeps
accepting a rejection, and refuses approval — including for a rejected row,
which stays un-approvable until a seat frees.

Rationale: this is the 2026-08-30 withdrawal entry applied to the other side of
the same table. The alternative reading needs a second, decision-specific
closure rule, and then the same question has two implementations that can drift
— which is what the shared rules layer exists to prevent. Giving somebody a
place at an event that is over or cancelled achieves nothing anyway. Capacity is
deliberately asymmetric because it is a constraint on *admitting* people:
refusing a request is exactly what a host of a full event needs to be able to
do, and blocking that would leave the queue unclearable.

Consequences: a request left pending on a cancelled or already-started event can
no longer be decided by anyone, which is the accepted cost — no cleanup
behaviour was added. M5 also met the final-seat race from the host's side and
left it unsolved, as the 2026-08-30 entry anticipated: the check and the write
are still separated by an `await`, and no transaction, lock or version field was
introduced. It remains a named limitation rather than a bug to rediscover.

---

## 2026-09-06 — The queue's data is built only for managers, and a stale requester is flagged rather than resolved

Context: the queue exposes things no ordinary viewer should have — who asked to
come, and what they wrote. Separately, the 2026-09-01 entry predicted that a
registration can outlive its author's ability to see the event, and M5 was the
milestone that had to face it.

Decision: [lib/events.ts](../lib/events.ts) fills the queue's rows only when the
viewer may manage the event, and hands everyone else an empty array. A request
whose author can no longer see the event stays in the queue, stays fully
actionable, and says so on the row; it is not hidden, not auto-rejected, and the
invite list is not touched on their behalf.

Rationale: gating the render would have been enough for the page that exists
today, but not assembling the data at all is a guarantee rather than a habit — a
future caller that forgets to gate has nothing to leak. On the stale requester,
hiding the row would leave `pendingCount` describing requests the host cannot
see, and auto-rejecting would destroy somebody's request as a side effect of an
unrelated edit, which is the exact inversion of this log's 2026-09-01 principle
that host edits never destroy a registration. Adding them to the invite list
instead would be invitation management, a stretch goal, and would quietly widen
who can see the event.

Consequences: an empty `requests` array means "nothing to decide, or not yours
to decide", and `viewerCanManage` is what distinguishes them. Approving somebody
who has lost visibility makes them `going` without restoring their access —
accepted, and stated on the row itself, with re-inviting them the way to fix it.

---

## 2026-09-16 — The UI is Hebrew and RTL; the domain stays English

Context: the board was built in English, left to right. Localizing it raised a
question the brief does not answer — how far the translation goes. Stored
values, the API contract and the query string are all readable text too, and
translating them was a coherent option.

Decision: the translation stops at the display layer.
[app/layout.tsx](../app/layout.tsx) sets `lang="he"` and `dir="rtl"` once, Rubik
becomes the interface font, and [lib/labels.ts](../lib/labels.ts) maps every
domain value to its Hebrew word. Every stored value, union member,
query-parameter value and `ApiError` `code` keeps its English identifier.
Direction-sensitive CSS became logical properties rather than a mirrored
stylesheet, and anything a person wrote is rendered `dir="auto"`.

Rationale: a translated enum would have to change [lib/types.ts](../lib/types.ts),
the store, the permission rules and the API contract at once, so a presentation
change would become a domain change — the opposite of the separation the shared
rules layer exists to keep. It would also make the query string and every rule
bilingual, with no reader better off. Logical properties mean one stylesheet
serves either direction, so the mirroring is done by `dir` rather than
maintained by hand.

Consequences: `/`, `/styleguide` and the fixtures stayed English, which is
deliberate and is why mixed-direction content is the normal case here rather
than an edge case. Hebrew's dual number means counted phrases cannot be
interpolated and go through helpers. [lib/date.ts](../lib/date.ts) keeps the
wording of dates, durations and relative days rather than routing it through
`lib/labels.ts`. The placement rule for `dir="auto"` — on the text run, never on
a layout wrapper — is a convention rather than a decision, and lives in
[a_system.md](a_system.md).

---

## 2026-09-14 — Persistence is SQL Server through hand-written statements, behind the existing store contract

Context: M6 had to replace the in-memory store with a real database without
changing the product's behaviour or its API contracts ([TASKS.md](../TASKS.md)
§5). The organization's target is SQL Server, reached today through an Azure SQL
development database that also accepts every newer construct. The open choices
were the access layer — an ORM, a query builder, or the driver with
hand-written statements — and how much of the existing store contract to keep.

Decision: SQL Server through the `mssql` driver, with every application
statement written by hand under [lib/data/](../lib/data/) — migration DDL has
its own home in `migrations/` — and no ORM. [lib/db.ts](../lib/db.ts) keeps its
role and its contract as the one persistence boundary product code imports; it
holds no SQL itself, and it goes on generating entity ids and record stamps at
runtime. Every timestamp stays application-side; none is generated by the
database. Compatibility with the SQL Server target is an architectural
constraint on what may be written, not an afterthought:
[docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md)
is the contract, and it is statically enforced.

Rationale: the runtime available cannot prove compatibility, because it accepts
more than the target does — so the guarantee has to be a guard over the SQL we
write, and a guard can only judge statements it can see whole. An ORM would
generate its SQL out of sight of that guard and choose constructs on our behalf.
Keeping the store contract is what let the move happen without redesigning the
product: the domain model and the rules in
[lib/permissions.ts](../lib/permissions.ts) did not change, and the pages and
routes kept their shape. They did still need changes — where concurrency
semantics moved, and where code had relied on the old store's ordering or
behaviour — but those were changes at the boundary, not to the product, and the
driver stayed out of product code.

Consequences: every new query is hand-written, reviewed against the
compatibility contract, and placed where `check:tsql` scans it. The detailed
rules — the feature floor, rejected constructs, object ownership — live in the
compatibility document and are not restated in this log. Later milestones that
need schema changes add migrations rather than altering tables by hand.

---

## 2026-09-14 — Reset is a CLI command; the HTTP reset endpoint was removed

Context: the supplied starter reset the in-memory data through
`POST /api/dev/reset`, guarded only by refusing production builds. Once the data
lived in a shared organizational database, a reset became a destructive
operation against tables that persist, reached with an account holding far more
permission than the project needs. The endpoint could have been reimplemented
against SQL behind a stronger guard, or removed.

Decision: the endpoint was deleted rather than reimplemented, and reset is a
CLI command only. It needs two independent conditions — a non-production
environment, and an explicit opt-in supplied at the moment of the reset — and
the opt-in may not be stored in the local env file.

Rationale: the guard that matters is intent stated at the time of the action,
and a web request cannot state it: anything a request could carry, a page, a
script or a stray `curl` could carry too. The application has no authentication
at all — identity is a persona cookie by design — so there is no boundary behind
which an HTTP reset could safely sit. An opt-in parked in a file would
pre-authorise every future reset and turn the guard into a one-time setup step.
Nothing in the product called the endpoint; every reference to it was prose.

Consequences: restoring the fixtures means running the command deliberately,
with the dev server stopped. Application code must not depend on the
administration tooling, and lint rejects static imports of it from application
code. The workflow itself is in [README.md](../README.md) "The database", not
here.

---

## 2026-09-15 — Capacity is held by a seat-claim protocol; supersedes the accepted final-seat race

Context: the 2026-08-30 entry "The final-seat capacity race is accepted, not
solved" left two registrations able to take the last seat, and expected that in
a real database this would be closed by "a constraint or a transaction". The
2026-09-06 entry "Decisions close with registration, and capacity closes only
approving" recorded that M5 left the same race open for approvals. M6
introduced the database, and a constraint turned out not to be available: "the
`going` count never exceeds capacity" spans rows and two tables, which no
`CHECK` can express.

Decision: capacity correctness is a transaction protocol, implemented once in
[lib/data/seats.ts](../lib/data/seats.ts). At application runtime only its two
operations — claiming a seat and approving a request — may produce `going`.
Each locks the event row, re-reads the event, the `going` count and the
registration inside the transaction, re-runs the existing rule from
[lib/permissions.ts](../lib/permissions.ts), and writes with the status it read
as a compare-and-set predicate before committing. Writes that cannot raise the
count stay compare-and-set transitions that do not take the event-row seat
lock. The store's generic registration writes were narrowed, at the type level,
so they cannot grant a place. **This entry supersedes the 2026-08-30 decision to
accept the race, and the part of the 2026-09-06 entry's consequences that kept
it open;** both are left as written.

Rationale: the 2026-08-30 entry rejected a store-level reservation because it
would push a business rule into the storage layer that `lib/permissions.ts`
exists to keep out. Re-running the same pure function under the lock answers
that objection rather than overriding it — the rule still has one
implementation, now checked twice: once by the route for the message the caller
sees, once inside the transaction for what is true. Nothing is restated in
T-SQL. Re-reading without a lock, the other option that entry rejected, would
still have left a window; the lock is what closes it.

Consequences: a future runtime write that sets `going` outside `seats.ts`
breaks the invariant, and nothing in the database will catch it — the protocol,
not a constraint, is the guarantee, which [a_system.md](a_system.md) states as a
boundary. An application transaction that locks both an event and rows that
reference it acquires the event side first, so lock order is deterministic;
writes that never touch the event row, such as withdrawing, are unaffected. Seat
claims for one event serialize. A host lowering capacity below attendance is
still allowed and still evicts nobody, so an over-capacity event remains
possible; what the protocol prevents is a seat-taking write adding to it.

---

## 2026-09-28 — Cancelling is a terminal `published → cancelled` transition, open only before the event starts

Context: M7 asked for cancellation as a lifecycle transition separate from
deletion, and the 2026-09-01 entry "Content, lifecycle and ownership are
separate write paths" had already settled that it gets its own route.
[TASKS.md](../TASKS.md) §4 closes registration on a `cancelled` event but does
not say when an event may be cancelled, or whether cancelling can be undone.

Decision: hosts and admins — `canManageEvent()` — may cancel a published event
that has not started yet, and nothing else. Whether the event may be cancelled
is its own rule, `getCancellationAvailability()` in
[lib/permissions.ts](../lib/permissions.ts); it takes no user, and the route and
the detail page both call it. The transition is terminal: there is no restore,
and nothing moves an event out of `cancelled`. A cancelled event stays editable
and deletable, and because `PATCH` cannot reach `status`, editing it — its
`startsAt` included — never restores it.

Rationale: a draft has no audience that could be told it was cancelled, and
deleting it is the honest action; an event that has started has nothing left to
call off. Terminal avoids inventing restore semantics before anything needs
them — what reopens, and against which capacity. Keeping availability apart from
manageability follows the 2026-09-06 entry on request decisions: whether this
person may act and whether this event can be acted on are two answers, so a
refusal has one reason.

Consequences: restoring a cancelled event would be a new transition and route,
and an entry superseding this one. The compare-and-set on `published` guards the
transition, so two cancels of one event cannot both succeed; the start-time
check runs before the write, against the application clock, on what the request
read. No cancellation-specific locked transaction was added for the narrow case
where the start passes, or a concurrent edit moves `startsAt`, between that
check and the write: the result — a cancelled event with a past `startsAt` — is
already a valid state, because a cancelled event may be edited to any date. It
is not a defect to fix. Cancelling takes no seat lock; a seat claim that locks
the row afterwards re-reads `cancelled` and refuses.

---

## 2026-09-28 — Cancelling rewrites no registration; the event's status closes everything

Context: M7 required deciding what happens to existing registrations when an
event is cancelled. The options were to delete them, to set every one to the
registration status `cancelled`, or to leave them as they were.

Decision: cancelling writes the event row and nothing else. Every registration
keeps its status as a factual record of who was going, waiting or turned down.
The event's `cancelled` status is what closes registering, withdrawing,
approving and rejecting, through `getRegistrationAvailability()` and
`getRequestDecisionAvailability()`, which already closed on it — no new rule was
written. No cancellation metadata was added, and M7 needed no schema change or
migration.

Rationale: a `cancelled` registration already means that the person withdrew
([d_glossary.md](d_glossary.md)). Setting every row to it would make "they
withdrew" and "the event was called off" indistinguishable on the row, and lose
who had actually been coming. Deleting would lose that record for good, and
deletion is already the one event action whose purpose is removal — the
2026-09-01 entry "Host edits never destroy a registration; deleting deliberately
does". Reusing the existing closures keeps one implementation of each rule, as
the 2026-08-30 entry on withdrawal intended.

Consequences: a cancelled event keeps its `going` count, which the screens show
as a fact rather than as availability. Its `going` rows cannot be withdrawn and
its pending requests cannot be decided — the consequences the 2026-08-30 and
2026-09-06 entries named, now reachable through the product. Deleting a
cancelled event still removes its registrations. Recording who cancelled, when
or why would need a migration and a decision of its own.

---

## 2026-09-30 — Removing is its own `removed` status, and the current access mode decides the way back

Context: M8 asked hosts and admins to be able to take back a confirmed place,
as a capability separate from rejecting a request, and to decide what state
results and whether the person may return. The 2026-09-06 entry "A rejected
request stays approvable, and approval is the only decision that clears the
queue" had deliberately left this unbuilt, noting that a host who approves
somebody by mistake had no in-product way back.

Decision: removing moves a `going` registration to a new status, `removed`,
added to the schema by `migrations/0002_add_removed_registration_status.sql`,
which re-creates the status `CHECK` under its existing name. A host may restore
a removed attendee, `removed → going`. While the event's access is `approval`
or `invite`, a removed person may not register again on their own —
`getRegistrationAvailability()` answers `removed` — so restoring is the only way
back. On an `open` event both removing and restoring are closed, and a removed
person registers again through the ordinary flow under its ordinary closures.
Both actions close on a draft, a cancelled event and one that has started.

Rationale: `cancelled` already means the person withdrew
([d_glossary.md](d_glossary.md)), and it lets them register again. `rejected`
belongs to request decisions and would put the row in the approval queue.
Deleting the row is ruled out by the 2026-08-30 entry "One registration row per
person and event, transitioned rather than replaced". A value of its own keeps
each meaning on the row, and lets self-registration be refused in one place. An
`open` event admits anyone, so a host has no say over who attends it; letting
the current mode decide gives each mode exactly one way back.

Consequences: the 2026-09-06 entry stands for the queue — `going` is still
terminal there — but a confirmed place on an `approval` or `invite` event now
has an in-product way back, through the attendee list rather than the queue.
Switching an event to `open` changes what a removed row allows: the person may
then register again on their own. Migration 0002 is the first schema change
since M6, and `0001` was not edited.

---

## 2026-09-30 — A manager's place is not removable, and removing never touches an invitation

Context: removing raised two questions the specification does not answer:
whether a host may remove somebody who may manage the event themselves, and
what removing does to that person's invitation on an invite-only event.

Decision: `getAttendeeRemovalAvailability()` takes the target as well as the
row, and refuses when the target may manage the event — the caller, another
host or an admin alike. The route answers that with a 409, not a 403: the
caller may remove people, just not this one. Removing and restoring write the
registration row alone; the invite list is never changed. Restoring therefore
gives a place, not visibility, and a removed person who has lost sight of the
event — after an access change — is flagged on their row (`attendeeCanView`)
and stays restorable. The host's rows are built by
[lib/events.ts](../lib/events.ts) only for a viewer who may manage the event.

Rationale: somebody who may manage the event steps back out by withdrawing,
through the same flow as any other participant, rather than through attendee
removal — and that includes a host removing themselves. An invitation is a
separate relationship from a registration — the 2026-09-01 entry already keeps
the two independent across edits — and M8 deliberately left invitations alone,
revoking none on removal. Flagging rather than resolving a lost-visibility
row, and building the data only for managers, are the 2026-09-06 entry "The
queue's data is built only for managers, and a stale requester is flagged rather
than resolved" applied to the attendee list.

Consequences: a removed attendee on an invite-only event still sees the event,
and sees that they were removed. Changing who is invited — including fixing a
restored person who cannot see the event — is left to M9, invitation
management.

---

## 2026-09-30 — Restoring is a seat claim that resumes the removed cycle; removing is a lock-free compare-and-set

Context: one of the two new transitions lowers the `going` count and the other
raises it, and the 2026-09-15 entry "Capacity is held by a seat-claim protocol;
supersedes the accepted final-seat race" requires every write that can raise it
to go through [lib/data/seats.ts](../lib/data/seats.ts). Separately, a
registration carries the previous request's `message`, `decidedBy` and
`decidedAt`, and each transition had to decide what to do with them.

Decision: removing is an expected-status write from `going` with no event-row
seat lock, like withdrawing and rejecting. Restoring is the third seat claim,
beside registering and approving: `db.registrations.restore` locks the event
row, re-counts, re-runs `getAttendeeRestoreAvailability()` and writes only if
the row is still `removed`. Both change the status and refresh `updatedAt`, and
leave `message`, `decidedBy` and `decidedAt` as they were, so a restored person
returns to the cycle they were removed from with its record intact. A removed
person registering again on an `open` event goes through `claimSeat` instead,
which treats the row as revived and starts a new cycle.
Removing asks for confirmation; restoring does not.

Rationale: an operation that can only free a seat cannot overfill an event, so
it needs no lock; the compare-and-set is what stops it acting on a row that
moved. Restoring can take the last seat, so it is held to the same protocol and
re-runs the same rule the route ran. Restoring undoes a removal — the request
that got the person in was already decided — whereas registering again is the
person asking afresh, which is what the 2026-08-30 entry means by a new cycle.
Removing earns a confirmation because undoing it depends on a seat still being
free when the host changes their mind. Restoring
has none, consistent with the 2026-09-06 entry's view that a confirmation in
front of a reversible action is ceremony.

Consequences: three paths now produce `going` — `claimSeat`, `approve` and
`restore` — and `RegistrationUpdate` still cannot express it. Nothing records
who removed someone, when or why, beyond the row's `updatedAt`.

---

## 2026-10-05 — An invitation grants visibility only; revoking leaves the registration as it is

Context: M9 asked hosts and admins to invite people and revoke invitations, and
to decide what revoking does to an existing registration, whatever its status.
Three earlier entries had already pointed here: the 2026-09-01 entry "Host edits
never destroy a registration; deleting deliberately does" and the 2026-09-06
entry "The queue's data is built only for managers, and a stale requester is
flagged rather than resolved" named re-inviting as the fix for a person who
lost sight of an event, and the 2026-09-30 entry "A manager's place is not
removable, and removing never touches an invitation" left changing who is
invited to M9.

Decision: inviting writes the invite row and nothing else — no registration is
created, and the person registers through the ordinary flow like anyone else
who can see the event. Revoking deletes the invite row and nothing else: the
person's registration keeps whatever status it had, and a `going` place keeps
counting against capacity. Capacity plays no part in either action. A confirmed
attendee who can no longer see the event is flagged on the host's attendee list
(`attendeeCanView`, now carried by `going` rows as well as `removed` ones); the
mismatch is shown, not resolved.

Rationale: an invitation answers "may this person see the event", a
registration answers "where does this person stand at it", and the 2026-09-01
entry already keeps the two independent across edits. Cancelling or removing
somebody's place as a side effect of revoking would turn revoking into a second,
unsignalled removal, when removal is its own capability with its own rule and
its own confirmation. Flagging rather than resolving is the 2026-09-06 stance,
applied to the attendee list's `going` rows.

Consequences: the trade-off is a person who holds a place at an event they
cannot see. They keep their seat and it counts; they cannot withdraw on their
own, because the registrations route answers an event they may not see with a
404. While the event has neither started nor been cancelled, a host can still
free the seat — by removing them, or by giving their sight of the event back
(re-inviting them, or moving the event off `invite`) so they can withdraw.
Once the event has started or been
cancelled, withdrawing, removing and inviting are all closed while revoking
stays open, so nothing short of deleting the event frees the place. Accepted
and named, not solved. The fix the earlier
entries predicted now exists: inviting a removed or restored person who lost
sight of the event gives their access back, while inviting is open.

---

## 2026-10-05 — Who may be invited, and when the invite list may change

Context: the specification left open who may be invited, and whether the list
may be managed while access is not `invite`, or while the event is a draft,
cancelled or has started.

Decision: any existing user who may not manage the event may be invited;
someone who may — a host, a co-host or an admin — is refused as a target, and
someone already on the list cannot be added twice. The list changes only while
the event's access is `invite`. On any other access it is **dormant**: its rows
are kept exactly as they were, read-only — neither inviting nor revoking is
open — and they count again if the event goes back to `invite`. Inviting is
open on a draft and closes once the event is cancelled or has started.
Revoking ignores the lifecycle: it stays open on a cancelled event and on one
that has started. The rules are `getInvitationListAvailability()`,
`getInvitationAvailability()` and `getInvitationRevocationAvailability()` in
[lib/permissions.ts](../lib/permissions.ts).

Rationale: a manager already sees the event, and the 2026-08-26 entry "Invite-only
registration admits invited users or managers" already lets them register
without being on the list, so inviting them would mean nothing. A list on an
event that is not invite-only decides nothing; keeping it untouched is what lets
switching back to `invite` restore the access it described, which the 2026-09-01
entry's "switching away from `invite` keeps `invitedUserIds`" anticipated. A
draft is invisible to invitees anyway, so building its list there widens nothing
until it is published. Inviting someone to a cancelled or started event only
shows them something they can no longer join; revoking only narrows who can see
the event, and a host may still need to take access to a confidential event back
afterwards.

Consequences: a dormant list cannot be pruned until the event is invite-only
again. An invitation revoked after the event started or was cancelled cannot be
given back, and the revoke confirmation says so in that case. Inviting happens
on the detail page only, never as part of creating an event.

---

## 2026-10-05 — Invitations are written one person at a time under the event-row lock; inviting several is a sequence of those writes

Context: an event's invite list was only ever written whole — on create, on
delete, and through `db.events.update`, which replaces the list when a patch
names it. M9 also had to keep a change to the list safe against a concurrent
registration: the seat protocol locks the event row, but the invite rows are
read by a separate statement that the lock does not itself cover.

Decision: each change is one `(event, person)` row, addressed by that pair —
`POST` and `DELETE` on `/api/events/[id]/invitations/[userId]`, with no body and
`[userId]` as the target, never the actor. `db.events.invite` and
`db.events.revokeInvitation` lock the event row with the seat claim's own
statement, read the event and its invite list under that lock, re-run the same
rule the route ran, and write one row. They are not seat claims: they write no
registration and read no count. A duplicate key on the invite row is answered
as "already invited", and a revoke that deletes nothing as "not invited". The
whole-list replacement in `db.events.update` is not used. Inviting several
people at once is a picker in the UI that sends one such request per person,
in sequence, best effort: a refusal for one does not stop or undo the others,
and one summary reports how many went through.

Rationale: replacing the whole list would let two hosts overwrite each other's
changes. Sharing the event-row lock is what closes the concurrency question: a
seat claim holds that lock while it reads the invite list, and every invitation
write must take the same lock first, so the list a claim decides on cannot
change before it commits. Per-person requests keep one authorisation path and
one rule check for every person, whether one is invited or ten; sequential
rather than parallel, because the requests would queue on the same row lock
anyway.

Consequences: inviting several people costs one round trip each and is not
atomic — a partial success is a normal outcome, reported as one. Invitation
writes serialize with seat claims on the same event. An invitation row carries
no id and no timestamp, so nothing records who invited whom or when, and
nothing notifies the person. No schema change was needed.

---

## 2026-10-05 — The invite list is built only for managers, an invitee included

Context: the list says who else was asked to a confidential event, and the
specification left open whether invitees can see each other.

Decision: [lib/events.ts](../lib/events.ts) builds the detail screen's
`invitations` only when the viewer may manage the event, and leaves it `null`
for everyone else, an invitee included. The people who may be added are worked
out there too, by the same rule the route runs, so the screen derives nothing
and offers nobody the server would refuse — though the route re-checks
regardless.

Rationale: this is the 2026-09-06 entry "The queue's data is built only for
managers, and a stale requester is flagged rather than resolved" applied to the
invite list: data that is never assembled cannot leak through a caller that
forgets to gate it. It is `null` rather than the queue's empty array because an
empty list means something to a host — it is where inviting starts — so "not
yours" and "nobody yet" must be told apart.

Consequences: invitees cannot see who else is invited. What an ordinary viewer
of an invite-only event sees is unchanged — the event and who is going, nothing
about the list.

---

## 2026-10-20 — A share link is the event's canonical URL and grants nothing

Context: [TASKS.md](../TASKS.md) M10 left open whether a share link uses the
event id, a token, a slug or a separate record, how holding one interacts with
visibility, and whether links can be revoked or regenerated.

Decision: the share link is the event's own page, `/events/[id]`, on the
configured origin, built only by `buildEventShareUrl()` in
[lib/shareLinks.ts](../lib/shareLinks.ts). No token, no slug, no record and no
schema change. Opening it is answered by `canViewEvent()` exactly as typing the
address would be.

Rationale: a link that grants nothing cannot weaken invite-only visibility, which
M10 required — an invite-only event stays a 404 for anyone not on its list, and
registration reached through the link obeys every ordinary rule because it *is*
the ordinary page. A token or a record would have been something else to store,
revoke and regenerate, with no access of its own to justify it. The reasoning is
in the header of [lib/shareLinks.ts](../lib/shareLinks.ts).

Consequences: there is nothing to revoke or regenerate; changing who can see the
event is the access mode and the invite list, as before. A member who copies the
address bar has the same URL with the same access, so the copy action is not an
authorisation boundary. Sharing cannot admit anyone who cannot already see the
event.

---

## 2026-10-20 — Absolute links come from `EVENTS_APP_BASE_URL`, never the request

Context: a share link is absolute — it is copied or mailed somewhere else — so
the application needs its own origin, and a request's `Host` header is whatever
the caller sent.

Decision: `buildEventShareUrl()` reads the server-only `EVENTS_APP_BASE_URL` and
accepts only a bare `http`/`https` origin. When it is missing or unusable the
result is `null` rather than a throw: the detail page shows that sharing is
unavailable and the share-email route answers 503. Nothing falls back to the
request's own host.

Rationale: a URL built from `Host` and mailed under the product's name would carry
an attacker's hostname. Sharing is one optional host tool, unlike the database,
which every page needs — so a missing value should cost the host that tool, not
the whole detail page. See the header of [lib/shareLinks.ts](../lib/shareLinks.ts)
and [.env.example](../.env.example).

Consequences: moving the deployment means changing one variable. Every
deployment that offers sharing has to set it.

---

## 2026-10-20 — Email goes only to people who can already see the event, and sharing has its own lifecycle rule

Context: M10 added emailing the link. Who may receive it, and when sharing is
offered at all, were not covered by [TASKS.md](../TASKS.md) §4.

Decision: the recipients are every user `canViewEvent()` admits, minus the
sender, built by [lib/events.ts](../lib/events.ts) as `shareRecipients` only for
a viewer who may manage the event and `null` for everyone else. The route asks
every question again before it sends. `getSharingAvailability()` in
[lib/permissions.ts](../lib/permissions.ts) closes sharing on a draft, a
cancelled event and one that has started, and takes only the event; who may
share is `canManageEvent()`. It is a separate function from
`getCancellationAvailability()`, although the two give the same answer today.

Rationale: the email grants nothing, so sending it to someone who cannot see the
event would only lead them to a 404. A draft is invisible to every recipient,
and a cancelled or started event is closed to registration, so there is nothing
worth sending.
Built only for managers for the reason of the 2026-10-05 entry "The invite list
is built only for managers, an invitee included". Sharing and cancelling are
different questions that happen to agree; one changing should not quietly
change the other.

Consequences: sharing is not a way to invite. On an invite-only event, getting
someone the link means inviting them first (M9). Moving a published event's
start back into the future makes it shareable again.

---

## 2026-10-20 — Email uses the organization's transport and template conventions, behind a route handler, one recipient per request

Context: the organization has a reference email implementation — a transport, a
template shell for Outlook 2016 and a sender identity — which reached its sends
through a Server Action. This repository's convention is route handlers. The
organizational sender values were not known.

Decision: the transport, template shell, palette and image convention are
adopted from the reference, with the deliberate differences recorded in the
headers of [lib/services/emailService.ts](../lib/services/emailService.ts),
[emails/BaseEmail/](../emails/BaseEmail/) and
[scripts/base64convertor.mts](../scripts/base64convertor.mts); the entry point
is a route handler, `POST /api/events/[id]/share-emails/[userId]`, with no
body. The sender is the Events Board system, configured through
`EVENTS_MAIL_SENDER_NAME`, `EVENTS_MAIL_SENDER_EMAIL` and
`EVENTS_MAIL_SYSTEM_ID` with no default; the host is named only in the text.
One recipient per request, sent in sequence, best effort, with no automatic
retry. Clients receive only short, fixed messages.

Rationale: the Server Action was how the reference was called, not part of its
email convention, and a route handler keeps the authorisation boundary one
obvious layer, as [CLAUDE.md](../CLAUDE.md) requires. Per-person requests are the
2026-10-05 invitation pattern: each send is authorised on its own and each result
maps to one person. No retry, because a send that timed out may still have been
delivered. Configuration rather than values written into the code, because the
organization assigns them and they were not yet known; and no default, so an
unconfigured server refuses rather than sending under an identity that is not
its own. Fixed messages, because the mail service's response is not the
client's to see. The details are in the headers of the route and
[lib/services/emailService.ts](../lib/services/emailService.ts).

Consequences: a batch can partly succeed, and is reported that way. Sending is
refused as "not configured" until all four mail variables are present and pass
`sendMail()`'s checks: each is non-empty, the sender address is a plausible
email address, and the system id is a whole number. Nothing checks that
`MAIL_SERVICE_URL` is a well-formed URL. The email templates are the one place
outside the app's styling rules — see [CLAUDE.md](../CLAUDE.md). Real delivery
and Outlook rendering are unverified; see [s_status.md](s_status.md).

---

## 2026-10-22 — The workshop pages are retired, and `/` redirects to the board

Context: two pages had outlived the workshop the repository started as — the
English "Start here" page at `/`, describing what was supplied and what was left
to build, and `/styleguide`, rendering the component kit with hand-written
props. Neither was part of the product. M11 will redesign the interface against
an external Style Guide, and later pre-M11 branches change the props and
meaning of components `/styleguide` rendered. The options were to keep the
pages, translate them, or retire them; and, for `/`, to render the board there,
redirect, or leave it a 404.

Decision: both pages are deleted. `/` keeps a page, `app/page.tsx`, whose only
job is `redirect("/events")`, a temporary (307) redirect. The top bar's brand
link points to `/events`, and its nav keeps one entry, the board. The components
and types that no page uses once `/styleguide` is gone — `SegmentedControl`,
`Spinner`, `Radio`, `CardFooter` and `BadgeVariant` — are kept.

Rationale: keeping or translating the pages meant maintaining a description of
a finished workshop and mirroring every later component change into a page the
external Style Guide replaces, development use included. A redirect keeps the
board at a single canonical URL, `/events`, where rendering it at `/` too would
give it two; and `/` is the address people type, so it should not be a 404. A
308 is cached by browsers indefinitely, so if M11 ever gives `/` a page of its
own, anyone who had seen the redirect would never reach it; a 307 costs the
same single extra request without that risk. The redirect lives in
`app/page.tsx` rather than in a `next.config` `redirects()` or a proxy because
every other route is decided under `app/`, and the project has neither of the
others — adding one for a single path would create a second place routes are
defined. Its cost is that the root layout still runs, reading the session and
the persona list, before the redirect is sent; that is negligible. The unused
components stay because removing pages is not a decision about the kit: whether
each is kept, adapted, replaced or removed depends on the Style Guide, and
[TASKS.md](../TASKS.md) §5 "M11 — System redesign" records that review.

Consequences: there is no in-app page that renders every component; the
`components/` directories are the reference until the Style Guide arrives, as
[CLAUDE.md](../CLAUDE.md) says. Some kit exports are now rendered by no page —
intended, until M11. `/styleguide` answers 404. The 2026-09-16 entry "The UI is
Hebrew and RTL; the domain stays English" notes that `/` and `/styleguide`
stayed English; that part no longer describes the app, but the seeded fixtures
are still English, so mixed-direction content remains the normal case.

---

## 2026-10-22 — The top bar has no separate nav; the brand is its only link

Context: the entry above, "The workshop pages are retired, and `/` redirects to
the board", left the top bar's nav with one entry, the board. That entry and the
brand beside it now led to the same place, `/events`.

Decision: the nav is removed. The brand — the "E" mark and the product name — is
the top bar's only link, to `/events`. `NavLink`, the client component that
highlighted the current nav entry, its styles in `AppShell.module.css`, and the
two labels only the nav used are deleted; the brand takes over the nav's job of
pushing the persona switcher to the far end of the bar. This refines the entry
above, which said the nav keeps one entry.

Rationale: two links to one destination, side by side, are one link too many,
and a nav with a single entry has nothing to navigate between. `NavLink` is
deleted rather than kept, unlike the kit components that entry retained,
because it is app-frame code with no other consumer, not part of the
`components/ui/` kit whose future M11 decides.

Consequences: the top bar has no navigation landmark and no active-route
highlight. If a second top-level destination is added, the nav comes back with
it — whether as a restored `NavLink` or in whatever form the M11 redesign sets.

---

## 2026-10-25 — A rejected person may register again on an `open` event, and is told why

Context: the 2026-09-06 entry "A rejected request stays approvable, and
approval is the only decision that clears the queue" applied
[TASKS.md](../TASKS.md) §4 — a rejected person "may not re-request" — on every
access mode. On an `open` event that left someone locked out of an event that
admits anyone, while a removed person in the same position could already come
back (the 2026-09-30 entry "Removing is its own `removed` status, and the
current access mode decides the way back"). Change 9 of the pre-M11
stabilization asked for the same exception for `rejected`.

Decision: `getRegistrationAvailability()` closes a `rejected` row only while
the event's access is not `open`. On an `open` event the row falls through to
the ordinary checks — capacity included — and registering revives it through
`claimSeat` as a new cycle: `rejected → going` on the same row, with the
previous message and decision fields cleared. On `approval` and `invite` it
stays closed, and a host may still approve it from the queue on any access
mode. Changing the access mode registers nobody. The registration panel keeps
the "לא אושר" badge and the normal register action, and replaces the normal
note with one that explains the event is now open, as `REMOVED_REOPENED_NOTE`
does for a removed person; the board card shows the badge alone.

Rationale: the refusal exists so a person cannot override a host's decision
about who gets in, and an `open` event has no such decision — the same
reasoning as the removed exception, so the two now read alike. Reusing
`claimSeat` keeps one row per person and event and keeps the seat protocol the
only path to `going`. The badge is kept because it is the person's true status
until they register; the note is what stops it contradicting the button. The
history was not preserved separately: a revived row is a new cycle everywhere
else, and nothing in the product reads the old decision once it is overtaken.

Consequences: if the person registers and the event later returns to
`approval`, nothing remembers the rejection — after withdrawing they may request
again. A host approving the row while the person registers is two seat claims
on the same event lock: whichever runs second re-reads the row as `going` and
its rule refuses it, so the loser gets a 409 through that refusal ("already
registered" for the person, "nothing left to decide" for the host), not through
the stale-write outcome. This refines the 2026-09-06 entry; it does not
supersede it.

---

## 2026-10-25 — An event's dates lock once it has started or been cancelled, and a new start must be in the future

Context: changes 5 and 8 of the pre-M11 stabilization asked that no event be
scheduled in the past and that an event which has happened or been called off
keep its dates. Until then the only date rule was end-after-start, so a host
could create an event in the past, publish a past-dated draft, and move a
started or cancelled event anywhere. The 2026-09-28 entry "Cancelling is a
terminal `published → cancelled` transition, open only before the event starts"
had recorded, as a consequence, that "a cancelled event may be edited to any
date".

Decision: one pure rule, `checkEventSchedule()` in
[lib/permissions.ts](../lib/permissions.ts), takes the stored event (or `null`
on create), the dates that would be written and the server's `now`. A date that
changes is judged; one that does not is never refused. A start that changes must
be strictly later than now. A published event that has started and a cancelled
one, at any date, refuse any change to either date — `getScheduleAvailability()`
answers which, and the detail page uses it to disable the form's date inputs.
The create and edit routes run the rule after parsing and answer a 400 with field
errors; publishing a draft whose start has passed is a 409. It is **not** in
`parseEventForm`: a `PATCH` fills omitted fields from the stored event, so a
"future start" check there would refuse every edit of a started event.

`parseEventBody` keeps the stored value when a `PATCH` sends a date in the same
minute as the stored one, for both dates and on every event, before the
existing end-after-start check runs. The form omits locked dates entirely, so
the stored ones stand. `RequestError` now carries the response's `details`, and
the form shows the server's field errors next to their fields.

Rationale: whether a date may change is a lifecycle question, so it sits with
the other availability rules rather than in the input parser, which stays about
well-formedness. Taking `now` as a parameter gives one clock reading per request
and keeps the rule testable; "started" is still the comparison `isPast` makes.
The same-minute rule exists because the form can only express whole minutes
while `datetime2(3)` keeps seconds, so an untouched date comes back slightly
different. Calling that "unchanged" is only safe if the stored value is also
what is written — otherwise a request could move a locked date by seconds while
the rule saw no change — and swapping it in before parsing means end-after-start
is checked against what is actually stored. A cancelled event keeps its dates
because its record is what people were told; moving them changes nothing for
anyone and only makes the record wrong.

Consequences: this supersedes the "a cancelled event may be edited to any date"
consequence of the 2026-09-28 entry; the rest of that entry stands. An event
that has started can no longer be made cancellable or shareable again by moving
its start. No API caller can change a stored date by less than a minute, on any
event. A draft whose start passes stays editable and is published only after its
start is moved. An event that starts between the page loading and the save is
decided by the server's clock, last write wins. The form's `datetime-local`
values are still produced in the server's time zone and read in the browser's;
omitting locked dates keeps that pre-existing mismatch from refusing ordinary
edits of a started event, but the mismatch itself is not fixed.

---

## 2026-10-26 — Deleting an event is soft: the row is stamped and hidden from every reader, and nothing it owns is removed

Context: change 3 of the pre-M11 stabilization asked that deleting an event
keep its data. Until then `removeEvent` deleted the event's registrations,
co-hosts and invitations and then the event row, which the 2026-09-01 entry
"Host edits never destroy a registration; deleting deliberately does" had
chosen. The options were a soft-delete column, a new `deleted` status, or
moving deleted events elsewhere; and, for visibility, hiding a deleted event
from everyone or keeping it visible to admins.

Decision: migration `0003` adds `dbo.Events_Events.DeletedAt datetime2(3)
NULL`. Deleting locks the event row and stamps `DeletedAt` and `UpdatedAt` from
the application's clock, only while `DeletedAt IS NULL`; it removes no row from
any table. Every statement that reads an event row — the board list, the
single read, the seat claim's locked read and the bare lock — filters
`DeletedAt IS NULL`, so a deleted event is nonexistent to every reader, admins
included: absent from the board, a 404 on its page and on every route, and
`gone` to the seat protocol and the invitation writes. `DeletedAt` does not
reach `EventRecord`, and there is no new status. Event updates require
`DeletedAt IS NULL`; when edit, publish or cancel affect no row, the route
re-reads the event through the ordinary filtered read (`eventExists`) and
answers 404 if it is gone and the existing 409 if its status moved. There is
no restore, no admin view, no retention period and no purge.

Rationale: a column filtered at the data layer is the smallest change that
makes a deleted event disappear everywhere at once — pages and routes keep the
404 they already give a missing event, and nothing above `lib/data/` had to
learn a new state. A status would have put "deleted" into every rule in
`lib/permissions.ts` and into the domain type, for an event nobody may see.
Hiding it from admins too keeps one answer for "does this event exist", and an
admin view was not asked for. Deleted is 404 rather than 409 because, to the
caller, the event no longer exists — the same answer whether it was deleted
before their request or during it.

Consequences: this supersedes the deletion half of the 2026-09-01 entry —
deleting no longer destroys registrations; it takes them out of reach with the
event. The delete confirmation's wording, which names the places and requests
lost, stays true from the user's side and is unchanged. Child rows of deleted
events accumulate; a development reset still hard-deletes everything. **Every
future event read must include `DeletedAt IS NULL`**, or it leaks deleted
events. The 2026-10-05 consequence that "nothing short of deleting the event
frees the place" of a revoked invitee on a started or cancelled event now reads
as: nothing frees it; deleting takes it out of reach. Code from before C5,
running against a database that has `0003`, still sees deleted events — the
shared DEV database is one such case.

---

## 2026-10-26 — Withdraw, reject and remove take the event-row lock first; a same-statement parent check alone failed on Azure SQL

Context: once deletion is soft, an event's registrations outlive it, so a
withdraw, reject or remove that read a live event could write its row after the
event was deleted and answer 200 for an event that no longer exists. Hard
deletion had hidden this by removing the row. The approved plan kept these
three writes lock-free — single `UPDATE` statements with the expected-status
compare-and-set plus an `EXISTS` on a live parent event — on the reasoning that
under row versioning a write that does not see an uncommitted delete is simply
ordered before it. It named a locked transaction as the fallback if testing
disproved that.

Testing on Azure SQL DEV disproved it. That database runs
`READ_COMMITTED_SNAPSHOT` and optimized locking. When the registration `UPDATE`
had to wait on its target row — another writer holding it — and the delete
committed during the wait, the update resumed and wrote the row: 200, after the
delete. With optimized locking the `EXISTS` is evaluated when the row is
qualified, before the wait, and is not re-evaluated afterwards unless the target
row itself changed. Reproduced through the API for all three writes, and
directly in SQL. A `READCOMMITTEDLOCK` hint on the `EXISTS` was tried as an
experiment: it made the write wait for a delete still in flight, but still
wrote after one that committed during the wait, so it was not a fix.

Decision: `transitionRegistration` in
[lib/data/registrations.ts](../lib/data/registrations.ts) runs each of the
three as a short transaction that first takes the event-row lock — `lockEvent`,
the existing filtered `LOCK_EVENT` with `UPDLOCK, ROWLOCK`, the same lock the
seat claim and the soft delete take — and then makes the unchanged
compare-and-set update. No live event to lock: nothing is written, `gone`, 404.
Row no longer in the expected status: `stale`, 409. Otherwise the existing
success response. The `EXISTS` stays in the update as a second line of defence
for any future caller that forgets the lock. The pool-level registration update
was removed, so every runtime registration write now runs under its event's
lock. Because the transaction already knows which of the two happened, these
routes do not re-read the event afterwards; `eventExists` serves only edit,
publish and cancel.

Rationale: a write that holds the event row cannot be overtaken by a delete,
which needs the same row: either the delete committed first and the lock finds
nothing, or the write locked first and the delete waits for it to commit. That
holds whatever the isolation flavour, because it rests on `UPDLOCK` and lock
order rather than on how a statement's reads are versioned — so it is expected
to behave the same on a stock 2008 R2 as on Azure. It is the seat protocol's
own shape without the count or the rule, and it keeps the documented lock order
— event row first — with no exception, which the lock-free design would have
needed. Verified on Azure SQL DEV: in both orders, for all three writes, with
and without a competing lock on the registration row, the observed blocking
chain showed the delete waiting on the transition or the transition waiting on
the delete, and the outcome was 200-then-delete or 404 with nothing written;
concurrent transitions on a live event still produced exactly one winner and a
409, with no deadlock.

Consequences: withdrawing, rejecting and removing now serialise with seat
claims, invitation writes, edits, lifecycle transitions and deletes of the same
event on its row — more contention than before, briefly, per event. The
statements are short and no measurable effect was seen, but no load test was
run. A future write to registration rows must take the event-row lock first.
The behaviour has been observed only on Azure SQL DEV; it has not been run on a
real SQL Server 2008 R2. This replaces the lock-free design in §3 "C5" and §6
(the since-retired pre-M11 stabilization plan), which record the change.

---

## 2026-10-28 — Navigation returns as a rail: the board and "new event" as destinations, the persona at the top

Context: the entry "The top bar has no separate nav; the brand is its only
link" (2026-10-22) removed the nav because it held one destination, and said it
would come back if a second one appeared, in whatever form the M11 redesign
set. The approved M11 design gives the frame a navy rail at the inline start,
with the persona at its top and two destinations under it: the board, and
"new event" for whoever may create.

Decision: the top bar is replaced by that rail, a `<nav>` named "ניווט ראשי"
inside it. "New event" is listed only when `canCreateEvent` allows it — the
same rule the board's own button and the route use — so the rail never offers
what the server would refuse. The current destination is marked with
`aria-current="page"` by `RailLink`, the one client leaf the navigation needs;
`AppShell` stays a Server Component. A destination is current on its own path
only: the board is not current on an event's page. Below 760px the rail
becomes a 56px bar with the brand at the start and the persona's avatar at the
end, and the destinations leave it — the board's page header carries "new
event", as it already did. The persona switcher moved onto the shared `Menu`,
which supplies the keyboard model and focus handling; the switching itself is
unchanged. This reverses the 2026-10-22 entry.

Rationale: with "new event" in the frame there are two destinations again,
which is the case that entry left open. Deriving the item from the shared
permission rule keeps the frame, the board and the route in agreement.
Marking the current item in the browser keeps the whole frame server-rendered
apart from that marker.

Consequences: the frame has a navigation landmark again, and `--topbar-height`
is gone; the detail page's sticky panel is offset from the top of the viewport
alone, since nothing sits above the content on a wide screen. On a narrow
screen the navigation is the brand link and the pages' own actions.

---

## 2026-10-29 — An event's colour is its category's, and the accent is no longer rendered

Context: the entry "An event's accent is assigned by the server" (2026-09-01)
made the accent a decoration that encodes nothing, and [TASKS.md](../TASKS.md)
§5 M11 asked instead for one consistent colour per category on the board,
chosen once the Style Guide had been reviewed. The approved M11 design names
them: engineering blue, design purple, product teal, learning amber, social
orange, company navy. It also reserves colour for states — registration,
draft, cancelled, past — so access stops being coloured.

Decision: each category maps to one tone of the system's tinted scale, in
`tokens.css` as `--category-<category>-bg|fg|dot`, applied through
`categoryToneClass()` in `EventMeta.tsx`. It tints the card's date tile and
category label, and the category filter's dots. A cancelled event's date tile
takes the cancelled tone instead, with its day struck through. Access is a
neutral chip with an icon (globe, user-check, lock), on the card and on the
detail page's header. The cancelled pill is tinted like every other state
rather than filled, and the card's accent bar is gone. `EventRecord.accent` is
left as it is — still stored, still assigned on creation — but nothing renders
it. This supersedes the 2026-09-01 entry's premise that colour on the board
encodes nothing.

Rationale: a colour that means something is worth more than one that only
varies, and a category is what a reader scans the board for. Mapping the
categories onto the existing tone scale, rather than adding colours, keeps
every tint's text at AA in both themes — the old accent text on the card did
not pass. Keeping colour off access keeps the coloured pills readable as
states. Leaving the accent field alone keeps M11 a presentation change: no
schema, API or data change.

Consequences: the `--accent-*` tokens and the field have no reader in the
interface; whether to remove them is for M11's close-out, and removing the
field would be a schema change. A new category needs a tone in `tokens.css`
and a class in `EventMeta.module.css`.

---

## 2026-10-29 — The board shows one section at a time, and every board control is a link

Context: the board stacked upcoming, cancelled and past one under another,
with past and cancelled cards dimmed, and its filters were two selects in a
client leaf that navigated on change (2026-08-24, "Board filters in the URL,
applied on the server, with no `/api/events`"). The approved M11 design has
access as a segmented control and category as chips, and below them a
navigation between the three sections, only one of which is shown.

Decision: the section is URL state beside the filters — `section=cancelled` or
`section=past`, with upcoming the default and never written — and the page
renders the selected section alone. All three options are always shown, each
with its count, zero included; the counts are computed on the server from the
filtered, authorised set. The options are links with `aria-current="page"`,
not an ARIA tab widget, because they navigate. The filters became links too,
built like the section's from the whole current state by `boardHref()` in
`lib/board.ts`, which also holds the parsing: changing a filter keeps the
section, changing the section keeps the filters, and clearing the filters
keeps the section. Every link replaces the history entry and keeps the scroll
position, as the selects did. The filters' client leaf is gone: no board data,
filtering or URL state is handled in the browser. Cards are no longer dimmed
in their own section. An empty section says why, and offers the sections that
do have matches. Because some of those links — a jump from an empty section,
a clear link shown only while filtering — navigate to a board on which they
no longer exist, the section navigation's `<nav>` is a client component,
`FocusRestoringNav`: when a navigation leaves focus on the document body, it
moves focus to the current section's link, scrolling only if that link is out
of view and then only as far as it takes to show it. It holds no state, never
takes focus on first render or from an element that still has it, and changes
nothing about the links or the URL. And because every link's `href` is the
state the page was rendered with, a second click made before the first
navigation commits would follow an outdated link and undo the first choice;
`QueuedNavigation`, around the board's controls, holds such clicks in order
and replays each on its re-rendered link once the page has updated. A held
link that has disappeared by then is replayed through a remaining link with
the same `data-nav-intent` — a section through that section's link, a clear
through any clear link left, or not at all when no filters remain.

Rationale: the 2026-08-24 reasons all still hold — filtering after
authorisation means the URL can only narrow, and a filtered board is
shareable — and the section follows them: it is server state, so a count can
never reveal a hidden event, and Back from an event returns to the section it
was opened from. With every control a link there is nothing left for client
code to do except navigation timing and keyboard focus, neither of which
server-rendered markup can handle. A removed link drops focus to the document
body, where a keyboard or screen-reader user is left with nothing focused —
Next.js moves no focus when a link does not scroll — and the browser's own
focus scrolling would undo the links' `scroll={false}`, so the scroll is kept
to the minimum that shows the focused link. A server-rendered link cannot know
about a navigation still in flight; the filters' old client leaf read both
selects for exactly this reason. Holding and replaying the click, rather than
merging URLs in the browser, keeps every navigation an ordinary link to a
server-built URL and keeps "clear the filters" exact. A section that shows only cancelled, or only past, events no
longer needs dimming to set them apart, which was how the board met
[TASKS.md](../TASKS.md) M1's "past events are separate and de-emphasised";
separation now does it, and the pills say the state.

Consequences: this replaces the 2026-08-24 entry's client leaf; its decision
to keep filters in the URL and apply them on the server stands. The canonical
URL of a board state is whatever `boardHref()` returns. `SegmentedControl`
gained a link mode for the access filter, and `Chip` was added to the kit. On
a phone the four access options sit two by two, so none is ever hidden off the
edge of a scrolling row. A quick sequence of choices costs one round trip per
choice, in order, rather than one combined navigation. A board link that can
disappear must carry a `data-nav-intent` matching a link that stays, or one
whose absence means the action no longer applies. A board link that stays must
keep its element across navigations, since a held click refers to that
element: its React key is what it stands for, never its `href`, which changes
with the rest of the URL. `SegmentLink` therefore has a required `value`, as
`SegmentOption` does; keying the access options by `href` had replaced them on
every category or section change and dropped an access click held behind one.
On a narrow screen the shell's bar is pinned to the top, so the section links
have a `scroll-margin` of the bar's height plus `--space-2`; without it,
restoring focus to a link above the screen left it under the bar.

---

## 2026-11-03 — The host's actions move into the event header as menus, and multi-person sends happen inside their dialog

Context: the detail page's host actions — edit, publish, cancel, delete, and
sharing — sat in a "host tools" card in the aside, and the share-email and
invitation pickers chose people in a dialog but sent from a button on the page
(2026-10-20 entries on sharing; M9). The approved M11 design puts Publish, a
labelled Edit, a Share icon button and a More icon button in the event's
header, with Share and More opening accessible menus, and keeps the page
itself free of pickers.

Decision: `HostEventActions` renders in `PageHeader`'s actions slot, for
managers only and never in edit mode. Share and More are `ActionMenu`, added
to the kit beside the persona switcher's `Menu` and sharing its keyboard and
focus hook: Enter, Space or Down opens on the first item, arrows, Home and End
move, Escape and Tab close, and choosing an item returns focus to the trigger
before its action runs, so a dialog it opens hands focus back there. An action
that cannot run stays in the menu as a focusable item with `aria-disabled` and
a note joined by `aria-describedby` — closed sharing is a disabled copy item
saying why — rather than vanishing. The popup is measured once open and moved
to the trigger's roomier side and inside the screen; trigger tooltips are kept
inside the screen too, and are not shown on touch screens. Picking, counting
and sending now happen in one dialog for both email sharing and invitations:
it closes when every request succeeded, stays open with only the failed people
ticked when any did not, and cannot be dismissed mid-batch. A refused copy
opens a dialog with the URL in a read-only field. The title and summary are
centred on the whole header (`PageHeader`'s opt-in `centerTitle`), which moves
the actions to the category's line rather than letting them narrow the title.

Rationale: the header is where the design and the user look for an event's
own actions, and the aside is then left to registration. A disabled item with
its reason keeps the explanatory messages the product relies on (the M11
message review keeps every one) where a host looks for the action. Sending
from inside the dialog shows the host what they are sending to at the moment
they send; it is the same per-person, best-effort, sequential flow, so the
routes and their refusals are untouched. Placement is measured rather than
fixed because on a phone the triggers wrap to different places with the
number of actions, and no CSS-only rule keeps a popup wider than either side
of its trigger on screen.

Consequences: there is no host tools card; its labels are now unused and go
with PR 4's cleanup. `ActionMenu` is the kit's menu for actions and `Menu`
stays the menu for one exclusive choice. Nothing changed in the API, the
permission rules or what a non-manager receives: host actions, the share URL
and the recipient list are still built only for managers. The desktop widths
are unchanged: a proposal to widen the board and the detail page on large
screens was considered and not taken.

## 2026-11-04 — The explanatory-note review removes only sentences approved one by one

Context: M11 carried the review of redundant explanatory notes deferred from
the pre-M11 stabilization (`TASKS.md` §5): remove what is purely redundant,
keep anything explaining a restriction, a permission or a business state, and
anything the API reuses as a refusal. The planning made it analysis only — no
message changes without its exact text being approved.

Decision: nine sentences were approved for removal and removed wherever they
appeared: the host sections' "only you and the other hosts see this" line, the
edit page's description, the open registration panel's notes — the request
note, "ההרשמה תאושר מיד", and the two notes explaining why a removed or
rejected person may register again on a now-open event — the active invitation
list's description, and the form's capacity and address hints. The capacity
field's untranslated English line was removed as well. A rejected request's
timeline now says "נדחתה" rather than "לא אושרה"; the summary hint is
reworded. `EVENT_SHARE_ACCESS_NOTES`, which reads like some of the removed
copy, is email content and was kept unchanged, as was everything else in the
share email.

Rationale: each removed sentence either restated what the screen already shows
— a host-only section's privacy, the action a button names — or explained a
state the product owner preferred the screen to show by itself. Approval per
sentence, rather than a rule, kept the review from removing a message nobody
had looked at. Every closed-registration note and every API refusal stayed,
so nothing a refusal says changed.

Consequences: supersedes the note half of "A rejected person may register again
on an `open` event, and is told why" (2026-10-25), including the removed
person's note it mirrored; the rule that lets them register is unchanged. An
open register or request button now has no note, so the panel's note is
optional. Elements left empty by a removal were removed with it.

## 2026-11-04 — A viewer is not shown their own "removed" or "rejected", and edit mode shows no personal badge

Context: after the reopened-registration notes went, a removed or rejected
person on an open event saw their old badge beside an active register button.
The first proposal hid the badge only while registering was open, but on a
full event the badge would still read as the reason they could not register.

Decision: `ViewerRegistrationBadge` renders nothing for `removed` and
`rejected`, in every event state, and is what the board card, the detail
header and the registration panel use for the viewer's own status. Every other
status shows as before. Separately, the detail header in edit mode shows no
personal registration badge at all — the form is the page, and where the
editor stands is not part of editing the event.

Rationale: those two statuses are a host's past decision, not where the viewer
stands now, and the panel's action and note already say what the viewer can
do. One presentation rule, applied wherever the viewer sees their own status,
means the three places cannot disagree.

Consequences: supersedes "the badge is kept because it is the person's true
status" in the 2026-10-25 entry. Stored statuses, availability, capacity, the
API and every host view are unchanged — the queue, the removed group and the
invitation list still show both statuses through `RegistrationBadge`.

## 2026-11-04 — The event form shows its choices as native radios, in section cards

Context: the form's three dropdowns — location type, category and access — used
the browser's own select popup, which opens differently on every platform and
cannot be styled. Three options were mocked: the selects restyled, a custom
listbox, and the choices shown outright. The planning also proposed a hard
110-character limit on the summary.

Decision: the choices are shown outright (the approved mockup's option 1) as
native radio inputs, through radio modes added to `SegmentedControl` and
`Chip` beside their link modes and a `Field` `group` that is a fieldset with a
legend. They submit the same names and values the selects did. The form is
four section cards with the detail page's headings, both pages have
breadcrumbs, and both titles are centred — a start-aligned edit title was
approved, built and then reversed after review in the browser. The summary
limit was not adopted: there is still no length rule anywhere.

Rationale: native radios bring the keyboard, the reading-direction arrow keys
and form submission for free, where a custom listbox would have meant a new
accessibility-critical primitive and the loss of the phones' own pickers. Every
option is visible at once and nothing opens or overflows. Reusing the board's
segments and chips makes a choice look the same wherever it is made. Keeping
the submitted values left `readForm`, the parser and the API untouched. The
summary limit was the product owner's call to drop after review; the card's
line clamp continues to handle a long summary.

Consequences: the kit's `Select` lost its last user, and is removed in the
cleanup below. `Field` now has two roots, a `<label>` for one control and a
`<fieldset>` for a group.

## 2026-11-04 — The kit drops the components no screen uses

Context: "The workshop pages are retired" (2026-10-22) kept the components and
types `/styleguide` had shown but no page used — `SegmentedControl`, `Spinner`,
`Radio`, `CardFooter` and `BadgeVariant` — for M11 to decide on. M11 left
others unused too.

Decision: removed — `Spinner` and `LoadingBlock`, `Radio`, `Select`,
`CardHeader` with `CardBody` and `CardFooter`, `PageHeader`'s back link
(`backHref`, `backLabel`), the barrel exports of `BadgeVariant` and
`ButtonSize` (both types stay inside their components), and labels nothing
reads. Kept: `SegmentedControl`, which the board and the form use.

Rationale: an unused kit component is a second way to build something the kit
already builds another way, and `TASKS.md` §7 asks for no unused exports. Each
was checked for consumers across `app/`, `components/`, `lib/`, `emails/` and
`scripts/` first.

Consequences: supersedes the "are kept" list of the 2026-10-22 entry. A page
that needs a loading state, a back link or a select adds one deliberately.
`Button`'s own loading spinner is unaffected.

## 2026-11-05 — A set of radios is one radiogroup: the `Field` fieldset

Context: review of M11 PR 4 found that the form's three choice fields had two
groups each — the `Field` fieldset, named by its legend, and a
`role="radiogroup"` inside it, which carried `aria-invalid` but had no name.
A legend names only its own fieldset. Chrome's accessibility tree confirmed
the unnamed radiogroups; ARIA requires a radiogroup to have a name.

Decision: the fieldset itself is the `radiogroup`, and it sets `aria-invalid`
from the field's own `error`. The segment track and the chip row inside it
have no role. Naming the inner group too (`aria-labelledby` to the legend, or
an `aria-label` prop) was rejected: it would leave two nested groups with the
same name.

Rationale: one element then has the name, from the native legend, and the
invalid state, on a role that supports it — `aria-invalid` is not supported on
`group` or on a radio, which is why it had moved off the radios. jsx-a11y
allows the fieldset-to-radiogroup role explicitly.

Consequences: `Field` with `group` now means a set of radios. Keyboard,
labels, the hint and error descriptions and the submitted values are
unchanged.

## 2026-11-05 — Segmented controls slide their choice, and the location fields slide their height

Context: in the form, a new segment turned navy in place, and switching the
location type made the "איפה" card jump — by 120px on a desktop and over
200px on a phone to and from hybrid. The product owner asked for the choice to slide
in every segmented control, the board's access filter included, and for the
card to stop jumping.

Decision: one internal client piece, `SegmentIndicator`, draws the pill in
both of `SegmentedControl`'s modes by measuring the chosen option. Only a
change of choice slides it; a layout change places it without sliding. On the
board it follows the server-rendered `aria-current`, so it moves when the
navigation commits. In the form, a change of location type slides the
wrapper of the conditional fields from its old height to its new one, then
removes the inline height; the capacity number box, shown only while "no
limit" is unticked, slides the same way through the same hook. Both use `--transition-base`, and reduced motion is
the global rule's.

Rationale: an index-based CSS position fits only equal options, and the
board's are unequal and form a 2×2 grid on a phone. CSS anchor positioning
also slid after every layout change in testing, so a resize or a font load
would have animated. Moving the board's pill at the click instead would show
a choice whose results have not arrived — and, with `QueuedNavigation`
holding a quick second click, one the board is not about to show yet. Making
`SegmentedControl` or the filters client components would have hydrated the
links for no gain. For the card, a fixed or minimum height would leave a large
empty area in two of the three types and cannot know the height errors and
wrapping need; CSS cannot transition a content-driven `auto` height; and
keeping the old fields mounted to animate them out would have submitted them
and kept typed values, which the form deliberately does not.

Consequences: `SegmentedControl` and `BoardFilters` are still server
components and their links are unchanged. Without JavaScript, or before
hydration, the chosen option draws its own background as before. The fields
that no longer apply still leave at once; only the card's height moves.

## 2026-11-05 — The email takes the M11 look on the organization's structure

Context: M11's last PR restyles the one email, the event-share email, which
M10 built on the organization's reference shell and palette for Outlook 2016
(the 2026-10-20 entry "Email uses the organization's transport and template
conventions"). The M11 handoff placed email outside M11; `TASKS.md` §5 later
brought it in as a separate PR, and that later scope is the one followed.
Nobody here can test in Outlook 2016. Three mockup variants were compared,
including simulated Outlook, phone and images-off views.

Decision: the product owner approved the hybrid, "Variant C". It has the
compact navy header of one variant, holding the header label and the logo at
half size. The card and body come from the other: the title opens a separate
card above a divider, then the greeting, the summary, a tinted panel with the
details side by side, a plain access note, the blue button, the printed link,
and a footer line under the card. The reference's structure and every Outlook
technique are kept: nested zero-padded tables, the 620px column as attribute
and style, inline literal styles, the MSO resets and font stack, explicit RTL,
spacer cells, the table-cell button and the `data:` logo. What changes is the
palette, which now uses the M11 token values as literals in place of the
reference's, and the type, spacing and shape. Rounded corners are progressive
enhancement. One media query, keyed to `em-*` classes that only override
inline values, adapts the email to phones. There is no VML, no
`dir="auto"`, no web font and no shadow.

Rationale: the structure is the organization's convention and the reason the
email is expected to hold up in Outlook, so only the presentation moved.
Moving the title out of the header keeps a long title from stretching the navy
band. Every degraded state stays complete: square corners, a fixed 620px
column where the media query is ignored, and an alt text styled to read on
navy where the logo is not shown. `dir="auto"` was considered for host-written
text and left out, because Outlook 2016's handling of it is unknown and the
explicit RTL it would replace is known.

Consequences: this supersedes the 2026-10-20 entry's adoption of the
reference *palette* only; the transport, shell structure and image convention
stand. Outlook 2016 rendering, including the `data:` logo, is still unverified
(`s_status.md`). An English line's end punctuation still shows on the left in
the RTL email, as before.

## 2026-11-05 — An approval event's share email has no access note

Context: the share email ends with a note on what registering does, one per
access mode. The product owner approved removing the approval event's
sentence, "באירוע הזה ההרשמה היא בקשה, והמארחים מחליטים עליה.", with nothing
in its place. The 2026-11-04 copy review had kept these notes unchanged.

Decision: `EVENT_SHARE_ACCESS_NOTES` in [lib/labels.ts](../lib/labels.ts)
maps every access mode to a note or `null`, and approval maps to `null`.
`eventShareAccessNote()` returns that value, and the content object's
`accessNote` is `string | null`. The HTML template then leaves out the note and its spacing,
and the plain-text part leaves out its line and the blank line after it.

Rationale: `null` in the one content object both parts are built from keeps
the HTML and the text in agreement, and keeps the decision in `lib/labels.ts`,
where the email's words live. Nothing else used the sentence.

Consequences: the open and invite-only notes are unchanged, as are the
subject, the preview text, the access rules and registration. A future access
mode has to be given a note or `null` in the same map before it compiles.

## 2026-11-08 — The section navigation slides its bar with the segmented control's indicator

Context: on the board, the navy bar under the current section — upcoming,
cancelled, past — vanished from one link and appeared under the next, because
it was the current link's own `::after`. The product owner asked for it to
slide, consistent with the segmented control's pill, with the label and count
colours changing at the same pace, and nothing else animated. Two decisions
were taken with the request: the current section keeps its medium weight, its
small shift of the neighbouring links accepted; and the bar moves when the
navigation commits, not at the click.

Decision: `BoardSectionNav` renders `SegmentIndicator` — now exported from the
`components/ui` barrel — as the first child of its `<nav>`, with each link's
`data-segment`, and its own stylesheet draws the measurements as the same
3px underline, inset as before, over `--transition-base`. The link's `::after`
stays as the bar before hydration and without JavaScript, handed over through
the nav's `data-indicator`. The label and count colours move to
`--transition-base`. `SegmentIndicator` gained one rule: while a slide caused
by a change of value is under way, a resize retargets the slide instead of
snapping it into place.

Rationale: rendering the section links through `SegmentedControl` would have
turned the underline tabs into a pill track, and replaced the `<nav>`
landmark and `aria-current="page"` that `FocusRestoringNav` relies on; an
underline variant of `SegmentedControl` would have joined two different
controls for one animation. The indicator already measures, so it handles the
links' unequal widths, the phone's equal columns and RTL without special
cases. The retarget rule is needed because the heavier weight resizes the
links in the same frame the slide starts: the resize observer then snapped
the bar into place, so in testing it jumped rather than slid. Whether a slide
is under way is read from the indicator's running transitions rather than kept
in a flag: a flag set on a change of value went stale whenever no transition
followed — on mount under React's development double effects, or a slide
cancelled before it ended — and then the next unrelated resize slid. Moving
the bar at the click is the 2026-11-05 entry's rejected alternative, for the
same reason.

Consequences: `BoardSectionNav` stays a Server Component and its links,
`QueuedNavigation` and `FocusRestoringNav` are unchanged. A resize during the
200ms of a slide now slides too; every other resize still puts the indicator
straight in place. The access filter and the form's segments, whose options
do not resize when chosen, behave as before.

## 2026-11-08 — The board carries a decorative illustration, drawn inline and from no data

Context: M11's last approved follow-up was a background visual identity tied
to what the product is for. After an exploration of seven mockups outside the
repository, the product owner approved "Option G": an invitation still life —
an envelope, an invitation with its RSVP row, a date leaf — held at half
strength low beside the page action, its foot under the first row of cards;
and a line drawing of the plan — a tilted calendar, the guests, a dotted path
through a clock and a pin — cropped by the top of the page. Tried on the
detail page, the edit form and the create form, it fitted the forms on wide
screens, but collided with the host's header actions on detail, and at phone
width with the long breadcrumb trails of detail and edit; on the create form
it only crowded the short trail. The mockup's date read as one real day: a
month, a weekday and the 15th.

Decision: one Server Component,
[components/events/EventBackdrop.tsx](../components/events/EventBackdrop.tsx),
rendered by the board page alone. It is inline SVG. Each drawing's geometry is
in its own units, as `Icon`'s paths are, and every colour comes from the
module's paint classes over new `--color-backdrop-*` tokens. Its placements
are `--backdrop-*` tokens and its breakpoints literal. Between 761px and
1099px a tablet step moves the plan outward and further into the crop, clear
of the title, and drops the invitation below the wrapped filters, deeper
below 922px, where they take an extra row. The shell's
`<main>` gains `position: relative` so the backdrop can cover and clip to it,
with `z-index: -1` and no stacking context. `<main>`'s padding moved to
`--shell-padding-*` tokens, values unchanged, which the backdrop reads to line
up with the column. The date leaf keeps its numeral, and the month and weekday
became neutral bars. The words it shows are `BACKDROP_LABELS`.

Rationale: inline SVG is the only form in which the art can use the tokens,
so the light and dark palettes follow it with no second copy. An external SVG
file cannot read the page's CSS variables. It also costs no request and runs
no JavaScript: the rendered markup is about 14 KB, 2 KB compressed. The board is where
the design was drawn and the only screen it fits unchanged at every width. The
other screens would each have needed a placement of their own, which is a
design change. `isolation: isolate` on `<main>`, as in the mockup, was
rejected: it would have made `<main>` a stacking context, and the detail
page's menus, at `z-index: 30`, could then no longer draw over the phone's top
bar, at 20. A bare numeral shows a date leaf without naming a day, so it
neither goes stale nor reads as something happening then. A date computed on
the server would look like live data.

Consequences: the artwork can reveal nothing — it is static, the same for
every viewer, and reads no event, registration or session. It is
`aria-hidden`, inert to the pointer and to the keyboard, and hidden in forced
colours and in print. Its placement depends on the shell's padding tokens and
on where the board's first card row begins; a change to either needs the art
rechecked. Other screens are unchanged. Extending the illustration to them is
a possible later enhancement, not scheduled.

---

## 2026-11-10 — Hosts take part by role, with no registration; attendance is the hosts plus everyone `going`

Context: change 7 of the pre-M11 stabilization asked that every host — the
organizer and each co-host — be a participant of the event they host. Until
C6, [TASKS.md](../TASKS.md) §4 said the opposite: "A host is not automatically
an attendee. They register like everyone else." A host who wanted to be
counted held an ordinary registration row, like anyone else.

Decision: a host takes part **by virtue of the role**, with no registration
row. An event's attendance is its unique hosts plus its `going` registrations,
computed by one function, `countAttendance()` in
[lib/permissions.ts](../lib/permissions.ts), over `getHostIds()` and the
unchanged SQL `countGoing` — on the screens and inside the seat protocol alike,
so the number shown is the number capacity is enforced against. Hosts count
toward capacity; a capacity below the host count is allowed and reads as full.
`getRegistrationAvailability()` closes with reason `host` after the draft,
cancelled and started closures and before everything else, so register,
request and withdraw are refused (409) for hosts, and `claimSeat` re-runs it
under the event-row lock. An admin who does not host the event is unaffected.
The read-only "משתתפים" panel is chosen by `isHost()`, not by the closure
reason, so a host sees it on a draft, cancelled or past event too.

Rationale: a registration row for a host would be a second, mutable statement
of a fact the event already holds, and the two could disagree. Three ways of
counting were weighed: reading every `going` user id and de-duplicating the
hosts in TypeScript (more data per claim); a SQL count that excludes hosts
(the rule restated in T-SQL, across three tables); and the plain `going` count
plus the host count, chosen because the statement the seat protocol runs is
the one it already ran, with no new round trip, and the rule stays in one
TypeScript function. Its cost is that it relies on an invariant — no host
holds a registration on an event they host — which is held by the protocol,
the seed and the absence of any product path that changes hosts, and is
written down in [a_system.md](a_system.md) "Seat-taking and concurrency" with
what a future host-changing feature must do. Draft, cancelled and started come
first so those events keep explaining themselves to their hosts.

Consequences: this supersedes the host half of 2026-08-26 "Invite-only
registration admits invited users or managers" — a host no longer registers,
on an invite-only event or any other — while its admin half stands: an admin
who does not host an invite-only event may still register without being
invited. It supersedes the host half of 2026-09-30 "A manager's place is not
removable, and removing never touches an invitation" — a host has no place to
remove, and the host-managed list shows hosts as plain rows — while the rule
still applies to an admin who holds a place. A new event shows one participant,
its organizer, and `capacity: 1` is full on creation. Existing events can read
as over capacity; nobody is removed. No screen has an empty-attendance state
any more, and the cancel and delete confirmations count the hosts.

---

## 2026-11-10 — Legacy host registrations were removed from DEV, not filtered at read time

Context: before C6, hosts could hold registrations on their own events, and
the shared DEV database had such rows. Under the 2026-11-10 decision above
each one counts its host twice. The original plan (decision H1 of the pre-M11
stabilization) was to keep them and exclude them at read time everywhere —
counts, attendee lists, the queue, every business operation.

Decision: the read-time exclusion was not built. Instead, after C6's host
closure was in place, a one-off, separately approved cleanup removed the
host-held registrations on live events from the DEV database: nine rows, each
reviewed and approved by id. One host-held row on a soft-deleted event was
kept deliberately, since nothing reads it. The cleanup ran as a single guarded
transaction — database identity checked, every row compared column by column
with a verified backup taken beforehand outside the repository, the event
rows locked before the registrations, exactly nine deleted, anything else
rolled back — and a read-only check immediately afterwards found no host-held
registration left on any live event. The seed's one such row was removed in
the same change, and the utility itself is not part of the repository.

Rationale: excluding the rows at read time would have meant legacy-only code
in every layer that reads registrations, all of it permanently defending
against data the product can no longer create. Removing the rows once keeps
one invariant and one way of counting. The cleanup was a data operation on a
shared database, not product behaviour, so it was reviewed, run and verified
on its own rather than shipped as code.

Consequences: the result is a historical fact about DEV, not a guarantee
about future writes. A pre-C6 build writing to the same database could create
new host-held rows; a `db:reset` from a version whose seed still has the
legacy row would recreate it; and nothing in the database refuses either.
Either would over-count attendance, which errs towards "full", and both are
listed in [s_status.md](s_status.md) "Known limitations".

## 2026-11-12 — Technical failures are logged once, where the cause is known (M12 S2)

Context: M12 S1 added the application log (`lib/log.ts`: one line per event
on stdout/stderr, a run-time field allowlist, every string through the
connection-string redactor) and the request id (`proxy.ts`). S2 had to decide
where failures are written, and how to keep one failure from becoming several
lines or none.

Decision: each failure is logged by the one place that knows the most about it.

- **API.** `withErrorHandling` moved to `lib/apiHandler.ts`. `lib/api.ts` is
  also imported by Client Components, and `next build` fails when it imports
  the logger (`node:async_hooks` cannot be bundled for the browser). The
  wrapper enters the request context with the proxy's id and writes at most
  one line per request: `api.unhandled_error` (error) for anything that is
  not an `ApiError`, `api.service_failure` (warn, status and code only) for an
  `ApiError` of 500 or more, and nothing for a 4xx or a success. Responses are
  unchanged.
- **Route names.** A line names the route by its pattern (`/api/events/:id`).
  Next does not give a Route Handler its own pattern, so the patterns are an
  explicit list, `API_ROUTE_PATTERNS`. `check:logging` compares that list with
  the `route.ts` files on disk. A path matching no pattern is logged as
  `unmatched`, never as the path.
- **Mail.** The mail layer logs the cause (`mail.not_configured`,
  `mail.send_failed`, `mail.render_failed`). The API logs the resulting 5xx.
  The two lines share the request id. Mail-service response bodies, addresses
  and content are never logged.
- **Database.** A pool `error` event is logged as `db.pool_error`, outside any
  request context. Otherwise it would carry the id of whichever request opened
  the socket. A rollback that fails is logged as `db.rollback_failed`, and the
  original error is still the one thrown. A failed query is not logged at the
  database layer: the boundary above it logs it. These lines, and
  `api.unhandled_error` and `next.request_error`, carry the driver's message as
  SQL Server wrote it. The redactor masks only the connection string's
  credentials and host, so a message that quotes data is logged with that
  data: an unexpected duplicate key (2627) names the duplicate value, and a
  conversion error (245, 8114) names the value it could not convert. This is
  accepted for now. Revisit it with the stderr item below before production
  data, for example by logging only the error number and code for driver
  errors.
- **Pages.** `instrumentation.ts` logs `next.request_error` from
  `onRequestError` with Next's route pattern and the proxy's id. It logs once
  per error object per request: a layout and a page that await the same
  failed promise make Next call the hook twice for one error. `register()`
  logs `app.started`, once per server process.
- **No actor** in application logs. Who did what belongs to the audit log
  (later M12 slices).

Rationale: one line per failure, carrying the request id, is what makes the
log readable and lets it be joined to a user's report. A list of route
patterns checked against the file system is deterministic. A pattern guessed
from a path's characters could leak an id.

Consequences: a new API route needs a line in `API_ROUTE_PATTERNS`, and
`check:logging` fails until it has one. A page-render error still appears
twice in stderr, once as Next's own print and once as our structured line.
See the next entry.

## 2026-11-12 — Next.js's own error output is not redacted; accepted for now (M12 S2)

Context: Next 16.3.1 prints an error from a page render or an uncaught Route
Handler error to stderr itself (`console.error`), unredacted, and only then
calls `instrumentation.onRequestError` (`RouteModule.onRequestError`,
`createReactServerErrorHandler`). It also prints uncaught exceptions and
unhandled rejections. `next start` offers no supported way to suppress or
alter this output. A production check showed a connection string quoted in an
error reaching stderr that way. PM2 collects stderr.

Decision: accepted as a residual risk for this development-stage
application. Process-level masking of stdout/stderr was proposed and not
approved. No custom server, no stream interception, no PM2 change. The
application log stays redacted. API routes never reach Next's printer,
because every handler is wrapped. Pages can: a database error during a render
is printed in full, which typically shows the server host and port and the
database login name, and can quote a data value.

Consequences: revisit before this application handles sensitive production
data. Options include process- or deployment-level controls (log-file
permissions and retention under PM2, or masking at the process) and keeping
driver errors out of page renders. Listed in [s_status.md](s_status.md)
"Known limitations".

## 2026-11-15 — The audit log: one row per request, written outside the business transaction (M12 S3)

Context: M12 records who did what in SQL Server, beside the application log
on stdout/stderr. The approved M12 plan fixed the table, the separation from
business transactions and the write policy (D15). S3 builds the table and the
writer; nothing calls the writer until S4 (API actions) and S5 (page views).

Decision:

- **Table.** `dbo.Events_AuditLog` (migration 0004).
  - One row per audited request.
  - `UNIQUE(RequestId)`; clustered on `OccurredAt` with a nonclustered
    primary key.
  - No foreign keys. `ActorName` is a snapshot of the display name.
  - `Metadata` is at most 1,000 characters of JSON with allowlisted keys.
  - Append-only and kept indefinitely, outside `db:reset`.
  - `check:tsql` rule `events-audit-append-only` refuses application SQL that
    updates, deletes or truncates it. That is a convention the application
    keeps, not a tamper-proof store.
- **Records.** The caller passes a complete record: request id, actor,
  operation, outcome and times. The writer never reads the request context.
  - Every field is checked against its column and its allowed set. An invalid
    record is not written and is logged as `invalid_record`.
  - Metadata keeps only the allowlisted keys and values of the right kind.
  - If the remaining Metadata is over 1,000 characters, the row is written
    without it and `audit.metadata_dropped` is logged.
- **Write policy (D15).** An independent INSERT on the pool, never in a
  business transaction. The writer never throws.
  - Overall deadline 1,500 ms, enforced by a timer. The query's own timeout
    does not cover the wait for a pooled connection.
  - First attempt 1,000 ms.
  - At most one retry, only for a dropped connection, an Azure transient error
    or a deadlock, and only with at least 300 ms left.
  - No retry after a timeout or a cancellation.
  - A duplicate key (2627, 2601) means "already written".
  - The timeout is never 0, which the driver reads as "none".
  - At the deadline, a started query is cancelled, and an attempt still
    waiting for a connection is told not to start. Neither proves nothing was
    written, so such a failure is logged as `ambiguous`.
  - The same goes for a connection lost mid-query (`ECLOSE`, `EPIPE`) and any
    driver code not known to come before sending. Only `ELOGIN`,
    `EINSTLOOKUP`, `ENOTOPEN`, `EARGS`, `EINJECT`, `EPARAM`, an error with a
    SQL number, or a failure to get a connection at all counts as a definite
    non-write. An invalid record is logged as `invalid_record:<field>`.
- **Failure line.** A failure is logged as `audit.write_failed`. It carries:
  - the request id, operation, outcome and HTTP status;
  - the reason, number of attempts and elapsed time;
  - the SQL error number and code;
  - `ambiguous`.

  It never carries the actor, the name, other ids, the Metadata or the
  driver's message.
- **Logger fields.** `outcome`, `attempts` and a boolean `ambiguous` were
  added to the allowlist for that line.
- **Actor.** `getCurrentUser()` calls `noteActor` with `fallback` true only
  when the default persona stood in. What it returns is unchanged.

Rationale: an audit failure must never change or delay a business result
beyond the deadline. `UNIQUE(RequestId)` makes retries and late writes safe
without coordination. Keeping the writer free of the database driver lets its
whole policy be tested without a database.

Consequences:

- A row can still be lost: a crash between commit and insert, or a failed or
  late write with no retry left. The failure line is then the only trace, and
  it deliberately omits the actor.
- Migration 0004 is not applied to the shared DEV database in S3. It needs a
  separate approval at the start of S4.

## 2026-11-15 — API actions are audited by the API wrapper, declared at each handler (M12 S4)

Context: S3 built the audit table and its writer; S4 connects the 14 mutating
API handlers to it. The approved plan (E7) has the handler state what happened
after its data call and the wrapper write the row after the response is built.
In the code, most refusals -- 404, 403, most 409s -- happen before any data
call, the refusals carry only generic codes (`conflict`), and the database
module cannot be loaded by the bare-Node self-check.

Decision (approved as D-S4-1 to D-S4-7 and D-S4-10):

- **D-S4-1.** The operation is declared where the handler is exported
  (`{ audit: "event.update" }`), so a request refused before its data call
  still gets a row. The session routes declare none (D13).
- **D-S4-2.** `ApiError` carries an optional internal `reason` (`full`, `stale`,
  `closed:draft`, ...) that `jsonError` never receives, so no response changes.
  Without one the row falls back to `ApiError.code`.
- **D-S4-3.** The request context holds a small audit note: the id of an event
  just created, whether the business write has committed (a failure after it
  is `post_commit_error`), and whether the row was handed to the writer.
- **D-S4-4.** `EventId` is the route's `[id]` (the created id for
  `event.create`); `SubjectType`/`SubjectId` are `registration` for
  `[registrationId]` routes and `user` for `[userId]` routes; none for the
  caller's own registration, which (EventId, ActorUserId) already identifies.
  A parameter that is not a UUID is recorded as NULL.
- **D-S4-5.** Reasons: E3's codes as listed (`full`, `not_invited`,
  `already_invited`, `stale`, `duplicate`, `gone`, `already_registered`,
  `nothing_to_withdraw`, `validation`, `schedule_locked`, `invalid_json`,
  `email_*`, `deadlock`, `db_unavailable`, `internal`, `post_commit_error`),
  `closed:<reason>` for every other closed availability, and seven new codes:
  `already_published`, `not_draft`, `past_start`, `already_rejected`, `self`,
  `recipient_cannot_view`, `invalid_recipient_email`. A 400's field names (never
  messages) go to `Metadata.fieldErrors`.
- **D-S4-6.** `DurationMs` is handler time; the audit write is not part of it.
- **D-S4-7.** `createErrorHandling(record)` builds the wrapper; the application's
  binds `db.audit.record` through a lazy import, the self-check its own
  recorder.
- **D-S4-10.** A successful write logs `audit.written` at debug level only, with
  attempts and elapsed time (`durationMs`) -- the insert's own cost for D16.

Test plans approved but **not executed** (each DEV write needs its own
approval; migration 0004 first):

- **D-S4-8** concurrency: last seat with distinct users only -- 5 open test
  events of capacity 2, the 4 non-host users registering on all 5 at once
  (20 concurrent requests, no `UQ(event, user)` collisions); a forced variant
  holding the lock 250 ms through a local, never-committed edit; four approvals
  for one seat; restores and an approval for one seat; same-user duplicates as
  a separate test. 25 counted rounds each, against the baseline and S4.
  Limitation: DEV has 5 users, so at most 4 distinct users contend for one
  seat; nothing has been run on SQL Server 2008 R2.
- **D-S4-8b** latency in that test is compared client-side, since the baseline
  has no audit rows.
- **D-S4-9** benchmark: register/withdraw only, A B A B, 10 warm-up + 100
  measured at concurrency 1 and 5 per run, 880 requests and about 440
  permanent audit rows. 100 is the smallest sample with a bounded 95% interval
  for p95. D16's thresholds unchanged.
- D-S4-11 (sending audit INSERTs to DEV before the table exists) was not
  approved.

Rationale: one place derives every row, so 14 handlers cannot record it
fourteen ways; a refusal's reason travels with the throw that causes it; and
the response is built before the write, so the write cannot change it.

Consequences: a new mutating handler needs an operation, reasons on its
refusals and a commit note, and `check:logging` checks all three for the
existing ones. On a database without 0004, every audited request logs
`audit.write_failed` (SQL error 208). Shared DEV is an Azure SQL **Basic**
database (5 DTU, 2 GB): storage is not the constraint for these tests, load is
-- see [u_environment.md](u_environment.md).

## 2026-11-15 — Migration 0004 applied to shared DEV (M12, D11)

Context: S3 prepared `migrations/0004_create_audit_log.sql`; D11 required a
separate, explicit approval before applying it to the shared DEV database,
after a read-only preflight and with the other developers notified.

Decision: applied once, on 2026-11-15 at 14:36:18 UTC (history `AppliedAt`
14:36:18.011Z), from `yardenah/m12-logging-observability` at `1b297e2`, with
the migration file unchanged since S3 (blob `a6f84a8`). Immediately before:
0004 the only pending migration, none of its ten object names present, no
locks or open write transactions on the history table, load well under the
50% stop threshold. The runner exited 0 after 5 batches.

Verified afterwards with read-only catalog queries: `dbo.Events_AuditLog` with
the approved 17 columns, `PK_Events_AuditLog` (nonclustered, `Id`),
`UQ_Events_AuditLog_RequestId`, the three CHECK constraints, the clustered
`IX_Events_AuditLog_OccurredAt` and the `Actor`, `Event` and `Operation`
indexes; no defaults, foreign keys or triggers; zero rows. Four migrations
applied, none pending, 0004 recorded once. The six existing `Events_*` tables
kept their schema, indexes and constraints, and nothing else in the database
changed (tables 94 → 95, indexes 110 → 116, constraints 190 → 195).

First real audit write, the same day and separately approved: one request,
`POST /api/events/[id]/publish` by a seeded organizer persona on a seeded event
that was already published. It was refused before any write -- HTTP 409, the
existing response body unchanged -- so no business data changed and no email
was sent. Exactly one audit row was written: `event.publish`, outcome
`rejected`, status 409, reason `already_published`, the actor and event id
correct, no subject, no Metadata. Its `RequestId` matched the response's
`X-Request-Id` and the application log's `audit.written` line, which carried
no actor, name or ids. Nothing sensitive was written or logged.

Consequences: the table is permanent and append-only (D5); applied migrations
are never edited. A server running the M12 branch against DEV now writes real
audit rows, which stay. The single write above proves the path from route to
row on DEV; it is **not** the S4 integration test. The E11 matrix (success
paths, commit notes, `event.create`, registration and user subjects), fault
injection, the race tests (D-S4-8) and the benchmark (D-S4-9) were not part of
D11 and still need their own approvals.

## 2026-11-16 — S4 audit rows verified on DEV for refusals and success paths (M12, E11 phases A and B)

Context: after D11, the E11 matrix was split into phases, each approved
separately: A (requests refused before any business write), B (success paths
on one dedicated test event), C (fault injection), then the race tests
(D-S4-8) and the benchmark (D-S4-9). D10 asks for each DEV session's time
window to be recorded, because test rows stay in the audit table.

Decision -- what was run, from a production build of `adc0190` against DEV,
one sequential request at a time, as the seeded personas:

- **Phase A**, 2026-11-16 07:22:51-07:22:53 UTC: 18 requests, one or more per
  audited operation, each refused before any write -- 403s by members, 400s
  for a malformed and an empty `POST /api/events` body, 404s for a non-UUID
  event id and unknown registration ids, and 409s on seeded events. Every
  seeded event is dated in the past, so four refusals planned for other
  reasons were recorded as `closed:started`; those reasons moved to phase B.
  No business data changed.
- **Phase B**, 2026-11-16 07:27:42-07:27:48 UTC: 19 requests on one new
  event, `[M12 test] audit verification` (approval access, dated 2026-12-20):
  create, edit, publish; the four reasons carried over from A (`closed:host`,
  `nothing_to_withdraw`, `share_unavailable` 503, `self`); register, approve,
  register and reject, remove, restore, withdraw; switch to invite-only,
  invite, revoke; cancel, delete.

Verified with read-only SQL and the application log: exactly one audit row
per request (37 rows, 38 in the table with D11's first write, all request ids
distinct); every row's operation, method, route label, actor, outcome, HTTP
status and reason as expected; `HttpStatus` equal to the actual response;
EventId the route's event, and for `event.create` the id of the event it
created; SubjectType `registration` on the decision and attendee routes and
`user` on the invitation and share routes, none on one's own registration;
NULL for a non-UUID id; `fieldErrors` holding field names only;
`actorFallback` only on the request sent without a cookie. Every response
body kept its existing message and code. Each request had one `audit.written`
line under its request id (one attempt, inserts 17-48 ms); no
`audit.write_failed`, no `mail.*` line, and no actor, name, id or credential in
the log. Mail is not configured in the shared `.env.local`, so no email could
be sent.

Consequences:

- Left on DEV, by design: 37 audit rows in the two windows above, and the
  test event -- cancelled, invite-only, soft-deleted -- with two
  registrations (one withdrawn, one rejected) and no invitations. No other
  event or registration changed.
- Still not verified on DEV: `post_commit_error` and failure after a commit
  note (phase C, fault injection), the reasons that need concurrent requests
  (`full`, `stale`, `duplicate` -- the race tests), the benchmark, and a
  successful `share.email`, which is not tested because no email may be sent.

## 2026-11-16 — S4 failure handling verified on DEV by fault injection (M12, E11 phase C)

Context: E11 requires injected faults -- a handler failure, a rollback inside
a transaction, an audit write to a missing table and a slow audit write -- and
E7 requires a failure after a committed write to be audited as
`post_commit_error`. D10 allows faults only through local code changes that
are never committed.

Decision -- how it was run, 2026-11-16 08:29:54-08:30:14 UTC, from `723ccc9`:

- **Faults.** One temporary patch, each fault behind its own environment
  variable so a single build carried all five and each server run armed one:
  a throw at the start of `PATCH /api/events/[id]` (C1); a throw inside
  `updateEvent`'s transaction after its `UPDATE` (C2); a throw straight after
  `noteCommitted()` in the same route (C3); the audit `INSERT` aimed at a table
  that does not exist (C4); `WAITFOR DELAY '00:00:02'` in front of the audit
  `INSERT` (C5).
- **Patch safety.** Applied only to a clean tree at `723ccc9`, after checking
  that it reversed and reapplied cleanly; the whole run sat inside a script
  whose exit trap stopped the server, reversed the patch with `git apply -R`
  and deleted the build. Afterwards the tree was clean, each touched file was
  byte-identical to HEAD, and no fault code or build remained.
- **Data.** Seven requests as a seeded organizer on one new **draft** event,
  `[M12 test] fault injection` (invisible to members): create; C1 to C5, each a
  title edit; delete.

Verified with read-only SQL and the application log:

| Step | Response | Audit row | Event |
|---|---|---|---|
| C1 | 500 `internal` | `error`, `internal` | unchanged |
| C2 | 500 `internal` | `error`, `internal` -- not `success` | rolled back: title and `UpdatedAt` as before |
| C3 | 500 `internal` | `error`, `post_commit_error` | edit committed |
| C4 | 200, unchanged | none; `audit.write_failed` `sql_error` 208, not ambiguous | edit committed |
| C5 | 200, unchanged, about 1 s later | none; `audit.write_failed` `timeout`, ambiguous, one attempt, about 1,000 ms | edit committed |

The create and the delete each wrote their row. For C5, read-only DMV checks
0.2 s, 3 s and 10 s after the response found no request still running the
`WAITFOR` or the `INSERT`, the application's pooled connections idle with no
open transaction, no locks on the audit table, and no row: the driver's
timeout cancelled the batch on the server before the `INSERT` ran -- the first
check of real cancellation, which the writer still correctly logged as
ambiguous. No actor, name, id, credential or `mail.*` line in the log; no
other event or registration changed; DB load near zero.

Consequences: left on DEV, by design, 5 audit rows in that window and the
second test event, soft-deleted. With phases A and B, S4's audit integration
is verified on DEV for refusals, success paths and failures. Still not
verified: the race tests (D-S4-8: `full`, `stale`, `duplicate` and capacity
under concurrent requests), the benchmark (D-S4-9), and a successful
`share.email`, which is not tested because no email may be sent.

## 2026-11-16 — S4 race tests (D-S4-8): reduced after DEV saturated; correctness held

Context: D-S4-8 approved races between distinct users only -- last seat at 20
concurrent requests, concurrent approvals, restores against an approval,
same-user duplicates and a forced-contention variant -- each for 25 counted
rounds against the baseline (`c108499`) and S4 (`ced7247`), with load stop
conditions. The baseline and the forced variant were built from scratch
exports, so no test code entered the repository.

Decision and results:

- **First run** (08:53:35-08:54:24 UTC) **stopped on the load safeguard**: 20
  concurrent seat claims drove DEV's Basic database to 99.7% CPU in two
  consecutive samples, already while the baseline was running. Before the
  stop, the last-seat race completed all 25 counted rounds on the baseline and
  4 on S4, each with exactly one winner per seat and capacity held; S4's 100
  audit rows all matched their requests. The automatic teardown cancelled and
  soft-deleted the 8 test events.
- **Reduced run, approved separately** (09:11:29-09:13:39 UTC): at most 5
  concurrent requests, 5 counted rounds per scenario and a 3-second pause, with
  stricter load gates. Plain last-seat racing was not repeated. Concurrent
  approvals (4), restores against an approval (3) and same-user duplicates (5)
  ran on the baseline and S4; the forced variant held the event-row lock for
  250 ms on S4 only, and every loser waited at least that long, showing the
  requests serialised on the lock. All passed: one winner per race, capacity
  never exceeded, one registration row per person, no 5xx or deadlocks,
  identical behaviour and messages on both builds, and all 105 audit rows
  matching their requests (`full` and `already_registered` where expected).
  Peak CPU 21%. The 4 test events were cancelled and soft-deleted; no other
  data changed and no email was sent.

Consequences: S4's audit integration is correct under concurrent requests at
the reduced level. **Not satisfied:** the original requirement of 20
concurrent requests for 25 rounds on S4 -- DEV's Basic tier cannot sustain it
-- so this remains an open gap, not a pass. Also open: the latency comparison
(D-S4-8b) and the D16 benchmark (D-S4-9), whose approved volume probably needs
re-planning for the same reason. Left on DEV: 205 audit rows from the two
runs, and 12 soft-deleted test events (8 + 4) with their registrations.

## 2026-11-16 — D16 benchmark: passes at concurrency 1, fails p50 at concurrency 5; investigation deferred (M12 S4, D-S4-9)

Context: D16 (approved with the M12 plan; the full plan is not yet in the
repository) sets the performance criteria for writes. Δ is S4 minus the
baseline (`c108499`); RTT is the median of a `SELECT 1` sent through the pool.
Pass: Δp50 ≤ RTT + 10 ms and Δp95 ≤ 2×RTT + 25 ms. Warning: Δp95 up to
2×RTT + 75 ms. Fail: Δp95 above that, or a new 5xx, a changed business
result or a duplicate audit row. Inconclusive: baseline-vs-baseline p95 noise
above the pass limit. **On a failure, S4 and S5 are not merged until the cause
is found;** changing how audit writes are timed needs fresh approval. For this
benchmark it was additionally decided that Δp50 above its limit is a failure
even when Δp95 passes.

Decision -- what was measured, 2026-11-16 09:42-09:53 UTC: register and
withdraw alternating on dedicated events, baseline and S4 interleaved
(A B A B), 100 measured requests per run, at concurrency 1 and then 5 (five
workers, each on its own event). RTT 15.4 ms, so the limits were Δp50 25.4 ms
and Δp95 55.9 ms.

| | Δp50 | Δp95 | Baseline noise (p95) | Result |
|---|---|---|---|---|
| Concurrency 1 | 16.3 ms | 12.9 ms | 22.9 ms | pass |
| Concurrency 5 | 28.4 ms | 16.1 ms | 45.9 ms | **p50 fails**, p95 passes |

Both phases completed without a safety stop, CPU at most 45% per 15-second
sample. All 440 S4 audit rows were correct and every request succeeded; no
5xx, deadlock or `audit.write_failed`. The 5 test events were cancelled and
soft-deleted; nothing else changed.

Read-only investigation afterwards:

- **Measured:** Query Store records the audit `INSERT` at about 0.13 ms of
  server time on average (0.53 ms at most), with no lock or log waits. The
  `mssql` driver's default connection check runs `SELECT 1` whenever a
  connection is taken from the pool, so an audit write is two round trips.
  The audit write's own elapsed time had a median of 20 ms at concurrency 1
  and 31 ms at concurrency 5, close to Δp50 in each phase.
- **Inferred:** most of the added latency is round trips (the connection
  check and the `INSERT`), not the statement's execution.
- **Uncertain:** the exceedance is about 3 ms. The two pairs of runs gave
  Δp50 of 24.6 ms and 42.1 ms, and a bootstrap 95% interval for the pooled
  value is about 12-41 ms. Why round trips slow down at concurrency 5 is not
  established; the short runs may have met CPU bursts that the 15-second
  samples do not show.

Decision: further investigation and reruns are **deferred**, to avoid
disproportionate testing on the shared DEV Basic database. This is a
prioritisation, not a waiver: the D16 thresholds are unchanged, the
concurrency-5 p50 failure stays open, and no change is made to connection
validation, the pool, audit write timing, the audit schema or the
architecture.

Consequences: under D16's own rule, the open failure blocks merging S4 and S5
(see [s_status.md](s_status.md) "Blockers") until its cause is found or a
separate decision accepts or changes the criterion. D-S4-8b has evidence at
low load only (Δp95 within baseline noise at concurrency 1); its
high-contention requirement, and S4 at 20 concurrent requests, remain
unverified, as do production performance and SQL Server 2008 R2. Left on DEV:
440 audit rows and 5 soft-deleted test events.

## 2026-11-16 — Page views are audited with `after()`, one row per render (M12 S5)

Context: S3 built the audit writer and S4 connected the API actions. S5
connects the three audited pages (decisions D1 and D4 of the M12 plan): the
board, an event's detail page and the create form. A page has no wrapper
around it, its request APIs are unavailable inside an `after()` callback, and
the render's React `cache()` store -- where `getCurrentUser()` notes the
actor -- is gone by the time the callback runs.

Decision (approved as D-S5-1 to D-S5-4):

- **D-S5-1.** The helper is `lib/pageAudit.ts`, beside `lib/apiHandler.ts`,
  not `lib/audit/page.ts` next to the existing `lib/audit.ts`.
- **How a page uses it.** `const audit = await beginPageAudit(op)` is the
  page's first statement. It reads the request id and the prefetch headers,
  keeps a reference to the render's request-context object, and registers an
  `after()` callback whose outcome starts as `error` -- so a render that throws
  before deciding anything is recorded as one. The page then calls
  `audit.success(...)`, `audit.notFound()` or `audit.denied()` before it
  renders or calls `notFound()`. The callback reads the actor from the kept
  context object and writes through `db.audit.record` (D15, unchanged).
- **The rows.** `board.view` records the section and the parsed filters (each
  from a fixed set, never the query string). `event.view` is `not_found` for a
  missing, hidden or deleted event alike, and `invalid` with reason
  `invalid_id` for an `[id]` that is not a UUID; the response is the same 404
  either way. `event.create_form.view` is `denied` for a member. Route
  patterns are fixed (`/events`, `/events/:id`, `/events/new`). The status is
  the one the outcome produces (200; 404 for `not_found`, `invalid` and
  `denied`; 500 for `error`), because the callback cannot see the response.
  `DurationMs` runs from the start of the page to the callback.
- **D-S5-2.** `Metadata.view` is `host` when the management lists render (a
  manager in the read view -- an admin who manages without hosting included),
  `edit` in edit mode, and absent for everyone else.
- **Prefetches.** In this application a router prefetch does not run a page:
  there is no `loading.tsx` and no partial prerendering, so Next answers it
  with the route tree only. The helper also writes nothing for a request
  carrying `next-router-prefetch` or `next-router-segment-prefetch`, so a
  prefetch that did reach a page would still write no row. Refreshes and
  client-side navigations are renders and get a row each, including the
  `router.refresh()` that follows every action in the UI.
- **One row per render.** The helper marks the render's audit note, so a
  second call in the same render writes nothing; `UNIQUE(RequestId)` holds it
  in the database too.
- **An audit problem never fails the page.** If the row cannot even be
  registered, the page renders unaudited and `audit.write_failed`
  (`writer_bug`) is logged; Next's own control-flow errors are passed on
  untouched -- anything carrying a `digest`, and anything Next's
  `unstable_rethrow` recognises (a React postpone, a signal wrapped as another
  error's `cause`).
- **Next and the database are loaded on first use**, as `withErrorHandling`
  loads `db`, so the bare-Node `check:logging` can load the helper.

Known limitations, accepted:

- **D-S5-3.** The outcome is set before the page's child components render.
  If one of them then throws, the row keeps `success` although the reader got
  an error page. The application log's `next.request_error` for that request,
  with the same request id, records the failure. No correlation between the
  two was added.
- **Lost rows.** A page view's row is written after the response. A process
  killed outright (SIGKILL) before the write loses it; a graceful stop should
  run pending `after()` work, which is still to be verified on DEV (the
  shutdown test). Whether PM2's `kill_timeout` leaves the 1,500 ms write
  deadline enough time on the server is an assumption.

Rationale: reading everything during the render is the only way the callback
can have it, and starting at `error` means a failure needs no code path of
its own. The 404's indistinguishability is kept in the response while the
audit row still separates a malformed id from a missing event.

Consequences:

- **D-S5-4.** From S5 on, every render of the three pages by a server running
  this branch against DEV writes a permanent audit row. Rows from approved
  DEV verification stay in the append-only table; each session's time window
  and row count are recorded here.
- S5 adds no schema, migration or SQL. It has not yet run against DEV: the
  functional and shutdown checks and the D16 page-path benchmark (D-S5-5, a
  reduced A B A design approved as the initial test) each need their own
  approval and notice to the other developers.
- S5 does not change S4's open D16 failure or its merge blocker.

## 2026-11-16 — S5 page-view rows verified on DEV, functional checks and shutdown (M12 S5, session 1)

Context: S5 (`0a82b83`) was checked locally only. Session 1 was approved to
show, on a real Next render against DEV, that `after()` runs, that each render
writes one correct row, that prefetches write none, and what a graceful stop
does to pending writes. The other developers were notified first. The
injected page-error test in the plan was dropped, because it needed a
temporary code change that was not approved; the `error` outcome is
therefore covered by `check:logging` only.

Decision -- what was run, from a production build of `0a82b83` (`next start`,
port 3100, `LOG_LEVEL=debug`) against DEV, 2026-11-16 13:54:59-13:56:31 UTC:
16 page requests (one in the browser pane, the rest with curl and a persona
cookie, one at a time), plus 12 prefetches the browser made itself.

- **Functional, all passed.** Board with section and filters (metadata
  `section` and the parsed `filters` only); an organizer's own event, read
  view and a reload (two rows, `view: host`) and `?edit=1` (`view: edit`);
  the create form (success); a member on an open event (success, no `view`);
  a member on an invite-only event they are not invited to (`not_found`, 404,
  event id kept); `/events/not-a-uuid` (`invalid`, `invalid_id`, 404, no event
  id); a member on the create form (`denied`, 404); no cookie (actor the
  default persona, `actorFallback: true`). Every row: channel `page`, `GET`,
  the fixed route pattern, `HttpStatus` equal to the actual response, the
  actor matching the cookie sent, and a `RequestId` equal to the response's
  `x-request-id` and its `audit.written` line (written about 20-55 ms after
  the response).
- **Prefetches.** Hovering a card made the browser send 12 real RSC
  prefetches (event pages and board variants); none wrote a row. A crafted
  request with the prefetch headers but no `_rsc` parameter got Next's 307
  cache-busting redirect and never reached the page, so it wrote nothing but
  does not test the helper's own header check -- inconclusive, not repeated.
- **Graceful shutdown.** Five concurrent board loads, then SIGTERM as soon as
  the last response arrived: all five rows were written (13:56:20.766-.788)
  and the server exited 0.27 s after the signal with code 143, Next's
  graceful path; no `audit.write_failed`. The signal time was recorded only
  to the second, so this does not show that any write was still pending when
  the signal arrived -- no rows were lost and the stop was clean, but the
  flush of in-flight writes is not proven. Not repeated.

Deviations: the browser-pane request ran as a member (Tom), not the planned
organizer, because the pane already held an HttpOnly `eb_persona` cookie for
`localhost` (cookies are shared across ports) that a script cannot replace;
its row is correct for that actor. A first attempt at the curl requests sent
nothing (a shell variable named `path` overwrote `PATH`) and was corrected.

Verified with read-only SQL and the application log: 15 rows in the window,
15 distinct request ids, all `page`; no warning or error line, no Next error
output, and no actor, name, id or credential in the log. DEV CPU peaked at
4.4% (workers 10%). Event, registration, invite and co-host counts and their
latest update times were unchanged.

Consequences:

- Left on DEV, by design (D-S5-4): 15 page audit rows in the window above
  (table 688 → 703). No business data changed.
- Still open for S5: the D16 page-path benchmark (session 2, D-S5-5, needs its
  own approval and notice); the `error` outcome on a real render; proof that
  a SIGTERM flushes writes still in flight (would need a deliberately slowed
  write, which needs approval); PM2's `kill_timeout` on the server.
- S4's open D16 failure, the incomplete 20-concurrent verification and the
  merge blocker are unchanged; neither S4 nor M12 is accepted.

## 2026-11-16 — S5 page benchmark, Stage 1 (exploratory): detail page within limits, board p95 warning; further testing deferred (M12 S5, session 2)

Context: D16 sets the performance criteria. Its page-read criteria were not
yet recorded in the repository; they are recorded here exactly as in the M12
plan, whose p50/p95 metrics and latency thresholds were approved on
2026-11-12 ("keep the proposed p50/p95 performance metrics and latency
thresholds"; start with a smaller benchmark on shared DEV and expand only if
results are inconclusive or indicate a regression). Δ is candidate minus
baseline (`c108499`):

| Page reads | Pass | Warning | Fail |
|---|---|---|---|
| Δp50, Δp95 | Δp50 ≤ 10 ms and Δp95 ≤ 25 ms | Δp95 between 25 and 50 ms | Δp95 above 50 ms |

Any path also fails on a 5xx the baseline does not show, a changed business
result or a duplicate audit row. Inconclusive: baseline-vs-baseline (A/A)
p95 noise above the pass limit. On a warning, D16 reruns once; if it repeats,
it is investigated and may be accepted with the reason recorded here. For
this benchmark it was additionally decided, as for S4, that Δp50 above 10 ms
is a failure even when Δp95 passes. The plan's original method was A B A B
A B with 20 warm-up and 150 measured requests per run.

Decision -- Stage 1 was approved as a reduced, **exploratory** test, not
formal D16 acceptance: A (`c108499`) → B (`0a82b83`) → A, concurrency 1,
`GET /events` and `GET /events/[id]` (Engineering All-Hands,
`803b769a-…`, tied with a C3 test event for the most registrations among
Maya-hosted events, 4; the seeded one was chosen), both as
Maya, 10 warm-up and 50 measured requests per page per run, no think time,
60 s pauses. Each version was built from a `git archive` export outside the
repository and run with `next start` and the same environment against DEV.
A driver outside the repository polled `sys.dm_db_resource_stats` every 5 s
throughout, with stops at one sample above 50% CPU, data I/O or log writes,
workers above 30%, any non-200, any request over 5 s, `audit.write_failed`,
a missing or duplicate B row, or changed business data; a run started only
below 20% CPU. Percentiles are nearest-rank; Δ is B against A1 and A2
pooled, as for S4.

Run 2026-11-16 14:26:37-14:29:38 UTC (A1 14:26:39-14:26:49, B
14:27:52-14:28:04, A2 14:29:07-14:29:17). No stop condition triggered.

| Page | A1 p50 / p95 | B p50 / p95 | A2 p50 / p95 | Δp50 | Δp95 | A/A p95 noise | Exploratory result |
|---|---|---|---|---|---|---|---|
| `GET /events` | 72.1 / 123.0 | 80.6 / 158.1 | 73.6 / 111.1 | +7.6 | **+42.7** | 11.9 | **warning** |
| `GET /events/[id]` | 83.2 / 99.7 | 87.4 / 109.4 | 85.7 / 98.1 | +2.8 | +10.1 | 1.6 | within limits |

(ms.) Against each baseline separately, the board's Δp50 was +8.5 and +7.0
and its Δp95 +35.1 and +47.0. A resampling 95% interval for Δp50 is
+1.9 to +19.0 ms for the board and -0.7 to +4.6 ms for the detail page.

Verified, from the saved results, server logs and read-only SQL: 360
requests, all 200, no timeouts or retries; 120 audit rows, all from B, each
matching exactly one request (`success`, 200, actor Maya, the expected
operation, route and event id), none missing or duplicated, and no other rows
in the window; the audit table went from 703 to 823; event, registration,
invite and co-host counts and latest update times unchanged; no
`audit.write_failed` or error line; every server stopped with code 143. The
audit write itself (`audit.written`, after the response): median 20 ms, p95
40 ms. RTT 13.4 ms before, 13.5 ms after. DEV peaks per 15-second sample:
CPU 31.1% (A1), 37.2% (B), 35.0% (A2); workers 16.7% and log writes 3.8%,
both during B; data I/O 0%. CPU was back under 1% within about 30 s of each
run.

Limitations:

- 50 measured requests per run: p95 is the 48th of 50 and has no bounded
  95% interval. The board's Δp95 rests on a few slow B requests (128-335 ms,
  against a baseline maximum of 166 ms).
- The board's Δp50 interval crosses its 10 ms limit, so its p50 is not
  conclusively within the limit.
- Concurrency 5 was not tested.
- Each run lasted about 10 s, shorter than Azure's 15-second resource
  samples, which also arrive a few seconds late; a load stop could act only
  near the end of a run (the first sample after each run was also checked).
- Laptop to Azure SQL DEV only; nothing about production or SQL Server 2008
  R2.
- Why the board's slowest requests were slower under S5 is not established.
  A plausible cause -- each render's audit write overlapping the next render,
  which opens up to five pool connections -- is an inference only.

Decision (2026-11-17): no further S5 performance testing for now. The board
warning is not rerun, there is no concurrency-5 probe and no formal A B A B
page benchmark, and the warning is not investigated or optimised. Rationale:
the application is not currently expected to have high traffic, and Stage 1
showed no severe regression, so the remaining milestone work takes priority
over more benchmarking. This is a deferral, not a waiver: no D16 waiver or
performance exception was approved, and the thresholds are unchanged.

Consequences:

- **Open:** the board's p95 warning; the board's p50 is not conclusively
  within its limit. D16's warning rerun is **deferred, not passed**.
- S5's functional DEV verification is complete (session 1). Its **formal
  performance acceptance remains outstanding**; Stage 1 does not establish
  it. S5 is not accepted.
- Left on DEV, by design (D-S5-4): 120 page audit rows in the window above.
  No business data changed. The builds, driver and logs stayed outside the
  repository.
- S4's D16 concurrency-5 p50 failure, the incomplete 20-concurrent
  verification and the D16 merge gate are unchanged; M12 is not eligible for
  merge under the approved acceptance requirements.

## 2026-11-17 — The documented D16 performance findings are accepted as known risks and do not block the M12 merge (M12)

Context: D16's rule is that on a failure S4 and S5 are not merged until the
cause is found (2026-11-16, D-S4-9). Several D16 items are open: one failed,
one warning, one inconclusive and several never completed. Further
performance work was already deferred (2026-11-16, S4 and S5 session 2).

Decision: an explicit **risk acceptance and waiver of the D16 merge gate**,
for these findings only:

- S4: Δp50 28.4 ms at concurrency 5 against a 25.4 ms limit -- **failed**
  (2026-11-16, D-S4-9).
- S4: the 20-concurrent verification -- **not completed** (2026-11-16,
  D-S4-8).
- S5 board: Δp95 +42.7 ms -- **warning** (2026-11-16, S5 session 2).
- S5 board: Δp50 +7.6 ms, 95% interval up to +19.0 ms -- **not conclusively
  within** its 10 ms limit (same entry).
- S5: formal performance acceptance -- **not completed**; Stage 1 was
  exploratory (same entry).
- S5: the warning rerun and any further page or mutation benchmark --
  **deferred**, not run.

These findings stay recorded as they are, as known performance risks. None
of them passed. The D16 thresholds, the measurements and the earlier entries
are unchanged; only D16's merge consequence is set aside, and only for the
list above. A new D16 failure, or any finding not listed, would block again.

The waiver does not cover functional correctness, security, redaction, audit
integrity, SQL compatibility, or any other requirement. M12's status is
therefore three separate things:

1. **Functional verification** -- done on DEV for S4 (refusals, success paths,
   fault injection, a reduced race test) and S5 (session 1).
2. **Formal performance acceptance** -- not achieved for S4 or S5.
3. **Merge** -- the open performance findings no longer block it; every
   non-performance requirement still has to be verified before the PR is
   merged.

Rationale: the application is not expected to have high traffic, no severe
regression was shown, and further benchmarking on the shared DEV Basic
database costs other developers capacity. The risks are accepted knowingly,
not resolved.

Consequences: [s_status.md](s_status.md) no longer lists the D16 findings as
a merge blocker; it keeps them as known risks. Revisit them before a
production load that the low-traffic assumption does not cover.

## 2026-11-17 — M12 decision register, and the final pre-merge decisions (M12 S6)

Context: the M12 plan's decision register (D1-D17, Q1) was agreed in the
planning session; the plan itself is not in the repository. Each decision
was recorded in the entry for the slice that implemented it, mostly without
its id. This register maps each id to its final status and its record, and
states the few that had no record.

| Id | Decision | Status | Recorded in |
|---|---|---|---|
| — | Two logs: the audit log in SQL Server, the application log on stdout/stderr (collected by PM2), joined by the request id | Approved, implemented | 2026-11-12 (S2), 2026-11-15 (S3); [a_system.md](a_system.md) "Audit log", "Application log" |
| — | A small built-in logger with an allowlist of fields, no logging dependency | Approved, implemented (S1) | here; 2026-11-12 (S2) context |
| D1 | Audit scope: the board, an event's detail page (with a host flag) and the create form; refreshes yes, prefetches no; plus the 14 API actions | Approved, implemented | 2026-11-15 (S4), 2026-11-16 (S5) |
| D2 | Table shape: no foreign keys, a `Metadata` column, clustered on `OccurredAt`, `UNIQUE(RequestId)` | Approved, implemented | 2026-11-15 (S3) |
| D3 | API actions: an independent audit write after the business transaction, awaited before the response; never inside the transaction; an audit failure never changes the business result | Approved, implemented | 2026-11-15 (S3, S4) |
| D4 | Page views written with `after()` | Approved, implemented | 2026-11-16 (S5) |
| D5, D6 | Rows kept indefinitely, append-only, no purge, not cleared by `db:reset` | Approved, implemented | 2026-11-15 (S3); `events-audit-append-only` in [docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md) |
| D7 | `X-Request-Id` on every request except static files, set by `proxy.ts` | Approved, implemented (S1) | 2026-11-12 (S2) context; [a_system.md](a_system.md) "Application log" |
| D8 | `Metadata.actorFallback` when the default persona stands in | Approved, implemented | 2026-11-15 (S3) "Actor" |
| D9 | The connection-string redactor (`createRedactor`) reaches the application through `lib/data/client.ts` | Approved, implemented (S1) | here |
| D10 | Testing on shared DEV: dedicated test events, bounded concurrency, no tests that change permissions or rename tables, no `db:reset` | Approved, followed | the 2026-11-16 DEV entries |
| D11 | Migration 0004 applied to DEV only with separate approval | Approved, done 2026-11-15 | 2026-11-15 (D11) |
| D12 | The audit log is read through SQL access only; there is no product UI for it | Approved | here |
| D13 | `session.read` and `session.switch` are not audited | Approved, implemented | 2026-11-15 (S4) |
| D14 | An `ActorSource` column and constraint | **Withdrawn** (column removed; D8 instead) | — |
| D15 | Audit write timeout and retry: 1,500 ms overall, 1,000 ms first attempt, one retry for quick transient errors | Approved, implemented | 2026-11-15 (S3) "Write policy" |
| D16 | Performance thresholds, mutations and pages | Approved 2026-11-12, thresholds unchanged; **not met** -- see the findings and their waiver | 2026-11-16 (D-S4-9; S5 session 2), 2026-11-17 (waiver) |
| D17 | M12 comes before authentication: `Events_Users.Id` stays the identifier, `getCurrentUser()` the entry point, no authentication work in M12 | Approved | here |
| Q1 | `ActorUserId` is `Events_Users.Id`, `ActorName` a snapshot of the display name, no login column | Approved, implemented | 2026-11-15 (S3) |

The slice-level decisions (D-S4-*, D-S5-*) are in their slices' entries. M12
is delivered as one PR into `yardenah/events-board`, built in slices, not one
PR per slice as the plan first proposed.

Final pre-merge decisions:

- **Shutdown flush -- accepted as an operational limitation.** The plan
  required that a graceful SIGTERM flush pending page-view rows. S5 session 1
  showed a clean shutdown (exit 143) with no row lost, but did not show that a
  write still in flight at the signal completes, so this is **not fully
  verified**. The remaining uncertainty is accepted for this merge; no further
  DEV shutdown test is run. PM2's settings -- `kill_timeout` (at least 1.6 s
  for the 1,500 ms write deadline) among them -- are unverified and must be
  checked before deploying to production
  ([u_environment.md](u_environment.md) "Logs and the audit table in
  operation").
- **The final organizer/member walkthrough is satisfied by existing DEV
  sessions.** The API routes were exercised on DEV in S4 phases A and B
  (build `adc0190`) as the organizers Maya and Daniel and the members Priya
  and Tom; no API or shared library code has changed since -- only the three
  pages and `lib/pageAudit.ts`. Those pages were exercised as Maya
  (organizer and host), Tom (member) and without a cookie in S5 session 1
  (build `0a82b83`), and every later commit changes documentation only. The
  checks were HTTP-level, not click-throughs; M12 changed no rendered UI. No
  walkthrough is repeated.
- **The admin persona verified on DEV.** [TASKS.md](../TASKS.md) §7 asks for
  all five personas, and Sara had no recorded verification. One approved
  session, 2026-11-17 08:30:32-08:30:41 UTC, from a production build of the
  current code (with the S1 export change below), other developers notified:
  four requests as Sara on events Maya hosts -- the board (`board.view`,
  success), Engineering All-Hands (`event.view`, success, `view: host`), the
  same with `?edit=1` (`view: edit`), and cancelling the already-cancelled
  "Postmortem: Checkout Outage" (`event.cancel`, `rejected`, 409,
  `closed:cancelled`, refused before any write). Verified with read-only
  SQL: exactly four rows, each with Sara as actor and a request id equal to
  the response's; event, registration, invite and co-host counts and latest
  update times unchanged, both events untouched; no warning or error line
  and nothing naming Sara in the application log. Left on DEV: these four
  audit rows (table 823 → 827). With S4 and S5's sessions, all five
  personas have now acted on DEV with M12's code.
- **Seven unused S1 type exports removed.** `LogLevel`, `LogFormat`,
  `LogEvent`, `Logger` (`lib/log.ts`) and `RequestContext`, `ActorNote`,
  `AuditNote` (`lib/requestContext.ts`) were exported but referenced only in
  their own files. [TASKS.md](../TASKS.md) §7 asks for no unused exports, and
  the 2026-11-04 entry already applied it to types (`BadgeVariant`,
  `ButtonSize`), so only the `export` keyword was removed; the declarations
  stay, and the change is type-only, with no runtime effect. Other unused
  exports older than M12 were not part of this review.

Consequences: with S6 every M12 slice is implemented and documented. M12 is
not declared ready to merge here: its remaining non-performance requirements
are listed in [s_status.md](s_status.md) "Blockers".

## 2026-11-17 — Pre-PR review fixes: the server host behind `tcp:` and `\instance` is redacted, ten more unused exports dropped, connect failures are definite non-writes (M12)

Context: a review of the whole M12 diff (`c108499..6736a5a`) before the PR
confirmed three defects. None changes a response, a business result or the
D15 deadline and retry policy, and none touches the D16 findings or their
waiver.

Decision:

- **Redaction of the server host.** The connection-string redactor masked a
  server value and its part before the comma. The `mssql` driver also drops a
  leading `tcp:` and a `\instance` before it connects, and its errors name the
  bare host that is left -- so `Server=tcp:host,1433`, the Azure portal's own
  form, and `Server=host\INSTANCE` let the host through into `db.pool_error`,
  `api.unhandled_error` and `next.request_error`. `lib/data/redact.mts` now
  also masks the host derived the way the driver derives it. The rule
  predates M12; M12 is what sends driver errors to a collected log. DEV's
  connection string uses neither form. The database name and the login name
  stay readable, as before.
- **Ten unused exports.** `AUDIT_OPERATIONS`, `AUDIT_OUTCOMES`,
  `AUDIT_CHANNELS`, `AuditChannel`, `AUDIT_SUBJECT_TYPES`, `AUDIT_LIMITS`
  (`lib/audit.ts`), `PageAuditOutcome`, `PageAuditDetails`, `PageAudit`
  (`lib/pageAudit.ts`) and `HandlerOptions` (`lib/apiHandler.ts`) were
  exported but referenced only in their own files. As with the seven S1 types
  earlier the same day, only `export` was removed. With these, no export M12
  added is unused; older unused exports (`lib/date.ts`, `lib/seed.ts`,
  `lib/session.ts` and others) were not part of M12 and are left for a
  separate cleanup.
- **A connect failure is a definite non-write.** The writer classified a
  failure by its driver code alone, so a pool that could not connect --
  rejecting with `ESOCKET` or `ETIMEOUT` before any query -- was logged as
  `ambiguous` (and `ETIMEOUT` as `timeout`), contrary to the 2026-11-15 (S3)
  decision that a failure to get a connection is a definite non-write.
  `insertAudit` now marks the attempt unsent until immediately before
  `.query`; a failure while unsent is `reason: "connection"`,
  `ambiguous: false`. Whether it is retried is unchanged, and so is an
  attempt abandoned at the deadline, which stays ambiguous as S3 decided.

Verified locally: `check:redaction` 198 (15 new checks over five server
forms) and `check:logging` 212 (4 new checks), each new check shown to fail
with its fix removed; typecheck, lint, build and `check:tsql` clean. No DEV
access.

Consequences: the [TASKS.md](../TASKS.md) §7 "no unused exports" point is
met for M12's own exports. The rest of M12's status is unchanged -- see
[s_status.md](s_status.md) "Blockers".

## 2026-11-17 — PR review fixes: pretty log lines show error codes, and page renders log with their request id (M12)

Context: the automated review of the M12 PR (#56) raised two Medium
findings. Both were checked against the code and both held.

Decision:

- **Pretty output keeps the error code and SQL number.** `serializeError`
  already keeps an error's driver code (redacted, bounded) and its SQL
  Server number, and the JSON format prints them; the pretty format printed
  only `name: message`. An error reduced to its kind by `errorKind` has no
  message at all, so a pretty `audit.write_failed` line showed nothing but
  the name. `lib/log.ts` now appends `[code=… number=…]` to the error and to
  each `caused by` line, from the same already-redacted values. JSON output
  is unchanged, and no message, stack or field reaches either format that
  did not before.
- **A page render's context gets its request id.** A render's request
  context (React `cache()`) was created with no id -- only an API handler's
  is entered with one -- so a line logged during a render had none, though
  the response and the audit row carry it. `beginPageAudit`, the first
  statement of every audited page, now sets the render context's id to the
  validated one it already computes for the row, only when the context has
  none. Each render has its own context, so concurrent renders cannot share
  or swap ids; an API handler's id is never replaced. Renders of pages that
  are not audited still log without an id, as before.

Verified locally: 9 new `check:logging` checks (221 in all), each set shown
to fail with its fix removed; typecheck, lint, build, `check:tsql` and
`check:redaction` clean. No DEV access.

Consequences: none for responses, business results, audit rows or the
accepted D16 findings and limitations.

## 2026-11-22 — M13 decision register: organizational users and sign-in (approved, not yet implemented)

Context: M13 replaces the demo personas with the organization's users and
sign-in ([TASKS.md](../TASKS.md) §5 M13). Its plan was agreed over four
planning rounds against the repository at `d439a79`, read-only inspection of
the shared DEV database's catalog (no People row was read), and the
organization's reference files for its sign-in flow (`getUser.ts`,
`proxy.ts`, the `/api/user` route, `usersDAL.ts`, `session.ts`,
`next.config.ts`), which are not in this repository. The M12 register had to
be reconstructed afterwards because its plan was never written down here, so
this one is recorded at approval. **This entry is the exception to "an entry
is added after the decision is implemented", and it is marked as such: every
row below is approved and none is implemented.** Each slice's own entry will
record what was actually built and verified, and any departure from a row
here is a new entry that references this one.

Facts the decisions rest on, verified on DEV unless marked:

- `Events_*` and `dbo.People` are in the same database on DEV. In production
  they are in different databases on the same SQL Server instance (stated by
  the user); the production database name is configured by the organization.
- `People.UserName` is `nvarchar(50)`, nullable, with a non-unique index, so
  the schema does not guarantee one row per username. `PersonID` is the key;
  `FirstName`, `LastName` and `IsActive` are `NOT NULL`; `Email` is nullable;
  there is no job-title column.
- The organization links its own per-application permission tables to People
  by `UserName`, without a foreign key.
- Five foreign keys, the keys of `Events_EventCoHosts` and
  `Events_EventInvites`, the `(EventId, UserId)` unique key on registrations,
  and the append-only audit rows all depend on `Events_Users.Id`.
- A three-part name for People (`[database].[dbo].[People]`) works on DEV
  as well as the two-part one, and DEV's People and `Events_*` collations
  match.
- IIS preserves the `/MFT_Events` application prefix when it forwards a
  request to Next.js, and sends the authenticated identity in the
  `Authorization` header on every request, API calls included (both verified
  by the user in the organization's environment). Next.js cannot be reached
  except through IIS. The site is served over HTTP for now.

| Id | Decision | Why | Status |
|---|---|---|---|
| M13-D1 | **`Events_Users` stays, as a minimal mapping** (the plan's "alternative B"): the UUID key and every foreign key are kept; a nullable `UserName` with a unique index over non-null values is added; the display columns become nullable, keeping their values for the fixtures and staying empty for employees; a row is created on demand, at an employee's first sign-in or first invitation. Nothing from People is copied, so nothing is synchronized. | Replacing the UUID with a People key ("C") needs destructive changes to keys and foreign keys, orphans the fixtures and the audit history, or requires writing to People. A full local copy ("A") duplicates personal data and needs a sync that can go stale. | Approved, not implemented (S1, S3, S4) |
| M13-D2 | **People is reached through one configured name.** `dbo.People` on DEV; in production a configurable two- or three-part name. The setting is server-only, every part is validated against a strict identifier pattern and bracket-quoted, it is read in one module under `lib/data/`, and only that trusted value is ever placed in SQL text; every value stays a parameter. One connection, no synonym or view (both are refused by `check:tsql`). | Lets the same queries run in both environments by changing one setting, without a second connection and without any object in the organization's database. | Approved, not implemented (S3). *One connection* superseded on 2026-12-07 by M14-D2 (two instances); the rest stands |
| M13-D3 | **`Events_UserRoles`**: `UserName` primary key, a text `Role` limited by a `CHECK` to `member`, `organizer` or `admin`, optional `UpdatedAt` and `UpdatedBy`. No row means `member`; a `member` row means the same. The external permissions application uses `INSERT` and `UPDATE`; `DELETE` is optional. No `IsActive` column, no foreign key, and not touched by `db:reset` or the seed. | A role can be granted before someone first opens the board, People stays the only authority on activity, and the organization's application needs no numeric role ids. | Approved, not implemented (S1, S3) |
| M13-D4 | **Eligibility is `IsActive = 1` with a non-null `UserName`, nothing more.** No filter on `IsLegacyCopy` or `PersonType`. Sign-in refuses a username that matches more than one People row. | No authoritative definition exists for the other fields; the schema does not enforce one row per username. | Approved, not implemented (S3, S5) |
| M13-D5 | **The organization's session pattern, hardened.** A cookie holding a JWT signed with HS256 by `jose` (a new, pinned dependency). The signing and verifying code lives in a `server-only` module and is never `"use server"`. Changes from the reference: claim types are validated, the secret must be at least 32 bytes, one setting drives both the token and the cookie lifetime, an `aud` claim, a secret and cookie name of the Events Board's own, and `log` instead of `console`. Fixed one-hour sessions. Claims: `uid` (`Events_Users.Id`), `sub` (the username), `name`, `role`, `iat`, `exp`, `aud`. | A `"use server"` export is a callable endpoint, so in the reference anyone could have a token signed for any user. Fewer claims mean less to go stale and less personal data in a token that is readable over HTTP. The claims let `getCurrentUser()` answer without a database query; staleness of role and activity up to an hour was accepted. | Approved, not implemented (S2) |
| M13-D6 | **The IIS identity is compared with the token's `sub` on every request.** One server-side helper reads and normalizes the header (strip `Bearer `, trim, strip the configured domain prefix, check the username pattern, compare case-insensitively). In production a missing or malformed header is refused (a page goes to `/unauthorized`, an API answers `401 identity_unavailable`), and a header that names someone else is treated as an expired session. `proxy.ts` only assigns the request id and redirects a page request that has no session cookie; it is not an authorization boundary, and all verification is server code. | Over HTTP a cookie can be copied; the copy is useless to anyone who signs in to IIS as themselves. Rejecting a missing header keeps that boundary from silently disappearing if the infrastructure changes. | Approved, not implemented (S2, S3) |
| M13-D7 | **Sessions start at a `/api/user` Route Handler**, as in the organization's flow: read the identity, one directory read (People with the role and the mapping row), create the mapping row if missing, sign the token and verify it straight away, set the cookie (`HttpOnly`, `SameSite=Lax`, path the application's base path, `Secure` only when the configured application URL is `https`), redirect to a checked path inside the application. Not audited, like the persona routes (M12 D13). | The redirect pattern is what the organization runs; a self-check of the new token stops a misconfigured secret from becoming a redirect loop; `Secure` following the configured URL makes HTTPS a configuration change. | Approved, not implemented (S2, S3) |
| M13-D8 | **An expired session on an API call** is answered `401 session_expired`, before anything is written; `fetchJson` then reloads the page and the person repeats the action. APIs never redirect, and nothing is replayed. | A replay is only safe if every refusal is guaranteed to precede every write; a reload is simple and also refreshes a page that has been open for an hour. | Approved, not implemented (S2) |
| M13-D9 | **Personas stay, for development only** (the plan's "option A"). Under `next dev` the switcher signs a token through the same code, carrying `dev: true`; a production build returns 404 from the persona route, renders no switcher, ignores the organization's `USER_NAME` fallback, and refuses any token carrying `dev: true`. Under `next dev` only, a missing IIS header is accepted. | Keeps one token, one verifier and one permission path, and the persona walkthrough [CLAUDE.md](../CLAUDE.md) asks for. | Approved, not implemented (S2) |
| M13-D10 | **Hosting uses Next.js `basePath: "/MFT_Events"`**, from a build-time setting that is empty for local development, because IIS preserves the prefix. The `/events` route stays. Next.js adds the prefix to its own links, redirects and navigation; `fetchJson`, absolute URLs (built from the configured application URL, never from the request), the cookie path, share links and email links add it explicitly, in one place each, so nothing is prefixed twice. No `assetPrefix`-only setup and no change to IIS rewrite rules. | The reference application's `next.config.ts` uses `assetPrefix` alone, which suits a proxy that removes the prefix; IIS here keeps it, so `basePath` is the setting Next.js documents for a sub-path. `basePath` is fixed at build time, so each environment is built with its own value. | Approved, not implemented (S6) |
| M13-D11 | **One People search endpoint with an explicit purpose**, `GET /api/events/[id]/people?q=…&purpose=invite\|share`, open only to someone who may manage the event, returning at most five `{ name, username or user id }` and never an email. `invite` leaves out whoever `getInvitationAvailability()` refuses — people already invited and people who already manage the event. `share` does **not** leave out people already invited; whoever the share action would refuse (yourself, someone who cannot see the event) is not offered. The final route shape is checked against the repository's conventions in S5. | A host must still be able to email someone they invited yesterday. Using the same `lib/permissions.ts` rules for the offer and for the action keeps the picker from offering what the server then refuses, and the server-side checks stay the authority. | Approved, not implemented (S5) |
| M13-D12 | **Inviting and sharing accept an employee by username** as well as a known user by id. Inviting creates the mapping row if needed and runs the existing rules; sharing creates no row and keeps every existing check (not yourself, can see the event, plausible address; inactive recipients refused). An invitation grants no role. | Lets a host reach an employee who has never opened the board without storing anything for a one-off email. | Approved, not implemented (S5) |
| M13-D13 | **`AllowEmails` is not read in M13.** The existing email rule has no consent concept, and the field's meaning is undocumented; it is an open business question to settle with People's owner before production. | Avoids inventing a rule — in either direction — from an undocumented field. | Approved; question open |
| M13-D14 | **No job title for employees**; the fixtures keep theirs. **Inactive employees keep their registrations**, `going` ones still count, hosts remove them with the existing controls, and nothing cleans them up automatically. | People has no title column; deleting or ignoring history would change capacity and audit meaning. | Approved, not implemented (S4) |
| M13-D15 | **Route Handlers remain the default**; Server Actions are allowed where a concrete need justifies one. M13 needs none. Token, session and data-access helpers are never Server Actions. | Every M13 endpoint either needs `withErrorHandling` (request id, logging, audit) or is a redirect, which the organization also writes as a Route Handler. See [CLAUDE.md](../CLAUDE.md) "API routes". | Approved; the convention change is made in S0 |
| M13-D16 | **Database safety.** Migration 0005 is additive and is applied to shared DEV only with separate approval; test data on DEV is scoped and approved per slice; People and every organization-owned object stay untouched; the runtime login needs only `SELECT` on People. | DEV is shared with other developers and holds the organization's data. | Approved |

Consequences: nothing changes in the application until S1. The slice plan,
its approval boundaries and the checks that only the organization's
environment can answer are in [s_status.md](s_status.md).

## 2026-11-23 — M13 S1: migration 0005 applied to shared DEV (M13-D1, D3, D16)

Context: S1 implemented `migrations/0005_add_user_name_and_user_roles.sql`
(commit `c314a88`) as M13-D1 and M13-D3 describe. M13-D16 required a separate,
explicit approval before applying it to the shared DEV database, after a
read-only preflight and with the other developers notified.

Decision: applied once, on 2026-11-23 at 07:52:32 UTC (history `AppliedAt`
07:52:32.879), from `yardenah/m13-organizational-auth` at `c314a88`, with the
migration file unchanged since that commit. The target was identified before
anything ran: Azure SQL (engine edition 5), database `AccessPoint`, default
collation `SQL_Latin1_General_CP1_CI_AS`. Immediately before: 0005 the only
pending migration, no locks or DDL on `Events_*` objects, the migration's own
precondition satisfied (all six display columns with their 0001 type, length
and the database default collation), every fixture row already valid under
the new constraints, and only the two expected CHECK constraints depending on
the altered columns. The runner exited 0 after 16 batches. Nothing was seeded,
reset or retried, and no test row was inserted.

Verified afterwards with read-only catalog queries against a snapshot taken
before: migrations 0001–0005 applied, none pending, 0005 recorded once.
`Events_Users.UserName` is `nvarchar(50) NULL`; the six display columns are
nullable with their original types, lengths and collation;
`IX_Events_Users_UserName` is unique and filtered to non-null values; all six
CHECK constraints (Role, Accent, UserName and LocalComplete on `Events_Users`,
Role and UserName on `Events_UserRoles`) are enabled and trusted;
`dbo.Events_UserRoles` has its clustered primary key on `UserName`, the
approved four columns and zero rows. Unchanged: every row count, the fixture
ids and values (compared by hash), the five foreign keys to `Events_Users`,
the other `Events_*` constraints and indexes, People's catalog metadata (no
People row was read) and every object outside the `Events_*` tables
(compared by hash). Only `Events_UserRoles` was added as a table.

Consequences: S1 is complete and marked Done on Monday.com; S2 has not
started. Migration 0005 has **not** been applied to production. Success on
Azure SQL does not prove it runs on SQL Server 2008 R2: before production the
feature floor and the driver, TLS and TDS connection must be verified there,
the precondition must pass on the production database, the Events database's
default collation must be compared with People's (its case sensitivity decides
whether usernames that differ only in case match), and the grants are needed
(`SELECT` on People for the runtime login; `INSERT` and `UPDATE` on
`Events_UserRoles` for the permissions application). Any extra index, view or
user-created statistic on the six columns there would make the migration fail and roll
back. On DEV, code from before M13 still assumes the display columns are never
NULL, so the other developers are told before S3 inserts the first
organizational row.

## 2026-11-24 — M13 S2: signed sessions, the IIS identity check, page refusals and development-only personas (M13-D5, D6, D8, D9, D15)

Context: S2 implements the session core of the M13 register (2026-11-22) in
three approved steps — Foundation, Session, Pages & Client — on
`yardenah/m13-organizational-auth` on top of `9eb2f15`. Before implementation
the S2 plan review settled three gaps the register left open. They are
recorded here as slice decisions, named `M13-D-S2-<n>` after M12's
`D-S<slice>-<n>`, so they cannot be mistaken for register rows:

| Id | Decision | Why |
|---|---|---|
| M13-D-S2-1 | **Development, no cookie: the default persona (Maya) stands in**, marked `actorFallback` in the audit row. A cookie that is present but invalid, tampered with, malformed, expired, for a missing user or for someone else is **never** replaced by Maya, in development either: an API answers 401, a page goes to `/unauthorized`. Production has no fallback. Temporary: revisited in S3. | Keeps `next dev` usable before S3 brings sign-in, without letting someone whose session failed silently become a different person — Maya is an organizer. |
| M13-D-S2-2 | **One `Events_Users` primary-key read per authenticated request, until S4.** Identity and role come only from the verified token; the row supplies email, title, initials and accent, which today's `User` and its components need and the minimal token does not carry. A missing row refuses the session (`user_missing`); never People. | D5 hoped for no query per request, but making the token carry display fields would put more personal data in a cookie readable over HTTP. S4 reshapes `User` and removes the read. |
| M13-D-S2-3 | **The `app/(board)` route group.** The board's pages and `AppShell` move into it; URLs are unchanged. `/unauthorized`, `/server-error` and the app-wide 404 render outside it, in `StandalonePage`, without a session. | A page that needs no session must not sit inside a frame that checks one, or a refused session would loop. |
| M13-D-S2-4 | **How a refusal reaches a page and the browser** — the plan's "settled during implementation" items. `getCurrentUser()` throws the 401 inside a route handler and redirects in a render, telling the two apart from the request context `withErrorHandling` enters; in a render it runs once per render (React `cache`). Targets: `/unauthorized?reason=session_expired` or `?reason=identity_unavailable`, `/server-error` for a missing secret. Until S3 a missing session also goes to `/unauthorized` rather than to the not-yet-existing sign-in route (`MISSING_SESSION_TARGET`, one constant). A refused page's audit row is `denied`, 401, with the reason. `fetchJson` reloads once on `401 session_expired` and never settles; nothing is retried. `jose` 6.2.17, exact. | No caller has to remember a different function; a page never renders as anyone after a refusal; redirecting to a route that 404s until S3 would be a worse dead end than a page that explains; the audit row says what happened rather than `error`; a reload refreshes the page and replays nothing. |

Decision, as implemented:

- **Token and cookie (D5).** `lib/auth/token.ts` signs and verifies an HS256
  JWT with `EVENTS_SESSION_SECRET` (`lib/auth/config.ts`: at least 32 bytes,
  10 distinct characters, no `<` or `>`; fails closed with a 500 in every
  environment). Claims `uid`, `sub`, `name`, `role`, `iat`, `exp`, `aud`
  (`mft-events-board`), plus `dev: true` and `sub = dev:<uid>` on persona
  tokens. Verification allows HS256 only, checks signature, audience and
  expiry, requires exactly 3600 seconds and every claim's type and shape,
  refuses extra claims and header parameters, and returns a reason code,
  never a `jose` error. The cookie is `eb_session`: HttpOnly, SameSite=Lax,
  `Path=/`, `Max-Age=3600`, `Secure` only when `EVENTS_APP_BASE_URL` is https.
  The unsigned `eb_persona` cookie is ignored and deleted when a session is
  issued.
- **The IIS identity (D6).** `lib/auth/identity.ts` compares the
  `Authorization` header with the token's `sub` on every request: `Bearer `
  stripped, `EVENTS_IIS_DOMAIN` required as the prefix when set and refused
  when not, the username pattern checked, case-insensitive. Missing or
  malformed: `401 identity_unavailable` (a missing header is accepted under
  `next dev` only); someone else: `401 session_expired`.
- **Personas (D9).** Under `next dev` only: the switcher, `/api/session`
  (fixtures only) and persona tokens. Any other build: no switcher
  (`CurrentUser` shows who is signed in), the route answers 404, persona
  tokens are refused.
- **The proxy (D6).** In production, a GET or HEAD page request with no
  `eb_session` cookie is redirected to `/unauthorized?reason=session_expired`.
  It checks presence only, never validity, and never `/api`; it is not a
  security boundary.
- **Route Handlers only (D15).** No Server Action; no auth, token, session or
  data module is `"use server"` (`check:auth` scans for it).

Verified: `typecheck`, `lint`, `build`, `check:tsql`, `check:logging`
(221/221), `check:redaction` (198/198) and `check:auth` (210/210, bare Node,
synthetic secrets and identities; mutation checks showed the production
no-fallback and persona-token rules are each caught). Live under `next dev`
against shared DEV: all five personas through the switcher; persistence across
reloads and client navigation; garbage, tampered, wrong-secret, expired and
mismatched sessions refused with 401 on the API and a redirect on pages (and
on client navigation), never Maya; the `/unauthorized` persona recovery;
`fetchJson`'s single reload with no retry (the 401 simulated in the page's
`fetch`, so nothing reached the server). On a **local** production build
(`next start`) with hand-signed tokens and simulated headers: the proxy
redirect, no switcher, the persona route 404, persona tokens refused, the
identity header missing, mismatched and matching. Audit rows carried the right
actor, `actorFallback` only on the no-cookie fallback, and `denied`/401 with
the reason for every refusal. Each refused page logged one
`auth.session_rejected` line, with its request id — which also closed the two
logging observations from the Session walkthrough (a line without a request
id when `AppShell` resolved before the page's audit helper, and a duplicate
line from the layout and page each resolving). No `Events_*` table other than
`Events_AuditLog` changed (row checksums compared before and after).

Consequences: until S3 nobody can sign in to a production build. Not
verified, and deployment prerequisites rather than tested facts: that IIS
**replaces** any `Authorization` header a browser sends; the domain and
username format IIS really sends, and `EVENTS_IIS_DOMAIN`'s production value;
one `EVENTS_SESSION_SECRET` shared by every PM2 instance; `NODE_ENV=production`
on the server. None of the local production-mode tests involved IIS. A
full render whose layout refuses before the page has started its audit row
writes no page row; the log line remains. A client-side navigation does not
re-render the shared layout, so there each page's own `getCurrentUser()` is
the check — every board page calls it, and `check:auth` holds that.

## 2026-11-24 — A development session that runs out falls back to the default persona, accepted until S3 (M13-D-S2-5)

Context: the S2 Pages & Client walkthrough found that under `next dev` a
session that simply runs out ends as Maya. M13-D5 gives the token and the
cookie the same one-hour lifetime, so the browser deletes the cookie at the
moment the token expires; the next request carries no cookie at all, which the
server cannot tell from a first visit, and M13-D-S2-1 lets a cookieless
development request fall back to Maya. Keeping the cookie longer than the
token would let the server see the expired token and refuse it.

Decision (approved by the user, 2026-11-24): keep both lifetimes at one hour
and accept the fallback after natural expiry as temporary development
behaviour. The cookie's lifetime is **not** extended beyond the token's merely
to tell an expired session from a missing one. M13-D5 is unchanged.

What still holds: a cookie that is present but invalid, malformed, tampered
with, expired or otherwise refused never falls back to Maya — it is a 401 on
the API and `/unauthorized` on a page, in development too. Production has no
fallback at all: a missing cookie is a redirect (pages) or a 401 (API).

Consequences: **S3 follow-up** — when organizational sign-in is implemented,
revisit the development no-cookie fallback (M13-D-S2-1) and with it this
behaviour. Not implemented now. Tracked in [s_status.md](s_status.md).

## 2026-11-25 — M13 S3: organizational sign-in, the read-only People directory, and no default persona (M13-D1–D4, D6, D7, D16)

Context: S3 implements organizational sign-in on top of S2 (`fd2eed8`). The S3
plan review settled four questions, recorded here as `M13-D-S3-<n>`, like the
S2 slice decisions:

| Id | Decision | Why |
|---|---|---|
| M13-D-S3-1 (C1) | **No default persona, in any environment.** No session cookie is no session: an API answers 401, a page goes to the persona choice under `next dev` and to sign-in in production. A refused cookie is the same. Development personas stay, chosen explicitly. Both lifetimes stay one hour. **Supersedes M13-D-S2-1 and M13-D-S2-5**: the development fallback is gone, and with it the expiry-to-Maya behaviour. | One rule everywhere — no cookie means nobody — and nobody is ever silently somebody else. |
| M13-D-S3-2 (C2) | **Employees' display waits for S4.** Mapping rows keep every display column NULL (M13-D1). The only change is what prevents runtime failures: `toUser` turns NULL text columns into empty strings, because the invite and share pickers lower-case every candidate's name and title and the share route trims the address. No temporary display system; blank is acceptable until S4. | Avoids building a second display design S4 would replace. |
| M13-D-S3-3 (C3) | **Organizational identity is never trusted under `next dev`.** `/api/user` sends a development request to the persona choice without reading the header, and there is no impersonation setting. Sign-in is tested with controlled dependencies (`check:auth`) and on a local production build bound to `127.0.0.1` with simulated headers. | Without IIS in front, anyone who can reach a server can put any name in a header; the dev server listens on the network. |
| M13-D-S3-4 (C4) | **The username pattern is not widened.** A well-formed identity in characters the pattern refuses (`#`, Hebrew letters) is refused as `not_eligible`. DEV tests use People rows that are plainly test records; one temporary organizer role row is allowed for them, labelled, and is not removed without approval. | Keeps the per-request identity check as strict as S2 made it; touches no real employee's permissions. |

Decision, as implemented:

- **`GET /api/user`** (`app/api/user/route.ts`, logic in `lib/auth/signIn.ts`):
  configuration, then a loop guard (`eb_signin`: a count of sessions issued
  to this browser, each within a minute of the previous one; a fourth shows
  `session_not_stored`), then
  the IIS identity, then **one directory read** — `SELECT TOP 2` from the
  configured People table, left-joined to `Events_UserRoles` and
  `Events_Users` in this database's collation (`lib/data/people.ts`). None,
  two, inactive, a People spelling or name a session cannot carry: not
  eligible, nothing written. Role: the role row's `organizer` or `admin`,
  otherwise `member`. The mapping row is the existing one or a new one (`Id`,
  `UserName` only); a duplicate key from a racing first sign-in is answered by
  reading the winner's row. The token is verified before the cookie is set
  (`issueSession`, M13-D7). Always a `303`, never cached; `returnTo` only if it
  is a checked path inside the application. Logged as `auth.sign_in` /
  `auth.sign_in_refused` with reason codes; not audited (M13-D7).
- **The People name** (M13-D2): `EVENTS_PEOPLE_TABLE`, default `dbo.People`,
  two or three plain identifiers, bracket-quoted (`lib/data/peopleTable.mts`).
- **Redirects**: production pages with no or a refused session go to
  `/api/user` (the proxy keeps the page as `returnTo`); development pages to
  `/unauthorized?reason=no_session` or `session_expired`;
  `identity_unavailable` stays `/unauthorized`. New reasons `not_eligible` and
  `session_not_stored`.
- **Guards**: `check:tsql` now treats a template interpolation as a table name
  it does not own, so a write through the interpolated People name is
  refused; `db:check` probes People read-only (columns, permissions,
  collation, duplicates, usernames outside the pattern).

Verified on DEV, read-only first: People has 2,677 rows, 1,822 eligible under
M13-D4, no duplicate usernames, the same case-insensitive collation as the
Events tables, and **3 eligible usernames outside the pattern** (two with
Hebrew letters, one with `#`) — a data question for People's owner. The DEV
login can also INSERT, UPDATE and DELETE People; the application never does.

Verified: `typecheck`, `lint`, `build`, `check:tsql` (and its self-test with
interpolated targets), `check:logging`, `check:redaction`, `check:auth`
(sign-in branches, roles, the race's single id, `returnTo`, the loop guard,
log content; mutation checks showed a default `organizer`, a missing
ambiguity check and trusting the header under `next dev` are each caught),
`db:check`. On a local production build bound to `127.0.0.1`, against DEV,
with simulated headers: no cookie to sign-in and back; missing, malformed,
unknown, inactive and `#` identities refused with nothing written; three
simultaneous first sign-ins producing one mapping row; member and organizer
roles; repeat sign-in and letter case; mismatch, expiry and a persona token on
a page going to sign-in; the API answering 401. Audit rows carried the
employee's mapping id and People name as actor. Under `next dev`: no cookie to
the persona choice, `/api/user` ignoring an identity header, personas, and the
board and detail pages rendering with employee rows present.

DEV rows written (M13-D16, C4): two `Events_Users` mapping rows, for People
PersonID 28185 and 28187 (both plainly test records), and one
`Events_UserRoles` row for 28187 (`organizer`, `UpdatedBy = 'M13-S3 temporary
test role'`). People unchanged (row count, checksum of every row, latest
`LastUpdate`); events, registrations, invitations and co-hosts unchanged.

Review: an independent review of the S3 diff found one open redirect, fixed
before completion — `safeReturnPath` checked the raw `returnTo` for `//` but
returned the normalized path, so `/.//evil.example` and other dot-segment
forms became `//evil.example`. The normalized result is now checked too, with
eight such cases in `check:auth`. It also noted that People's collation in
production decides whether letter case matters at sign-in (a deployment
check, below).

Consequences: none of this proves IIS. Still prerequisites: IIS replaces the
browser's `Authorization` header; the username it sends is `People.UserName`
(and, if People's production collation is case-sensitive, in the same case);
the domain format; the production People name with a SELECT-only grant; one
secret across PM2 instances. Employees display blank in lists until S4.
`first_sign_in` is logged by every request that found no mapping row, so a
race logs it more than once while creating one row.

## 2026-11-25 — M13 S4: People-backed user display, batched user reads, and the signed-in user from the token alone (M13-D1, D3, D11, D12, D14, D-S2-2, D-S3-2)

Context: S4 makes the board show employees as People knows them, on top of S3
(`9cf2b2e`). The S4 plan review settled five questions, recorded here as
`M13-D-S4-<n>`:

| Id | Decision | Why |
|---|---|---|
| M13-D-S4-1 (C1) | **The signed-in user is the verified token and nothing else**, for employees and development personas alike: id, name and role from the token; initials and accent computed from its name and id by the functions every list uses; no email or title. **No per-request read** of `Events_Users` or People. A development token must name one of the five fixtures (`not_persona`), stated where the token is used now that no row read refuses other ids. The personas' avatar colours may change from their stored ones. The token stays a snapshot of identity and role at sign-in; no live role refresh, no lifetime change. **Completes M13-D-S2-2**, whose temporary primary-key read is removed, and with it `user_missing`. | M13-D5's goal of no query per request; one source of identity; the rail and the lists can never disagree. |
| M13-D-S4-2 (C2) | **Employee initials and accent are computed, never stored**: initials from the first letter of the first and the last word of the name (first and last name for an employee; Hebrew and English); accent a stable hash of the application user id over the existing six accents. The same helpers (`lib/userDisplay.ts`) for everyone, fixtures included. Employees have no job title; fixtures keep theirs (M13-D14). | Nothing copied from People (M13-D1); a person looks the same everywhere. |
| M13-D-S4-3 (C3) | **A mapping row whose username no People row carries, or more than one does, is never guessed**: the fixed label "משתמש לא זמין" (`USER_LABELS.unavailable`), no email, `member`, never offered as a new invitee or share recipient. Its history — registrations, invitations, hosting — stays and is shown under the label; nothing is deleted or rewritten. | M13-D4's no-guessing rule, applied to display; a missing directory row grants nothing. |
| M13-D-S4-4 (C4, and Option A of the inactive-employee review) | **Inactive employees keep everything they have and start nothing new.** They are shown by People name wherever they appear, their registrations are kept and a `going` one still counts toward capacity (M13-D14), and nothing is cleaned up automatically. They are left out of the invite and share pickers, and the invite (`POST`) and share routes answer them with the same `404` as nobody at all; revoking their invitation stays open. The rule is `isAddressable()` in `lib/permissions.ts`, asked by both the pickers and the routes. **Option A (approved 2026-11-25): an inactive employee, and one whose People record is missing or ambiguous (M13-D-S4-3), has the effective role `member` whenever another person's permission check evaluates them** — whatever `Events_UserRoles` says. That role is never anyone's own: the signed-in person's role comes only from their token. It changes one outcome: an inactive *former admin* is no longer someone who "may manage" every event, so a host can take back their `going` place through the existing removal control, subject to every existing event rule (approval or invite-only, published, not started, not cancelled). An active admin's place stays protected (`manager`). A former organizer is unaffected — no rule about another person reads `organizer` — and hosts stay protected by hosting, not by role. | M13-D12 refuses inactive recipients; S4 is the first time employees reach these lists with real addresses, and the same 404 does not reveal that someone left. Option A: a manager's place is not removable because a manager leaves by withdrawing (2026-09-30); an inactive employee cannot sign in, so cannot withdraw, and if a former admin kept the role nobody — no host, no other admin — could ever free the seat, contradicting TASKS.md M13 and M13-D14 ("hosts can remove them with the existing controls"). TASKS.md also gives inactive employees no access, so they hold no elevated standing either. Before S4 every employee's role read as empty, so this keeps that for inactive employees while fixing it for active ones. Trade-off: the signed-in person's role is a one-hour snapshot, so someone made inactive mid-session can still act as an admin until their session ends, while other people's checks already treat them as a `member`; a host could remove their place in that window. Accepted: it grants nobody anything new, and status changes take effect at the next session (TASKS.md M13). |
| M13-D-S4-5 (C5) | **Minimal Events-owned DEV test data for the live check**, created through the application, not by SQL: one draft, invite-only event organized by PersonID 28187's mapping row, and one invitation of PersonID 28185's mapping row. Left in place; cleanup needs explicit approval. The S3 temporary role row is untouched. | No employee hosted or was invited to anything, so the host and invite lists could not otherwise show one. |

What S4 decided without a separate question, all within the approved scope:

- **Other employees' roles come from `Events_UserRoles`** by sign-in's rule
  (`directoryRole`, now shared by sign-in and the resolver). Before S4 an
  employee's role read as the NULL `Events_Users.Role` wherever the board
  reasons about someone else, so an employee admin was offered as an
  invitee, could not be emailed an invite-only event they may see, and had a
  removable place. The S4 status row's "and the role table" is this.
- **The signed-in person's own role is never this effective role**: it comes
  only from their token, as before.
- **Lists carry no email address.** The host's pickers now carry every
  employee who has signed in, and they reach the browser; nothing on a screen
  shows an address. `hasEmail` is kept server-side; only `db.users.get`, used
  by the routes that act on one person, keeps the address. Fixtures' stored
  addresses no longer reach the browser either.
- **Share recipients also need a usable address**, so a host is not offered
  someone the send would refuse.
- **The full-directory read stays for the host's pickers** until S5's search
  (M13-D11); every other screen reads only the people it shows.

Verified: `typecheck`, `lint`, `build`, `check:tsql`, `check:logging`,
`check:redaction`, `check:auth` (the resolver for fixtures, active, inactive,
missing, ambiguous and nameless rows, NULL and blank email, every role value;
Hebrew and English initials; the accent's stability and spread; de-duplication,
malformed ids, an empty set reading nothing, 1,200 ids in three statements;
the statement's shape; the board and detail loaders against a controlled store
— which ids are read, never the directory for a non-host, who is a candidate,
recipient or removable; the routes' refusals; the token-only user and the
persona rule), `db:check`, `git diff --check`. Twelve deliberate breakages
(an inactive or unidentifiable employee keeping a role, the role table ignored,
an ambiguous row guessed, batches over the limit, no de-duplication, pickers
ignoring addressability or addresses, the board reading the directory, the
accent palette, the persona rule, the rail's accent, the invite route's
refusal) were each caught, and the code restored. The user read run read-only
against DEV: 7 rows, both employees resolved with their People names, the
organizer's role from the role table, no address in a list. Under `next dev`:
Daniel (organizer) and Tom (member) — board, detail, the invite picker listing
the two employees by name, the same avatar colour in the rail and the lists,
an invite-only event a 404 for Tom, no address in any page. On a local
production build bound to `127.0.0.1` with simulated IIS headers: both
employees signed in with their existing mapping rows and roles, the rail
showing the People name and computed initials, the draft created and the
invitation added through the API, the host's page showing both employees by
name with no address or username anywhere in it, the draft a 404 for the
invitee, sharing a draft refused, the persona route a 404.

DEV rows written: one `Events_Events` row,
`e8bb1eb6-08e2-4f44-acba-dde60cd714cb` ("M13 S4 test — draft, do not
publish", draft, invite-only), one `Events_EventInvites` row (that event,
PersonID 28185's mapping row), and the nine audit rows those requests wrote.
People unchanged (row count and checksum of every row); `Events_Users`,
`Events_UserRoles`, registrations and co-hosts unchanged.

Review: an independent review of the S4 diff found no correctness or
authorization defect. It found that every API route which loads the event's
detail (edit, publish, cancel, approve, reject, restore, remove, invite) read
the whole directory, joined to People, for a host only to discard the picker
lists. Fixed: `getEventDetailForViewer` takes `pickers`, which only the event
page passes; without it a host's load reads just the hosts and the people
with registrations, and the invite and share lists are `null` (no route reads
them). `check:auth` holds both paths and that only the page asks; making
`pickers` the default is caught. It also asked whether the People joins can
use People's username index: on DEV the compiled plan shows index seeks on
`IX_People_UserName` for both; production depends on People's collation and
column type (below). Noted and left as known limitations: an unreadable or
misconfigured People table now fails every page, not only sign-in, as a
generic 500; employees have an empty title, so the pickers' title search
never matches them.

Inactive-employee review (before the commit): traced an active admin, an
inactive former admin, an inactive former organizer, an inactive member, and
a missing or ambiguous People record through the resolver, the permission
rules and the invite, share and removal routes. Option A was approved as
recorded in M13-D-S4-4. `check:auth` now also holds that a `going` attendee
with no People row, or two — each with an admin role row — is listed under
the label, counted, and removable by a host, that the existing event rules
(draft, cancelled, started, open access) still close removal for them, and
that an active admin's place stays closed as `manager` while an inactive
former admin's is open. Letting an unresolved or inactive record keep its
role row's role is caught.

Consequences: the host's event page reads the whole directory, joined to
People, until S5 — fine on DEV, growing with every employee who signs in. Every user read joins People by username in this
database's collation, so in production a People collation that differs would
keep those joins from using People's username index (a deployment check in
[s_status.md](s_status.md)). A change in People shows in lists at the next
page load, but in the signed-in person's own rail only at their next sign-in.

## 2026-11-25 — M13 DEV test-data cleanup: the S3 temporary role and the S4 test event (M13-D16)

Context: the S3 and S4 live checks left a temporary `organizer` role row for
PersonID 28187 (`UpdatedBy = 'M13-S3 temporary test role'`) and the S4 draft
event `e8bb1eb6-08e2-4f44-acba-dde60cd714cb` with its one invitation. The user
approved removing exactly those three records and restoring the original
role state.

Decision: one guarded transaction, run outside the repository, in the manner
of the 2026-10 host-held registration cleanup. Before it: the database was
confirmed to be DEV (the Azure SQL DEV server, `AccessPoint`, not the
SQL Server 2008 R2 production server); the snapshots recorded during S3 showed
the role table was empty before S3, so restoring it meant removing the row,
not changing it; the role table's checksum was unchanged since S3 inserted the
row; nothing referenced the event but its one invitation (no registrations,
no co-hosts); and every row was backed up. Inside it, under the event-row
lock, every condition was checked again; exactly one invitation, one event and
one role row were deleted, and any other count would have rolled back. The
application's own event delete was not used: it is a soft delete, which would
have left the rows and written another audit row.

Verified afterwards: the role table is empty; `Events_Events` has its exact
pre-S4 checksum; People, `Events_Users`, registrations and co-hosts are
unchanged; the event's eight audit rows remain (the audit log has no foreign
keys and is never cleaned). An invitation of 28187's row to Daniel's event
`231c9cf9-…`, added by the Sara Klein persona from a manual browser session,
was found and left untouched, as outside the approved scope.

---

## 2026-11-26 — M13 S5: the People search, inviting and sharing by username, and no whole-directory read (M13-D4, D11, D12; supersedes parts of M13-D11, M13-D-S4-2 and M13-D-S4-4)

Context: S5 replaces the invite and share pickers' full lists with a People
search, on top of S4 (`fd00391`). The plan review settled C1–C6 and a
follow-up settled D1–D4; one condition of C6 was revised before
implementation. Recorded here as `M13-D-S5-<n>`. Where a row changes an
earlier accepted decision, it says so; the earlier rows stand as the record of
what was decided then.

| Id | Decision | Why |
|---|---|---|
| M13-D-S5-1 (C1) | **Employees are identified by People username, development fixtures by user id**, with explicit routes beside the id routes: `POST /api/events/[id]/invitations/by-username/[username]` and `POST /api/events/[id]/share-emails/by-username/[username]`. The id routes keep working for anyone with a user row; revoking stays the id route's `DELETE`. | An employee who has never opened the board has no id to send; two explicit routes avoid guessing whether a segment is an id or a username. |
| M13-D-S5-2 (D1) | **The search is an unaudited POST**, `POST /api/events/[id]/people` with `{ q, purpose }`. **This changes the route shape of M13-D11** (`GET …/people?q=…&purpose=…`); everything else in D11 stands. Read-only, manager-only, no audit row (C5), the text never in a URL, a log or an error. | IIS and other access logs keep query strings; part of somebody's name should not end up there. |
| M13-D-S5-3 (C2, D2) | **Fixtures are searched, invited and shared with only on a development server**, by the existing `isDevelopment()` rule that already confines signing in as one. `isAddressable()` now takes the environment, so every route enforces it, the id routes included, not only the search. Existing fixture invitations, registrations and history are untouched. **This changes M13-D-S4-4's `isAddressable()`**, which accepted a fixture everywhere. | A production build must never start something new with a demo person, whatever rows its database holds. No new flag or mechanism. |
| M13-D-S5-4 (C3) | **Contains matching** on first name, last name, `first last` and username; 2–50 characters, case-insensitive (People's collation), LIKE wildcards escaped, the text a parameter; at most five results. Username prefix matching was measured and rejected: alone it is the cheapest, but beside a name search the statement reads People in full either way. | People has no name index, so every name search reads the table; contains finds someone from part of a name at no extra cost, and one rule is easier to predict. |
| M13-D-S5-5 (C4, D3) | **An employee's avatar accent is keyed by their lower-cased People username everywhere** — search results, lists, and the signed-in person's rail (from the token's `sub`); fixtures stay keyed by user id. **This changes M13-D-S4-2**, which keyed every accent by user id; an already-mapped employee's colour may change once. | An employee found before they have a user row, then invited, listed and signed in, keeps one colour. No column, no migration. |
| M13-D-S5-6 (C5) | **No audit row for a search**; no search text in any log or response; non-sensitive reason codes only. Invitations and shares stay audited as before; the by-username routes declare the same operations and record the person's user id as the audit subject (`noteAuditSubjectUser`), never the username. | A search changes nothing; the names a host types are not an audit fact. |
| M13-D-S5-7 (D4) | **A 500-candidate cap with an honest `incomplete`.** The People statement returns `TOP (501)` in a fixed order; the application walks at most 500, keeps whoever the existing rules accept, stops at five, and answers `incomplete: true` when the 501st row existed and fewer than five were found — keeping whoever was found. The dialog then asks for more letters; a cut-off search is never shown as "nobody matches". | A fixed 25-row window could answer "nobody" while an eligible person matched further down (share on an invite-only event made that the common case). The rules stay in `lib/permissions.ts`, nothing moves into SQL, and memory stays bounded. |
| M13-D-S5-8 (C6, revised) | **Live verification may create at most one further permanent `Events_Users` row**, for a People record that is plainly a test record, only through the invitation under test — never by SQL — with no role, no People change and no email to anyone. Temporary events and invitations are reported, not cleaned up without approval. | Proves the never-opened-the-board invitation against the real database, which fakes cannot. |

What S5 decided within that scope:

- **Search eligibility reuses the action rules**: `canOfferInvitation` (an
  addressable person `getInvitationAvailability()` would let in) and
  `canOfferShare` (addressable, a usable address, not the caller,
  `canViewEvent()`), plus sign-in's username pattern; an employee with no
  user row yet is resolved with an empty id, which no list or host can match.
- **Acting by username uses sign-in's People read and rules**
  (`resolveEmployee`); `createEmployeeInvitation` checks the invitation rule
  before creating anything, creates the user row only if missing, and invites
  through the existing locked write. Built from injected steps, like
  `createSignIn`, so `check:auth` drives the whole flow with fakes.
- **Both share routes run one `shareEvent()`** (`lib/shareEmail.ts`), so the
  refusal order and the address checks exist once; `check:logging` now also
  checks that helper's commit note.
- **Nothing reads the whole directory**: `db.users.list()`, S4's `pickers`
  option, `EventInvitations.candidates` and
  `EventDetailContext.shareRecipients` are gone; a host's page reads the
  hosts, everyone registered and everyone invited in one batched read.
- **Sign-in's People read also returns the address**, used only by the share
  route that names its recipient by username; it never leaves the server.

Verified: `typecheck`, `lint`, `build`, `check:tsql`, `check:logging` (the
audit matrix with both new routes, twenty handlers, the share helper's commit
note), `check:redaction`, `check:auth` (350 checks: query and purpose
validation, wildcard escaping, the statement's shape and parameters; an
eligible person behind 30 ineligible matches; exactly 500 matches with none
eligible as a definite answer; 501 matches as `incomplete`; partial results
kept; five found as complete; the invite and share eligibility matrix
including an unmapped employee admin, the already invited, an unacceptable
username, a duplicated username, the caller and no address; fixtures only in
development; result fields; one accent before and after the user row and in
the rail; `resolveEmployee`; the invitation flow by username with fakes —
rules before the row, one row then reuse, refusals writing nothing, two at
once ending with one row, a refusal under the lock; no user-row writer
reachable from search or share; no role writer anywhere; route labels and the
audit subject without the username), `db:check`, `git diff --check`. Fifteen
deliberate breakages (truncation ignored, a 25-row window, the 501st row read,
`incomplete` despite five, six results, fixtures in a production search or
addressable in production, share ignoring addresses or offering the caller,
unacceptable usernames offered, a row always created, no rule before the row,
the accent by id, unescaped wildcards, no audit subject) were each caught.

Live, against DEV: under `next dev` as the Daniel persona, a draft test event
was created; the invite search for part of a name found PersonID 28188 (a
plainly test People record, active, unique valid username, no user row, no
role) by username and without an address; searching created no row; inviting
by username created exactly one `Events_Users` row (username only), the
invitation named it, no role and no registration came with it; inviting again
was refused with no second row; revoking and inviting again reused the row;
the host's page showed the invitee by People name with the accent the search
had shown, and no address. On a production build bound to `127.0.0.1` with a
simulated IIS header, 28188's first sign-in reused that row as a member, with
the same accent in the rail. A search wrote no audit row; the by-username
routes' rows named the route by pattern and the new user as subject. Search
timings on DEV (best of three): 22–159 ms; the largest 2-character search
matched 245 rows. Not exercised live: sharing by username with someone who
can see the event — DEV had no published invite-only event still to come,
and such a share sends a real email; the route was reached only up to its
closed-sharing refusal.

Review: an independent review of the whole S5 diff found no authorization
bypass and no address leak. Fixed before completion: a JSON `null` or string
body to the search was a 500, now the same 400 as a bad field; the full-name
match now trims each name part, so padded People columns still match; a search
whose every result is already ticked now says so instead of showing an empty
panel; order assertions in `check:auth` now fail when either anchor is
missing. Found while verifying and fixed: a by-username invitation refused
before the write recorded no audit subject even when the employee had a user
row; it now does, as the id route does. Noted and left: the two-at-once test
proves the flow against a fake `ensureMapping`, not the database's duplicate
handling (S3's live race showed that); the id routes do not re-check the
username pattern of an existing user row (only hand-made data could break
it); the development fixtures search is not capped (five rows); a refusal
under the lock after a user row was created keeps the row (M13-D1).

DEV rows written: one `Events_Users` row for PersonID 28188
(`41c531ef-c8bd-415e-9297-9fe6a5bb5d9f`, permanent, as approved); the draft
event `dc87fab9-0f9e-400d-94fa-f22601b45b89` ("M13 S5 test — draft, do not
publish") and its one invitation of that row (temporary, awaiting a cleanup
decision); and the audit rows of those requests. People unchanged (row count
and checksum); no role row written.

## 2026-11-26 — M13 S5 follow-up: one-character prefix search and a steady search dialog (supersedes M13-D-S5-4)

Context: after reviewing S5 in the browser, the owner asked for searching from
one character, prefix matching instead of contains, and a dialog that does not
change height as results change. Still uncommitted, in the same working tree
as S5. Recorded as `M13-D-S5-<n>`, continuing the S5 numbering.

| Id | Decision | Why |
|---|---|---|
| M13-D-S5-9 | **A one-character prefix search, superseding M13-D-S5-4's two-character contains search.** `q` is 1–50 characters after trimming; empty or all-whitespace is never sent and is a 400. An employee matches when their first name, last name, `first last` (each part trimmed) or username **begins with** the text — "dan" finds Daniel, "niel" does not, "daniel r" finds Daniel Ross; a fixture when its name, or a word in it, does. Still case-insensitive, a parameter, LIKE wildcards bracketed (`prefixPattern`), `TOP (501)` in the same order, the same rules in the application, five results, the same `incomplete`. | People are looked up by how their name starts; middle-of-word matches were noise. One character is useful because the cap and `incomplete` already make a broad search honest rather than misleading. |
| M13-D-S5-10 | **The results area keeps the height of five rows** (`min-height` from the avatar and spacing tokens, not shrinkable), and the last results stay, dimmed and `aria-busy`, until the next answer arrives. The event form's height animation (`useHeightTransition`) was considered and not used. | A slide on every keystroke would keep the dialog moving while the host types; a fixed area does not move at all. Only ticking someone, which the host does, makes the dialog grow. |

Kept as decided: the 250 ms pause, aborting the previous request, using an
answer only for the current text, ticks kept across searches, the 500-row
cap, fixtures only under `next dev`, a mapping row kept after a refusal
under the lock (M13-D1).

Verification (2026-11-26). Search on DEV, read-only, best of three: 27–124 ms.
One Latin letter ("a") returned 501 rows, so the search was cut off. As a
share search on the invite-only test event, it answered one person with
`incomplete: true`, never "nobody matches". As an invite search it found
five. The largest one-letter Hebrew search matched 488 rows; a mid-word
search matched nothing (the contains search had matched two); typed `%`,
`_` and `[` matched nothing.

Under `next dev` as an organizer persona:
- empty, whitespace and 51-character searches were refused with the fixed
  400, and one and fifty characters were accepted;
- the prefix, full-name and username searches found the test employee, and
  the middle of the name did not;
- a fixture was found by the start of its last name;
- a search wrote no audit row.

Sharing by username to the invited test employee, PersonID 28188, passed
every check: the recipient was resolved on the server and could see the
event, the link was built and the email rendered. It stopped at 503
`email_not_configured` because no mail service is configured locally. No
email was sent. It created no user row, invitation, registration or role.
Its audit row is `share.email`, 503, with that user's id as subject and the
route as a pattern. The id route answered the same. `EVENTS_APP_BASE_URL`
was added to the worktree's `.env.local` so the share link could be built.

On a local production build on `127.0.0.1` with a simulated IIS identity
(a People test record):
- the persona route was 404;
- a correctly signed development persona token was sent to sign-in on a
  page and got 401 on the API;
- the id invite and share routes refused a fixture's id;
- historical fixture rows were unchanged.

In-process against DEV, the real search with `NODE_ENV=production` never
asked the fixture table and returned only employees, while under
`development` it offered a fixture. `isAddressable`, `canOfferInvitation`
and `canOfferShare` refused a fixture outside development.

Dialogs, in the browser:
- both dialogs kept the same height and button position through empty,
  searching, 0, 2, 3 and 5 results, "nobody matches" and "too many matches";
- the same held at mobile width in the dark theme;
- no horizontal scroll and no console errors.

Not verified:
- a delivered email;
- a share by username to an employee with no user row who can see the
  event, which needs a public event;
- the production routes driven by an employee who manages an event, since
  none exists without a role grant.

Review:
- **The id routes do not check the username format of a user row.** This
  creates no inconsistency in eligibility or authorization: the only writers
  of a user row with a username are sign-in and the by-username invitation,
  and both require the pattern, so only hand-made data could reach the id
  routes with a non-conforming username. Who may act is decided by the
  caller's own checks, which are the same on both routes. Left as is.
- **The username is in the by-username URL path, as decided under C1.** The
  application log names the route by pattern, but `next dev`'s request line
  prints the full path, and IIS logs will too.
- **People changed outside this work.** Its checksum changed between the S5
  report and this follow-up: one People row, not a test record and with no
  mapping, has a `LastUpdate` earlier than this work's first read. The board
  never writes People. People was unchanged during this run's tests.

DEV rows written by this follow-up: audit rows only. No user, invitation,
registration, role or People change. The test event stays as the owner left
it, published, with four invitations.

## 2026-11-29 — M13 S5 refinement: result and selection motion, delayed loading feedback, usernames in request bodies (supersedes the route shape of M13-D-S5-1)

Context: after a second browser review the owner asked for smoother search
dialogs and approved a proposal with decisions. Still uncommitted, in the same
working tree as S5. The numbering continues from M13-D-S5-10.

| Id | Decision | Why |
|---|---|---|
| M13-D-S5-11 | **The placeholder goes back to "שם או שם משתמש"**, S5's wording. The follow-up's "תחילת שם או שם משתמש" is withdrawn. The prefix search (M13-D-S5-9) is unchanged. | Owner's preference; copy only. |
| M13-D-S5-12 | **Rows and notes fade in; nothing else animates on an answer.** Rows are keyed by person, so whoever stays between answers keeps their DOM node. A newcomer plays a 120 ms fade-and-rise when it mounts; it follows the same pattern as the menu's `drop`, with `--transition-fast`. A row that leaves goes at once. A note, keyed by its words, fades in when it appears or changes. The results area keeps its five-row minimum. When a long name or a two-line note needs more, it slides taller once and stays that tall until the dialog closes. Bottom padding in the results area and the ticked list holds a rising row, so it never overflows a scroll box. | Answers change on every keystroke; animating only what is new avoids a flickering list. The padding fixes a scrollbar flash that measurement found: a rising row overflowed the scroll box by 4 px, which shows on systems with visible scrollbars. |
| M13-D-S5-13 | **Loading feedback after 400 ms.** The last answer stays as it was while a new one is pending. Only a text still unanswered 400 ms after it changed dims it, or shows "מחפשים…" where nothing was shown. The 400 ms clock is separate from the 250 ms request pause and delays nothing. A new text, an emptied field or closing the dialog clears it. Emptying the field also forgets the last answer, so it cannot flash back. | DEV answers arrive in roughly 250 + 100 ms, so a quick search goes straight to its results with no dim-and-brighten pulse. |
| M13-D-S5-13a | **Ticked people: option B, a sliding area that takes no space until used.** It is empty, and has no height, until someone is ticked. It then slides open, grows and shrinks with the ticks, up to about three and a half rows, and scrolls inside itself beyond that, bringing the newest person into view. There is no limit on how many are ticked. **The recommended alternative — a reserved, fixed-height area that would keep the dialog still — was not selected**: it cost about 140 px of empty space when the dialog opens. The approved hint "האנשים שתבחרו יופיעו כאן" is **not shown**: in option B the area is never visible while empty, which is the condition under which the hint was approved. A person ticked or unticked from the keyboard keeps the focus: it moves to their row in the other list, or back to the field. | The owner preferred a compact dialog to a perfectly still one. The focus rule fixes a keyboard problem found in review: the ticked checkbox unmounted and the focus was lost. |
| M13-D-S5-13b | **`useHeightTransition` moved to `components/ui/useHeightTransition.ts`**, its slide code unchanged. It gains an opt-in `automatic` mode, in which an observer keeps the drawn height so that changes from anywhere slide, a batch trimming the ticks included. The event form calls it exactly as before, measured and not automatic. | One implementation for both uses. Re-verified in the browser: the location type and "no limit" still slide and leave no inline height behind. |
| M13-D-S5-14 | **The username moves from the URL path into the JSON body**: `POST /api/events/[id]/invitations/by-username` and `POST /api/events/[id]/share-emails/by-username` with `{ "username": "…" }`. **This supersedes the route shape of M13-D-S5-1** (`…/by-username/[username]`); keeping employees and fixtures on separate routes stands. The old routes are removed: nothing outside the uncommitted S5 used them. The body is read after the 404 and 403, by `readUsernameBody`, and the share route reads it through `shareEvent`'s new `read` step. Malformed JSON, `null`, a missing, wrong-type, empty or blank `username` is a 400 with fixed words that echo nothing. A string no username could be, or one People does not know, is the 404 it always was. Audit, refusal order, locking, user-row behavior and the id routes are unchanged. | Request lines and access logs keep paths, so a path with a username records whom a host acted on outside the audit log. Moving it to the body takes it out of URL-based logs; it does not promise that no body is ever logged — IIS and proxy body logging stay a deployment check. |

Verification (2026-11-29).

**Browser, under `next dev`.** The pane was hidden, so frame timing could not
be watched. Instead, MutationObserver records, `getAnimations()` and layout
reads after each change were used.
- When an answer changed:
  - rows that stayed kept the same DOM node and played no animation;
  - only new rows and notes played the entrance;
  - fast searches never set the dim.
- A response delayed in the page (1.2 s) showed "מחפשים…" or dimmed the previous
  rows about 400 ms after the text changed, and cleared on the answer.
- Ticking:
  - the area slid open (a running height transition);
  - it grew to 3.5 rows, then stopped growing and scrolled, with the newest
    person in view;
  - on desktop the dialog went from 441 px to at most 602 px;
  - unticking slid it back to 0;
  - twelve rapid ticks and unticks left a consistent state with no errors.
- A long three-line name at phone width slid the results area taller once,
  and it stayed that height.
- A two-line "too many matches" note fitted within the reserved height.
- Keyboard focus followed the person both ways.
- Under the reduced-motion rule, every entrance and slide took 0.01 ms.
- The event form's format switch and "no limit" toggle slid as before.

**The real share dialog** sent `POST …/share-emails/by-username` with only
`{ username }` in its body. It showed the server's "mail not configured"
failure inside the dialog and kept the person ticked.

**API, live on DEV as an organizer persona:**
- no session: 401;
- bad bodies (malformed, `null`, `{}`, a number, empty, blank, an array): 400,
  for both routes;
- a malformed or unknown username: 404, not echoed;
- a missing event: 404 before the body is read;
- an event they cannot manage: 403 before the body is read;
- inviting the already-invited test employee: 409, with an audit row whose
  subject is their user id and whose route is the pattern;
- sharing to them: every check passed, then 503 `email_not_configured` — no
  email was sent;
- the id routes unchanged;
- the old path: 404;
- no user row, invitation, registration or role written, and People
  unchanged;
- `next dev`'s request lines carried no real username. The only one shown
  was a deliberately fake one, in the 404 check of the old path.

**Production build on 127.0.0.1** with a simulated IIS identity: the earlier
isolation checks passed again, and the body routes answer a member 404 or
403. Full chain: typecheck, lint, build, `check:tsql`, `check:logging`
222/222, `check:redaction` 198/198, `check:auth` 369/369, `db:check`,
`git diff --check`.

**Breakage pass: 18 of 18 caught.** Two were first missed because their test
anchors were too loose; the tests were tightened and both are now caught.

**Not verified:** smoothness by eye, because the pane was hidden; a delivered
email; real IIS logging.

**DEV:** this refinement wrote only audit rows. Since the last report the
owner invited two more employees (not test records) to the test event by
hand, creating their two user rows: 13 rows in `Events_Users` and six
invitations on the event.

## 2026-11-29 — M13 S5 accepted in the browser and committed locally

The owner reviewed S5 by hand under `next dev` and accepted it: the
one-character prefix search, the placeholder "שם או שם משתמש", the result
transitions, the 400 ms loading feedback, the sliding and bounded area for
ticked people, and the search experience as a whole. That closes "smoothness
by eye", which the refinement entry left unverified. It covers what the owner
tried, nothing more.

The owner also confirmed the difference between the two searches as intended
(no change):
- the invite search offers anyone who may be invited;
- the share search offers only people who can already see the event;
- on an invite-only event, that means only people already invited. An
  uninvited employee was absent from the share search and appeared once
  invited.

Committed as one local commit on `yardenah/m13-organizational-auth`, not
pushed. Still open, as integration and deployment checks rather than S5 work:
- a delivered email;
- a successful share to an eligible employee with no user row;
- the production build driven over HTTP by an employee who manages an event;
- real IIS and its logging;
- production People's schema, collation, indexes and performance.

The DEV test event, its invitations and the mapping rows stay until a cleanup
is approved separately.

## 2026-11-29 — M13 S6: serving the board under `/MFT_Events` (M13-D10, D7)

Context: S6 implements M13-D10 — Next.js `basePath` from a build-time
setting, empty for local development, `/MFT_Events` in the organization, where
IIS forwards the prefix unchanged — and the cookie path of M13-D7. The plan
and its decisions (S6-D1 to D5) were approved by the owner on 2026-11-29.
Framework behaviour was checked on the installed Next 16.3.1 with a
throwaway app and then on this app's own builds; the docs alone did not say.

Decisions, as implemented:

| Id | Decision | Why |
|---|---|---|
| M13-D-S6-1 (D1) | **One setting, `NEXT_PUBLIC_EVENTS_BASE_PATH`**: unset or empty, or `/segment…` (letters, digits, `_`, `-`; no trailing slash), validated by `parseBasePath` in `lib/basePath.ts`; `next.config.ts` gives it to Next as `basePath` **and** through `env`, so it is inlined into every bundle at build time, empty included. `EVENTS_APP_BASE_URL` stays a bare origin. | One source of the prefix. The `env` entry is needed because Next inlines a `NEXT_PUBLIC_` variable only when it is *set* at build: an unset one stays a run-time lookup in server code, so a root build started with `/MFT_Events` would have half-followed it (found when the start-up guard first failed to fire). |
| M13-D-S6-2 | **App paths everywhere; the prefix is added once, by `withBasePath`, only where Next does not add it**: `fetchJson`, the proxy's no-session redirect, the sign-in route's `Location`, both cookie paths, the shared link. `withBasePath` throws — never repairs — for anything but an app path, or one that already carries the prefix. Page refusals stay app paths. | Next prefixes `<Link>`, the router and `redirect()` in a page; it does not prefix a browser `fetch`, `NextResponse.redirect` or `redirect()` in a route handler or the proxy, a raw `Location`, or a cookie path (all verified). Prefixing anything Next handles would double it. |
| M13-D-S6-3 | **Correction to M13-D10.** D10 said Next adds the prefix to "its own … redirects", and listed `fetchJson`, absolute URLs, the cookie path and share and email links as the explicit places. Two more redirects need it explicitly: the proxy's (`NextResponse.redirect(new URL(target, request.url))` dropped the prefix) and the sign-in route's raw `Location`. Both now use `withBasePath`. D10 is otherwise unchanged and stands. | Within TASKS' rule that redirects carry the prefix exactly once; found by testing, not assumed. |
| M13-D-S6-4 (D2) | **Both cookies use the base path as `Path`** (`/` without one): `eb_session` as D7 said, and `eb_signin` too — a change from S3's deliberate `Path=/` for the loop guard. Other attributes unchanged; `eb_signin` is still never `Secure`. | Keeps every board cookie off other applications on `http://company`. Both paths come from the one setting that also decides where Next serves the app, kept equal at build and start by the guard (S6-5), so a browser gets both cookies on a board request or neither. Verified over HTTP under both configurations: with the session cookie dropped each time and `eb_signin` kept, the fourth sign-in goes to `/unauthorized?reason=session_not_stored` (prefixed). What no cookie-based guard can catch, before or after: a browser that keeps no cookies, or an external path that differs from the one Next serves (IIS rewriting the prefix — contrary to the recorded fact that it preserves it). |
| M13-D-S6-5 (D3) | **A start-up guard.** `register()` in `instrumentation.ts` first runs `lib/basePathGuard.ts`: the inlined build value against the variable read at start by a computed name (which no build step can inline). A difference, or a malformed start value, logs `config.base_path_mismatch` with a reason code (`differs`, `invalid_at_start`; no values) and exits with code 1. A malformed value at start is also refused by `next.config.ts` itself. | `next start` reads `next.config.ts` again, so Next's routing follows the start value while the app's own prefix was frozen at build; a mismatch otherwise serves a board whose every link 404s. Kept in its own Node-only module, imported after the runtime check, so the Edge compile of `instrumentation.ts` never sees `process.exit`. |
| M13-D-S6-6 (refinement A) | **`returnTo` that already carries the prefix returns to the board**: `safeReturnPath` refuses it at the input boundary, after every existing rule. No second normalization mechanism; `withBasePath` itself refuses a prefixed path. | An already-prefixed value must never become `/MFT_Events/MFT_Events/…`. The proxy builds `returnTo` from Next's pathname, which carries no prefix. |

Verified on 2026-11-29, locally:
- **`check:auth` 414/414**, with a new section 16 (setting, helper, cookies,
  `returnTo`, `fetchJson`, the real `proxy.ts`, sign-in targets, page
  refusals, the shared link, the guard, three light source checks), each with
  no prefix and with `/MFT_Events`. **Breakage pass: 19 of 19 caught**
  (missing and doubled prefixes at every boundary, both cookie paths, the
  `returnTo` refusal, the helper's refusals, the setting's validation, the
  guard, `next.config.ts`, a native `fetch`, a hardcoded prefix).
- **Start-up guard, real builds on 127.0.0.1:3001:** root build started unset
  or empty — starts; root build started with `/MFT_Events` — mismatch, exit 1;
  prefixed build started unset, empty or `/Other` — mismatch, exit 1; prefixed
  build started with `/MFT_Events` — starts; a malformed start value — refused
  by `next.config.ts`, exit 1. Next prints "Ready" a few milliseconds before
  the guard ends the process.
- **Production build with `/MFT_Events`, simulated IIS identity (two People
  test accounts):** entry `/MFT_Events` → `/MFT_Events/events`; no cookie →
  `/MFT_Events/api/user?returnTo=…` → back to the page; cookies
  `Path=/MFT_Events`; refusals (`identity_unavailable`, `not_eligible`, a
  forged cookie, another identity) prefixed once; hostile and prefixed
  `returnTo` → `/MFT_Events/events`; unprefixed `/`, `/events`, `/api/…`,
  `/favicon.ico`, `/mft_events/…` and `/MFT_EVENTS/…` 404; `/MFT_Events/api/session` 404; all
  page assets, the favicon and the fonts 200 under the prefix; every internal
  link on the board prefixed; a member refused 404 by the people, invite and
  share routes; log lines with no username and no prefix; audit rows with
  route patterns only. The root build gave the same results without the
  prefix (`Path=/`).
- **Browser, `next dev` with the prefix, fixture personas, the S6 test event
  only:** persona choice and switching; board, filters, sections, detail and
  Back; create, edit, publish; request, approve, reject, remove, restore;
  switching to invite-only; the S5 people search, invite and revoke a fixture;
  copy link (`http://localhost:3000/MFT_Events/events/<id>`); the email dialog
  stopping at 503 `email_not_configured` (nothing sent); not-found and error
  pages. Every request the app made was under `/MFT_Events` (Next's own dev
  overlay fetched one font from the root, under `next dev` only). The browser
  pane was hidden: checked through the page, its requests and screenshots,
  not watched.

Not verified, still open: real IIS (that it forwards exactly `/MFT_Events`,
in that case, and leaves relative `Location` headers alone); the by-username
invite and share routes succeeding under the prefix (a member's refusal went
through them; a success needs an employee, outside the approved test data); a
delivered email; every check listed under S5.

DEV data: one test event, `5a40af0e-775a-4186-9085-2e0c16ed622a` ("M13 S6
test"), with two fixture registrations and no invitation left; audit rows. No
People row, mapping row or role was written.

Consequences: in the organization, build and start with
`NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_Events` (S7's deployment checklist); a new
path needs a new build. S6 is implemented and verified locally, not
committed, awaiting the owner's acceptance.

## 2026-11-29 — M13 S6 accepted and committed locally

The owner tested S6 by hand and accepted it:
- under `next dev` with `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_Events`: navigation,
  event actions, the People search, invitations and share links;
- a local production build made and started with the same value, opened in
  the owner's own browser with no simulated identity and no session. It
  refused with `/MFT_Events/unauthorized?reason=identity_unavailable`, showed
  no persona picker or persona switcher, and `/MFT_Events/api/session`
  answered 404. That confirms the development personas stay out of a
  production build under the prefix.

This covers what the owner tried, nothing more. Committed as one local commit
on `yardenah/m13-organizational-auth`, not pushed. Still open, as integration
and deployment checks rather than S6 work: real IIS forwarding exactly
`/MFT_Events` and leaving relative `Location` headers alone; a by-username
invite and share succeeding under the prefix; building and starting with the
same value in the organization (S7's checklist); every check listed under S5.
The S5 and S6 DEV test events stay until a cleanup is approved separately.

## 2026-11-30 — M13 S7: the deployment runbook, the production environment file and one verification matrix (M13-D6, D10, D13, D16)

Context: S7 is the documentation slice of M13 — the architecture and
environment documentation and the deployment checklist. The owner approved
its plan with seven decisions and two refinements (migration safety, rollback
compatibility). Planning found the deployment knowledge in five places, two of
them overlapping lists in `s_status.md`, with no order, owner or blocker
classification, and the M13 paragraph of `TASKS.md` still saying "not yet
implemented". No application code changes in S7.

| Id | Decision | Why |
|---|---|---|
| M13-D-S7-1 | **`docs/deployment.md` is the one deployment runbook**: A local preparation, B database pre-flight, C migration 0005, D application deployment, E post-deployment verification, a go-live gate, F rollback and troubleshooting. Each step names its purpose, prerequisites, owner, approvals, procedure, expected result, evidence and failure symptoms; everything the organization has to supply is a numbered field (ORG-1 to ORG-17), never a guess. | Deployment procedure is stable operational knowledge, not current state, and the Memory Bank has no home for it; `docs/` already holds the SQL Server contract. |
| M13-D-S7-2 | **One verification matrix in `s_status.md`** (V1–V27) replaces both lists: status, why it is open, the evidence that closes it, where, who, the approval needed, and its class (Blocker, Pre-PR, Go-live gate, Open not blocking, Deferred). The runbook says how; only the matrix says whether. | Two lists of open checks had already started to say different things. |
| M13-D-S7-3 | **`TASKS.md` M13**: the status paragraph corrected and pointed at the matrix and the runbook; the requirements and the "Done when" criteria unchanged, including running the checklist in the organization's environment. | The paragraph was out of date; the requirements are not S7's to change. |
| M13-D-S7-4 | **Email delivery blocks nothing** — not S7, the PR, merge, deployment or go-live. The organization's mail service is reachable only inside its network. The board may go live with the mail settings empty; sharing by email then answers the existing 503 "not configured", unchanged. Delivery stays open (V21) until one message reaches a recipient the owner approves; reaching the 503 is never evidence of it. `AllowEmails` (M13-D13) stays a separate open question (V17). | The owner's decision; no code, flag or behaviour changes. |
| M13-D-S7-5 | **The remaining locally achievable checks run in their own approved phase after S7 is committed and before the M13 PR** (V18–V20): a successful by-username invitation and the verifiable part of a by-username share under the prefix; a share to an employee with no mapping row, creating none; a production build driven by a test employee who manages an event. Each needs write limits, identities, roles and cleanup rules approved first. None ran in S7. | The owner's decision; they need DEV writes S7 is not authorized to make. |
| M13-D-S7-6 | **The production settings live in one `.env.local` in the application directory, created from the committed template `.env.deployment.example`**, which pre-fills only `NODE_ENV=production` and `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_Events`. `.gitignore` gains one exception for the template; every other `.env*` file stays ignored. `.env.example` stays authoritative for what each variable means. | `.env.local` is the only file both Next.js and the database scripts read (below). `NODE_ENV=production` in it makes `db:seed` and `db:reset` refuse against that database. The name keeps the production template distinct from the development one. |
| M13-D-S7-7 | **S7 is documentation and deployment preparation only**: no application code, scripts, automation, PM2 or IIS configuration, dependency or schema change. | The owner's scope. |

Verified on 2026-11-30, in a throwaway copy of the repository at `4f1fa94`
with dummy values only and no database (nothing in the organization):
- Next 16.3.1 loads, in order, the process environment, `.env.production.local`,
  `.env.local`, `.env.production`, `.env` (its documentation, and a build in
  which `.env.production.local` won over `.env.local`).
- A build with the base path only in `.env.local` produced `basePath:
  "/MFT_Events"`, printed no warning for `NODE_ENV` in the file, and left the
  secret and connection string out of the output.
- Started with the file present, the server ran and served
  `/MFT_Events/unauthorized`. With the file removed, or the variable set empty
  or to another path in the shell, it logged `config.base_path_mismatch` and
  exited 1. So the S6 guard also catches a PM2 or shell value overriding the
  file.
- `npm run db:check` and `migrate --status` read `.env.local` and nothing
  else; `db:reset` refused because the file set `NODE_ENV=production`.
- Node's `--env-file` lets the process environment win and a later file
  override an earlier one; the migration can take the migration login's
  connection string from a second file this way.
- **A `$` in a value is read differently**: Next.js expands it, in quotes too
  (`Password=p$1` became `Password=p`); Node's `--env-file` does not, and
  `\$` fixes one reader while breaking the other. Recorded as a rule — no `$`
  in any value — in the runbook, the template and `.env.example`. Making both
  readers agree would need a change to the scripts' loading. That change is
  not made, and is left for a separate decision.

Migration and rollback, as documented: 0005 runs in one transaction with its
history row. It holds a schema-modification lock on `Events_Users` until it
commits, so it runs in a window with the application stopped, after a backup.
Once committed there is no down-migration: reversing it is a new reviewed
migration or a DBA restore, which loses later data. Rolling back the
application is a different operation. A build from before M13 must never run in
the organization: it has no organizational sign-in, so anyone could pick any
persona, and it assumes the display columns are filled. An M13 build before S6
cannot serve under the prefix. **No rollback candidate is established**; until
one is validated, recovery is roll-forward.

Not verified: everything in the organization — IIS, PM2 on the host, the
production database and People, migration 0005 on SQL Server 2008 R2, the mail
service. The matrix lists each, unchanged in substance from S5 and S6, plus the
rollback position (V16).

Consequences: S7 is implemented and verified locally, not committed, awaiting
the owner's acceptance. M13 is not complete, nothing is deployed, and the
pre-PR DEV checks have not started.

## 2026-11-30 — M13 S7 follow-up: one SQL login, one environment file, and the `$` limitation accepted (M13-D16)

Context: reviewing the S7 report, the owner clarified the organization's
setup: there is one SQL login, to be used both by the running application and
for database migrations. The S7 entry above stands as written; this entry
refines it and, where they differ, supersedes it. Documentation only — no
application code, script, environment-loading, permission or database change.

| Id | Decision | Why |
|---|---|---|
| M13-D-S7-8 | **One SQL login, one populated `.env.local`, one `EVENTS_DB_CONNECTION_STRING`** for the application and every database script, migration 0005 included, run with the standard commands (`npm run db:check`, `npm run db:migrate -- --status`, `npm run db:migrate`). This replaces the S7 draft's separate migration login, its second environment file and the multi-file `node --env-file` migration command, which were never adopted. `docs/deployment.md` B2 lists what the one login needs (the application's Events permissions and SELECT only on People; the runner's `SELECT` and `INSERT` on `Events_SchemaMigrations`; migration 0005's `ALTER` on `Events_Users`, `CREATE TABLE` and `ALTER` on schema `dbo`) and what it must not have (any write on People, `UPDATE` or `DELETE` on the audit log, `sysadmin`, `db_owner`, `db_ddladmin`). That the existing login has them is not assumed: V8, an open organizational check. Under this configuration `db:check`'s "CREATE TABLE permission" must be OK (S7 had said it should fail for a runtime login), and its "People permissions" must read "SELECT only". | The owner's operational decision; it matches the organization's existing setup and keeps deployment simple. **The security trade-off remains**: if the migration permissions stay granted, the running board holds schema-change rights it never uses. The DBA and owner may grant them for the migration window only; separate logins are a deferred improvement (V29), not a requirement. |
| M13-D-S7-9 | **The `$` inconsistency stays a documented limitation.** Next.js expands `$` in environment values and the database scripts do not, so a passing `db:check` or migration does not prove the application received the same connection string. The rule — no `$` in any value, checked by the operator in the populated file — is stated in `.env.example`, `.env.deployment.example`, `docs/deployment.md` and `s_status.md`. Consistent loading is a deferred improvement (V28), not part of M13. It is not an unconditional deployment blocker: it blocks only a value that cannot be supplied without `$`, which must not be used until the limitation is addressed. | The owner's decision. A fix changes how the scripts load the file, which is code and outside M13. |

Also: the explanation of `EVENTS_IIS_DOMAIN` was checked against
`lib/auth/config.ts` and `lib/auth/identity.ts` and made explicit — the
value is the domain alone, without the backslash (a fictional `EXAMPLE` for
`EXAMPLE\jdoe`), compared without regard to case; empty means IIS forwards a
bare username; a value with a backslash is refused as `domain_invalid`; an
email-style identity is never accepted.

The verification matrix gains V28 and V29 (both Deferred); V8 and V11 are
reworded for the one login and the operator's `$` check; no row was removed
or closed. Every other S7 decision is unchanged: email blocks nothing and its
delivery stays open (V21), `AllowEmails` stays separately open (V17), V18–V20
are still a separate pre-PR phase, the migration-safety and rollback
requirements stand, and M13 is not complete.

## 2026-11-30 — M13 S7 accepted and committed locally

Context: the owner reviewed S7 and its follow-up (one SQL login, one
environment file, the `$` limitation) and accepted them, subject to one
correction, then authorized one local commit. The entries above stand as
written.

| Id | Decision | Why |
|---|---|---|
| M13-D-S7-10 | **The `$` check in `docs/deployment.md` ("Populating it", step 6) is a guarded `awk` one-liner, not `grep`.** It refuses a missing, unreadable or non-regular `.env.local` (`ERROR`, exit 2) rather than passing it; skips blank lines and comments, indented ones included; counts every other line; and prints only `OK: <n> setting lines, none contains $` (exit 0) or `FAIL: <k> of <n> setting lines contain $ (values not shown)` (exit 1) — never a line or a value. A `$` quoted, single-quoted or escaped as `\$` fails, as does one after an inline `#`. The S7 follow-up's `grep -n '^[^#].*\$' .env.local` is withdrawn: it printed matching lines — values and secrets — to the terminal, and did not skip indented comments. | The owner's correction. Documentation only: no validation script, dependency or environment-loading change; consistent loading stays deferred (V28). |
| M13-D-S7-11 | **S7 accepted and committed** as one local commit on top of `4f1fa94`, titled "docs(auth): document M13 S7 deployment runbook and environment template": the runbook, the production template, the `.gitignore` exception for it, the verification matrix and the Memory Bank, `TASKS.md`, `README.md` and `.env.example` updates. All S7 decisions above are approved as recorded, including M13-D-S7-8 (one SQL login, its trade-off; separate logins deferred, V29) and M13-D-S7-9 (the `$` limitation, deferred, V28). | The owner's acceptance. |

The check was tested on 2026-11-30 with dummy files only, never the real
`.env.local`, identically under macOS `sh`, `bash` and `zsh` with BSD `awk`.
Results:
- **OK:** values without `$`; comments and indented comments containing `$`;
  blank lines; CRLF line endings; an unchanged copy of the template
  (13 setting lines); an empty file (0 setting lines, which other steps
  catch).
- **FAIL:** a `$` plain, double-quoted, single-quoted, escaped as `\$`, after
  an inline comment, on an indented setting line, on a CRLF line, or on a last
  line with no newline.
- **ERROR:** a missing file, an unreadable file and a directory.

No output contained a value. The deployment host's shell is still ORG-1.

Consequences: all eight local slices of M13 (S0–S7) are complete and
committed locally. **M13 itself is not complete**: the pre-PR DEV integration
checks (V18–V20) have not started and need their own approval, and running
the deployment checklist in the organization's environment — every Blocker
row of the matrix — is still open. Nothing is pushed, there is no PR, and
nothing is deployed.

## 2026-11-30 — M13 V18–V20: the pre-PR DEV integration checks

Context: with S7 committed (`1402c87`), the owner approved running V18–V20
in one session, with exact limits: one temporary `organizer` role row for
PersonID 28187, removed afterwards by guarded SQL; one new event created
through the application by 28187, with one invitation of PersonID 28185's
existing row; switching that event to public for V19; no other events,
mapping rows, registrations, co-hosts or roles; no People, schema, migration
or environment-file change; no email. Application code was not changed.

| Id | Decision | Why |
|---|---|---|
| M13-D-V-1 | **Where and how**: a local production build with `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_Events` at build and start, `next start -H 127.0.0.1 -p 3001`, against DEV, driven over HTTP by a scratch script with simulated IIS `Authorization` headers (bare usernames). Process-level overrides only: `EVENTS_APP_BASE_URL=http://127.0.0.1:3001`, the four mail variables and `EVENTS_IIS_DOMAIN` set empty. | The closest local stand-in for the organization's shape; process values win over `.env.local` (Next fills only keys whose process value is undefined), so mail could not be configured whatever the file held. |
| M13-D-V-2 | **No email could be sent**, checked three ways before any share: `.env.local` declares only the connection string, the session secret and the application URL (key names read, no values printed), no other env file exists, and the shell had none of the variables; the mail variables were forced empty for the server; the server logged `mail.not_configured` (`no_api_url`) for each 503. | The owner required the effective configuration to be verified, not assumed. |
| M13-D-V-3 | **The V19 recipient is a People test record**, not a real employee: the only active, uniquely named, unmapped person with a plausible address whose first name begins with the same Hebrew "test" stem as PersonID 28185, 28187 and 28188, with no employee number. Its identity is not recorded anywhere. | The owner's order of preference; a test record was found, so the authorization to use a real employee was not used. |
| M13-D-V-4 | **The link and the email are evidenced in three layers**: the host's detail page from the running production build carries `http://127.0.0.1:3001/MFT_Events/events/<id>` (the same `buildEventShareUrl` the share route calls); the server's `mail.not_configured` line, which `sendMail` writes only after `sendEventShareEmail` has rendered the email (a render failure answers 500 before it); and an isolated render of the real helpers (`buildEventShareUrl`, `toEventShareEmailContent`, the `EventShareEmail` template, `buildEventShareEmailText`), bundled from the repository with the same two settings and placeholder names. | A 503 alone does not show the link or the email. No mail mock, no code change, no send. |
| M13-D-V-5 | **Invitation management through the id routes** — revoking 28185's invitation and inviting them again — was part of V18, so the event ends with one invitation of 28185, made twice. | The id routes are in V20's scope; revoking works only while the event is invite-only, so before V19. |
| M13-D-V-6 | **The dedicated event is kept** as test data (the owner's decision); cleanup of all M13 test data is decided separately (V27). | — |

Results — 86 checks, 85 passed; the one failure was the test's own
expectation (below). Statuses are what the production build answered.
- **V20.**
  - **Before the role:** 28187 signed in as a member, and creating an
    event was refused (403).
  - **With the role:** sign-in through `/MFT_Events/api/user` answered 303
    to `/MFT_Events/events`. The cookie path is `/MFT_Events`. The token
    carries role `organizer` and 28187's mapping id, and is not a
    development token.
  - **Management:** the board rendered (200). 28187 created the event: 201,
    a draft, invite-only, organized by 28187's row. The host saw the draft
    page, and share search on the draft was closed (409). An edit was
    accepted (200, capacity 12), then publishing (200); publishing again was
    refused (409 `already_published`).
  - **Member PersonID 28185 (no role), invited and able to see the event:**
    refused with 403 on create, edit, publish, cancel, delete, invite,
    revoke, share and search. The event's fingerprint was unchanged.
  - **28187 on another organizer's existing public event:** page 200 with no
    host tools. The People search was refused (403), and so was an edit
    (403), whose empty title could not have been written even past the
    check. That event was unchanged.
  - **Identity:**
    - no identity header → 401 `identity_unavailable` (API), and
      `/MFT_Events/unauthorized?reason=identity_unavailable` (page and
      sign-in, no session);
    - 28187's cookie with 28185's header → 401 `session_expired`, audited as
      `identity_mismatch`;
    - a correctly signed development persona token → the page goes to
      `/MFT_Events/api/user`, the API answers 401 (`dev_token`).
  - **Personas and paths:** `/MFT_Events/api/session` answered 404 to GET and
    POST, with no cookie. Six unprefixed paths answered 404.
  - **The one failure:** DELETE on `/MFT_Events/api/session` answered 405, not
    the test's expected 404. The route has only GET and POST in every build,
    so Next refuses other methods, and no cookie is set. This is a test
    expectation, not a defect.
- **V18.**
  - **Searches:** the invite search found 28185 by username (no id, no
    address) and did not offer the organizer. Share search did not offer
    28185 before the invitation; after it, it did.
  - **Invitation:** by username → 201 on 28185's existing row. Exactly one
    invitation row; `Events_Users` unchanged.
  - **Refused:**
    - a duplicate → 409 (by username and by id);
    - self → 409 `closed:manager`;
    - an unknown username (absent from People) → 404 `invitee_unavailable`;
    - a malformed username → 404;
    - an empty username → 400 `invalid_username`;
    - bad JSON → 400 `invalid_json`;
    - a development fixture by id → 404 `invitee_unavailable`.

    The invite search returned no fixture.
  - **Revoke and re-invite** by id: 200, then 201; again exactly one
    invitation.
  - **Shares to 28185**, by username and by id: each 503
    `email_not_configured`.
  - **Shares refused:** self → 409 `self`; a fixture → 404
    `recipient_unavailable`; unknown → 404; malformed → 404.
  - **On the public event,** revoking was refused (409
    `closed:not_invite_access`): the list is kept, dormant.
  - **The link:**
    - on the host's page: `http://127.0.0.1:3001/MFT_Events/events/<id>`,
      with no doubled or unprefixed link;
    - in the isolated render: the built URL equals it, with `/MFT_Events`
      once. Both event `href`s in the HTML point to it, and the plain-text
      part carries it once. The subject and body carry the event's title.
- **V19.**
  - **Before:** the recipient had no `Events_Users` row and no role row.
  - **On the invite-only event:** share search did not offer them, and a
    share by username was refused (409 `recipient_cannot_view`). No row was
    created.
  - **The switch:** `PATCH access=open` answered 200. The invite search then
    answered 409 (not invite-only).
  - **On the public event:** the share search offered the recipient by
    username only (no id, no address). A share by username answered 503
    `email_not_configured`.
  - **Afterwards:** no mapping, role, invitation or registration row for
    them. `Events_Users` and their People row are unchanged.
  - **Audit:** both share rows have no subject.
- **Audit:**
  - **API rows:** 39 audited API requests, 39 rows (one per `X-Request-Id`),
    each with the expected operation, outcome, status and reason. The actor
    is 28187's row, or 28185's for the member's refusals. Requests refused
    at identity have no actor, and 28187's rows carry their People name.
  - **Subject:** 28185's row on the invitations and shares naming them; 28187
    on self; the fixture on fixture refusals. Never the V19 recipient.
  - **Page rows:** 8 page-view rows from the script's page requests.
  - **Outside activity:** all 47 rows written since the before-snapshot fall
    within the 8-second run, so there was none.
- **Logs:**
  - **Events:** `app.started`; four `auth.sign_in`; the three
    `auth.session_rejected` reasons; `auth.sign_in_refused`
    (`identity_unavailable`); three `mail.not_configured` (`no_api_url`);
    three `api.service_failure` (`email_not_configured`).
  - **Leaks:** none of the 23 identity values of the four people (usernames,
    PersonIDs, emails, names, mapping ids), no Authorization header, cookie
    or token.

Database (DEV, Azure SQL `mdevssqlserver` / `AccessPoint`, confirmed before
any write), before and after:
- **Changed, as planned:** the events gained exactly the dedicated event; the
  invitations gained exactly its one; the audit log gained 47 rows.
- **Identical by checksum:** every other event and invitation.
- **Unchanged:** People (2,677 rows), `Events_Users` (22), the role table
  (0 → 1 → 0), registrations, co-hosts and migrations; the S5 and S6 events
  with their invitations, registrations and co-hosts; the invitations of
  `231c9cf9-…`; the three test identities; the V19 recipient's People row.
- **Seen before the phase, not caused by it:** the S6 event's one employee
  invitation (made 2026-11-29 from a manual session) and the 22nd
  `Events_Users` row; left as they are.

Cleanup:
- **Role row:** removed in the script's `finally` by a guarded transaction
  (exactly one row with the phase's `UpdatedBy`, the table then empty, or
  roll back).
- **Restoration checked:** a fresh sign-in of 28187 then carried `member`,
  and creating an event was refused (403).
- **Sessions:** the tokens issued while the role existed were held only in
  the script's memory and never written; they ended with it.
- **Servers:** the production server was stopped, `.next` rebuilt without a
  base path, and `npm run dev` restarted on :3000 from this worktree.
- **Scratch:** removed.

Limits:
- **Local only:** a local build with a simulated header. It says nothing
  about IIS replacing the header, forwarding the prefix or the identity's
  real format (V1–V5).
- **Not tested:** the production database and migration 0005 there (V7–V10),
  and email delivery (V21, open).

Consequences: V18–V20 are verified for what a local production build on
DEV can show, awaiting the owner's review. **M13 is not complete**: the
organizational checklist (the Blocker rows) and the go-live gate remain.
The single-login approach (M13-D-S7-8) and the deferred `$` limitation (V28)
are unchanged.

## 2026-11-30 — M13 V18–V20 accepted; DEV test data kept

Context: the owner reviewed the V18–V20 results above and accepted them. The
entry above stands as written.

| Id | Decision | Why |
|---|---|---|
| M13-D-V-7 | **V18–V20 accepted as verified on DEV with a local production build**, with the result as it was: **85 of 86 checks passed**. The one failed assertion expected 404 for `DELETE /MFT_Events/api/session`; the route supports only GET and POST, so Next answers 405 and sets no cookie — a wrong test expectation, not a defect. No code change or rerun follows from it. | The owner's acceptance. The distinction stays: this is local production-build behaviour against DEV, not IIS (V1–V5), not the production database (V7–V10), and not email delivery (V21, open). Every organizational deployment and go-live requirement is unchanged. |
| M13-D-V-8 | **No consolidated cleanup of M13's DEV test data now.** The S5, S6 and V18–V20 events, every mapping row, invitation and registration, and all audit rows stay; no inventory, reconciliation of counts or cleanup plan is to be made. V27 stays deferred and non-blocking; cleanup is not done. | The owner's decision: the data causes no problem, and the organization's production deployment uses a separate database. |

Also, with the owner's authorization: the obsolete `.env.local` backup this
session had copied into its scratchpad during an earlier phase was deleted
— that one file only, checked first to be outside the repository, a regular
file, and neither the active environment file nor any worktree's. The
active `.env.local` is unchanged.

## 2026-11-30 — M13 final review: findings and their dispositions

Context: a read-only review of the whole M13 diff (`d439a79..2ac807f`)
found no Critical or High issue: two Medium, four Low and three
informational findings. The owner decided each one; the corrections below
were made under that approval and are uncommitted until the owner approves
them. M13 is not complete.

| Id | Finding | Decision | Why |
|---|---|---|---|
| M13-D-R-1 | **R1.** The mapping and role rows are found by `UserName` alone, so a username given to a new employee would carry the old one's events, invitations, registrations, audit attribution and any role. | **Documentation only.** The owner confirmed (2026-11-30) that the organization never reassigns a username to another employee. The identity model is unchanged: no `PersonID` key, no migration. The invariant and what depends on it are in [a_system.md](a_system.md) "Sessions and sign-in"; the runbook's security notes point there. If the policy ever changes, the identity model is reassessed before any username is reused. | The confirmed policy makes the username a permanent identifier, which is what M13-D1 assumed without saying so. The confirmation is the owner's; no confirmation from the People owner or the permissions team is claimed. |
| M13-D-R-2 | **R2.** The organization's network has no internet access and the host runs Windows (confirmed by the owner). `next/font/google` downloads fonts during `next build`, which therefore failed offline (reproduced: "Failed to fetch Rubik from Google Fonts"); the runbook ran `npm ci` on the host. | **Local fonts, telemetry off, and a prepare-outside workflow.** Rubik and Geist Mono are committed in `app/fonts/` — Google Fonts' own web subsets, byte-identical to what the build downloaded, with their OFL licences — and loaded by `next/font/local`, one call per subset with its `unicode-range` and one family name. Kept: Hebrew, Latin and Latin Extended for Rubik; Latin and Latin Extended for Geist Mono; Cyrillic, Arabic, Vietnamese and symbol subsets dropped. `NEXT_TELEMETRY_DISABLED=1` is pre-filled in `.env.deployment.example`. The runbook's A6 installs dependencies with `npm ci` on a connected Windows computer of the host's Node.js version and CPU architecture, carries the project with `node_modules` in, checks it with `npm ls --all` and builds offline (D1). | The owner's approved approach. `npm ci` installs only the current platform's binaries (`@next/swc`, `sharp`, `esbuild`, `unrs-resolver`), so `node_modules` cannot come from macOS. No internal registry, Docker or standalone output was needed: nothing found makes the approach infeasible. The fallback-metric faces Next generates for local fonts differ slightly from Google's (they apply only until a font has loaded); the glyphs are identical. |
| M13-D-R-3 | **R3.** `db:check` checked four People columns; the code also reads `Email` and orders by `PersonID`, and treats only a `bit` `IsActive` as active. | **Six required columns and an `IsActive` type check.** A missing column is a `FAIL` naming it, and the data checks that would only repeat it as a SQL error are skipped; an `IsActive` that is not `bit` is a `FAIL`. Both make the script exit 1. Read-only and 2008-safe: one `SELECT TOP 0 <column>` per required column, so it needs SELECT on those columns only (a `SELECT *` would fail falsely under column-level grants), and an unknown column (error 207) is told apart from any other error, which stays a `FAIL`. | The driver returns `bit` as a boolean and every integer or character type as a number or string, which the board reads as inactive — everyone would be refused at sign-in (shown on DEV with constant-only queries). |
| M13-D-R-4 | **R4.** The runbook did not say that a `FAIL` from `db:check` stops the deployment. | **B1 states it:** exit 0 and no `FAIL` line, or stop. `ok`, `info` and `skip` lines keep their meaning; an `info` that the runbook calls a blocker (B3's collation) still is one. | — |
| M13-D-R-5 | **R5.** Another application's cookie named `eb_session` with `Path=/` on the same host would be read instead of the board's (`/MFT_Events`), sending the person round to `session_not_stored`. | **Accepted; no change.** The cookie names `eb_session` and `eb_signin`, and how cookies are read, stay as they are. | The owner judged an accidental collision unlikely enough in this deployment. It is possible, not impossible. It affects availability only: a planted token of someone else's is still refused, because the IIS identity must match the token's subject. |
| M13-D-R-6 | **R6.** After a partly failed batch, the people just invited were offered again from the answer on screen for as long as the refreshed search took. | **Fixed in the picker.** `InvitePicker` keeps the keys its batches reached while the dialog is open (cleared on closing) and `PeopleSearch` leaves them out only of an answer asked before the latest refresh; an answer asked since is shown as the server gave it. | The smallest change that keeps the server's answer authoritative: a later revocation (made with the dialog closed) is never hidden. The server's duplicate refusal is unchanged. |
| M13-D-R-7 | **I1.** `isDevelopment()` read only the run-time `NODE_ENV`, and `next start` keeps `NODE_ENV=development` with a warning: a production build started that way opened the persona route (401 instead of 404), accepted requests without an IIS identity and sent pages to the persona choice (reproduced). | **Hardened.** `isDevelopment()` also requires the build's own mode: `process.env.NODE_ENV`, which Next inlines as the build's mode in every bundle (`define-env.js`), must not be `"production"`. Two `check:auth` cases. | The approved condition: not the same misconfigured value as the only source of truth. Re-run on a production build: with `NODE_ENV=development` it answers 404 and signs in through `/api/user`, as in production. `next dev` is unchanged. |
| M13-D-R-8 | **I2.** The id routes do not re-check the username pattern on a mapping row. | **Reviewed; no change.** | No code path creates a row that would fail it. |
| M13-D-R-9 | **I3.** B3 said a collation mismatch makes "the joins fail". | **Corrected.** The joins name `COLLATE DATABASE_DEFAULT`, so they work, but the lookup in People and the match to the board's rows then follow different collations, and an index on `People.UserName` cannot be used for the converted comparison. The mismatch stays a blocker. | — |

## 2026-12-01 — M13 final-review corrections accepted

Context: the corrections recorded in "M13 final review" (2026-11-30). The
automated chain had passed twice on the final tree (typecheck, lint, build,
`check:tsql`, `check:logging` 222/222, `check:redaction` 198/198,
`check:auth` 416/416), `db:check` on DEV gave 13 ok, 11 info and 0 `FAIL`,
the isolated macOS offline build passed, and 437 of 437 documentation links
resolved. None of it was repeated.

| Id | Decision | Why |
|---|---|---|
| M13-D-R-10 | **The final-review corrections are accepted** as dispositioned in M13-D-R-1 to D-R-9. Also accepted: `NEXT_TELEMETRY_DISABLED=1` in the deployment template; the five local font files and their licences, kept verbatim (including the official OFL text's trailing whitespace, which `git diff --check` reports); the dropped font subsets and the system fallback for those characters; the slightly different temporary fallback-face sizing; keeping Geist Mono. | The owner's acceptance. |
| M13-D-R-11 | **The CLAUDE.md click-through passed**, on the development server (`next dev`, no base path) against DEV (`AccessPoint`, confirmed before starting), with the existing personas and data. Organizer (Maya Cohen): chosen from the persona page; board of 43 events with "new event"; an event they host with edit, share and more actions (not used). Member (Priya Nair), switched through the persona menu: the same event with registration only (not used); `?edit=1` rendered read-only; `/events/new` answered 404; board of 38 events without "new event". Hebrew, `lang="he"`, `dir="rtl"`; Rubik's Hebrew and Latin faces loaded from `/_next/static/media/`, every request to the board's own host; no console error but the expected 404, no server error. | Under the owner's authorization, its only writes were six page-audit rows: `board.view` ×2, `event.view` ×3 (success, 200) and `event.create_form.view` ×1 (denied, 404). The persona switches wrote none. Nothing else was created or changed, and the audit rows stay. |

What stays as it was: V18–V20 accepted at 85 of 86; V31 is a macOS sandbox
result and not evidence for Windows; the offline Windows deployment is open
(V32); V1–V13 stay organizational deployment blockers and V14–V17 go-live
requirements; V21 open and not blocking; V27–V29 deferred. M13 is not
complete.

## 2026-12-01 — PR #57 Copilot review: three findings corrected

Context: GitHub Copilot reviewed PR #57 at `8082d4f` with three comments.
Each was checked against the repository before anything changed; the owner
approved the corrections below. Copilot's severities were not taken over.
No migration, no identity-model change, and no other M13 decision reopened.

| Id | Finding | Decision | Why |
|---|---|---|---|
| M13-D-PR57-1 | **People permissions** (Copilot: High; assessed Medium). `db:check` reported "SELECT only" unless a write permission came back exactly 1, so a NULL — and, as DEV showed, Azure SQL's 0 for a name it cannot resolve — passed as SELECT-only, while runbook B2 makes that line the gate. | **Only an explicit 1/0/0/0 is "SELECT only"** (`classifyPeoplePermissions`, `lib/data/peopleTable.mts`, pure and tested). A NULL, a value other than 0 or 1, or a SELECT that is not 1 for a table just read is a **FAIL** ("could not be determined"). Confirmed writes stay `info` — the DEV login is `db_owner` — and stay a production blocker in B2. Same query, same SQL Server 2008 R2 floor; the one SQL login model is unchanged. | Unknown is not evidence of SELECT-only. Microsoft documents NULL as "the query fails" and three-part names as accepted; how 2008 R2 answers for People in another database is not verified (V8). |
| M13-D-PR57-2 | **Mobile account indicator** (Copilot: Medium; assessed Low). At 760 px and below the name and role were `display: none` and the avatar `aria-hidden`, so a production build exposed no signed-in account to assistive technology on a phone. | **One `srOnly` line**, "מחובר/ת בתור" + the name in a `dir="auto"` span + the localized role (`SIGNED_IN_AS_LABEL`), present at every width; the visible name and role are `aria-hidden`, so the account is announced once on desktop too. No visual change. | Reuses the existing global utility (`app/globals.css`). A label on a plain `div` is not reliably announced; `role="group"` would read the name twice on desktop; `role="img"` would announce an image. |
| M13-D-PR57-3 | **Names deciding eligibility** (Copilot: Medium; assessed Medium, partly justified). Sign-in refused a blank or over-200 name (`name_unusable`), and the user read marked a blank-named employee unavailable — not invitable or shareable, shown as "משתמש לא זמין", and stripped of an elevated role in other people's rules — contrary to TASKS.md M13 and M13-D4. The over-length half cannot occur on DEV, whose `FirstName` and `LastName` are `nvarchar(50)`. | **The name is display only.** `employeeDisplayName()` (`lib/userDisplay.ts`), used by sign-in and `toResolvedUser`: first and last name trimmed and joined, one alone when the other is blank, the People username when both are blank; longer than `MAX_NAME_LENGTH` (200 UTF-16 code units, the measure the token checks and now imports from the same module) cut between grapheme clusters with "…", the whole at most 200 code units. `name_unusable` is gone; "unavailable" means no People row or more than one. The token's name check stays as a backstop. | Truncation keeps a real name recognisable; the username is used only when there is no name. Usernames already travel in search results. Active status, username validity and uniqueness, roles, visibility and the invitation and sharing rules are unchanged. |

Verification (2026-12-01): `check:auth` 444/444 (28 more
than before; new and changed cases cover the permission classifier apart from the table-name checks;
the display-name policy at 200 against 201 code units, with Hebrew vowel
marks, a surrogate pair and an emoji sequence, each accepted by a signed and
verified token; sign-in, the user read, the search and invitation by username
for a blank or over-long name). Ten of them fail against `8082d4f`'s
`signIn.ts` and `rows.ts`. typecheck, lint, build, `check:tsql`,
`check:logging` 222/222 and `check:redaction` 198/198 pass. `db:check` on DEV
(`AccessPoint`): exit 0, 13 ok, 11 info, 0 FAIL — People permissions still
`info`, because the DEV login is `db_owner`; the unknown case is shown by the
classifier only, as DEV cannot produce it with a readable table. Chrome's own
accessibility tree for `CurrentUser` in an isolated page (no database): the
account announced once at 1280 and 375 px for a Hebrew and a Latin name; at
`8082d4f`, nothing at 375 px; element boxes identical old and new at both
widths. The organizer/member click-through on `next dev` passed, with a share
search for one letter (five named results, nothing ticked or sent).
Not verified: SQL Server 2008 R2's answer for People in another database
(V8), and the indicator in a production build behind IIS (E3). The owner
accepted the corrections and this verification on 2026-12-01; they are
committed with this entry and pushed to PR #57. M13 is not complete.

## 2026-12-01 — PR #57 Copilot review, second round: stale-result contrast and NULL People names

Context: Copilot re-reviewed PR #57 at `32987f8` and raised two findings.
Both were checked against the repository before anything changed; the owner
approved the corrections below. No migration, no identity, eligibility,
authorization or token change, and no earlier decision reopened.

| Id | Finding | Decision | Why |
|---|---|---|---|
| M13-D-PR57-4 | **Stale search results fell below AA contrast** (Copilot: unrated; assessed Medium). A search unanswered after 400 ms set `opacity: 0.55` on the whole results block, whose rows stay enabled: names 3.77:1 and the note 2.22:1 in the light theme, the note 3.22:1 in the dark — Copilot's figures, reproduced. No opacity can work, because the light note is only 5.27:1 at full strength. | **The stale cue is the muted text colour**, `color: var(--color-text-muted)` with a colour transition, in place of the opacity (`PeopleSearch.module.css`). Names go from `--color-text` to the muted grey; the note, already that grey, and the avatars and checkboxes keep their own colours. CSS only. | A visible stale cue is kept — the dimming was the only visual one while results are on screen; `aria-busy` remains for assistive technology — and every text passes 4.5:1. Debounce, the 400 ms threshold, retained results, animations, selection, focus and the reserved height are untouched. The "searching" note alternative was not taken. |
| M13-D-PR57-5 | **A NULL People name would crash sign-in** (Copilot: unrated; assessed Low–Medium, latent). `DirectoryRow` and `DirectoryEntry` typed `FirstName` and `LastName` as `string`, and sign-in passed them to `employeeDisplayName()`, whose `.trim()` throws on NULL; `/api/user` then sends the person to `/server-error`. The user read and the search were safe (`?? ""` in `rows.ts`). DEV's columns are `NOT NULL`; the organization's People schema is not verified on this point. | **NULL is handled in `employeeDisplayName()` alone**: it accepts `string \| null \| undefined` for each component and treats a missing one as empty, then applies the unchanged policy. `DirectoryRow` and `DirectoryEntry` name fields are `string \| null`, so the type says what an organizational schema may hold; `rows.ts` drops its own `?? ""`. `personName()` is unchanged. | One place normalizes, so no caller can forget to. The policy (trim and join, the remaining name, the username fallback, grapheme-safe cutting within 200 UTF-16 code units) and its independence from eligibility are unchanged. |

Verification (2026-12-01): `check:auth` 452/452. The new cases
are the helper with NULL, undefined, empty and whitespace components (also
beside an over-long one), sign-in with NULL first, last and both names and
NULL beside whitespace, the user read, the search for both purposes and
invitation by username with NULL names, zero or two People matches still
unavailable, and a source check of the stale rule. Against `32987f8` the
helper cases stop the run with the reported `TypeError` in `personName`;
without them, the NULL sign-in case, the shared-helper source check and the
stale-rule check fail. Headless Chrome on an isolated page with a stubbed
search that answers after 6 s (no database), both colour schemes: stale
names 5.27:1 light and 7.56:1 dark, the note 5.27:1 and 7.56:1, avatars and
checkboxes at full opacity and unchanged, the colour animating over about
120 ms, element boxes identical fresh and stale; the previous stylesheet
measured 3.77, 2.22, 5.25 and 3.22. typecheck, lint, build, `check:tsql`,
`check:logging` 222/222 and `check:redaction` 198/198 pass; `db:check` on DEV
(`AccessPoint`): exit 0, 13 ok, 11 info, 0 FAIL. Not verified: the
organization's People name columns (V9). The owner accepted both corrections
and this verification on 2026-12-01; they are committed with this entry and
pushed to PR #57. M13 is not complete.

## 2026-12-07 — M14: People and Events on two SQL Server instances

Context: the organization confirmed that People and the board's tables are on
**different SQL Server instances** — People on SQL Server 2008 R2 (database
and `People.UserName` collation `Hebrew_CI_AS`, `UserName nvarchar(50)`,
SELECT-only access), the Events tables in `EventsBoard` on SQL Server 2022
(16.0.4135.4, `Hebrew_CI_AS`), a first installation with nothing applied; the
permissions-management application can reach `EventsBoard`. M13 assumed one
instance: sign-in, the search and the user read joined People to
`Events_Users` and `Events_UserRoles` in one statement, which cannot work
across instances. The owner approved D1–D9 after a planning-only
investigation. Implemented on `yardenah/separate-database-connections`.

| Id | Decision | Why |
|---|---|---|
| M14-D1 | **Two independent pools and split statements.** No linked server, replication, distributed transaction or copy of People. Each People statement names only People; each Events statement only Events tables; the application combines the rows. Usernames travel as a keyed `VALUES` row constructor, at most 500 per statement | Nothing to provision or administer in the organization; People stays the organization's |
| M14-D2 | **`EVENTS_DB_CONNECTION_STRING` and `EVENTS_PEOPLE_DB_CONNECTION_STRING`, both required, no fallback**, in the one `.env.local`; `EVENTS_PEOPLE_TABLE` kept, resolved in the People connection's database. A missing People string is `people_connection_missing`. The Events-only CLIs (migrate, seed, reset) never read the People string. **Supersedes the one-connection part of M13-D2** (People reached through the Events connection, by a three-part name); M13-D2's People name, its validation and its quoting stand | A fallback would silently point People reads at the Events server in the organization |
| M14-D3 | **Fail-closed.** An unreachable People or Events server is an error, distinct from "no match"; no degraded mode, no substitute data, no session change | An outage must never read as "not eligible" or "nobody matches" |
| M14-D4 | **Matching collation stays a requirement**; `db:check`'s cross-target comparison of `People.UserName` and the Events database default is a FAIL on mismatch; it also checks that the Events username columns inherit the database collation. Matching stays in SQL, never JavaScript | Both steps must agree which spellings are one username |
| M14-D5 | **People is SELECT-only through its own login**; the Events login needs no People access and stays one login for runtime and migrations (M13-D-S7-8 unchanged). Nothing in the board writes People | Least privilege on the organization's directory |
| M14-D6 | **The runbook covers a fresh installation (0001–0005) and keeps the upgrade path.** `REFERENCES` on `Events_Users` and `Events_Events` is listed for 0001's foreign keys, documented by Microsoft; whether the creating login is spared it is not established and is for the DBA. No historical migration changed | The first organizational installation has nothing applied |
| M14-D7 | **No new infrastructure.** DEV runs both pools against the one DEV database with equal strings, which is documented as **not** a two-server verification | Approved scope |
| M14-D8 | **Pool defaults kept**; limits and timeouts only through connection-string keys the driver reads (`Connect Timeout` s, `Request Timeout` ms, `Max Pool Size`, `Min Pool Size`); no new variable, no PM2 change | Verified by parsing with `mssql` 12.7.1 |
| M14-D9 | Memory Bank updated; M13's PR status corrected from Git: PR #57 merged as `2f4cdcf`, PR #58 as `13ee365` | s_status.md still said "not merged" |

Verification (2026-12-07). Kept apart by what it proves:

- **Executed on DEV** (Azure SQL, both strings equal — two pools on one
  database, collation `SQL_Latin1_General_CP1_CI_AS`): a read-only probe ran
  the pre-M14 joined statements and the new split reads side by side on the
  same data — 51 sign-in reads (17 mapped usernames, each as stored, upper-
  and lower-cased), 50 more for 25 inactive and 25 unmapped People rows,
  seven searches (up to the 501-row window, split 500 + 1), and the user read
  of 28 ids (upper-cased and unknown ones included): all identical, with
  the keyed batch associating mixed-case, repeated, null and unknown names
  correctly. Query counts: sign-in 1 statement for an unknown user and 2
  otherwise, search 1 + ⌈rows/500⌉, the user read 2 per batch and 1 for
  fixtures only. In the application on `next dev`: organizer, member and admin
  boards and detail; registration and withdrawal (one row, withdrawn
  again); invitation by username and by user id, each revoked again, an
  upper-cased repeat answered "already invited"; sharing by username and by
  user id up to `email_not_configured` (no mail configured, nothing sent).
  On a local production build with simulated IIS identities: sign-in, and
  fail-closed sign-in with People unreachable, People unset and **Events
  unreachable** — `/server-error`, no session, nothing written, no secret
  in the log, People still answering in the same process.
- **Automated only** (`check:auth`, fakes): role resolution with a role row
  (DEV has none) and ambiguous People rows (DEV has no duplicate usernames,
  so the lowest-`PersonID` choice is not executed against data); the pool
  lifecycle against a fake driver pool.
- **Static only**: the SQL Server 2008 R2 floor (`check:tsql`), capacity
  under contention (`seats.ts`, unchanged and Events-only).
- **Not done**: two real servers, TLS to 2008 R2, the organization's
  `Hebrew_CI_AS` executed, the real logins' permissions, a first migration
  run on SQL Server 2022, IIS (V7, V8, V9, V33).

Uncommitted, awaiting the owner's review.

## 2026-12-07 — PR #59 Copilot review: People.UserName collation from the catalog

Context: Copilot (review thread `r4826154211`, on
`scripts/check-target-compatibility.mts`) found that `db:check` read
People's username collation by sampling the first non-NULL `UserName` with
`SQL_VARIANT_PROPERTY`. **Confirmed**: an empty People table, or one whose
usernames are all NULL, gave NULL, which the M14 rule turned into a FAIL
and a blocked deployment although the column's collation was right. Run on
DEV: the sampled read returns NULL for the empty `Events_UserRoles` (0 rows)
and for a People read with no qualifying row, while the column has a
collation.

| Id | Decision | Why |
|---|---|---|
| M14-D-PR59-1 | **Read the column's collation from the catalog**: `SELECT c.collation_name FROM sys.columns AS c WHERE c.object_id = OBJECT_ID(@name) AND c.name = N'UserName'`, on the People connection, with `@name` the validated, bracketed People name; a three-part name reads `[database].sys.columns`, a two-part one the connection's own database (`peopleUserNameCollationStatement` in `lib/data/peopleTable.mts`). No row (metadata not visible, or no such table or column), a NULL collation (not a character column) or an error is a `FAIL` — never the database default in its place, since a column may carry its own collation (`classifyPeopleCollation`). The cross-target rule moved unchanged into `usernameCollationsMatch`. The eligible, duplicate and pattern counts are unchanged and still run if the catalog read fails | The comparison is about the column, which exists whatever the rows hold. `sys.columns`, `collation_name` and a three-part `OBJECT_ID` are SQL Server 2005+; catalog rows are visible to a login with any permission on the object, so SELECT-only on People suffices (M14-D5). Read-only. The Events-side check already read `sys.columns`; no other collation check sampled data |

Verification (2026-12-07): `check:auth` 495/495, with eight new checks
covering the two- and three-part statements, metadata only, the verdict for
an empty, all-NULL and populated table (one catalog row, same answer), no
visible metadata, a non-character column, a genuine mismatch and an unknown
collation, and the source of `db:check`. Read-only on DEV: the catalog
statement returns the column's collation for People with a two- and a
three-part name and for the empty `Events_UserRoles`; a missing table is
`metadata_not_visible`; a three-part name in another database throws on Azure
SQL (no cross-database references there) and is a `FAIL`. typecheck, lint,
build, `check:tsql`, `check:logging` 222/222, `check:redaction` 201/201;
`db:check` exit 0, 18 ok, 0 FAIL. **Not verified:** the read on SQL Server
2008 R2 with the organization's SELECT-only login, or a cross-database
three-part People name (V9, V33). Uncommitted, awaiting the owner's review.

## 2026-12-07 — PR #59 Copilot review: one People summary row per username

Context: Copilot (review thread `r4826529264`, on `lib/data/users.ts`) found
that the user read's People half returned **every** People row carrying one
of the batch's usernames (`JOIN` on the keyed `VALUES` list, ordered by key and
`PersonID`) and counted them in Node (`withPeople`). **Confirmed**: the
500-name batch bounds the keys, not the rows, so duplicate usernames in People
were all transferred and held in memory although only a count and the first
row were used. The pre-M14 read computed both on the server
(`OUTER APPLY (SELECT TOP 1 … ORDER BY PersonID)` and
`OUTER APPLY (SELECT COUNT(*) …)` per `Events_Users` row).

| Id | Decision | Why |
|---|---|---|
| M14-D-PR59-2 | **The People half returns one summary row per key**: `FROM (VALUES …) AS v (K, UserName) CROSS APPLY (SELECT COUNT(*) AS PeopleMatches … WHERE y.UserName = v.UserName) AS m OUTER APPLY (SELECT TOP 1 FirstName, LastName, Email, IsActive … ORDER BY x.PersonID ASC) AS p WHERE m.PeopleMatches > 0 ORDER BY v.K` (`peopleForUsersStatement`). Every matching row is counted, active or not, and the representative is the lowest `PersonID` whatever its `IsActive` — both as before. `withPeople` takes each key's count and fields as given. The 500-name batch, the parameters, the collation-based match on People, the merge by key, the fixture-only path (no People statement) and the returned shapes are unchanged | The pre-M14 semantics, kept on the server; the result is bounded by the number of keys (an aggregate yields exactly one row, `TOP 1` at most one). `APPLY` is SQL Server 2005+. Still one People statement per batch. The other People reads were already bounded — sign-in `TOP 2`, search `TOP (501)` with a per-row count subquery — and the Events identity lookup returns one row per key (unique index and primary key), so nothing else changed |

Verification (2026-12-07): `check:auth` 496/496 — the statement's exact
shape (aggregate and `TOP 1` only, no `JOIN`, no `IsActive` filter) and the
merge with no match, one active, one inactive, a duplicate, mixed active and
inactive duplicates, three matches, a fixture, and a stray second summary;
standings unavailable, active, unavailable, inactive, unavailable,
unavailable, fixture. Read-only on DEV: the whole user read of all 22
`Events_Users` ids identical to the committed version (2 statements, one
People row per username); and both statements run over a synthetic People
rowset built from `VALUES` (no table, nothing written) with three rows for one
username in three cases, mixed active and inactive duplicates, single active,
single inactive, a NULL username and an unknown key, looked up by seven
mixed-case and repeated names: 13 rows came back before, 6 now (at most one
per key), and the merged result is identical (count 3 with the
lowest-`PersonID` row; mixed duplicates represented by their lowest, inactive
row). On `next dev`: board, detail and invite search, no server error.
typecheck, lint, build, `check:tsql`, `check:logging` 222/222,
`check:redaction` 201/201; `db:check` exit 0, 18 ok, 0 FAIL. **Not
verified:** execution on SQL Server 2008 R2 and against real duplicate People
rows (DEV has none) (V33). Uncommitted, awaiting the owner's review.

## 2026-12-09 — M15: environment files and authentication modes

Context: M13 tied the identity source to how Next.js was started (`next dev`
meant personas; anything else meant IIS) and put every setting in one
`.env.local`, which Next.js reads in every mode and Node's `--env-file` read
for the scripts. Working in the organization needed a development server that
signs in as a real employee without IIS, and deployment needed the base path
and URL per mode. The owner approved a planning report with adjustments
(D3 and D12 rejected, D11 revised, Option A). Implemented on
`yardenah/env-config-auth-modes` from `6ea74bc`.

| Id | Decision | Why |
|---|---|---|
| M15-D1 | **Exactly three env files: `.env`, `.env.development`, `.env.production`**, all git-ignored; tracked templates `.env.example`, `.env.development.example`, `.env.production.example`. `.env.deployment.example` is removed, its guidance moved into the templates and docs/deployment.md. **Supersedes M13-D-S7-6** (one `.env.local` from `.env.deployment.example`) | Next.js already selects a mode file by command; using that is less configuration than one file per host |
| M15-D2 | **Database settings (`EVENTS_DB_CONNECTION_STRING`, `EVENTS_PEOPLE_DB_CONNECTION_STRING`, `EVENTS_PEOPLE_TABLE`, `EVENTS_FIXTURE_DATABASE`) live in `.env` only**, enforced by `lib/envFiles.ts`: the application stops at start (`config.env_layout`) and every `db:*` script refuses before connecting when a mode file declares one, or when any `.env*.local` file exists. Only names are read, never values. **Supersedes the "one populated `.env.local`" part of M13-D-S7-8**; one SQL login stands | The scripts and the application must read the same connection strings; a `.local` file or a mode-file override would make them differ silently |
| M15-D3 | **Option A: the scripts load `.env` with Node's `--env-file-if-exists=.env`.** No dependency, no custom parser. The `$` limitation (M13-D-S7-9, V28) stands unchanged | The owner's choice; consistent `$` handling stays deferred |
| M15-D4 | **`EVENTS_AUTH_MODE` = `iis` (default when unset) \| `local` \| `personas`**, read by `readAuthSettings()` in `lib/auth/mode.ts`; `personasEnabled()` replaces `isDevelopment()` at every persona and fixture call site. `iis` applies under `next dev` too. **Supersedes the part of M13-D9 by which `next dev` alone enabled personas and accepted a missing IIS header** | The identity source is a deliberate configuration, visible in the files and logged at start (`auth.mode`) |
| M15-D5 | **`local` and `personas` need a genuine development server** (`isDevelopment()`: the build-inlined mode and the runtime `NODE_ENV`). A production build configured with either is misconfigured (`auth_mode_requires_development`): every session and sign-in fails closed, even when started with `NODE_ENV=development`. **D3 and D12 of the plan rejected:** no local identity under a production build, no `dev:local`/`start:local`, no `-H 127.0.0.1`; launch commands unchanged | The owner's decision: production builds never carry a development identity |
| M15-D6 | **`local` mode signs in as `EVENTS_LOCAL_USERNAME`** through the same People, eligibility, role and mapping steps as IIS, and checks it against the session on every request. It is documented as a configured development override, **not authentication of the browser user**. Two tripwires stay (D4): a request carrying `Authorization` (`local_authorization_present`) or a `Host` other than `localhost`, `127.0.0.1` or `[::1]` (`local_host_refused`) is `identity_unavailable`. A startup warning (`auth.mode`, reason `local`). Network restrictions are the infrastructure's | Keeps one sign-in path; the tripwires catch the two likeliest misuses (behind a proxy, reached by another name) without claiming to authenticate anyone |
| M15-D7 | **No fallback between modes**: `iis` with no header is refused, never resolved as the local username; personas mode refuses an organizational token (`not_persona`); `iis` and `local` refuse a persona token (`dev_token`) | A fallback would turn a missing header into a sign-in |
| M15-D8 | **Base path and base URL in the mode files**: `.env.development` empty and `http://localhost:3000`; `.env.production` `/MFT_Events` and the organizational origin | They differ by mode; the start-up base-path guard is unchanged |
| M15-D9 | **Seed and reset need `EVENTS_FIXTURE_DATABASE=yes` declared in `.env`** (a value from the shell does not count); the shell `NODE_ENV=production` refusal is kept; reset's opt-in scan covers every env file Next.js could load. **Supersedes the M13 guard that relied on `NODE_ENV=production` in the env file** | The env files no longer carry `NODE_ENV`; the declaration names the property that matters — the database is disposable |
| M15-D9a | **Review corrections (2026-12-09):** the fixture guard reads the value from `.env` itself with Node's `util.parseEnv` (the parser `--env-file` uses) and needs it and the process value both `yes` — a shell `yes` no longer outvotes a `.env` that says `no` or is empty; the layout check reads every assignment form Next.js's parser accepts (`KEY: value`, names with `.` or `-`), so a colon-form database setting in a mode file is refused | Found by the diff review; both guarded by new `check:env` cases, confirmed to fail on the uncorrected code |
| M15-D10 | **`check:env`** joins the command chain: the layout, the scripts' loading, the guards (in scratch directories, a dummy unreachable server, asserting no connection attempt) and Git's exclusion of real files | The rules are enforced by code and must stay so |

Local migration: the M15 worktree's `.env` and `.env.development` were made
from the main checkout's `.env.local` without printing it; the main checkout's
file is unchanged because pre-M15 worktrees symlink it. `EVENTS_FIXTURE_DATABASE`
is not declared for the shared DEV database: that is the owner's decision.

**Verified locally (2026-12-09):** the full chain with `check:auth` 548/548,
`check:logging` 224/224, `check:redaction` 201/201, `check:env` 42/42; `next
dev` in each mode with simulated headers and synthetic usernames; production
builds in `local` and `personas` (normal and `NODE_ENV=development`) and in
`iis` under `/MFT_Events` from `.env.production`; a stray `.env.local` stopping
a real start; an organizer and a member persona click-through. **Not
verified:** a real employee signing in through `local` mode (reading a test
account's username was not approved in this session); anything in the
organization (IIS, PM2, Windows, DEV/QA/Prod) — V34–V36 in
[s_status.md](s_status.md). Uncommitted, awaiting the owner's review.

## 2026-12-10 — M15 targeted verification and approval

The owner asked for three targeted checks before approving M15, run in the
M15 worktree only (the main checkout and other worktrees untouched):

- **A real `local`-mode sign-in** as a People account the owner named,
  against the shared external DEV database: eligible; a one-hour `HttpOnly`
  session whose token carries the username and role `member` and no
  development flag; the board and an event page served; an authenticated API
  request reached its handler (404 for an unknown event, 401 without the
  session); an `Authorization` header and a foreign `Host` refused with that
  session (`local_authorization_present`, `local_host_refused`); logs with
  reason codes only. The first sign-in created the account's `Events_Users`
  mapping row, the normal sign-in step; People and the role table were not
  touched.
- **Share links per mode:** `.env.development` gives
  `http://localhost:3000/events/<id>` (read from an organizer persona's event
  page); `.env.production` gives `http://company/MFT_Events/events/<id>`,
  computed by `buildEventShareUrl` under Next's env loader in production mode,
  because in `iis` mode only managers see the link and no role was granted. A
  real production build from the same file served under `/MFT_Events` and
  signed the account in through a simulated IIS header. No email was sent.
- **Migrating an existing checkout:** the runbook covered hosts only. Added
  to README.md, "Moving an existing checkout from `.env.local` (M15)" — giving
  linked pre-M15 worktrees their own copies first, creating the two files
  without printing values, the fixture decision, and the checks — and
  rehearsed it on dummy files.

The worktree was restored to personas mode. The owner approved M15's
implementation and verification on 2026-12-10, accepting `local` mode's
documented residual risk (it identifies nobody; network restriction is the
infrastructure's), and asked for a commit and a PR into
`yardenah/events-board`. IIS, PM2, Windows, QA and Prod remain unverified
(V11, V35's E3 part, V36).

## 2026-12-10 — PR #60 Copilot review: inherited connection string and Windows letter case

Copilot raised two High findings on the M15 PR. Both were checked against the
code and the loaders before any change, and both were confirmed.

| Id | Decision | Why |
|---|---|---|
| M15-R1 | **Seed and reset use only the connection string written in `.env` beside the fixture declaration.** `requireDeclaredConnection()` (`lib/data/seed.mts`) runs right after the declaration check: the effective `EVENTS_DB_CONNECTION_STRING` must equal `.env`'s own value (read with `util.parseEnv`), else exit 2 before connecting. The message shows neither value. `db:migrate` and `db:check` are unchanged: they have no declaration that a shell value could contradict, and the approved design lets them use the effective string | Confirmed: Node's `--env-file` never overrides a variable the shell already set, so an inherited string pointing at QA was used under a fixture database's declaration. On the old code the new test's reset went on to connect to the shell's (dummy) target |
| M15-R2 | **Every env-file name comparison ignores letter case, on every platform** (`sameName()` in `lib/envFiles.ts`): the layout check, the "opt-in written in a file" check, and `fileValue()`, which also refuses a name written in two cases (`null`, a refusal), since Windows would merge them | Confirmed for Windows from Next's loader: `@next/env` collects keys case-sensitively, mode file first, then copies them into `process.env`, which on Windows is case-insensitive; a mode file's `events_db_connection_string` became the application's setting when `.env` lacked it, while the scripts never saw it. Comparing the same way everywhere keeps the guard strict on a developer's Mac and testable there; no legitimate setting differs from one of ours only by case |

**Verified (2026-12-10):** 16 new `check:env` cases (58/58), all with dummy
unreachable targets, asserting refusal before any connection and that neither
dummy connection string nor its host appears in the output; 14 of them fail
against the pre-fix code. A `.ENV.Local` file is refused on macOS's
case-insensitive file system. **Not verified:** the Windows case-insensitive
environment itself, which needs a Windows machine (part of V11/V34 on the
host). The full chain passes.

## 2026-12-13 — M16: local testing, email configuration and branding

Planned in a read-only session on 2026-12-13 from `e5fc182` (PR #60, M15),
and approved by the owner the same day. **Approved is not implemented:** the
"State" column says which.

**Structure (revised 2026-12-13 when self-sharing was added; S2 broadened
and renamed the same day).**

- **PR 1, "Local Testing & Email Configuration":**
  - S1, the email recipient override (R1);
  - S2, Email Recipient Eligibility (new; first scoped as creator
    self-sharing, then broadened by the owner, see M16-D15);
  - S3, local authentication in production builds (R2, formerly S2).
- **PR 2, unchanged:**
  - S1, a new logo and favicon (R3);
  - S2, the logo in the email and the fallback-link wording (R4 and R6);
  - S3, `tohenWhite` at the bottom of the desktop sidebar (R5).

PR 1 merges before PR 2 starts. The owner supplies the Figma exports and the
original reference email before the relevant PR 2 slices. The final
cross-mode check of S1, including `local` under a production build, runs
after S3.

| Id | Decision | State |
|---|---|---|
| M16-D1 | `EVENTS_MAIL_RECIPIENT_OVERRIDE`: absent or empty → normal delivery; one valid address → that address only; any other non-empty value → refused, never a fall-back to the intended recipient. Same in every mode and build | Approved, **implemented (S1)** |
| M16-D2 | Enforced once, in `sendMail()`, after every business and eligibility check; `cc` and `bcc` always empty | Approved, **implemented (S1)** |
| M16-D3 | Invalid override → transport reason `recipient_override_invalid` → the existing 503 `email_not_configured` and its message; the audit reason and the `mail.not_configured` log line say which gap it was | Approved, **implemented (S1)** |
| M16-D4 | Audit `Metadata.mailRedirected: true` on a share whose email went to the override, on success and on a mail-service failure alike. The subject stays the person chosen. Code only, no migration | Approved, **implemented (S1)** |
| M16-D5 | A stricter single-address rule for the override: no whitespace, `,` `;` `<` `>` quotes, parentheses, brackets, `\` or `:`; exactly one `@`; then the existing plausibility check | Approved, **implemented (S1)** |
| M16-D5a | **A value of only whitespace is invalid, not "off"** (a quoted `"  "`; dotenv trims unquoted values to empty). Whitespace around one valid address is trimmed. Chosen to fail closed: a variable someone set to something invisible blocks delivery rather than reaching real people. Explicitly approved by the owner on 2026-12-13 | Approved, **implemented (S1)** |
| M16-D6 | Logging, never the address: `mail.recipient_override` at start-up (warn `active`, error `invalid`, nothing when absent; the process carries on); `mail.recipient_overridden` (info) per redirected send; `mail.not_configured` `recipient_override_invalid` (error) per refused send | Approved, **implemented (S1)** |
| M16-D7 | Documented in `.env.example`'s mail block and set in `.env`; `docs/deployment.md` E6: absent on QA and Production, and an intentional override is explicit and verified; restart, not rebuild | Approved, **implemented (S1)** |
| M16-D8 | `local` allowed under a production build by changing only `readAuthSettings()`; `personas` stays development-only. **Supersedes the part of M15-D5** that confined `local` to `next dev` | Approved, **implemented (S3)** |
| M16-D9 | Every other guard unchanged: `personasEnabled()` and its callers, iis without fallback, both tripwires, sign-in, cookie, proxy, base-path and env-layout guards, seed/reset refusals, the `auth.mode` warning. No new flag, script or required launch argument | Approved, **implemented (S3)** |
| M16-D10 | The owner explicitly accepts the residual network exposure of `local` under `next start` (it binds 0.0.0.0; the Authorization and Host tripwires do not limit the interface). `npm start -- -H 127.0.0.1` is recommended, not required; no binding enforcement. Organizational QA and Production stay on `iis`. The owner re-confirmed the acceptance on 2026-12-13 when approving S3 | Approved, **implemented (S3)** |
| M16-D11 | Replace `app/favicon.ico` in place (16/32/48); no `icon.*` files and no proxy-matcher change; keep the approved SVG master in the repository | Approved; sizes extended to 16/32/48/256 by M16-D19; **implemented (PR2-S1, 2026-12-14, uncommitted)** |
| M16-D12 | The new email logo uses the existing PNG `data:` URI mechanism in the `logoSrc` slot, with `width`/`height` attributes. The owner confirmed `tohenWhite` displays in emails received in the organization; the new logo is still verified visually after implementation | Approved; **implemented (PR2-S2, 2026-12-14, uncommitted)**; the owner's visual check of the email is pending |
| M16-D13 | Sidebar: reuse `tohenWhiteLogo`, at the bottom of the desktop rail, hidden when the rail becomes the mobile top bar, ratio and layout conventions kept | Approved; **implemented and visually approved (PR2-S3, 2026-12-14)** |
| M16-D14 | The fallback-link label becomes exactly "אם הכפתור אינו עובד, ניתן להעתיק את הקישור הבא ולהדביק אותו בדפדפן." (period, not colon), HTML label only | Approved; **implemented (PR2-S2, 2026-12-14, uncommitted)** |
| M16-D15 | **Sender authorization and recipient eligibility are separate questions.** Who may send is `canManageEvent()` and sharing availability, unchanged. A recipient is eligible when `isAddressable()` and `canViewEvent()` say so, and nothing else: being the sender, their role, and whether they create, co-host or manage the event refuse nothing. On an invite-only event someone who sees it by managing it (organizer, co-host, admin) needs no invitation; anyone else still must be invited. No creator-only exception (the first proposal, `event.organizerId === viewer.id`, was withdrawn). Supersedes the "yourself" part of M13-D11 | Approved, **implemented (S2)** |
| M16-D16 | **A missing or malformed address refuses the send, not the search.** `canOfferShare` no longer asks `hasEmail`, so such a person is found and picked; `shareEvent` refuses them with 409 `invalid_recipient_email` and the Hebrew sentence "לאדם הזה אין כתובת מייל תקינה במערכת, ולכן אי אפשר לשלוח אליו את המייל.", after visibility and before the URL, the render and the transport. The transport's own plausibility check stays. The override (S1) applies only after this check, so it never stands in for a missing address | Approved, **implemented (S2)** |
| M16-D17 | **Found in S3 verification, documented, no code change:** browsers keep cookies per host, not per port, and `cookies().get()` returns the last of two same-named cookies, so a root-path `eb_session` from any `localhost` dev server shadows a local production build's `/MFT_Events` cookie on `localhost` (sign-in loops to `session_not_stored`). Pre-existing, made common by S3. Changing the cookie's name or how it is read would change session-cookie behaviour, which the owner asked to keep, so the docs say to open a local production build at `127.0.0.1` | **Approved by the owner 2026-12-13**, with the instruction not to change the session-cookie architecture for it; documented (S3) |

**S1 implemented (2026-12-13, uncommitted)** on
`yardenah/local-testing-email-config`, created from `e5fc182`:

- `lib/emails/recipientOverride.ts` (new);
- `sendMail()` in `lib/services/emailService.ts`;
- `SendMailResult` (`recipient_override_invalid`, `redirected`);
- `shareEvent`'s mapping and redirect note;
- `noteMailRedirected()` in `lib/requestContext.ts`;
- the audit wrapper and the `AuditMetadata` allowlist;
- the start-up line in `instrumentation.ts`;
- the cases in `check:logging`;
- `.env.example`, `docs/deployment.md` E6/F3 and the Memory Bank.

There are no dependencies, migrations or npm scripts.

**Verified (2026-12-13):**

- **`check:logging`:** 21 new cases. They cover the value table, the
  delimiter and malformed sets, the transport's source (override read and
  refused before the only `fetch`, `to: recipients`, empty `cc`/`bcc`, no
  address in a log call), the 503 mapping, the audit metadata and
  instrumentation. One mutation was confirmed to fail.
- **A scratch harness on the real `sendMail()`:** 17/17 against an
  in-process loopback mock.
- **End to end under `next dev` in `personas` mode:** a loopback mock mail
  service, synthetic sender values, the shared DEV database.
  - **Empty override:** normal delivery to the persona fixtures.
  - **Valid override:** three sends, by id and by username, all to the
    override alone, with subject, HTML and text byte-identical to the
    baseline. The audit rows had the subject unchanged and
    `{"mailRedirected":true}`.
  - **Invalid override:** 503 `email_not_configured` with no mock request,
    audited as `recipient_override_invalid`; the start-up error line
    appeared, and the UI showed the existing message.
  - **Refusals unchanged in every state:** 403, 404, 400, and the 409 for
    sending to yourself.
  - **Member persona:** no Share action, and 403 on both routes.
  - **Server log:** no address in any line.
- **Not verified:** delivery through the organization's mail service, and
  whether it adds recipients of its own (organizational, E6); `local` and
  `iis` modes and production builds, which come after S3.

Side effects: the audit rows of these requests were written to DEV, as any
use of the app writes them. Nothing else was written.

**S2 investigation (2026-12-13, revisited after the requirement was
broadened).** Every restriction on a share recipient, in every layer:

1. **The sender themselves:** `canOfferShare()` (`person.user.id !==
   viewer.id`, the search) and `shareEvent()`'s 409 `self` (both routes).
   **Removed.**
2. **A missing or malformed address:** `canOfferShare()` asked `hasEmail`,
   so the search hid such people without a word; the send was refused by the
   transport's plausibility check (409 `invalid_recipient_email`).
   **Moved:** the search no longer asks it; `shareEvent()` refuses it
   explicitly (M16-D16), and the transport check stays.
3. **Not able to see the event** (`canViewEvent`; invite-only: invited, or
   managing it): **kept.** It already lets organizers, co-hosts and admins
   through without an invitation.
4. **Not addressable** (`isAddressable`: inactive, unidentifiable, a
   fixture outside personas mode, and a username sign-in refuses): **kept.**

There was no restriction on the recipient's role, or on their hosting or
managing the event, in any layer; neither `PeopleSearch.tsx` nor
`ShareEventActions.tsx` filters anyone. The invite search's exclusion of
people who manage the event (`getInvitationAvailability`, "manager") is an
invitation rule, not a share rule, and is unchanged.

**S2 implemented (2026-12-13, uncommitted)**, on top of S1:

- `canOfferShare(event, person, environment)`: `isAddressable` and
  `canViewEvent` only; the unused `viewer` parameter is gone, and with it
  the search's (`createPeopleSearch`, the people route);
- `shareEvent()`: the `self` refusal removed; the `hasEmail` refusal added;
  the header's refusal list updated;
- `SHARE_EMAIL_ACTION_COPY`: `self` removed; `invalidRecipientEmail`
  reworded to cover missing and malformed addresses alike;
- `ShareEventActions.tsx`: comment only;
- `check:auth`: the two share-search cases updated, two added (managers on
  an invite-only event without an invitation; missing and malformed
  addresses offered; the invite search unchanged);
- `check:logging`: two source cases (no self, role or management check in
  `shareEvent`; the address refusal before the URL and the send), each
  confirmed by a mutation.

**S2 verified (2026-12-13):**

- **The full chain:** typecheck, lint, build, `check:tsql`, `check:logging`
  247/247, `check:redaction` 201/201, `check:auth` 550/550, `check:env`
  58/58.
- **A scratch harness on the real `shareEvent()`** (the event read and the
  send stubbed): 41/41. Creator, co-host and admin, each to themselves and
  to each other, on open and invite-only events; ordinary and invited
  recipients; uninvited 409; members and outsiders 403/404; missing,
  malformed and space-containing addresses 409 with no send, with and
  without the override; inactive and out-of-mode fixture 404; draft and
  cancelled 409; redirect note and invalid override unchanged.
- **End to end under `next dev`, `personas`, DEV, a loopback mock:**
  - **Search:** Maya finds herself; Sara, Daniel and two employees with no
    address are found; on Daniel's invite-only event Daniel and Sara are
    found without an invitation, Tom and an uninvited employee are not, the
    invited employee is.
  - **Sends, empty override:** creator to herself, to an admin, to another
    organizer, to an ordinary member; admin to herself and to the creator;
    on the invite-only event creator to himself and to an admin, admin to
    the creator, and to the invited employee by username: ten 200s and
    exactly ten mock requests, each to the person named, `cc`/`bcc` empty.
    Two no-address employees by username: 409 with the new sentence, no
    request, audited `invalid_recipient_email`. Tom on the invite-only
    event: 409 `recipient_cannot_view`. Priya (member): 403 for herself,
    others and by username. Maya on Daniel's event: 404.
  - **Valid override:** sends to the override alone, `mailRedirected` in
    the audit row; the no-address employees still 409 with no request.
  - **Invalid override:** 503 `recipient_override_invalid`, no request; a
    no-address recipient is still the 409.
  - **The dialog:** Maya ticked herself and a no-address employee and sent:
    "1 of 2 sent", the employee's line showing the new sentence, the
    employee still ticked; one mock request, to Maya.
  - **Server log:** no address.
- **Not verified end to end:** a co-host as sender or recipient. The product
  has no way to make anyone a co-host and no live DEV event has one, so it
  would need a direct database write; the harness and `check:auth` cover
  it. A malformed (rather than missing) People address: DEV has none; the
  harness covers it.

Side effects: the audit rows of these requests on DEV, as any use writes
them. Nothing else was written; no event, invitation or user row was
created.

**S3 implemented (2026-12-13, uncommitted)**, on top of S1 and S2:

- `readAuthSettings()` (`lib/auth/mode.ts`): the `isDevelopment()` gate now
  applies to `personas` only, so `local` is accepted under a production
  build. Nothing else in the authentication code changed: the tripwires,
  identity check, sign-in, cookie, token, proxy, base path, env-layout and
  seed/reset guards were inspected and had no development-only assumption
  about `local`. The problem code `auth_mode_requires_development` is kept
  (now `personas` only); no JWT claim, flag, script or variable was added.
- Comments: `lib/auth/mode.ts`, `config.ts`, `identity.ts` (the tripwires'
  limits stated plainly), `signIn.ts`.
- `check:auth` 550 → 556: the runtime and production-build matrix rewritten
  (local accepted, personas refused), local's username rules under a
  production build, the session resolver and sign-in under a production
  build (identity, role, both tripwires, missing `Host`, username change,
  persona token, no cookie), the persona route 404 in production local and
  iis; log-count expectations updated. Mutation: restoring the old gate
  failed 12 checks; removing the `personas` gate failed 11.
- Docs: `docs/deployment.md` (mode matrix, the tripwires' limits, the
  accepted risk, the loopback recommendation, a local production-build
  recipe, two F3 rows, the security note, the verification record),
  `.env.production.example` (still `iis`; the local-testing exception
  described), `.env.development.example`, `TASKS.md` (one sentence),
  `a_system.md`, `u_environment.md`.

**S3 and cross-slice verified (2026-12-13).** End to end against DEV, with a
loopback mock mail service, synthetic sender values, worktree-only env files
(the shared `.env` symlink untouched; a temporary `.env.production` removed
afterwards) and IIS headers simulated (no `EVENTS_IIS_DOMAIN`, so bare
usernames). The configured identity was a DEV test employee ("employee H")
who hosts the open "M13 V18–V20" event; an employee invited there ("E1")
and one invited to Daniel's invite-only event ("E2") served as non-host
senders. DEV accounts are not named here, as in M15.

| Mode | Execution | Verified |
|---|---|---|
| `personas` | `next dev` | S2's suite earlier; after S3, under a valid override: creator → self and → admin, admin → creator, invite-only creator → self and → admin without invitations, → invited employee: all to the override only, `mailRedirected` audited; uninvited 409, no-address 409, member 403; an organizational session left in the browser refused |
| `local` | `next dev` | sign-in as H; host → self, → invited and → another employee delivered to each (cc/bcc empty); no-address 409; fixture 404 (`recipient_unavailable`); another host's invite-only event 404; both tripwires 401. Restarted as E1 with a valid override: the browser's H session refused (`identity_mismatch`) and re-signed as E1; E1 (not a host) 403 to self and others, nothing sent |
| `local` | `npm run build` + `npm start -- -H 127.0.0.1` | `/MFT_Events`; cookie `Path=/MFT_Events`; under a valid override every send to the override only, links `http://127.0.0.1:3011/MFT_Events/events/<id>` once, the recipient's greeting kept, `mailRedirected` audited, `mail.recipient_override` warn at start; no-address 409, fixture 404, tripwires 401; a missing username → `/server-error` (`local_username_missing`). On `localhost` the browser's stale root cookie caused D17; on `127.0.0.1` it signed in |
| `personas` | production build | `/server-error`, `auth_mode_requires_development`, persona route 404 (GET and POST) |
| `iis` (simulated) | `next dev` | the same sends as `local`; E1 and E2 403; a cookie without the header 401, with another identity 401; a browser without the header to `identity_unavailable`. Whitespace-only override (`"   "`): 503 `recipient_override_invalid`, no request, start-up error line; the no-address 409 unchanged |
| `iis` (simulated) | production build | the same suite under `/MFT_Events`, empty override, delivered to each recipient; then a comma-separated override with a stray `EVENTS_LOCAL_USERNAME`: no header → `identity_unavailable` (no fallback), sends 503 with no request, no-address 409 |

Every refused send reached the mock zero times; no server log line carried an
address. Not verified: the real IIS (headers simulated); the organization's
mail service and any recipients it adds; an employee admin or co-host as
sender or recipient in `local`/`iis` (DEV has none; personas mode and the S2
harness cover them, and no records were created to close the gap, as the
owner directed); a production build started with `NODE_ENV=development` as a
real process (covered by `check:auth`'s production-build simulation).

Side effects: audit rows of these requests on DEV, and sign-in's existing
behaviour (no new mapping rows: every employee used already had one).
Nothing else was written.

**S3 approved, and the verification closed (2026-12-13).** The owner
approved the S3 implementation, M16-D8, D9 and D10 as implemented, M16-D17
(the documented cookie collision, and separate hosts for local development
and local production testing; the session-cookie architecture is not to
change for it), the complete PR 1 review findings and the documented
organizational verification limits. Before approving the commit they asked
for two remaining checks, run together in one root-path production build:

- **Standard commands.** `.env.production` (worktree only, removed
  afterwards): `local`, H's username, `NEXT_PUBLIC_EVENTS_BASE_PATH=` (empty),
  `EVENTS_APP_BASE_URL=http://127.0.0.1:3012`, mail at the loopback mock.
  `npm run build` succeeded (`basePath: ""`); `npm start` ran with no
  arguments (`> next start`). Port 3000 was held by a server from the main
  checkout, left alone, so the port came from Next's own `PORT=3012` in the
  launch entry's environment -- no application variable, script or
  argument. `next start` with no `-H` listens on every interface and has no
  variable for the address; the machine's firewall was off, so, at the
  owner's choice, they turned on "Block all incoming connections" (checked
  as state 2 before the start) for the run. Signed Node is otherwise
  auto-allowed by the firewall, so "enabled" alone would not have isolated
  it.
- **Root path, local mode.** `auth.mode` warn `local` at start. With a
  clean cookie jar: `/`, `/events` and an event page without a cookie →
  307 to `/api/user` (with `returnTo`, never `/MFT_Events`), sign-in 303 to
  `/events`, `eb_session` and `eb_signin` `Path=/`, `HttpOnly`, not
  `Secure`; the board and the event page 200 with the employee's People
  name and role (`חבר/ה`, member) and no `/MFT_Events` anywhere;
  `/MFT_Events/events` 404 signed in; a non-loopback `Host` 401
  `identity_unavailable`, an `Authorization` header on a page sent to
  sign-in. The browser pane's leftover session from an earlier run was
  refused (`identity_mismatch`) and re-signed (`repeat_sign_in_local`).
- **Email at the root path.** Empty override: the host's shares to
  E1 and to themselves 200, one mock request each to the intended
  recipient, cc and bcc empty, link `http://127.0.0.1:3012/events/<id>`
  with no prefix. After a restart with a valid override: shares to
  E1 and E2 200, both to the override only, the same link,
  audited `mailRedirected`, `mail.recipient_override` warn at start and
  `mail.recipient_overridden` per send; the no-address person 409
  `invalid_recipient_email`, nothing sent. No server log line carried an
  address.

No defect was found and no code changed. Cleaned up: the servers, the mock,
the captured bodies, the temporary `.env.production` and launch entry.
Side effects: audit rows on DEV from these requests only. The owner may
switch the firewall's block-all setting back.

## 2026-12-14 — M16 PR 2: branding decisions, and PR2-S1 (logo and favicon)

PR 1 merged into `yardenah/events-board` as `1864825` (PR #61, 2026-12-13).
PR 2 was planned from that commit in a read-only session. The owner approved
the plan and the decisions below on 2026-12-13 and 2026-12-14, and chose the
logo over several rounds of concepts.

**Slice identifiers.** M16's two PRs each number their slices from 1, so
from now on a slice is written with its PR: **PR1-S1–S3** (override,
recipient eligibility, local production build) and **PR2-S1–S3** (logo and
favicon, email branding, sidebar logo). Every "S1", "S2" or "S3" in the
2026-12-13 entry above means a PR 1 slice. That entry is left unchanged.

| Id | Decision | State |
|---|---|---|
| M16-D18 | **The application logo is the borderless "V1".** It shows a three-quarter view of a standing event board (purple stand, blue cover, white page, coral-to-orange header with two rings, four agenda rows, a raised check) on a rounded-square pastel tile. It contains no text. It was traced from an owner-supplied generated reference, with the reference's celebration elements removed. The owner rejected three earlier rounds of concepts, a Glass restyle and a dark variant. The final step removed only the tile's thin white rim: rendered at 1024 px, no pixel more than 26 px in from the tile's edge differs between the two versions. | Approved 2026-12-14; **implemented (PR2-S1)** |
| M16-D19 | **One shared master at `docs/brand/events-board-logo.svg`**, self-contained (no external image, font or link). Every raster comes from it. The favicon carries **16, 32, 48 and 256 px**, all the same design. There is **no separate dark-mode logo and no simplified small-size logo**. The 128, 512 and 1024 px exports are not committed, and no generation script is committed: `docs/brand/README.md` records how to make them. | Approved; **implemented (PR2-S1)** |
| M16-D20 | **Email logo (PR2-S2).** The new logo becomes BaseEmail's default `logoSrc`. A caller may still pass another logo explicitly. It is a PNG `data:` URI made with `scripts/base64convertor.mts` from a 48×48 PNG and shown at 24×24 with `width` and `height`. That size is provisional, and the owner approves the final one after seeing an email preview. The Variant C layout stays as it is. Before the change, every other BaseEmail consumer is checked so the default does not alter it unintentionally. The fallback wording is M16-D14. | Approved; **implemented (PR2-S2)**; size finalized at 32×32 by M16-D24 |
| M16-D21 | **Sidebar logo (PR2-S3).** `tohenWhite` is reused from its existing `data:` URI module; the owner accepts about 9 KB of extra HTML per page. It sits at the bottom of the desktop rail, and navigation and user controls keep priority. Its dimensions live in `AppShell.module.css`, not in a global token, with the intrinsic aspect ratio kept. Any new responsive rule is proposed before it is added. Elaborates M16-D13. | Approved; **implemented and visually approved (PR2-S3, 2026-12-14)**; the size of the extra HTML is corrected in the PR 2 review below |
| M16-D22 | The PR is titled "feat: M16 application and email branding", never "PR 2". | Approved |
| M16-D23 | **Final refinement of M16-D18: the board is 25% larger within the tile.** The owner checked the first favicon in their own Chrome and found the board too small next to other sites' icons. Inspection showed two causes. The board covered about 63% of the tile (about 10×10 px of a 16 px icon), and the pale tile is barely visible against a white tab. Variants at +15% and +25% were compared, and the owner chose +25%. The change is one wrapping transform, `translate(512.5 512.5) scale(1.25) translate(-512.5 -512.5)`, around the unchanged board group, so the whole composition grows about the tile's centre (layers, rings, check, markers and floor shadow). The tile, gradient, colours and every other element are unchanged. Result: the board is about 79% × 80% of the tile; the smallest gap to the tile's outline is 5.4% (the soft floor shadow); nothing is clipped; at 16 px the board is about 12×13 px and at 32 px 26×26. The tile's paleness is not changed: that would be a colour change, which was not asked for. | Approved 2026-12-14; **implemented (PR2-S1)** — supersedes the first, unscaled master |
| M16-D24 | **The email's application logo is shown at 32×32, from a 64×64 PNG.** The owner compared complete renders of the real email at 24, 28 and 32 px, identical apart from the logo, and chose 32. The implementer had recommended 28. At 32 the board's details read clearly beside the 17 px header label, while the 70 px header (set by the 52×46 organization logo) keeps its height. The image stays at twice the display size for high-density screens. Supersedes M16-D20's provisional 24×24 and its 48×48 image. | Approved by the owner 2026-12-14; **implemented (PR2-S2)** |
| M16-D25 | **The application logo in `BaseEmail` is decorative: `alt=""`.** The visible header label beside it, "לוח האירועים", already names the application, so the logo adds no information. Its alt text, "לוגו המערכת", was clipped by the 32 px cell when images were blocked (Chrome showed only "לוגו"). This applies to any image passed as `logoSrc` too, since the slot always sits beside the same label, and `BaseEmail`'s prop documentation says so. `EMAIL_LABELS.appLogoAlt` was removed as unused, and so was the alt-text styling of `headerSubtitleLogo`. The organization's logo keeps its alt text and styling. **Trade-off:** what a client shows for an empty alt with images blocked varies. Chrome draws an empty 32×32 frame, and Outlook may show a placeholder box. This removes the clipped, redundant text without promising the same result in every client. | Approved by the owner 2026-12-14; **implemented (PR2-S2)** |
| M16-D26 | **The sidebar logo has meaningful alt text: "לוגו הארגון"** (`APP_LABELS.organizationLogoAlt`). Unlike the email's application logo (M16-D25), nothing visible beside it names the organization. The text is the email's, kept as a separate key because the application and the email keep their labels apart. The logo is not a link and has no interaction. | Owner's instruction for PR2-S3, 2026-12-14; **implemented** |
| M16-D27 | **DEV verification policy.** Controlled testing on the shared DEV database may, without asking: sign in as existing personas, open, refresh and navigate authenticated pages, and produce the normal audit rows that follow, including those from Fast Refresh reloads and dev-server restarts. Still needs approval: changing business data (events, registrations, users, permissions), schema changes or migrations, touching audit rows by hand, real email, and any QA or production database. Audit logging is never disabled or bypassed. Before signed-in testing, check that the environment is DEV. The earlier side-effect records above stay as written. Operating rule: [u_environment.md](u_environment.md) "Verifying against DEV". | Owner's decision, 2026-12-14; applies to all later verification |
| M16-D28 | **On an exceptionally short desktop window the sidebar logo is hidden**, with `@media (max-height: 404px)` in `AppShell.module.css`: the navigation and user controls come before the branding, and the logo neither shrinks nor causes scrolling. 404 px is measured in the running application with the real fonts. An organizer's rail, with "new event" and a one-line name (every DEV persona), needs 404.4 px with the logo, padding included, and 336.4 px without it. The earlier 418 px estimate came from an isolated render with a fallback font and is superseded. | Owner approved hiding, 2026-12-14; threshold measured and **implemented** |

**PR2-S1 implemented (2026-12-14, uncommitted)** on
`yardenah/application-email-branding`, created from `1864825`:

- `docs/brand/events-board-logo.svg` (new): the master, with the +25%
  board scale (M16-D23).
- `docs/brand/README.md` (new): its provenance, and how the favicon was
  derived.
- `app/favicon.ico` (replaced, 94,782 bytes; the first, unscaled version
  was 81,188): the 16, 32 and 48 px images
  are 32-bit BGRA bitmaps with AND masks, and 256 px is stored as PNG. This
  is the layout of the Create Next App icon it replaced.

No application code, metadata, proxy matcher or authentication changed.
Next's file convention already emits `<link rel="icon">` with the base
path, and the proxy matcher already excludes `favicon.ico`.

**How it was made.** Throwaway scratchpad scripts used the `sharp` that Next
already installs.

1. Each size was rendered from the SVG at no less than twice its size (at
   least 1024 px), then downscaled once with Lanczos.
2. The ICO was packed from those PNGs.
3. A separate decoder re-read the ICO and checked it: four entries and no
   others; the right sizes; alpha kept (transparent corners); each bitmap
   identical to its PNG pixel for pixel; and the 256 px entry byte-identical
   to its PNG.

**Verified (2026-12-14), on production builds** in `iis` mode, with a
temporary worktree-only `.env.production` that was removed afterwards and a
server on `127.0.0.1:3011`:

- **Root path.**
  - `<link rel="icon" href="/favicon.ico?favicon.…ico" sizes="256x256">` on
    the open pages.
  - `/favicon.ico` returns 200 `image/x-icon` without a cookie, and its
    bytes are identical to `app/favicon.ico`.
  - `/`, `/events` and `/events/new` still return 307 to sign-in.
- **`/MFT_Events`.**
  - The link carries the prefix exactly once.
  - `/MFT_Events/favicon.ico` returns 200 without a cookie, with identical
    bytes.
  - The unprefixed `/favicon.ico` returns 404.
  - The protected pages still return 307 to the prefixed sign-in.
- **In the browser pane** (Chromium), in both builds and both colour
  schemes:
  - The page's own favicon URL was fetched without the cache and decoded as
    a 256×256 image.
  - It was displayed at 16, 32 and 48 px on light and dark chrome colours.
  - Every request went to the local server only.

**Not verified:** the favicon in a real browser's tab strip. The pane does
not show one, so a stale-cache check through a fresh profile there was not
possible either. The hashed `?favicon.…` URL Next adds changes with the
file, which is what defeats a cached icon. The organization's IIS and
browsers were also not checked.

**Refinement integrated and re-verified (2026-12-14, M16-D23).** The +25%
SVG replaced the first master and the favicon was regenerated the same way,
with these results:

- Every export is byte-identical to the approved variant.
- The ICO again has exactly four entries, each identical pixel for pixel to
  its PNG.
- Next's favicon URL hash changed from `10b1c7lk6fmsx` to `1h-qdohn9xl_3`,
  so browsers do not reuse the old cached icon.

The root-path and `/MFT_Events` production builds were checked again, as
above, with the same results: the new bytes served without a cookie, the
prefix exactly once, the protected pages redirecting to sign-in, and only
local requests. The owner's own Chrome check of the refined icon is
pending.

**PR2-S1 approved (2026-12-14).** The owner checked the +25% favicon in
their own Chrome and approved the logo and PR2-S1, with no further design
changes. The development server's port briefly moved to 3010 through
`.claude/launch.json` and was then restored, at the owner's choice: the file
is unchanged from `1864825`, no Git index flag is set on it, and the
worktree's `.env.development` names `http://localhost:3000`.

**PR2-S2 implemented (2026-12-14, uncommitted; awaiting the owner's visual
approval).**

- **The logo image.** `emails/images/eventsBoardLogo.ts` is new, exporting
  `eventsBoardLogo`.
  - It was written by `scripts/base64convertor.mts` from a 48×48 RGBA PNG
    (6,036 bytes, 8,070 characters as a `data:` URI).
  - That PNG was rendered from `docs/brand/events-board-logo.svg` by the
    same pipeline as the favicon, and is identical pixel for pixel to the
    favicon's 48 px image.
- **`BaseEmail`.**
  - `logoSrc` defaults to `eventsBoardLogo`. An explicitly passed image is
    still used, in the same slot.
  - The logo cell is always rendered, sized by `APP_LOGO_SIZE`, a new
    constant in `BaseEmailStyles.ts` that is provisionally 24.
  - The `<img>` gains `width` and `height` attributes and an inline style,
    `headerSubtitleLogo`, that styles its alt text for the navy header the
    way `headerLogo` does for the organization's logo.
  - Nothing else in the header, card or footer changed. `tohenWhite`, its
    52×46 size and its position are as before.
- **The label.** `EVENT_SHARE_EMAIL_LABELS.linkFallback` is M16-D14's
  sentence. The plain-text `linkLine` is unchanged.
- **Consumers.** The only template using `BaseEmail` is
  `emails/eventShareEmail.tsx`, which passes no `logoSrc` and so gets the
  default.

**Verified, by level:**

- **Template level.** A scratch harness, not committed, ran the real code:
  `EventShareEmail` and `BaseEmail` rendered with `@react-email/render`,
  `buildEventShareEmailText`, `buildEventShareUrl`, bundled with the
  repository's esbuild, against synthetic data. Compared with a baseline
  rendered from `1864825`:
  - The HTML differs only in the new logo cell and the fallback sentence.
  - The plain text is byte-identical.
  - The embedded PNG is the approved 48 px image.
  - `tohenWhite`'s `<img>` is unchanged.
  - The document is still `<html dir="rtl" lang="he">`.
  - There is no `http(s)` image source; the only URL is the event link,
    `http://localhost:3000/events/<id>`.
  - An explicit `logoSrc` is honoured.
- **Mock transport.**
  - **Setup:** `sendEventShareEmail()` and `sendMail()`, with only the
    synthetic `.env.development` loaded (mail service
    `http://127.0.0.1:3999`, sender `events-board@example.test`, override
    `override@example.test`), against an in-process loopback mock.
  - **Result:** one request, `{ok: true, redirected: true}`, to the override
    only, with `cc` and `bcc` empty. Every field of the request except
    `html` is identical to the baseline's, and `html` equals the direct
    render.
- **Not run.**
  - **End to end through the application's share route:** it would have
    written audit rows to the shared DEV database, which this slice
    excludes.
  - **The organization's Outlook:** remains pending.

**Previews.** The real rendered HTML was shown in headless Chrome, with a
throwaway profile, at 24×24, and at 28×28 and 32×32 by changing only the
logo's size and image (56 and 64 px PNGs from the master) in that same
output. All three fit the existing 70 px header without changing its height.

With images blocked, the 24 px cell clips the alt text "לוגו המערכת".
`tohenWhite`'s alt text fits its 52 px cell.

**PR2-S2 email logo finalized at 32×32 (2026-12-14, M16-D24; uncommitted).**

- **The image.** `emails/images/eventsBoardLogo.ts` was regenerated through
  the converter's documented delete-then-convert route: the converter
  refuses to overwrite, and the module was this slice's own uncommitted
  file.
  - Its source is a 64×64 RGBA PNG (9,306 bytes, 12,465 bytes as a module)
    rendered from the SVG master, with transparent corners.
  - It is identical to the asset of the approved 32 px preview.
- **The size.** `APP_LOGO_SIZE` is 32, which sets the `<img>` attributes,
  its inline style and the cell's width. The 48×48 and 56×56 images are not
  kept in the repository.

**Verified (2026-12-14):**

- **Same harness and baseline.** The final HTML is byte-identical to the
  approved 32×32 preview. Chrome's screenshot of it (1400×1526 at 2×) has
  no differing pixel from the approved one, and the navy header is still
  70 px tall.
  - The embedded logo is a 64×64 RGBA PNG with `width` and `height` 32,
    identical to the master's export.
  - The `tohenWhite` tag is unchanged, the fallback sentence is exact and
    the plain text is byte-identical to `1864825`'s.
  - The event link is `http://localhost:3000/events/<id>`, the document is
    `rtl`/`he`, and no image is loaded over `http(s)`.
  - An explicit `logoSrc` is honoured.
  - The mock transport received one request, to the override only, with
    `cc` and `bcc` empty and every field except `html` identical to the
    baseline's.
- **The check chain** in [CLAUDE.md](../CLAUDE.md) passed.
- **Not verified:** the share route end to end (audit writes), and the
  organization's Outlook.

**Open, not decided: the alt text with images blocked.** At 32 px Chrome
shows only "לוגו" of "לוגו המערכת", so the text is still clipped. The
visible header label already names the application, so the logo could be
treated as decorative with `alt=""`. That would also apply to an explicit
`logoSrc`, which always sits beside the same label. It was proposed to the
owner and not implemented; what an email client shows for an empty alt
with images blocked varies.

**Side effect.** While the development server restarted, the browser pane
reloaded `/events` with a persona session (Sara Klein) that was already in
it. The board page is audited, so that probably wrote one page-view audit
row to the configured database. No other request was made.

**PR2-S2 complete (2026-12-14, uncommitted).** The owner approved the final
32×32 appearance (M16-D24) and the decorative `alt=""` (M16-D25). The open
alt-text question recorded above is resolved by M16-D25. Changes:

- `alt=""` on the application logo;
- `EMAIL_LABELS.appLogoAlt` removed, with no remaining reference in code;
- the alt-text styling removed from `headerSubtitleLogo`;
- the comments in `BaseEmail.tsx`, `BaseEmailStyles.ts` and `lib/labels.ts`
  updated.

**Verified (2026-12-14), template level** (the same harness and baseline):

- The logo's `<img>` has an explicit `alt=""`, is the final 64×64 PNG and
  is shown at 32×32. Its tag is the only HTML difference from the approved
  32×32 render.
- The header label is present.
- An explicit `logoSrc` fills the slot.
- The organization's logo tag and alt text are identical to `1864825`'s.
- "לוגו המערכת" no longer appears anywhere.
- The fallback sentence is exact, and the plain text is byte-identical to
  the baseline's.
- No image is loaded over `http(s)`, and the document is `rtl`/`he`.

**Verified, Chrome screenshots** (1400×1526 at 2×):

- With images on, no pixel differs from the approved 32×32 preview.
- With images blocked, the clipped text is gone. Chrome draws an empty
  frame instead, the header is still 70 px tall, and nothing below it
  changed.

**Verified, mock transport.** One request, to the override only, with `cc`
and `bcc` empty and every field except `html` identical to the baseline's.

The check chain in [CLAUDE.md](../CLAUDE.md) passed.

**Not verified:** sending through the application's share route end to end
(it writes audit rows), and rendering in the organization's Outlook,
including with images blocked. Both remain open for the final PR 2
verification.

The possible page-view audit row noted above was left as it is, as the
owner instructed. During this close-out no application page was requested
with a session, and no browser-pane tab was open while the server started.

**PR2-S3 implemented (2026-12-14, uncommitted), awaiting the owner's visual
approval.** The owner approved PR2-S2 and asked for PR2-S3 under M16-D13,
D21 and D26.

**Implementation:**

- `AppShell.tsx` renders a plain `<img>` as the last child of the rail. It
  uses the existing `tohenWhiteLogo` `data:` URI from
  `emails/images/tohenWhite.ts`, with no second copy and no request.
  - Its natural size is 104×92. It is shown at `width={52} height={46}`,
    half the natural size, so the aspect ratio is kept exactly.
  - It has `alt={APP_LABELS.organizationLogoAlt}`.
  - One `eslint-disable-next-line @next/next/no-img-element` comment, with
    the reason in the component's doc comment: `next/image` would add
    client code and has nothing to optimise in a fixed inline image.
- In `AppShell.module.css`, `.railLogo` sets `flex: none`, `display: block`,
  52×46 px and `margin-block-start: auto`.
  - The auto margin takes the rail column's free space, so the logo sits at
    the bottom.
  - The rail's existing `align-items: center` centres it, and its existing
    block padding (`--space-card-gap`, 22 px) keeps it off the bottom edge.
  - The size stays local to the module (M16-D21); no token was added.
- The existing 760 px breakpoint hides it with the divider and the
  navigation. The breakpoint itself is unchanged.
- AppShell is still a Server Component, and no `"use client"` was added.
  - The image appears in no client bundle under `.next/static`. It is
    rendered into the server HTML only, about 9 KB per page, as M16-D21
    accepted.

**Verified (2026-12-14).** These are isolated renders, not the running
application:

- **Method.** The real `AppShell` and its real CSS Modules, together with
  `app/globals.css` and the tokens, were bundled with the repository's
  esbuild. Session, persona mode and the router were stubbed with two
  synthetic people, so no database and no cookie were involved. The result
  was rendered with React's server renderer inside the root layout's
  `ToastProvider` and measured in headless Chrome.
- **Placement** at 1440×900, both themes: the logo is 52×46, and its
  natural size is 104×92. It is centred, 14 px from each side of the 80 px
  rail, and its bottom is 22 px above the viewport's bottom.
- **Layout unchanged:**
  - Rail width 80, navigation at the same position.
  - The main column is unchanged (x 0–1360).
  - No horizontal overflow at any width tested.
- **Themes:** the logo is visible on both rail colours (#0d163a light,
  #060a1c dark).
- **Short viewports:**
  - At 600 and 400 px, the logo stays inside the viewport. At 400 px it is
    22 px below the last navigation item.
  - **Below about 419 px viewport height, on a page shorter than the
    viewport, it adds vertical scrolling of up to 47 px, with the logo
    partly below the fold.** Without the logo, the rail needs about 351 px
    before it overflows.
  - It never overlaps or pushes the navigation or the user controls.
  - The persona menu (z-index 30, opening beside the rail) draws over it.
  - **Unresolved; the owner decides.** M16-D21 asks for any new responsive
    rule to be proposed first.
- **Mobile:**
  - At 760 px the logo is `display: none` and the 56 px top bar is
    unchanged.
  - At 761 px it is shown.
  - At 500 px, in both themes, it is hidden.

**Not verified:** the logged-in application in a browser. Signing in as a
persona and opening a board page writes audit rows to the shared database,
so it waits for the owner's approval.

**Regression:**

- The check chain in [CLAUDE.md](../CLAUDE.md) passed.
- `next build` ran beside the running dev server, which Next 16 supports.
- `tohenWhite.ts`, `package.json`, the lockfile and `launch.json` are
  unchanged.
- The S1 master and favicon, and the S2 email logo, have their approved
  checksums.
- The S2 email files were not touched.

**Side effect.** The owner's own browser had a persona session open on
`localhost:3000`. When `lib/labels.ts` changed, Fast Refresh fully reloaded
that tab, and the dev log shows two `GET /events` with that session. Each
probably wrote one page-view audit row. Nothing was cleaned up.

**PR2-S3 complete (2026-12-14).** The owner checked the sidebar in the
running application and approved its appearance, size and placement. They
approved hiding the logo on exceptionally short windows (M16-D28) and set
the DEV verification policy (M16-D27). The open short-window item recorded
above is resolved by M16-D28.

**Threshold measured in the running application** (Chrome in the browser
pane, signed in as the organizer Maya Cohen, with the real fonts):

- The navigation ends 314.4 px below the rail's top. Adding the 22 px gap,
  the 46 px logo and 22 px of padding, the rail needs 404.4 px. Without the
  logo it needs 336.4 px, so any overflow below that is not S3's.
- Every DEV persona's name fits on one line.
- Chrome leaves the rail's bottom padding out of its scrollable overflow,
  so in Chrome the logo alone causes scrolling only below about 382 px.
  Between 383 and 404 px it would instead crowd the padding. Browsers that
  follow the specification, which counts that padding, would scroll from
  404 px. Hiding at 404 px and below covers both.

**Verified in the running application** (2026-12-14, signed in as personas,
under M16-D27):

- **1440×900, light and dark:**
  - the logo is 52×46 (natural 104×92), 14 px from each side of the 80 px
    rail and 22 px above its bottom;
  - the rail is #0d163a in light and #060a1c in dark;
  - no rail overflow, no horizontal scroll, and the main column is 1360 px
    wide.
- **Short windows:**
  - at 600 and 405 px the logo is shown and the rail fits exactly;
  - at 404, 400 and 360 px it is hidden, with no rail overflow and the
    navigation intact.
- **The 760 px breakpoint:**
  - at 761 px wide the logo is shown on the rail;
  - at 760 px the rail is the 56 px top bar and the logo is hidden.
- **Mobile, 375×812, light and dark:** hidden; the bar is 56 px; no
  horizontal scroll.
- **The persona menu** opens beside the rail without overlapping the logo,
  lists all five personas and closes with Escape.
- **Switching** to the member Tom Alvarez worked. His rail has one link and
  the logo is at the bottom.
- **No requests leave `localhost`,** and the logo makes no request at all.

The only data written: persona sign-ins and page-view audit rows, which
M16-D27 allows. No business data was changed.

**Residual.** The threshold covers a name that fits on one line. A real
employee's name that wraps to two lines (in `iis` or `local` mode) adds
about 15 px. Between 405 and about 419 px that rail would crowd the padding
or scroll by up to 15 px. Accepted as a limitation and not handled.

**Comprehensive PR 2 review (2026-12-14).** All three slices were reviewed
together against the code and the assets, not against earlier reports. The
integration branch `yardenah/events-board` is still at `1864825`, so
nothing has to be reconciled. Findings, by severity, all low or nit; none
affects correctness or security.

1. **Low, documentation.** M16-D21 and the S3 entry above put the extra
   HTML at about 9 KB per page. Measured on `/events`, the `data:` URI
   appears twice in a full document load: in the `<img>` and in the server
   component payload carried in the HTML. That is about 17.6 KB
   uncompressed. A separate RSC request carries it once, about 8.8 KB.
   Client-side navigation inside the board keeps its layout, so it is not
   sent again. **Corrected here; the implementation is unchanged.** Serving
   it as a static file instead would be a new decision, and it was not
   taken.
2. **Low, documentation.** The table of derived files in
   `docs/brand/README.md` did not list `emails/images/eventsBoardLogo.ts`.
   **Added.**
3. **Low, documentation.** `s_status.md` still listed "the new favicon in a
   real browser's tab strip" as unverified. The owner checked it in their
   own Chrome before approving S1. **Corrected**; the organization's
   browsers remain unverified.
4. **Nit.** One paragraph of `AppShell`'s doc comment was unevenly wrapped.
   **Reflowed.**

Reviewed with no finding:

- **S1:**
  - the SVG master is self-contained;
  - the ICO has 4 entries, 16/32/48 as 32-bit bitmaps and 256 as PNG;
  - the favicon has no duplicate, no `icon.*` file and no change to the
    proxy matcher;
  - root and `/MFT_Events` serving were verified in S1, and the file and
    the matcher are unchanged since.
- **S2:**
  - the logo is the 64×64 RGBA PNG at 32×32, with `alt=""`;
  - the `logoSrc` override still works;
  - the Tohen tag is unchanged and the fallback wording is exact;
  - the plain text is unchanged, and RTL is unchanged;
  - the Outlook measures are kept: inline styles, tables, `data:` images,
    and `width`/`height` attributes as well as styles.
- **S3:**
  - one shared asset;
  - a Server Component with no new client code;
  - the meaningful alt text from `APP_LABELS`;
  - styles local to the module;
  - the existing 760 px breakpoint reused.
- **Cross-cutting:**
  - no references to the removed `appLogoAlt` remain, and nothing is left
    unused;
  - no change to authentication, permissions, data, transport, recipient
    eligibility, configuration or dependencies;
  - nothing outside the approved scope and its documentation.
- **Duplicate alt text.** `APP_LABELS.organizationLogoAlt` repeats
  `EMAIL_LABELS.organizationLogoAlt`'s text, as M16-D26 intends: the
  application and the email keep their labels apart.

**Final verification (2026-12-14):**

- **Automated:** the check chain in [CLAUDE.md](../CLAUDE.md) passed (exit
  0). Neither image is in a client bundle under `.next/static`.
  `package.json`, the lockfile, `launch.json`, `.gitignore`,
  `next.config.ts` and `proxy.ts` are unchanged from `1864825`. All four
  asset checksums match their approved values.
- **Isolated template:**
  - the share email's HTML is byte-identical to the S2 close-out render,
    and the override render is identical as well;
  - its plain text is identical to `1864825`'s;
  - no image is loaded over `http(s)`;
  - the alt values are "" and "לוגו הארגון".
- **Mock transport:** one request, to the override only, with `cc` and
  `bcc` empty and every field except `html` identical to `1864825`'s. The
  mock is stopped.
- **Running application:** S3 as above. The favicon is served without a
  cookie, with its approved checksum.

**Not verified:** the organization's Outlook (with images on and blocked),
real delivery through the organization's mail service, the real IIS, and
the organization's browsers.

**PR 2 status:** reviewed and verified. It **awaits the owner's approval to
commit**. Nothing is committed, pushed or opened.

**PR 2 approved for commit (2026-12-14).** The owner approved:

- all three PR 2 slices;
- the comprehensive review, its fixes, and the final verification.

They explicitly accepted:

- the 404 px height threshold for the sidebar logo (M16-D28), the same for
  every role, though a member's shorter rail could show the logo lower;
- the residual short-window behaviour for names that wrap to two lines
  (about 405–419 px);
- about 17.6 KB of uncompressed overhead per full page load from the
  embedded Tohen image;
- the remaining organizational limitations: the organization's Outlook,
  real mail delivery, the real IIS and the organization's browsers.

No further implementation changes. The owner authorized one commit, "feat:
M16 application and email branding", a push of
`yardenah/application-email-branding` and a pull request into
`yardenah/events-board`. PR 2's review and merge are still pending, and
M16 is not closed.

## 2026-12-15 — M16 branding refinements: fallback wording, transparent derivative, favicon

PR #62 (PR 2) was merged into `yardenah/events-board` as `53cdcf1`. This
work is on `yardenah/branding-refinements`, created from `53cdcf1`, and is
**uncommitted**.

| ID | Decision | Status |
|---|---|---|
| M16-D29 | **The share email's link fallback sentence is now "אם הכפתור אינו עובד, ניתן ללחוץ על הקישור."** (`EVENT_SHARE_EMAIL_LABELS.linkFallback`). It replaces M16-D14's "copy and paste" wording: the URL under it is already an `<a href>`, so it can be clicked. The link, its destination (the CTA's), the CTA and the plain-text email are unchanged. | Approved by the owner 2026-12-15; **implemented; committed on `yardenah/branding-refinements`** |
| M16-D30 | **A transparent derivative of the master, `docs/brand/events-board-logo-transparent.svg`.** It differs from `events-board-logo.svg` only in its tile and canvas: the three background-tile `<rect>`s (`rx="108"`, filled with `bg`, `sheen` and `vign`) are removed, and the root `viewBox` is `298.65 297.30 445 445`, a square centred on the board's full extent, its soft shadows included. All other markup is the master's, unchanged: the board, its colours, rings, checkmark, agenda details and intrinsic shading and shadows. The three gradients only the tile used (`bg`, `sheen`, `vign`) were removed as well, after the owner asked for unused definitions to be reviewed. Nothing referenced them, and renders at 16, 32, 48, 64, 256 and 1024 px are byte-identical before and after. The unused blur filter `b14` comes from the master and is kept, since removing it would be unrelated cleanup. The master is unchanged. The derivative is the shared source for the favicon and the email logo. | Approved by the owner 2026-12-15 (as variant C); **implemented; committed on `yardenah/branding-refinements`** |
| M16-D31 | **The favicon is generated from the transparent derivative (variant C).** Three crops were compared at 16, 32, 48 and 256 px on light and dark tabs: A was the current tiled favicon, B a 470-unit crop and C the 445-unit crop. Removing the tile enlarges the board less than expected, because in the master the board already covers about 80% of the canvas and its height (rings to ground shadow) is the limit. The visible board (alpha ≥ 32) is 79 × 84% of A's canvas, 83 × 88% in B (1.05×) and 88 × 93% in C (1.11×). **C was chosen over B** as the largest crop that clips nothing: its viewBox contains the whole drawing, its edge pixels are fully transparent at high resolution, and the clearance to the full extent is about 5.5 units at top and bottom and 18.7 at the sides. **Accepted:** at 16 and 32 px the anti-aliased ring tips reach the top edge pixel (peak alpha 130 and 85), so there is no spare pixel there. Cropping the faint shadow tail for more size was not done, because it would clip intrinsic shadow. Supersedes M16-D19's source (the tiled master); the ICO layout is unchanged. | Approved by the owner 2026-12-15; **implemented; committed on `yardenah/branding-refinements`** |
| M16-D32 | **The email header's application logo is the transparent derivative (variant B of the email comparison).** Two complete renders of the share email were compared. They were identical apart from the logo: A was the tiled logo and B the transparent one. On the dark navy header, A's pale tile read as a separate square. B's board sits directly on the navy, matching the white organization logo, with stronger contrast for its page, header and checkmark. It appears about 1.1× larger in the same cell. Kept unchanged: a 64×64 RGBA PNG shown at 32×32, the same pipeline and Base64 module, `alt=""` (M16-D25), the `logoSrc` override, the 70 px header and every other part of the email. The owner found it "looks significantly better in the email header". Supersedes M16-D20/D24's source image only. | Approved by the owner 2026-12-15; **implemented; committed on `yardenah/branding-refinements`** |

**Implemented (2026-12-15, uncommitted):**

- `lib/labels.ts`: the fallback sentence (M16-D29).
- `docs/brand/events-board-logo-transparent.svg` (new; M16-D30). A header
  comment names the master and states the two differences.
- `app/favicon.ico` (regenerated, 102,034 bytes; it was 94,782). It uses
  the same pipeline and layout as PR2-S1:
  - each size rendered from the SVG at no less than twice its size (at
    least 1024 px), then one Lanczos downscale;
  - 16, 32 and 48 px as 32-bit BGRA bitmaps with AND masks, and 256 px as
    PNG.
- `docs/brand/README.md`: the derivative and the new favicon source.

**Verified:**

- **The derivative.** The SVG equals the master with only the tile removed
  and the root `viewBox`/size changed, checked programmatically. Its render
  is byte-identical to the approved C preview. It references nothing
  external.
- **The ICO.** A separate decoder found:
  - four entries;
  - each entry pixel-identical to the approved C preview at its size;
  - transparent corners, and the AND masks set exactly where alpha is 0.
- **Root path, production build.** `iis` mode, a temporary worktree-only
  `.env.production` (removed afterwards), on `127.0.0.1:3011`:
  - `/favicon.ico` returns 200 `image/x-icon` without a cookie, with the
    file's bytes;
  - the link is `/favicon.ico?…`;
  - `/events` still returns 307.
- **`/MFT_Events`, production build.** Same set-up:
  - `/MFT_Events/favicon.ico` returns 200 with identical bytes;
  - the unprefixed path returns 404;
  - the link carries the prefix once;
  - `/MFT_Events/events` still returns 307.
- **Development server.** The ICO was served with the same checksum. In the
  browser pane, the page's own favicon URL was fetched and decoded at
  256×256, then drawn at 16, 32 and 48 px on light and dark backgrounds.
  The light and dark tab-strip comparisons are simulations.
- **The email.**
  - The isolated template's HTML differs from the merged render only in the
    sentence.
  - The link's `href` equals its text and the CTA's.
  - The plain text is unchanged.
  - The mock transport received one request, to the override only.

**Not verified:** the favicon in a real browser's tab strip, whose cache may
show the old icon until it is refreshed. The organizational limitations
recorded for PR 2 also remain: the organization's Outlook, real mail
delivery, the real IIS and the organization's browsers.

**Pending owner approval:** using the transparent derivative as the email
header's application logo. A 64×64 preview (shown at 32×32) was rendered
outside the repository and compared with the current tiled logo.
`emails/images/eventsBoardLogo.ts` is unchanged. Nothing is committed.

**Email logo approved and implemented (2026-12-15, uncommitted).** The
owner approved variant B. The pending item above is now settled. Changes:

- `emails/images/eventsBoardLogo.ts` (regenerated). A 64×64 PNG was
  rendered from the transparent derivative: 1024 px first, then one Lanczos
  downscale. The old module was deleted and the PNG converted with
  `scripts/base64convertor.mts`. The module is byte-identical to the
  approved preview's.
- `docs/brand/events-board-logo-transparent.svg`: its three unused tile
  gradients were removed (M16-D30). This changes no rendered pixel, so the
  favicon's verification still applies, and `app/favicon.ico` is unchanged.
- `docs/brand/README.md`: the final asset relationships. The master (with
  the tile) leads to the transparent derivative, which is the source of both
  the favicon and the email PNG.

**Verified:**

- **The email**, through the isolated template and the mock transport:
  - its HTML is byte-identical to the approved B preview, and Chrome's
    screenshot of it is pixel-identical to B's;
  - the logo is a 64×64 RGBA PNG at 32×32 with `alt=""`;
  - the organization logo's tag is unchanged ("לוגו הארגון", 52×46);
  - every image is a `data:` URI;
  - the root is `<html dir="rtl" lang="he">`;
  - the sentence is exact, and the link's `href` equals its text and the
    CTA's;
  - against the merged PR 2 render, with the logo data masked, only the
    sentence differs;
  - the plain text is unchanged;
  - the `logoSrc` override render uses the passed image;
  - the mock received one request, to the override only, with `cc` and
    `bcc` empty and every field except `html` unchanged.
- **The favicon.** Its checksum is unchanged since the verification above,
  and the development server serves it.

**Not verified:** the organization's Outlook (images on and blocked), real
mail delivery, the real IIS, the organization's browsers, and the favicon
in a real browser tab strip.

**Status:** the refinements are implemented and approved. The final review
and verification are recorded in [s_status.md](s_status.md). Nothing is
committed; that waits for the owner.

**Final approval (2026-12-15).** The owner approved the completed
refinements, the final email, the comprehensive review and the
verification. They authorized one commit, "fix: refine application and
email branding", a push of `yardenah/branding-refinements` and a pull
request into `yardenah/events-board`.

Before the commit, at the owner's request, trailing whitespace was removed
from seven lines of the transparent SVG. Those lines were inherited from
the master, which is unchanged. The removal was verified:

- renders at 16, 32, 48, 64, 256 and 1024 px are byte-identical before and
  after;
- each favicon entry and the email module's PNG still equal fresh renders
  of the cleaned SVG, so neither was regenerated.

The unused `b14` filter stays.

The pull request's review and merge are pending. The organizational
limitations above still apply.

## 2026-12-15 — The share email loses its last access notes; an RLM for the time range's lost space

Context: testing the event-share email in the organization, the owner asked
for two sentences to be removed: the open event's "בהרשמה לאירוע הזה המקום
שלך מאושר מיד." and the invite-only event's "האירוע הזה מיועד למוזמנים
בלבד.". The time range also showed as "11:40עד 13:40": the space before
"עד" was lost.

What is known, and how well:

- **Verified:** the formatted string and the rendered HTML hold a plain
  space on both sides of "עד", and Chrome draws both.
- **Reproduced:** in Chrome, forcing the space after the start time into the
  number's left-to-right run (a `dir="ltr"` span) shows exactly the reported
  "עד" touching the number; with an RLM after the number the space returns.
- **Suspected, not confirmed:** the client that showed the bug splits the
  text that way. Outlook's Word engine is the likely candidate, but the
  client and its layout were not examined.
- **Not verified:** how the organization's Outlook renders the fixed range.

Decision: with no note left for any access mode, the note goes entirely:
`EVENT_SHARE_ACCESS_NOTES` and `eventShareAccessNote()` from
[lib/labels.ts](../lib/labels.ts), `accessNote` from the content object, its
block and spacer from the HTML template, and its line from the plain text.
`access` also leaves the event fields that `toEventShareEmailContent()` and
`sendEventShareEmail()` accept, and the preview's sample: the content module
takes only the fields the message shows. This supersedes the 2026-11-05
entry. `formatEmailTimeRange()` in [lib/date.ts](../lib/date.ts) puts
U+200F (RLM) straight after the start time, in both parts of the message.

Rationale: a `null` map with a conditional that never renders is dead
code. An RLM before the space keeps it between right-to-left characters
whichever run the client gives it to, which is the reproduced failure's
fix and does not depend on which client it is. Only the space after the
start time is affected -- the one after "עד" follows a Hebrew letter.
Adding whitespace in JSX would not have helped: the space was already
there.

Consequences: the subject, the link, the button, the branding and the other
details are unchanged, and so are the access rules, registration and who
may be emailed. Narrowing the two `Pick` types changes no runtime
behaviour: the share route still passes the whole event. `styles.note` in
`BaseEmailStyles.ts` is left in the shared styles. Verified in rendered
HTML, plain text and Chrome only; the time range in the organization's
Outlook still needs checking there.

## 2026-12-15 — The share email shows an event over several days as a start and an end

Context: in the organization's Outlook the owner saw a multi-day event as
"שעה: 15:02עד יום חמישי, 17 בדצמבר 2026, 15:03", under a "תאריך" row that
named only the start day. Beyond the lost space (the RLM, entry above), the
"שעה" row carried a whole date, and at a 380px phone width the end time
wrapped onto a line of its own. The owner compared three designs in rendered
previews -- the RLM alone, a reworded "שעה" row, and separate start and end
rows -- and approved the last ("Option C").

Decision: a same-day event keeps "תאריך" and "שעה" exactly as before, RLM
included. An event that ends on a later calendar day shows two rows instead:
"התחלה" and "סיום" (`EVENT_SHARE_EMAIL_LABELS.start` and `.end`), each
`formatEmailDateTime()` -- "יום רביעי, 16 בדצמבר 2026 בשעה 15:02", the year
always included and U+00A0 after "בשעה". `isSameEmailDay()` in
[lib/date.ts](../lib/date.ts) decides, by the calendar day in Asia/Jerusalem:
not by duration and not by the UTC date, so 23:30 to 00:30 is two days and
00:30 to 02:00 is one. `toEventShareEmailContent()` turns that into `when`, a
list of labelled rows that replaces the content's `date` and `time`; the
HTML template and the plain-text part print the rows without formatting
anything. `formatEmailTimeRange()` loses its multi-day branch, which had no
other caller, and is now same-day only. This supersedes the multi-day form
of the time range from M10.

Rationale: a single date and a time range, against two separate moments, is
a distinction the reader can see. Each row is complete, so nothing has to be
inferred from the row above it, and the rows fit a 380px screen on one line
each. Building the rows once keeps the two parts of the message in
agreement. The multi-day rows begin with a Hebrew word, so they do not have
the digits-first line the RLM is for, and the no-break space follows a
Hebrew word; both are reasoning from the reproduced failure, not Outlook
evidence.

Consequences: same-day HTML and plain text are byte-identical to those of
`9ca6717`, the commit before this one. Nothing else in the application
changes: the event page and the board card still show a multi-day event as
its start date and a time range, which is deferred. Verified in Chrome at 700, 380, 320 and 300px, with no overflow
and "בשעה" never parted from its time; the organization's Outlook is not.

## 2026-12-16 — An event over several days shows its dates on the board and both ends on its page; every date is Jerusalem's

Context: the board and the detail page showed an event from 16 December 15:02
to 17 December 15:03 as its start date and "15:02 – 15:03", which reads as one
minute, or as daily hours. The 2026-12-15 entry fixed this in the email and
deferred the screens. Both screens also formatted dates in the server's own
zone, so a server in UTC would have shown 13:02, and at 01:00 in Jerusalem it
called an event later that same day "מחר".

Decision, approved by the owner from rendered comparisons:

- **Board card ("1A").** The tile keeps the start date. An event over several
  days replaces the clock and times with a calendar icon and its dates, no
  times: "16–17 בדצמבר", "31 בינואר עד 2 בפברואר", "30 בדצמבר עד 2 בינואר
  2027". A range of a year or more names both years, because nothing limits an
  event's length and the end's year alone would misdate the start. Same-day
  cards are unchanged.
- **Detail page ("A2").** "התחלה" and "סיום", each a full date and time, then
  the relative day; a cancelled event has both struck through.
- **No duration on any detail page**, same-day ones included: both times are
  already there. `formatDuration`, `hourCount` and `minuteCount` had no other
  caller and are removed, and with them a rounding defect ("שעה ו-60 דקות" for
  times holding seconds), which was not fixed separately. No duration rule
  depended on them.
- **One zone.** `lib/date.ts` has one `TIME_ZONE`, and the screens, the email,
  the greeting and the relative labels all use it. `daysUntil()` counts between
  Jerusalem calendar days rather than dividing elapsed time. Its one caller is
  `formatRelativeDay()`, which only the detail page and the approval queue use,
  both to display; its wording and ranges are unchanged.

Rejected for the card: times as well as dates, which the owner found too much
for scanning; the end date alone; the range inside the tile, too small across a
month; and a double-width tile, which takes the title's room.

Rationale: the board is for scanning and the page has the exact times. Sharing
follows use: `isSameDay` (formerly `isSameEmailDay`) and `formatDateTime`
(formerly `formatEmailDateTime`) say the same thing on screen and in mail. The
card's range, the screens' time range and the email's date and time range stay
separate, since their bidi needs and contents differ. `toDayKey` is kept for
the calendar view in `TASKS.md`; it now returns the Jerusalem day and is what
`isSameDay` and `daysUntil` compare, so there is one notion of a day.

Consequences: an event that crosses midnight, or ends exactly at it, is several
days on the card however short it is, and its times are only on its page. The
owner accepted this; there is no special case for it. The email's HTML and
plain text are byte-identical to `73db907`'s. Lifecycle, registration and
sorting are untouched, so an event over several days still counts as past from
its start; that is deferred ([s_status.md](s_status.md)). The event form is the
next entry. `npm run check:dates` is new and joins the chain in
[CLAUDE.md](../CLAUDE.md).

## 2026-12-16 — The event form reads and writes Jerusalem time, and never re-sends a date nobody changed

Context: the form turned a stored date into its input in the server's zone and
turned the input back into a timestamp in the browser's. Where the two
differed, saving only a new title moved the event: a server in UTC and a
browser in Israel stored it two hours early in winter and three in summer, with
no message, and refused the edit outright when the event was to start within
those hours. A new event typed in a browser abroad was stored at that zone's
time. Even with both in Israel, an event starting in the second of autumn's two
01:30s moved an hour earlier on any save, and one whose start and end share a
minute could not be saved at all. The 2026-10-25 entry named the mismatch and
left it.

Decision, approved by the owner:

- **A date and time without a zone is Jerusalem's**, on every server and in
  every browser: `toDateTimeLocalValue()` and `fromDateTimeLocalValue()` in
  [lib/date.ts](../lib/date.ts) go through the same `TIME_ZONE` as every date
  shown. The start picker's minimum follows.
- **The API reads a local date and time the same way**, where it used to follow
  the server's zone. This is a deliberate change of meaning, on a server outside
  Israel only: the one caller in the product, the form, always sends UTC. A
  value with `Z` or an offset keeps its meaning, and what is accepted and
  refused, and the request and response shapes, are unchanged. Storage stays
  UTC.
- **A date that reads as it did when the form opened is kept**, never touched or
  changed and put back alike: it is validated as the exact stored timestamp and
  left out of the `PATCH`, each date on its own (`keepStoredDates()` in
  [lib/eventInput.ts](../lib/eventInput.ts)). This is what locked dates already
  did, extended to all. The route still fills in what is left out and judges the
  event as it would be, so no schedule rule is relaxed.
- **Clock changes.** A time the spring change skips moves forward, 02:30 to
  03:30, with no error or warning. A typed time that happens twice in autumn is
  the earlier one, with no way to choose. Both are what a browser in Israel
  already did.

Rejected: correcting only what the form shows, which would still lose seconds
and move events out of the second repeated hour; and a date library, for one
conversion `Intl` can answer.

Consequences: an event cannot be moved between the two repeated hours from the
form, since both read the same; the API can, with an offset. Dates this moved in
the past are not repaired and cannot be found automatically: a shifted time
looks like any other. `check:dates` covers the conversions, the edit and the
API's formats in five zones.

## 2026-12-17 — The share email's start and end rows use a plain space before the time

Context: after deploying PR #64 and PR #65, the owner reported from the
organization's Outlook that an event over several days read "20 בדצמבר 2026
בשעה13:18", in both rows, while the same-day range and the rest of the email
were correct.

What is known, and how well:

- **Verified:** the content, the rendered HTML and the plain text all hold a
  space there, U+00A0, with no direction mark beside it. Chrome draws it.
- **Observed:** the other spaces in the same line are plain and that Outlook
  shows them, "בדצמבר 2026" among them: a Hebrew letter, a space and digits, as
  here.
- **Not established:** why. Two causes fit. Outlook may lay the no-break space
  out with the left-to-right number, which gives the same picture when forced in
  Chrome; or the mail service or Outlook may drop the character.
- **Verified in the organization:** the owner made the two-line change there by
  hand, reports both rows correct in its Outlook, and committed it.

Decision: `emailWhen()` in
[eventShareEmailContent.ts](../lib/emails/eventShareEmailContent.ts) replaces
the no-break space with a plain one, for the HTML and the plain text alike.
`formatDateTime()` in [lib/date.ts](../lib/date.ts) is unchanged. This
supersedes the U+00A0 of the 2026-12-15 entry, in the email only.

Rejected: an RLM beside the no-break space, which helps only if direction is the
cause and then depends on where Outlook splits the text; and a plain space in
`formatDateTime()`, which would let the detail page leave the time alone on a
line.

Consequences: on a narrow display the email's time may wrap onto its own line,
at widths of about 308 to 364px for the dates measured. The owner accepted this;
the desktop layout is unaffected. Same-day emails and the screens are
byte-identical to `3441bc7`'s. `check:dates` now covers the email's rows. Until a
package containing this is applied, the organization's copy of the file differs
from this repository's; [s_status.md](s_status.md) says what the next package's
notes must state.

## 2026-12-23 — The board's public path is `/MFT_EventsBoard`

Context: the owner had already changed the path from `/MFT_Events` to
`/MFT_EventsBoard` in the organization, by hand, in its repository and
configuration. This repository still had the old name.

Decision, by the owner: this repository follows. The templates, the runbook's
instructions and open checks, the Memory Bank's current descriptions, code
comments and the checks' own prefix say `/MFT_EventsBoard`. No code depends on
the name: it comes from `NEXT_PUBLIC_EVENTS_BASE_PATH`, and `check:auth` refuses
either name in code.

Not changed, on purpose: earlier entries here, and records of verification done
under the old name in [s_status.md](s_status.md), TASKS.md and
[docs/deployment.md](../docs/deployment.md). They say what was run then. Real
environment files are not in Git and were not touched; a checkout whose
`.env.production` has the old value keeps it until its owner edits it.

Consequence: it is not a new change for the organization. A deployment package
must account for it as already applied.

## 2026-12-23 — The application adds the public prefix itself; Next.js `basePath` is gone

Supersedes M13-D10 and, of its S6 refinements, M13-D-S6-2 and the part of
M13-D-S6-1 that gives Next.js `basePath`. The setting, the cookie paths, the
start-up guard, `withBasePath` and the `returnTo` rule stand.

Context: M13-D10 rested on IIS preserving the prefix when it forwards a request.
On the organization's DEV server every page was a 404.

What is known, and how well:

- **Confirmed on DEV, by the owner:** without `basePath` pages opened by address
  work, and links, tabs and the root redirect lose the prefix. The path Next.js
  receives therefore has no prefix. Another organizational application on the
  same infrastructure sets `assetPrefix` only and adds the prefix in its own
  code.
- **Strong inference:** AuthProxy, behind the IIS application, removes it. Its
  configuration has not been seen.
- **Unresolved:** a request made by hand in the DEV browser, with Next's
  navigation headers and the `_rsc` value that matches them, was answered with
  Next's validation redirect. The same request passes locally, so a header or
  the parameter does not arrive as sent. Which one, and whether ordinary clicks
  suffer the same, is not known.

Decision, by the owner:

- **No `basePath`.** `assetPrefix` covers Next's own files; every other URL gets
  the prefix once, from `withBasePath`, in one wrapper for each way it leaves:
  `AppLink`, `useAppRouter`, `redirectTo`, and the places S6 already had.
  Comparisons go the other way through `stripBasePath`.
- **Client-side navigation, prefetching and `router.refresh()` stay as they
  were.** The prefix and the header question are separate problems: this fixes
  the first, and DEV then shows, with real clicks, whether the second exists.
- **ESLint and `check:auth` refuse Next's own link, router, pathname and page
  redirect** outside the wrappers, because the mistake cannot be seen without a
  prefix.
- **The favicon moves to `public/`**, byte for byte, and `metadata.icons` links
  it: the link Next writes for `app/favicon.ico` cannot be given the prefix.
  This changes where M16-D11 keeps the file, not the image.
- **`QueuedNavigation` compares app paths.** Under any prefix it compared a
  prefixed `href` with an unprefixed location, so clicking the active filter
  held the next click for up to ten seconds. That fault was there with
  `basePath` too.

Rejected, or left for later:

- **Turning off `experimental.validateRSCRequestHeaders`**, which protects shared
  caches: not without evidence that ordinary clicks need it, and approval.
- **Answering navigation requests in `proxy.ts`, full-page navigation, no
  prefetching:** they give up client-side navigation for a problem not yet seen
  with real clicks.
- **A rewrite that sends the request back to the server with the prefix:** it
  ties the application to its own port and passes the identity header on.
- **A clear 404 for a path that still has the prefix:** small, and not needed to
  test DEV. The gap is in [s_status.md](s_status.md) "Known limitations".

Verified locally on 2026-12-23, with a fake database, simulated IIS identities
and writes answered in the browser, so nothing was stored or sent:

- a production build with the prefix behind a throwaway proxy that removes it and
  keeps every header, a production build without one, and `next dev` without one;
- in each, by clicking: board, event, edit, cancel, save, Create, sections,
  filters, two quick filters, the active filter again, Back and Forward,
  `refresh`, a missing event and its link back — all client-side, none outside
  the prefix, no console error; a member's registration with its message kept;
- over HTTP: the root, deep links and a rejected session through sign-in and
  back, cookie paths, a hostile `returnTo`, the share link, every address in the
  error and not-found pages, scripts, styles, fonts and the favicon.

Found (Next.js's own redirects): a click after the session has ended leaves the
prefix, even with every header kept, and so does an address ending in `/`. The
next entry takes them up.

Not verified: anything in the organization with this change; personas and the
real database, which this verification did not use.

## 2026-12-23 — Next.js's own redirects and the public prefix

Continues the entry above, at the owner's request: two ways out of the prefix
found while verifying it. Both are apart from the open question of what alters
Next's headers on DEV; both were reproduced with every header intact.

**The trailing slash. Decided and done.** Next's 308 is one of its built-in
redirects, answered before `proxy.ts`. `skipTrailingSlashRedirect` turns it off
and the proxy sends the same 308 with the prefix. Behaviour without a prefix is
unchanged, for the API and every method too. Rejected: leaving it to IIS (it
cannot be assumed to be configurable), and leaving the slash in place (two
addresses for each page, and `returnTo` in two forms).

**A session that ended, met by a click. Two cases, only one decided.**

- *The cookie is there and refused* (secret changed, another employee, a clock
  difference). The page answers with a redirect inside its content, Next's client
  follows it to sign-in, and sign-in's 303 dropped `_rsc`. **Done:** sign-in
  passed on the `_rsc` it received. Replaced the same day by the entry below.
- *The cookie is gone.* The usual case: cookie and token both last an hour. The
  proxy's 307 to sign-in lacks `_rsc`, and Next 307s that request, before the
  sign-in code runs, to `/api/user` without the prefix. The proxy cannot pass on
  what Next does not show it. **Option 1 approved the same day,** next entry.
  Measured in throwaway builds:

  | Option | Result | Price |
  | --- | --- | --- |
  | 1. For a request that is not for a document, the proxy answers 401 and sign-in answers 204, so Next's client loads the address as a document (recommended) | The page asked for, one sign-in, one audit row; also ends the blank page after a refused refresh | One full page load at that moment |
  | 2. `skipProxyUrlNormalize`, so the proxy sees `_rsc` and keeps it | The page asked for, no full load, one sign-in, one audit row | An RSC-related setting, excluded so far; the proxy must then clean `_rsc` out of every address it uses; a refused refresh stays blank |
  | 3. The proxy lets it through and the page refuses | The board, not the page asked for; blank if sent back to the page | An extra `denied` audit row for each |
  | 4. The proxy rewrites to sign-in internally | The page asked for | Changes how every sign-in starts, documents too; close to the self-forwarding the owner excluded |

**Back to the same page.** A page that refuses a session now returns to itself
after sign-in instead of the board. At first only for a document: a click sent
back to the page Next's client already counts as current stayed blank. With the
full page load of the next entry it holds for clicks too.

Not verified: anything in the organization.

## 2026-12-23 — Signing in again during a visit is one full page load

**Decision (owner):** when a client-side navigation or refresh needs a new
session, the browser loads the page in full, once, and that load signs in.
Normal navigation stays client-side; Next's validation, prefetching, the session
lifetime and the cookies are unchanged. How it works:
[a_system.md](a_system.md) "Serving under a public prefix".

**Why:** sign-in is a chain of redirects and Next's client cannot follow one
under the prefix. A document can, and that path was already correct. The price
is one full load at that moment, without a prefix too, where a click with the
cookie gone used to stay client-side. In return there is one sign-in and one
audit row for the page shown (a refused cookie adds its `denied` row, as
before), and the blank board after a refused refresh is gone.

**Changed from the measured prototype:**
- `204` from the proxy instead of 401. IIS may add its login challenge to a
  401, which a browser may answer with a prompt. Next's client treats both the same.
- A request without an `Accept` header counts as a page load and is redirected.
- `keepRscParam` and the document-only return path are gone; nothing needs them.
- **Prefetches keep renewing the session where they could before.** Comparing
  with `beed6a2` showed that a prefetch without a cookie signs in and stores a
  new one, which quietly saves a form left open for over an hour. The prototype
  ended that everywhere. Now the proxy answers 204 only under the prefix, and
  sign-in only to a navigation.

**Open at the time, deferred in the next entry: the same renewal under the
prefix.** The proxy cannot sign anyone in and
cannot tell a prefetch from a click. Tried in a throwaway build: rewriting such a
request to sign-in internally, for these requests only. Next validates the
rewritten request again and redirects it out of the prefix, so it does not work,
and it is close to the self-forwarding the owner excluded. What remains is in
the browser, and changes what M13 decided about an ended session on Save:

| Option | Result | Price |
| --- | --- | --- |
| A. When Save meets an ended session, sign in in the background, keep the form, and ask the person to press Save again. Nothing is resent by itself | No typed value is lost on Save, with or without a prefix, old loss included | Replaces the reload in `fetchJson` for writes; must handle a sign-in as somebody else, and a failed one |
| B. As now, but the form stays and says the session ended | Values stay on screen to be copied; the person reloads | The form cannot be saved without signing in elsewhere |
| C. Leave it | Nothing to build | A form open for over an hour is lost on Save |

Not verified: anything in the organization.

## 2026-12-23 — Keeping unsaved input when the session ends: deferred

**Decision (owner):** nothing is added now for unsaved input. Background sign-in
and keeping the page's state are a separate follow-up, not part of the
public-prefix change. The page load of the entry above stays as it is.

**What is accepted meanwhile,** measured, with details in
[s_status.md](s_status.md) "Known limitations":
- Saving after the session has ended loses the form, as in `beed6a2`.
- Under the prefix that is likelier, because a prefetch no longer renews an ended
  session unnoticed. In the organization that renewal probably never worked: the
  synthetic navigation test on DEV was redirected out of the prefix.
- A full page load discards whatever the page holds.
- When the session ends between a successful action and the refresh after it,
  the confirmation is lost; the action is not.

**Why not now:** keeping the change to its subject; a safe version touches
authentication (a sign-in answer a script can read, a check that the same person
came back before a cookie is set, about eight files); and navigation in the
organization has to be seen working before anything is built on it.

**A proposal for that follow-up, not an approved design and not prototyped:** on
`401 session_expired`, `fetchJson` asks for a new session in the background, the
server grants it only to the person the page was rendered for, the page stays as
it is and says the action was not done, and the person repeats it. Nothing is
resent, and nothing is stored in the browser. It would replace the reload of
M13-D8 for these requests, which stands until then.

**Deferred as separate concerns,** each older than this change and none decided:
another person signing in from a second tab, a stale edit overwriting a newer
one, and an uncertain outcome that reads as a failure. The second matters more
if forms start to outlive the session, so the two should be considered together.

## 2026-12-27 — Nothing is physically deleted: `IsActive` on events and invitations

Context: the organization requires that a record is never physically deleted,
only marked inactive. Since C5 an event was already kept, on `DeletedAt` alone;
revoking an invitation still deleted its row. This and the entries below it were
approved by the owner on 2026-12-24 and in the days after, and implemented by
2026-12-27.

Decision: migration `0006` adds `IsActive bit NOT NULL`, default 1, to
`Events_Events` and `Events_EventInvites`. The application decides on it
everywhere; `DeletedAt` stays as the time of an event's deletion, and a CHECK
constraint keeps the two consistent. Registrations, co-hosts and users get no
such column. Events already deleted become inactive; no other row changes.

Rationale: the two tables are the only ones whose rows the product takes away. A
registration already has a `Status` for every way of leaving, and a second flag
could contradict it. Deriving "deleted" from `DeletedAt` alone would have worked
for events, but the rule asks for one recognisable flag, and invitations would have
needed something else. The constraint is what makes keeping both columns safe: a
write that sets only one fails, a hand-made one or an older build's included.

Consequences: supersedes the 2026-10-26 entry "Deleting an event is soft…"
where it makes `DeletedAt` the filter ("every future event read must include
`DeletedAt IS NULL`" is now `IsActive = 1`, for invitations too), and where it
says a development reset still deletes everything. The rest of it stands: no
restore, no admin view, no new status. The schema and the build have to change
together, in one deployment: an older build would count revoked invitations as
standing and physically delete one when revoking it. Applied to the external DEV
database on 2026-12-27 and checked there with real transactions; not applied in
the organization.

---

## 2026-12-27 — Inviting somebody again reactivates the same row

Context: with revoked invitations kept, a person invited again either gets a
second row or their old one back.

Decision: the old row, set back to `IsActive = 1`, under the event-row lock. A
person never invited gets a new one. The primary key stays (event, person).

Rationale: one row per pair is what the key, the read and the seat protocol
already assume. A row per invitation would need a new key and a filtered unique
index, to keep a history that the audit log already has: who invited or revoked
whom, and when.

Consequences: supersedes the 2026-10-05 entries where they describe revoking as
deleting the row. That revoking takes away sight only, and leaves the
registration as it is, stands. Invitations revoked before `0006` left no row and
are not in the table.

---

## 2026-12-27 — The reset is removed and not replaced, and `check:tsql` refuses a deletion

Context: the rule covers development, maintenance and test data too, and
`db:reset` emptied five tables.

Decision: `db:reset`, `--reset` and `EVENTS_DB_ALLOW_RESET` are gone, with the
data-layer functions behind them. `db:seed` only inserts, into tables with no row
in them, logically deleted ones included. Nothing replaces the reset: a clean set
of fixtures needs an empty database. `check:tsql` gained the DELETION rules
(`DELETE` in any form, a `MERGE` that deletes, `ON DELETE CASCADE`, `TRUNCATE`,
`DROP TABLE`), over every source file and not only the data layer.

Rationale: a reset that marks rows inactive would leave the seed's fixed ids
taken, and one that still deletes would be the exception the rule does not have.
A check over the whole repository, because a deletion in a one-off script is as
final as one in a route.

Consequences: supersedes the 2026-09-14 entry "Reset is a CLI command…" for the
command itself; that there is no HTTP reset stands. Supersedes M15's guards for
the reset; its guard for the seed stays. Test data on the shared database
accumulates. The check is a scan with known gaps, listed in
[docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md),
not a security boundary. Only a login without the `DELETE` permission is one, and
that is recommended to the organization, not done. The application needs no
`DELETE` any more, which supersedes the permissions list of 2026-12-07 there.

---

## 2026-12-27 — Three actions move from HTTP `DELETE` to `POST`; `PATCH` stays

Context: on the organization's DEV, deleting an event, withdrawing and revoking
an invitation all answered 405, and all three were the only `DELETE` requests.
The owner saw editing an event, a `PATCH`, succeed there.

Decision: `POST /api/events/[id]/delete`, `POST /api/events/[id]/registrations/withdraw`
and `POST /api/events/[id]/invitations/[userId]/revoke` replace them. The old
methods are removed, not kept beside them. `PATCH` and `GET` are unchanged.
Authorization, locking, answers and audit operation names are the same.

Rationale: what answers 405 is in front of the application and not ours to
change; `POST` action routes already are the shape of publish, cancel, approve
and remove. Turning `PATCH` into a `POST` as well was considered and refused:
it works, and it says what it does. Keeping `DELETE` as an alias would leave a
path that works locally and fails in the organization.

Consequences: supersedes the `POST`/`DELETE` pair of M9 and M3's withdraw route.
A page left open across the deployment still sends `DELETE` until it is
reloaded. That the 405s are gone is shown locally, through a proxy that refuses
`DELETE`; in the organization it is not yet verified.

---

## 2026-12-27 — Every `POST` declares `Content-Type: application/json`

Context: more state-changing actions are now `POST`s with no body, which an HTML
form on another page can also send. `SameSite=Lax` keeps the session cookie off
cross-site ones but not off those from another origin of the same site, and an
organization's applications often share one.

Decision: `withErrorHandling` answers 415 `unsupported_media_type` to any `POST`
that does not declare JSON, before the handler runs. It asks for the header even
when there is no body. `GET` and `PATCH` are not checked: a browser never sends a
cross-origin `PATCH` without asking first.

Rationale: a browser cannot send that header across origins without a CORS
preflight, which nothing here grants, and `fetchJson` has always sent it, so it
costs one check in one place. A CSRF token would cover more and touch every
form, session and cookie; it was not wanted now. Checking only requests that
have a body would have left out exactly the ones that need it.

Consequences: one layer, not a complete CSRF defence
([a_system.md](a_system.md) "API layer" says what it leaves). It adds a
dependency on the front end: one that drops the header from an empty request
would break publishing and cancelling too, not only the three new routes. A
hand-written `curl` needs the header.

---

## 2026-12-27 — Copy Link falls back to a selected text field over plain HTTP

Context: the organization serves the board over HTTP, where browsers do not
offer `navigator.clipboard`, so Copy Link always ended in the manual dialog.

Decision: the modern API first; where it is missing or refuses, a temporary field
and `execCommand("copy")`; the dialog stays as the last step. The older way
counts as done only if the field really had the focus with the whole link
selected.

Rationale: `execCommand` is deprecated, but nothing has replaced it on an
insecure page. Its `true` cannot be trusted alone: behind an open dialog Chrome
returned it having copied nothing. HTTPS would remove the need, and is the
organization's to introduce.

Consequences: verified by pasting on a plain-HTTP address in Chrome, Chromium and
WebKit. No promise for every browser; the organization's browser and its policies
are still to be tried. The dialog is part of the design and must not be removed.

---

## 2026-12-27 — An event that is over or cancelled can still be shared

Context: sharing closed at the start and on cancellation, because there was
nothing left to register for.

Decision: `getSharingAvailability()` closes only on a draft. Who may share, who
may receive and what a link grants are unchanged; a deleted event is a 404. The
email about a cancelled event says so in its opening line, "האירוע הזה בוטל.",
so in the HTML, the text and the inbox preview; subject and layout stay. An
event that is over gets no wording of its own. "Invite them first" is suggested
only while inviting is possible.

Rationale: the page stays readable to the same people, and pointing somebody to
it is a reason of its own: who came, what was decided, that it is off. Without
the sentence a cancelled event's email would read as an invitation, since it
shows a date and a place. An event that is over says its date, which is enough.

Consequences: supersedes the closures of the 2026-10-20 entry "Email goes only
to people who can already see the event…"; its rule about recipients stands. On
an invite-only event that is over, nobody new can be invited, so it can be shared
only with those who can already see it.

---

## 2026-12-27 — An event is active until it ends

Context: everything closed at the start, so an event of several days counted as
past from its first minute. The 2026-12-16 entry on multi-day events left that to
later work; one idea then was to move only the board to the end time.

Decision: the end is the boundary, `endsAt <= now`, in one function,
`hasEnded()`. Until then an event stays among the upcoming ones, and
registering, withdrawing, deciding, removing, restoring, inviting and cancelling
stay open. Editing other details, revoking, sharing and deleting do not close at
the end. An unpublished draft takes invitations until its end. One clock reading
sorts the whole board. "Ongoing" is derived: no stored status, section or badge,
and no automatic refresh. The event's page says "מתקיים כעת" in "מתי ואיפה".

Rationale: people do join a conference on its second day, and a host has to be
able to cancel the rest of one. Moving only the board would have shown an
event among the upcoming ones that refuses to register anybody. A stored status
would need something to change it on time; two timestamps and a clock do not. The
label is in the one place that said "yesterday" about an event still running.

Consequences: supersedes the start as the closing moment in the 2026-08-30 entry
on withdrawing, the 2026-09-06 one on decisions, the 2026-09-28 one on
cancelling, the 2026-09-30 ones on removing and restoring and the 2026-10-05 one
on inviting, and the multi-day deferral of 2026-12-16. Everything else in them
stands: a refusal is still a 409. Audit rows of such a refusal now say
`closed:ended`; older rows keep `closed:started`, which meant what it said then.
A cancelled event may have been going on for a while, so no text says any
longer that it "will not take place" (the owner chose the neutral wording).

---

## 2026-12-27 — The start and the end lock separately, and a late draft stays unpublishable

Context: once an ongoing event is active, locking both its dates at the start
would keep a host from extending or shortening it.

Decision: a published event's start locks when it starts; its end stays movable,
to a time later than now, until it ends. Then both are locked, as on a cancelled
event. `getScheduleLocks()` answers which, and replaces
`getScheduleAvailability()`; `checkEventSchedule()` judges a request by it, from
the stored event. A draft whose start has passed still cannot be published, even
with its end ahead.

Rationale: the start has happened and is a record; the end has not. Requiring a
future end keeps "end it now" from being a hidden way to close an event, which
is what cancelling is for, and refusing one after the end keeps an event that is
over from being reopened. Publishing late would announce an event already under
way, with a start nobody could have met; moving the start is one edit.

Consequences: supersedes the 2026-10-25 entry "An event's dates lock once it has
started…" for the end date of an event in progress; the rest stands, the
same-minute rule included. The check is made before the write, not under a
lock: a request that passes just before the boundary may be stored just after
it, and of two edits the last wins, as before.

---

## 2026-12-28 — Email recipients go in BCC, with TO and CC empty

Context: the organization requires that recipients of the application's emails are
placed in BCC. Until now the recipient was the one address in `to`. The
repository showed that the mail service's request has a `bcc` field, but not that
a message with an empty `to` is delivered, so the change waited for that answer.

Decision: `sendMail()` sends `to: []`, `cc: []` and `bcc` with the effective
recipient: the person chosen, or the override address when one is active. Nothing
else in the request changes, and neither do the callers, who may be emailed, the
checks before a send, or one request per recipient.

Rationale: it is the organization's rule, not a choice of this project; between
recipients it hides nothing new, because each already got a message of their own.
The owner confirmed that the mail service supports a message with BCC only and an
empty `to` list. No placeholder address goes in `to`: that would be a recipient
nobody chose. `sendMail()` still takes the recipients as `to`, meaning who should
receive the message, so the one place that knows about the field is the request.

Consequences: supersedes M16-D2 (2026-12-13 entry "M16: local testing…") where it
says `cc` and `bcc` are always empty; now `to` and `cc` are. The rest of M16-D2
stands: the override is applied once, in `sendMail()`, after every check, and with
it active the person chosen is in no field. `check:logging` holds the new
fields. Verified against a local mock only, which accepts anything: that the
organization's service delivers this application's emails this way is still to be
seen, in deployment acceptance ([docs/deployment.md](../docs/deployment.md) E6).

---

## 2026-12-30 — The illustration is behind every page, drawn by the two page frames

Context: the entry of 2026-11-08 kept the illustration on the board, because on
other screens it met the host's header actions and, at phone width, the
breadcrumbs. The owner then reviewed it on every page, in an interactive mockup
outside the repository, and approved it for all of them, with desktop as the
target that matters.

Decision: `AppShell` and `StandalonePage` each render `EventBackdrop` once, and
the board page no longer does. The drawing and its placement are unchanged. The
host's buttons may cover part of it: they are opaque and stay readable. At phone
width the small mark is hidden on a page with breadcrumbs, found by
`.backdrop:has(~ * [data-breadcrumbs])`. The cancelled notice and the form's
error, translucent in dark, have the page's colour laid under their tint.

Rationale: in the frames, a new page gets the illustration without asking and
cannot draw a second one. A layout does not know which page it holds, so the
phone rule is CSS: a prop is not possible from there, and reading the path in the
browser would add client code and a list of routes to keep. A browser without
`:has()` only shows the mark behind the breadcrumbs. The solid layer is
`--color-bg`, so both notices look as they did; an opaque tone token would have
changed every badge that shares it.

Consequences: supersedes the 2026-11-08 entry on where the illustration appears;
the rest stands. `components/layout/` now imports from `components/events/`, for
this one component, which reads no event. The form's error sits far below the
drawing today, so its layer is a precaution. The placements still follow the
board's header, so a change there needs every page looked at.

---

## 2026-12-31 — The board's header and filters are centred on one line

Context: the owner asked for the board's greeting, title, count and filters to be
centred in the content area. Three layouts were reviewed in an interactive mockup
outside the repository.

Decision: "Option C". The filter controls themselves are centred, under the
title, and each label sits just before its own control. `PageHeader` gains an
opt-in `centerGroup`, passed by the board alone; the filters' layout is in
`BoardFilters.module.css`. Both use a three-column grid with equal outer columns.
The illustration does not move: its dotted line runs behind the greeting, which
the owner accepted. Phone width is unchanged.

Rationale: centring label and control as one group (A) put each row off the
title's centre by a different amount, and the clear link moved the chips. Labels
above the controls (B) pushed the cards 57px down. `centerTitle` could not
serve: the detail, create and edit pages need its eyebrow at the start and its
actions on the first line. Actions in a grid column, not positioned absolutely,
cannot cover a long greeting.

Consequences: the outer filter columns keep `--space-16` free for the clear link
even while it is hidden, so the chips wrap to a second line at 981px and below.
A longer clear label needs that minimum raised.

---

## 2026-12-31 — The registration panel is led by its status

Context: the registration panel looked like one more section of the event page,
and grew by 48px when someone registered, moving its own button. Three designs
were reviewed in an interactive mockup outside the repository.

Decision: "Option A". A band tinted by where the viewer stands, with an icon, the
status in words and the note; below it the attendance and the action. The rules
stay where they were: the panel still receives the availability and only words
it. `viewerFacingStatus()` moves the rule that a viewer is not shown `removed` or
`rejected` out of `ViewerRegistrationBadge` into `lib/labels.ts`, because the
headline now needs it as well.

Rationale: the height is steady because the band has a minimum that already holds
a two-line note, not because it is fixed, so nothing is ever cut. States with no
action are shorter on purpose: an empty place for a button would suggest one. The
title and the status are one heading, so a list of headings still says what
"מגיע/ה" is about. The title is not faded as in the mockup, for contrast.

Consequences: the band's minimum is written for two lines at the current type
sizes; a larger type size, or a longer note for going or pending, needs it raised.

---

## 2026-12-31 — The event form has its own date and time picker

Context: the form used `<input type="datetime-local">`, whose calendar, language,
date order and 12- or 24-hour clock are the browser's. The owner approved a
picker of our own from an interactive mockup outside the repository, with dates
written 31/12/2026, and required that no stored date change by itself.

Decision: `DateTimePicker` in `components/ui/`. It keeps the native input's
contract with the form: a hidden input submits the same
`YYYY-MM-DDTHH:mm`, read from the form's DOM at submit. Parsing, `keepStoredDates()`, the locks, the payload and the API are untouched.
Calendar arithmetic is in `lib/calendar.ts`, apart from `lib/date.ts`: a day there
is a text, never an instant, so it has no time zone to get wrong.
`Field` gains `group="fields"`, for a value made of several controls.

Rationale: a date library would be a dependency for about a hundred lines. State
lifted into the form would have rewritten the code that protects stored
timestamps; the entry below lifts only the two entries, not the values submitted.
The time is a text box because any minute is allowed; the list only
suggests. What is typed is tidied ("930" to 09:30) but never corrected or rounded:
text that is not a time submits as empty, which the existing validation refuses.

Consequences: the start's minimum is now a day, where the native one was a
minute, so an hour already past today is refused on submit rather than greyed out.
Left is the next day, as drawn right to left. In a narrow field the weekday's name
is hidden so that the date is always whole.

---

## 2026-12-31 — The form owns its two dates, and offers only what a save accepts

Context: reviewing S3, the owner could choose a past end. The end had never had a
minimum, not even as a native input; only the start did. An invalid time also got
two messages, the picker's and the form's, and a corrected date kept its message
until the next save.

Decision: the start and end entries are lifted from the pickers into `EventForm`,
and the pickers become controlled. The end's limit is derived from the start on
each render, so nothing has to be kept in step. `lib/eventDates.ts` derives limits
and messages from the existing rules; `parseSchedule()` was cut out of
`parseEventForm()`, unchanged, so the dates can be judged alone. The hidden inputs,
`keepStoredDates()`, the locks, the payload and the server are untouched.

Rationale: a copy of the start inside the end's picker, or an effect to
synchronise them, would be a second source of truth. A picker told only "later
than this moment" stays generic, and comparing instants rather than clock texts
is right on the nights the clocks change. "Never before today" was not used for
every end: a draft whose start has passed may have a past end, and that rule did
not change. A start moved past its end leaves the end as it was, with a message,
because the form cannot know which of the two is wrong. Messages change when a
date settles, not on each keystroke, or "1" on the way to "14:43" would be an error.

Consequences: the browser now runs the whole of `checkEventSchedule()`, so an end in
the past on an ongoing event is refused beside the field without a request. It uses
the browser's clock, as the start's check always did. The edit page passes the
event's status for it. With a start at 23:59 the same day has no later minute, so
the end's calendar begins on the next day.

---

## 2026-12-31 — A date's message line keeps its place

Context: found with a real mouse in the final review of the UI/UX initiative. A
typed time is judged as the box loses focus, which is on mouse-down. Correcting an
end and pressing Save at once removed the message, the page below moved up by its
27px, and the release landed off the button: no click, no request. The settle
model above had introduced it; before, messages changed only on a save.

Decision: `Field` with `group="fields"` always renders its message line, blank when
there is nothing to say. The "when" card is one line taller.

Rationale: waiting for the mouse to be released would keep the height, but the
judgement would then run after the submit it raced with, on older state. Keeping
the room is the registration band's own answer to the same problem.

Consequences: nothing under the dates moves when a message comes or goes, at 320 to
1280 px. A message long enough to wrap would still move it; none does today. No
automated check covers this, since the checks do not lay out a page.
