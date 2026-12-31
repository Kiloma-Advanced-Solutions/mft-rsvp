# System Map

Orientation for a session that needs to understand the shape of the app quickly.
It describes **relationships and boundaries** — who calls whom, and what must not
happen. For implementation detail, the source code is authoritative. Coding rules
live in [CLAUDE.md](../CLAUDE.md); behavioural rules in [TASKS.md](../TASKS.md) §4.

## Product shape

An internal events board with two halves:

- **Management** — people allowed to run events create, edit, publish, cancel
  and delete them, decide the requests on them, remove and restore their
  attendees, decide who is invited to them, and share them — by copying the
  event's link or emailing it to people who can already see it.
- **Discovery** — everyone else browses the events they are allowed to see and
  registers for the ones they want.

The pivot of the product is that an event opens up in one of three **access
modes** — open, approval needed, or invite only — which decides both who can see
it and what registering does. See [d_glossary.md](d_glossary.md) for the terms and
[TASKS.md](../TASKS.md) §1 for the product statement.

Two constraints shape the design, both stated in `TASKS.md` §1:

1. **No separate edit screen.** Hosts edit an event on the event's own detail
   page; everyone gets the same screen, hosts get more of it.
2. **The board must never leak.** An invite-only event is absent from the board
   *and* from the API response for someone who was not invited. Filtering in the
   browser does not count.

## Request flow

**Page render (the common path).** `app/layout.tsx` sets the document's
language, direction and fonts — see "Language and direction" below — and wraps
everything in `ToastProvider`. The board's pages sit in the route group
`app/(board)/`, whose layout wraps them in `AppShell` (since M13 S2; a route
group is not part of the URL). `AppShell` is a Server Component that asks
[lib/session.ts](../lib/session.ts) for the current user (`getCurrentUser()`)
and, in personas mode, the switcher's personas (`listPersonas()`), which
reads just the five fixtures through `db.users.getMany`. A render whose session is refused redirects instead —
see "Sessions and sign-in" below. Pages are Server Components too, and load what they show
through the shared server modules — `lib/session`, `lib/events` — which reach
the persistence boundary in `lib/db`; what lies beneath that is "Data layer"
below. No fetch, no API hop. Only leaves that need state or handlers become
Client Components.

```
proxy.ts → app/layout.tsx → app/(board)/layout.tsx → AppShell (server) → lib/session → lib/db
                                                   → page (server)     → lib/session, lib/events → lib/db
```

**Client mutation.** A Client Component calls `fetchJson` from `lib/api.ts` with
an app path, which adds the base path (M13 S6) and hits a route handler. The handler establishes identity itself via
`getCurrentUser()`, enforces the rules, writes through `lib/db`, and returns a
plain object. The client then refreshes the server-rendered view.

```
client leaf → fetchJson → route handler → getCurrentUser() → lib/db
                                        ↓
                              router.refresh() re-runs the server render
```

There are two worked examples.
[components/layout/PersonaSwitcher.tsx](../components/layout/PersonaSwitcher.tsx)
shows the bare path, including the `router.refresh()` step — without it the page
keeps rendering the previous persona's view.
[components/events/RegistrationActions.tsx](../components/events/RegistrationActions.tsx)
shows the same path when the mutation has to be **authorised**, and is the one to
copy for a new one; see "Registering" below.

## Layers

### App Router pages — `app/`

Routes and composition. The default is a Server Component, with the client
boundary pushed down to the leaf that needs it — [CLAUDE.md](../CLAUDE.md) states
the rule. `/events` is the board, `/events/[id]` the detail screen — which is
also where hosts manage and edit — and `/events/new` the one route that exists
because there is nothing yet to edit in place; all three live under
`app/(board)/`. `/` has no page of its own: it redirects to `/events`.
`/unauthorized` and `/server-error` (M13 S2) and the 404 for an address that
matches no route sit outside the group: they render in `StandalonePage`, read
no session, and so can never loop back into a session check. A board page's
own `notFound()` renders `app/(board)/not-found.tsx`, inside the frame. The frame's navigation is a rail at the inline start —
the board, and `/events/new` for whoever may create — which becomes a top bar
with the brand and the persona on a narrow screen; see
[dec_log.md](dec_log.md). Placement rules: [CLAUDE.md](../CLAUDE.md).

### Sessions and sign-in — `lib/session.ts` and `lib/auth/`

`getCurrentUser()` is the **only** source of identity on the server. A `userId`
arriving in a request body is never trusted. Since M13 S2 identity comes from
a **signed session**, checked on every request; the permission rules that
depend on it are in [TASKS.md](../TASKS.md) §4 and are unchanged. The approved
decisions are M13-D1 to D9 in [dec_log.md](dec_log.md); how S2 implemented the
session is the 2026-11-24 entry there, and how S3 implemented sign-in the
2026-11-25 entry.

**The token** ([lib/auth/token.ts](../lib/auth/token.ts)). A JWT signed with
HS256 by `jose` (pinned) with `EVENTS_SESSION_SECRET`. Claims: `uid`
(`Events_Users.Id`), `sub`, `name`, `role`, `iat`, `exp`, `aud`
(`mft-events-board`), and `dev: true` on development persona tokens only, whose
`sub` is `dev:<uid>` and so can never look like a username. Verification
accepts HS256 only, checks the signature, audience and expiry, requires a
lifetime of exactly 3600 seconds and the type and shape of every claim, and
refuses extra claims. It never throws: it returns a reason code (`expired`,
`bad_signature`, `malformed`, `dev_token`, …).

**The cookie** ([lib/auth/cookie.ts](../lib/auth/cookie.ts)). `eb_session`:
`HttpOnly`, `SameSite=Lax`, `Max-Age=3600` — the same hour as the token — and
`Secure` only when `EVENTS_APP_BASE_URL` is `https`, which it is not yet. Its
`Path` is the base path the board is served under — `/MFT_EventsBoard` in the
organization, `/` without one (M13 S6, "Serving under a public prefix" below) —
so it is never sent to another application on the same host. The unsigned `eb_persona` cookie it replaced is ignored, and deleted
whenever a session is issued.

**The secret** ([lib/auth/config.ts](../lib/auth/config.ts)). Required in every
environment: at least 32 bytes, at least 10 distinct characters, no `<` or `>`.
Missing or weak, every session check fails closed with a 500
(`auth.misconfigured` in the log).

**Each request** ([lib/auth/currentUser.ts](../lib/auth/currentUser.ts)), the
first failing step deciding:

1. read the cookie, then the configuration -- the secret, the IIS domain and
   the authentication mode (`EVENTS_AUTH_MODE`, M15; see "Authentication
   modes" below). A mode that is refused is a 500 like a missing secret;
2. **no cookie at all:** a refusal (`missing`), in every environment. There
   is no default persona (M13 S3, C1, which replaced the development fallback
   of S2);
3. verify the token; a persona token outside personas mode is `dev_token`;
4. compare the request's identity with `sub` ([lib/auth/identity.ts](../lib/auth/identity.ts)).
   In `iis` mode, the `Authorization` header, `Bearer ` stripped,
   `EVENTS_IIS_DOMAIN\` required when that is set and refused when it is not,
   the username pattern checked, compared case-insensitively; missing or
   malformed is `identity_unavailable` -- under `next dev` too since M15. In
   personas mode a missing header is accepted. In `local` mode the two
   tripwires first (an `Authorization` header: `local_authorization_present`;
   a `Host` other than `localhost`, `127.0.0.1` or `[::1]`:
   `local_host_refused`, both `identity_unavailable`), then
   `EVENTS_LOCAL_USERNAME` compared with `sub`. Someone else is
   `identity_mismatch`;
5. in personas mode the token must be a development token naming one of the
   five fixtures (`isPersonaId`); an organizational token, or anyone else, is
   `not_persona` (M15). Only the persona route issues a development token,
   for nobody else — this states the rule where the token is used too.

**The user is the token, and nothing else** (M13 S4, C1). Id, name and role
come from the verified token; the initials and avatar accent are computed from
its name and id by [lib/userDisplay.ts](../lib/userDisplay.ts), the same
functions every list uses, so a person looks the same in the rail as in a list.
Email and title are empty: nothing shows the signed-in person their own, and a
route that needs someone's address reads it for that person. **No database
read happens per request to decide or show who is signed in** — not
`Events_Users` (S2's temporary primary-key read, M13-D-S2-2, is gone), not
People. The session is a snapshot of the name and role sign-in found, for its
one-hour life. Every failure is a refusal in every environment; nobody is ever
resolved as somebody else.

**What a refusal does.** Every refusal logs `auth.session_rejected` with the
reason code and nothing else.
- **In a route handler** it is a `401` `ApiError`, thrown before the handler
  reads or writes anything; `withErrorHandling` answers it and audits it as
  `denied` with the reason. Its `code` is `session_expired` (a new session
  would fix it: `missing`, `expired`, `bad_signature`, `dev_token`,
  `identity_mismatch`, `not_persona`, …) or `identity_unavailable` (it would
  not). A `403` stays what it was: the person is known and not allowed.
- **In a page or layout render** `getCurrentUser()` redirects instead
  ([lib/auth/pageRefusal.ts](../lib/auth/pageRefusal.ts)): in `iis` and
  `local` mode a `session_expired` refusal goes to sign-in (`/api/user`),
  which comes back signed in; in personas mode to the persona choice
  (`/unauthorized?reason=no_session` for no cookie, `?reason=session_expired`
  for a refused one); `identity_unavailable` to
  `/unauthorized?reason=identity_unavailable` everywhere, because signing in
  could not fix it; a missing secret to `/server-error`. It tells the two cases apart from
  the request context `withErrorHandling` enters. In a render the check runs
  once per render (React `cache`), so `AppShell` and the page share one answer
  and one log line, and the render's request id is noted first. The page's
  audit row records `denied`, status 401 and the reason (or `error`, 500,
  `session_misconfigured`). A full render whose layout refuses before the
  page has started its audit row writes no page row; the log line still has
  the request id. On a client-side navigation between board pages Next does
  not re-render the shared layout, so the page's own `getCurrentUser()`
  refuses and its row is written — which is why every board page must call
  it itself (`check:auth` holds that).
- **In the browser** `fetchJson` handles a `401 session_expired` itself: it
  reloads the page once and its promise never settles, so no error is shown
  and nothing is retried — the server refused before writing, and the person
  repeats the action after the reload. Every other failure, `identity_unavailable`
  and `403` included, is thrown as a `RequestError`, which now also carries
  the response's `code`.

**Organizational sign-in** ([lib/auth/signIn.ts](../lib/auth/signIn.ts),
[app/api/user/route.ts](../app/api/user/route.ts), M13-D1–D4, D7). `GET
/api/user?returnTo=…` always answers with a `303` redirect, never JSON, and is
never cached. In order, the first failing step deciding:

1. the session configuration, the mode included, else `/server-error` --
   so `local` or `personas` in a production build stops here;
2. personas mode: the persona choice, without reading any identity (C3);
3. the loop guard: the `eb_signin` cookie counts sessions issued to this
   browser, each within a minute of the previous one — the count expires a
   minute after the last sign-in (`HttpOnly`, never `Secure`, and since M13 S6
   the same `Path` as the session cookie); a fourth means the session cookie
   is not coming back — a browser refusing it, or instances that do not share
   the secret — and the person sees `/unauthorized?reason=session_not_stored`
   instead of a redirect loop. A browser that keeps no cookies at all is not
   caught: the count never comes back either, and the loop runs until the
   browser's own redirect limit (true before S6 as well);
4. the IIS identity, parsed as on every request. Missing or malformed:
   `identity_unavailable`. A well-formed single word the username pattern does
   not accept (a `#`, Hebrew letters) is `unsupported`: not eligible — the
   pattern is not widened;
5. **one directory read** ([lib/data/people.ts](../lib/data/people.ts)): the
   People rows for the username (`TOP 2`), read from People's server, then —
   only if there is a row — each one's `Events_UserRoles` row and
   `Events_Users` mapping row, read from the Events server (M14, "Two SQL
   Server instances" below). Either server failing is an error, never "not
   eligible", and a missing People connection is `auth.misconfigured`
   `people_connection_missing`. The People name comes from
   `EVENTS_PEOPLE_TABLE` (default `dbo.People`), validated and bracket-quoted by
   [lib/data/peopleTable.mts](../lib/data/peopleTable.mts); the username is a
   parameter. None, two, inactive, or a People spelling a session cannot
   carry: `/unauthorized?reason=not_eligible`, with nothing written. The name
   never decides it (TASKS.md M13, M13-D4): the session carries
   `employeeDisplayName()` ([lib/userDisplay.ts](../lib/userDisplay.ts)),
   which shows a blank People name as the username and shortens one longer
   than the token's 200 code units, between graphemes, with "…";
6. the role: the role row's `organizer` or `admin`, otherwise `member`. Sign-in
   never writes a role;
7. the mapping row: the existing one, or a new one with only `Id` and
   `UserName` (`db.users.ensureMapping`). Two first sign-ins racing each other
   both insert; the filtered unique index lets one through and the other reads
   the winner's row, so both get the same id;
8. `issueSession` signs the token, **verifies it** with the same rules every
   request applies, and only then sets the cookie; then the browser goes to
   `returnTo` if it is a checked path inside the application
   (`safeReturnPath`: no absolute or `//` URLs — checked again after dot
   segments are normalized, so `/.//host` cannot become one — backslashes, control
   characters, `/api` or the no-session pages), otherwise to `/events`.

It logs `auth.sign_in` (`first_sign_in` / `repeat_sign_in`) or
`auth.sign_in_refused` with a reason code only — never the username, name or
header — and writes no audit row (M13-D7). What follows is audited as usual,
with the employee's mapping id and People name as the actor. Nothing reads
People to decide who is signed in: name and role travel in the token, so a
change in People or in a role takes effect for the signed-in person at their
next sign-in, within the hour. Showing *other* people does read People — see
"Showing people" below.

**The identity invariant: a username is never reused** (confirmed by the Owner
on 2026-11-30, M13 final review R1). The board knows a person only by their
People username: the `Events_Users` mapping row, its id and everything keyed
by that id, and the `Events_UserRoles` row are found by username alone, and
no People key is stored. That is correct only because the organization never
gives a username that belonged to one employee to another, so:

- a **mapping row** stays one person's for good, created once and never
  updated or deleted;
- a **role row** (`Events_UserRoles`, keyed by username) grants its role to
  that one person, never to a successor;
- **events hosted and co-hosted, invitations and registrations** stay with
  the person they were made for, and an invite-only event stays hidden from
  anyone else;
- the **audit log**'s actor and subject ids name the same person for ever.

If a username were given to a new employee, they would sign in to the old
mapping row and inherit all of it — hosting, invite-only visibility,
registrations, audit attribution and any role, admin included — with nothing
in the board to notice: the duplicate-username refusal only sees two People
rows that exist at the same time. **If the policy ever changes, the identity
model is reassessed before any username is reused.** The design itself is
M13-D1 ([dec_log.md](dec_log.md)); storing a People key such as `PersonID`
was considered in the final review and not adopted, because the policy makes
it unnecessary.

**Showing people** (M13 S4; [lib/data/users.ts](../lib/data/users.ts),
`toResolvedUser` in [lib/data/rows.ts](../lib/data/rows.ts)). Every user the
board shows or reasons about — hosts, attendees, requesters, invitees, picker
candidates, share recipients, the target of an invite, share or removal — is
read by one statement shape: the `Events_Users` row, `OUTER APPLY` the first
People row for its username (by `PersonID`) and the count of such rows, and a
`LEFT JOIN` to `Events_UserRoles`. One pure function turns each row into a
`ResolvedUser` — the `User` plus two server-only facts, `standing` and
`hasEmail`:

| Row | Name, email | Title | Role | `standing` |
| --- | --- | --- | --- | --- |
| Development fixture (no `UserName`) | stored | stored | stored | `fixture` |
| Employee, one active People row | People `FirstName LastName` by `employeeDisplayName()` (the username when both are blank; shortened past 200 code units), People email | none (M13-D14) | role row's `organizer`/`admin`, else `member` — sign-in's rule (`directoryRole`) | `active` |
| Employee, one inactive People row | People name (the same rule) and email | none | `member` | `inactive` |
| Employee, no People row, or more than one | the fixed label `USER_LABELS.unavailable` ("משתמש לא זמין"), no email | none | `member` | `unavailable` |

Initials (first letter of the first and the last word of the name, Hebrew and
English alike; `?` when there is none) and the accent (a stable hash over
the six accent tokens — of a fixture's user id, and of an employee's
lower-cased People username, M13 S5 D3, which replaced S4's id-based key so an
employee keeps one colour before and after their user row exists) are
computed for everybody, fixtures included, and never stored. The role here is the effective role *other* people's permission
checks use when they evaluate this person (M13-D-S4-4, Option A) — whether an
employee admin can see an invite-only event, may be invited, or has a place a
host can take back; it is never the signed-in person's own role, which comes
only from their token. An inactive or unidentifiable employee holds no elevated
role, so a missing or ambiguous directory row never grants anything and a host
can still take back an inactive employee's place (M13-D14).

Who is read, per screen — never per person, so never N+1:

- **Board:** events and registrations, then one `db.users.getMany` of the
  hosts of the visible events.
- **Event page, not a host:** one `getMany` of the hosts and everyone
  `going`. Nothing host-only is built.
- **Event page and every API route that loads an event's detail, for a
  host:** one `getMany` of the hosts, everyone with a registration and
  everyone invited. Nothing reads the whole directory any more: S4's
  full-list read for the pickers (`db.users.list()`, `pickers`) was removed
  in S5, when the pickers moved to the People search below.
- **Invite, share and removal routes:** `db.users.get` of the one target.
- **Personas:** `getMany` of the five fixtures.

`getMany` de-duplicates the ids, drops malformed ones, and binds at most 500
per statement (`ID_BATCH`; SQL Server allows 2,100 parameters, and 2008 R2 has
no `STRING_SPLIT` or JSON to pass a list); no ids, no statement. Lists strip
the email address — they reach the browser, and screens never show one — and
keep `hasEmail`; only `get`, which the share route sends with, keeps it.

**New invitations and shares** go only to people `isAddressable()`
([lib/permissions.ts](../lib/permissions.ts)): an active employee, or a
fixture **in personas mode only** (C3, C4; S5, D2; M15 — the same
`personasEnabled()` rule that confines signing in as a persona). The People
search leaves everyone else out, and every invite (`POST`) and share route,
by id or by username, answers anyone else with the same `404` as nobody at
all (reason `invitee_unavailable` / `recipient_unavailable` in the audit
row), so the answer does not reveal whether someone left.

**Share recipients (M16 S2, D15–D16).** Who may send is `canManageEvent()`
plus sharing availability; who may receive is `isAddressable()` plus
`canViewEvent()` — nothing else. The sender may email themselves, and the
recipient's role or hosting or managing the event refuses nothing; on an
invite-only event whoever manages it sees it without an invitation, and
anyone else must be invited first (409 `recipient_cannot_view`). A person
with no usable address (`hasEmail` false) is still offered by the search;
`shareEvent()` refuses the send with 409 `invalid_recipient_email` and a
sentence saying so, before the URL, the render and the transport — so the
recipient override never stands in for a missing address. Nothing already there is taken away: an inactive or
unidentifiable employee stays on the invite list and in the attendee lists,
keeps their registration, and a `going` one still counts; revoking their
invitation stays open.

**Finding people** (M13 S5; [lib/people.ts](../lib/people.ts),
`searchDirectory` in [lib/data/people.ts](../lib/data/people.ts),
[app/api/events/[id]/people/route.ts](../app/api/events/[id]/people/route.ts),
[components/events/PeopleSearch.tsx](../components/events/PeopleSearch.tsx)).
The invite and share dialogs hold no list. The host types the beginning of a
name or username — one character is enough; after 250 ms the dialog sends
`POST /api/events/[id]/people` with `{ q, purpose }` — a POST so the text is
never in a URL (D1) — and shows at most five people. An empty or
all-whitespace field asks nothing.

- **The route** answers only a manager: 404 for an event the caller cannot
  see, 403 if they cannot manage it, 400 (a fixed message, never the text)
  unless `purpose` is `invite` or `share` and `q` is 1–50 characters after
  trimming (control characters refused), 409
  when inviting or sharing is closed. It reads and writes nothing else: no
  audit row (C5), and the log names it by pattern.
- **The candidates:** on a development server, the fixtures whose stored name,
  or a word in it, **begins with** the text (D2); then one statement over
  People — `TOP (501)` active rows with a username whose first name, last
  name, `first last` (each part trimmed) or username **begins with** the
  text: "dan" finds Daniel, "niel" does not, "daniel r" finds Daniel Ross
  (`prefixPattern`: LIKE wildcards bracketed, one `%` after; the text a
  parameter), in first name, last name, `PersonID` order, each with how many
  People rows carry that username and its mapping and role rows. The
  trimmed names are not index-friendly, so this still reads People in full
  (27–124 ms on DEV, 2026-11-26). A one-letter search often reaches the
  cap; that is what `incomplete` is for. (S5 shipped a two-character
  contains search first; the follow-up replaced it, M13-D-S5-9.)
- **The rules decide, in the application:** each candidate is resolved by
  `toResolvedUser` (an employee with no user row yet has an empty id, which
  no list or host can match) and kept only if `canOfferInvitation` (an
  addressable person `getInvitationAvailability()` would let in) or
  `canOfferShare` (addressable, with an address, not the caller, able to see
  the event — already invited included) says so, plus sign-in's username
  pattern. Walking stops at five. At most 500 People rows are walked (D4):
  if the statement returned 501 and fewer than five were kept, the answer is
  `incomplete`, and the dialog asks for more letters instead of saying nobody
  matches; whoever was found is still shown.
- **A result** is `{ userId | username, name, initials, accent }` — a fixture
  by id, an employee by username (C1); never an address, title or standing.
- **The dialog** keeps ticks across searches (shown above the results),
  aborts the previous request on every keystroke and uses an answer only for
  the text now in the field, and sends each ticked person to the route that
  matches how they are identified (`personRequest`: a fixture's id in the
  path, an employee's username in the body). The field's placeholder is
  "שם או שם משתמש". Motion (M13-D-S5-10 to D-S5-13), all from existing
  patterns and timing tokens and instant under reduced motion:
  - **results** sit in an area at least five rows high, so typing never
    moves the dialog; a long name or two-line note makes it slide taller
    once, and it stays that tall until the dialog closes. Rows are keyed by
    person: a newcomer fades in (120 ms, the menu's fade-and-rise), whoever
    stays keeps their DOM node and does not animate, whoever leaves goes at
    once. A note fades in when it appears or changes. Bottom padding in the
    area and the ticked list holds a rising row, so it never flashes a
    scrollbar;
  - **loading**: the last answer stays as it was; only a text still
    unanswered 400 ms after it changed dims it, or shows "מחפשים…" where there
    was nothing. That clock is separate from the 250 ms request pause and
    delays nothing; a new text, an emptied field (which also forgets the last
    answer) or closing clears it;
  - **ticked people** live in an area that is empty — no height — until
    someone is ticked, then slides open, grows and shrinks with the ticks up
    to about three and a half rows, and scrolls inside itself beyond that,
    bringing the newest into view. No limit on how many. The slide is
    `useHeightTransition` ([components/ui/useHeightTransition.ts](../components/ui/useHeightTransition.ts),
    moved out of the event form unchanged) in its `automatic` mode, so a
    batch trimming the ticks slides too;
  - **keyboard**: ticking or unticking from the keyboard moves the focus
    with the person to their row in the other list, or to the field.

**Acting on an employee by username** (M13-D12):
`POST /api/events/[id]/invitations/by-username` and
`POST /api/events/[id]/share-emails/by-username`, each with the JSON body
`{ "username": "…" }`, beside the id routes. The username is in the body,
never the URL, so access logs that keep paths do not record whom a host acted
on (M13-D-S5-14); whether IIS or a proxy logs bodies is a deployment check.
The body is read after the 404 and 403 (`readUsernameBody` in
[lib/people.ts](../lib/people.ts)): malformed JSON, `null`, no `username`, a
non-string, or an empty or blank value is a 400 with fixed words that echo
nothing; a string no username could be, or one People does not know, is the
same 404 as any ineligible employee. Both read the employee with sign-in's own People read and rules
(`resolveEmployee`: one active People row, an acceptable username that is the
one asked for, a usable name) — anyone else is the same 404. Inviting
(`createEmployeeInvitation`) runs the invitation rule **before** writing
anything, creates the user row only if there is none (`ensureMapping`, whose
unique index makes a race end with one row), then invites through the locked
write every invitation uses; it writes no role and no registration. Sharing
creates no row: both share routes run `shareEvent` in
[lib/shareEmail.ts](../lib/shareEmail.ts), which reads the address from People
for an employee. A by-username route records the person's user id as its
audit subject (`noteAuditSubjectUser`), never the username; logs and audit
name the route by pattern.

`/unauthorized` shows a fixed text per reason (`no_session`,
`session_expired`, `identity_unavailable`, `not_eligible`,
`session_not_stored`); in personas mode, for the first two, it offers the five
personas (`PersonaPicker`), which issue a session through `/api/session`.

**The proxy** ([proxy.ts](../proxy.ts)). A `GET` or `HEAD` page request that
carries **no** `eb_session` cookie is redirected before any page code runs: to
`/api/user?returnTo=<the page>`, or to `/unauthorized?reason=no_session` in
personas mode. It checks only whether the
cookie exists, never whether it is valid, never touches `/api`,
`/unauthorized` or `/server-error`, and writes no audit row. It is a shortcut,
not a security boundary: every check above runs in server code whether or not
the proxy redirected.

**Authentication modes** (M15, [lib/auth/mode.ts](../lib/auth/mode.ts)).
`EVENTS_AUTH_MODE` decides where the identity comes from; how Next.js was
started no longer does. `iis` (the default when unset) reads the IIS header,
under `next dev` and `next start` alike. `local` signs in as
`EVENTS_LOCAL_USERNAME` through the same People, eligibility, role and
mapping steps -- a configured development override, not authentication of
the browser user. `personas` offers the five fixtures. `readAuthSettings()`
validates the mode and the username; `personasEnabled()` is the one
predicate every persona and fixture affordance asks (the proxy, page
refusals, the switcher and picker, the persona route, development tokens,
fixtures in the People search and as invitees or recipients). Both live in a
module the proxy can import (not `server-only`); `lib/auth/username.ts`
holds the username pattern for the same reason. Each process logs
`auth.mode` once at start (a warning in `local` mode); a local-mode sign-in
logs `first_sign_in_local` / `repeat_sign_in_local`. The audit log cannot
tell a local-mode actor from an IIS one.

**Development and production.** `personas` needs a genuine development
server; `local` is accepted under a production build too (M16 S3, M16-D8,
superseding that part of M15-D5 — for testing a production build on a
developer's own machine; QA and Production run `iis`): `isDevelopment()` ([lib/auth/routes.ts](../lib/auth/routes.ts))
needs `NODE_ENV === "development"` at run time *and* a build that is not a
production build. The second is `process.env.NODE_ENV` written literally,
which Next replaces with the build's own mode in every bundle — `"production"`
for `next build` — so a production build started with `NODE_ENV=development`
(which `next start` keeps, with only a warning) still refuses `personas`
(M13 final review I1; verified on a local production build 2026-12-09 and
again 2026-12-13). A production build configured with `personas` is
misconfigured (`auth_mode_requires_development`): every session and sign-in
fails closed, and nothing falls back to `iis`. `local` under a production
build keeps every other rule — the username rules, both tripwires, the
username-change refusal, no fixtures or persona tokens — and its tripwires
are not network access control (a client can send a loopback `Host` and
omit the header; a proxy may rewrite both). Loopback binding,
`npm start -- -H 127.0.0.1`, is recommended and not enforced (M16-D10, the
owner's accepted risk).

| | `iis` (any build) | `local` (any build, M16 S3) | `personas` (`next dev` only) |
| --- | --- | --- | --- |
| No cookie | Page: sign-in, then back. API: `401 session_expired` | The same | Page: the persona choice. API: `401 session_expired` |
| Invalid, tampered, expired or rejected cookie | Page: sign-in. API: `401` | The same | Page: the persona choice. API: `401` |
| Organizational sign-in (`/api/user`) | Signs in whoever IIS authenticated, if People allows | Signs in `EVENTS_LOCAL_USERNAME`, if People allows; refuses a request with an `Authorization` header or a non-loopback `Host` | Not available; sends to the persona choice |
| Persona switcher, `/api/session` | Not rendered (`CurrentUser`); the route answers 404 | The same | Rendered; issues persona sessions |
| Persona (`dev: true`) token | Refused (`dev_token`) | Refused (`dev_token`) | Accepted for a fixture |
| Organizational token | Accepted if the header names its `sub` | Accepted if `EVENTS_LOCAL_USERNAME` is its `sub` | Refused (`not_persona`) |
| Missing IIS header | Refused (`identity_unavailable`) | Required absent | Accepted |

**The IIS trust boundary.** The identity comparison only means something if
IIS replaces any `Authorization` header a browser sends with the identity it
authenticated. That, the domain and username format IIS really sends, that
Windows usernames match `People.UserName`, the production People name with a
SELECT-only grant, and one secret shared by every PM2 instance are
**deployment prerequisites**: none of them has been tested against a real IIS
deployment. The local production-build tests simulate the header; they prove
the application's logic, not the infrastructure. So does Next.js being
reachable only through IIS: a server reachable directly would accept any
identity in a header. How each is checked in the organization is
[docs/deployment.md](../docs/deployment.md); whether it has been, the
verification matrix in [s_status.md](s_status.md).

**Deployment shape** (as the owner described it; none of it is configured in this
repository). IIS, with Windows authentication, serves `/MFT_EventsBoard` and
forwards, through AuthProxy, to Next.js (`next start`) run by PM2; the application reads its
settings from `.env` and `.env.production` in its directory, at build and at
start, and the database scripts read `.env`, the only file that may hold the
database settings (M15; [docs/deployment.md](../docs/deployment.md) "The
environment files"). People is on a SQL Server 2008 R2 and the
Events tables in `EventsBoard` on a SQL Server 2022 in production — two
instances (M14) — and both are one database on DEV. One SQL login, in
`EVENTS_DB_CONNECTION_STRING`, serves the application and the migrations on
the Events database (M13-D-S7-8); a second, SELECT-only login in
`EVENTS_PEOPLE_DB_CONNECTION_STRING` reads People. Their required permissions
are docs/deployment.md B2.

**Serving under a public prefix** (M13 S6; since 2026-12-23 without Next's
`basePath`, [dec_log.md](dec_log.md)). In the organization the board is
`http://company/MFT_EventsBoard/events`, and Next.js receives `/events`: the
prefix is removed on the way. That the server receives paths without it is
**confirmed on DEV**; that AuthProxy, which IIS hands the request to, is what
removes it is a **strong inference** from the same tests. So Next.js serves the
app from the root and the application adds the prefix itself. Local development
runs without one.

- **The setting.** `NEXT_PUBLIC_EVENTS_BASE_PATH`: unset or empty, or a path
  such as `/MFT_EventsBoard` — validated by `parseBasePath`
  ([lib/basePath.ts](../lib/basePath.ts)) in `next.config.ts`, so a malformed
  value fails the build. `next.config.ts` passes it to Next as `assetPrefix`,
  which puts it on Next's own scripts, styles and fonts and on nothing else,
  and also through `env`, which inlines it into every bundle at build time,
  empty included: Next leaves a `NEXT_PUBLIC_` variable that is *unset* at
  build to be read at run time, in server code only, which would let a root
  build follow whatever the server was later started with. There is
  deliberately no `basePath`: with it Next answers only paths that still carry
  the prefix.
- **Build and start must agree.** `next start` reads `next.config.ts` again,
  so `assetPrefix` follows the variable at start while the prefix the app
  adds itself was frozen at build. `register()` in `instrumentation.ts` runs
  [lib/basePathGuard.ts](../lib/basePathGuard.ts) first: it compares the
  inlined build value with the variable read at start by a computed name
  (which no build step can inline), and on a difference — or a malformed
  start value — logs `config.base_path_mismatch` with a reason code (no
  values) and ends the process with exit code 1. Each deployment path needs
  its own build.
- **App paths everywhere, the prefix once.** Code passes paths relative to the
  app (`/events/…`, `/api/…`). Each way a URL leaves for the browser adds the
  prefix at that boundary, with `withBasePath`:

  | A URL that leaves as | Goes through |
  | --- | --- |
  | a link | `AppLink` ([components/ui/AppLink.tsx](../components/ui/AppLink.tsx)): `next/link`, everything but the `href` unchanged |
  | a client-side navigation | `useAppRouter` ([lib/navigation.ts](../lib/navigation.ts)): `push` and `replace`; `refresh` is Next's own |
  | a redirect from a page or layout | `redirectTo` ([lib/redirectTo.ts](../lib/redirectTo.ts)), server only |
  | a redirect from the proxy or sign-in | [proxy.ts](../proxy.ts); the `Location` in [app/api/user/route.ts](../app/api/user/route.ts) |
  | an API call | `fetchJson` ([lib/api.ts](../lib/api.ts)) |
  | a shared or emailed link | [lib/shareLinks.ts](../lib/shareLinks.ts) |
  | the favicon | `metadata.icons` in [app/layout.tsx](../app/layout.tsx); the file is in `public/`, because Next's own link for `app/favicon.ico` carries no prefix |

  `cookiePath` gives both cookies their `Path`. `withBasePath` throws — never
  repairs — for anything that is not an app path or that already carries the
  prefix.
- **Reading a path back.** The browser's address has the prefix and the
  server's does not. `stripBasePath` turns either into an app path before it is
  compared: `useAppPathname` (the rail's current item) and `QueuedNavigation`.
- **What keeps it so.** ESLint refuses `next/link`, `next/form`, `useRouter`,
  `usePathname`, `redirect` and `permanentRedirect` outside the three wrappers,
  and `<a href="/…">` anywhere; `check:auth` holds the same in the source, the
  wrappers' contracts and the absence of `basePath`. The mistake they catch is
  invisible on a developer's machine, where there is no prefix.
- **What the server sees.** The proxy's `nextUrl.pathname`, its matcher and a
  route handler's `request.url` carry no prefix, so the proxy's rule, route
  labels in the log and the audit route patterns are unchanged. A request that
  arrives **with** the prefix — a prefixed build opened directly, with nothing
  in front — is not served: a page without a session redirects to sign-in and
  round again until the browser gives up.
- **`returnTo`** is an app path. `safeReturnPath` refuses one that already
  starts with the prefix and returns to the board instead, so sign-in can
  never send the browser to a doubled prefix; every earlier rule (no other
  host, no API, no no-session page) is unchanged.
- **Redirects Next.js makes itself carry no prefix**, because it is not told
  one, and leave the application. There are three.
  - *Removing a trailing slash:* turned off (`skipTrailingSlashRedirect`), and
    done by `proxy.ts` instead with the prefix (`trailingSlashRedirect` in
    [lib/auth/routes.ts](../lib/auth/routes.ts)). Next answers its own before the
    proxy runs, so it could not be corrected there. Same 308, for every method
    and the API too; the root, a doubled slash and a path that already has the
    prefix are left alone.
  - *Validating a client-side navigation:* the client sends its navigation
    headers and, in `_rsc`, a hash of them; when the two differ Next redirects.
    A browser following a redirect repeats the headers but not the parameter, so
    under the prefix no redirect in the middle of a navigation survives. Nothing
    redirects one there; see the next point.
  - *Repairing a doubled slash or a backslash:* first of all, before anything
    the application can influence. Only typed addresses have one.
- **Signing in again in the middle of a visit is one full page load.** A request
  by Next's client that needs a new session gets an empty `204` (`loadAsPage` in
  [lib/auth/routes.ts](../lib/auth/routes.ts)) instead of a page; the client then
  loads the address as a document, once, and that load goes through sign-in and
  comes back like any other. Two places answer so:
  - `proxy.ts`, under the prefix only, when there is no session cookie and the
    request is not for `text/html`. It cannot tell a prefetch from a click, so
    both get the 204; the client drops a prefetch's.
  - `/api/user`, prefix or not, when Next's client arrives there by navigating or
    refreshing (`needsPageLoad`): a page refused its cookie, or, without a
    prefix, the proxy redirected it. A **prefetch** that arrives there signs in
    and so renews the session, as it always has.

  It happens only on a click, on Back or Forward to a page the browser must ask
  for, or on `router.refresh()`, and only without a usable session. A prefetch,
  typing or waiting never moves the page. No
  API request gets this answer, so no write is ever repeated by it. Why a 204
  and not a 401: IIS may add its login challenge to a 401.
- **Back to the page after sign-in.** The proxy's own redirect carries the page
  as `returnTo`. For a session a *page* refuses, the proxy tells every page its
  own path in `x-request-path`, replacing whatever the client sent.
- **What a new sign-in costs the person.** A full page load discards everything
  held in the page: form fields, an open dialog, the people ticked in it. Nothing
  stores them. The cases, and which are old, are in [s_status.md](s_status.md)
  "Known limitations".

### Data layer — `lib/db.ts` and `lib/data/`

Data lives in SQL Server (since M6). **Server only** throughout — nothing here
is ever imported from a Client Component.

```
Server Component / Route Handler → lib/session, lib/events → lib/db.ts → lib/data/* → mssql → SQL Server
```

- **[lib/db.ts](../lib/db.ts) is the persistence boundary**, and the only
  persistence module product code imports. Pages, route handlers,
  `lib/events.ts` and `lib/session.ts` talk to `db` and know nothing about the
  driver, the tables or how an event is spread across them. It holds **no
  T-SQL**.
- **Ids and timestamps come from the application or its tooling, never the
  database**: ids are UUIDs with no database default, and no statement reads a
  server clock. At runtime `lib/db.ts` generates entity ids and record stamps
  (`createdAt`, `updatedAt`); other domain timestamps may be set elsewhere in
  the application — the reject route stamps its own `decidedAt`. Fixture ids
  and timestamps come from [lib/seed.ts](../lib/seed.ts), and migration-history
  timestamps come from the migration runner.
- **It keeps the old store's contract** where that still applies — every method
  async, a miss is `null` (or `false` for a logical delete), reads return fresh
  objects, and in a patch a key present with `undefined` clears the field while
  an absent key leaves it. The header of [lib/db.ts](../lib/db.ts) states the
  contract and its one deliberate exception.
- **Registration writes are narrowed on purpose.** There is no generic
  registration create, and the type the generic `registrations.update` accepts
  cannot express setting `going` or moving a row to another event or person — a
  type-level restriction, not a runtime check. At runtime a place is granted
  only through `claimSeat`, `approve` and `restore` — see "Seat-taking and
  concurrency" below.
- **[lib/data/](../lib/data/) owns the SQL**: one module per concern (events,
  registrations, users), `rows.ts` for the row ↔ domain translation, and
  `seats.ts` for the seat protocol. Its T-SQL is held to the project's SQL
  Server target by `npm run check:tsql`; the contract is
  [docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md).
- **Among application modules, [lib/data/client.ts](../lib/data/client.ts)
  alone reads the connection strings and owns the pools' lifecycle**, and it
  carries the `server-only` marker that protects the chain above it. The
  application's data modules get their connections from it; they import
  `mssql` only for parameter type constants.

**Two SQL Server instances** (M14, [dec_log.md](dec_log.md) 2026-12-07,
superseding the one-connection part of M13-D2). In the organization People
is on a SQL Server 2008 R2 and the Events tables (`EventsBoard`) on a SQL
Server 2022, so no statement may name both.

- **Two pools, two variables, no fallback.** `EVENTS_DB_CONNECTION_STRING`
  (the Events pool: `getPool()`, `inTransaction`) and
  `EVENTS_PEOPLE_DB_CONNECTION_STRING` (the People pool, reached only through
  `readPeople`, a single read with no transaction). Each pool is created on
  first use, cached on `globalThis`, forgotten on a failed connect or a pool
  `error` (logged `db.pool_error` with `reason` `events` or `people`) so the
  next call reconnects; `closePool()` closes both. An unset People string is
  `PeopleConfigError("people_connection_missing")`, never the Events string.
  One log redactor masks both strings. On DEV both variables hold the same
  value: that is two pools on one database, not a two-server test.
- **Who may read People.** Only [lib/data/people.ts](../lib/data/people.ts)
  (sign-in's read, the search) and [lib/data/users.ts](../lib/data/users.ts)
  (the user read) call `readPeople`; no transaction, the migration runner,
  or the seed can reach it (`check:auth` section 17 pins this).
  People is only ever read.
- **How the two are combined.** In the application, after each read, never by
  a join: People rows are fetched by username, then the Events rows for those
  usernames (or the reverse for the user read). A batch of usernames is
  sent as a `VALUES` row constructor with a key per name (at most 500 per
  statement), so **the database, not JavaScript, decides which spellings are
  one username**: People in its column's collation, Events with `COLLATE
  DATABASE_DEFAULT`. That is only sound while the two collations are equal
  — both `Hebrew_CI_AS` in the organization — which `db:check` verifies and
  fails otherwise (M14-D4).
- **What a failure means.** Fail-closed: a People or Events error is a thrown
  error (500 or `/server-error`), never an empty answer; there is no
  degraded mode and no substitute data. A user read whose batch carries no
  username (fixtures only) does not touch People at all, not even its
  configuration.
- **The database administration CLIs** — the migration runner and the
  seed tool under `lib/data/`, and the read-only target check under
  `scripts/` — are not part of the application. They read the connection
  string themselves and run under bare Node with their own short-lived pools.
  Application code must not depend on them; lint rejects static imports of the
  two `lib/data/` CLIs from application code.

Fixtures — 12 events, 5 people, every state covered — are defined once in
[lib/seed.ts](../lib/seed.ts) and loaded into the database by the seed tooling.
The application reads only their fixed ids and the persona order from that file,
never the records.

**Deletion is logical, everywhere.** No application record is ever physically
deleted: not by the product, a script or a developer, and there is no reset.
Two tables carry `IsActive` (`bit NOT NULL`, default 1, migration `0006`),
because they are the two whose rows the product takes away:

| Table | `IsActive = 0` means | Comes back |
| --- | --- | --- |
| `Events_Events` | the event was deleted; `DeletedAt` says when | never |
| `Events_EventInvites` | the invitation was revoked | the same row, when the person is invited again |

Registrations have none: withdrawing, rejecting and removing already are states
of a row that stays (`Status`), and a second flag could contradict it. Co-hosts
and users are never taken away, and audit and migration history are
append-only. Both defaults are named, so a later migration can find them.

Deleting an event sets `IsActive = 0`, `DeletedAt` and `UpdatedAt` in one
statement, from the application's clock. `CK_Events_Events_IsActive_DeletedAt`
allows only an active event with no `DeletedAt` or an inactive one with one, so
the two cannot disagree; the application decides on `IsActive` alone.
Nothing else is written: the event's registrations, co-hosts and invitations
stay exactly as they were. A deleted event is treated as nonexistent at the
data layer, which is what makes it nonexistent everywhere above it:

- **Every statement that reads an event row filters `IsActive = 1`** — the
  board list, the single-event read, the seat claim's locked read and the bare
  event-row lock, all in [lib/data/events.ts](../lib/data/events.ts) — **and
  so does every read of the invite rows**, or a revoked invitation would count
  again. Pages and
  routes therefore give a deleted event the same 404 as a missing one, admins
  included; the seat protocol and the invitation writes see it as gone.
  **A new read of either table must carry the same filter**
  (`check:soft-delete` looks for it). The co-host and registration lists the
  board loads need no event filter of their own, because their rows are only
  ever attached to events that came through the filtered read.
- **Neither column reaches `EventRecord`.** There is no "deleted" status and
  no domain field; a deleted event is simply absent.
- **Writes refuse a deleted event as well as reads.** `updateEvent` requires
  `IsActive = 1` in its predicate; the registration update requires a live
  parent in the same statement; and every write that touches an event's
  registrations takes the event-row lock first — see "Seat-taking and
  concurrency".
- **Nothing restores an event or purges anything.**

**Three things hold this, and none is enough alone.** The application has no
statement that deletes. `check:tsql` refuses one written into the repository,
with the gaps [its contract](../docs/sql-server-2008r2-compatibility.md) lists
under "DELETION". A login without the `DELETE` permission is the only one that
binds SQL from outside this repository; it is the organization's to set
([docs/deployment.md](../docs/deployment.md) B2).

**Schema and build go together.** Migration `0006` sets `IsActive = 0` on the
events already deleted and changes no other row. A build older than it must
never run against a migrated database: it counts revoked invitations as
standing, its revoke physically deletes the row, and its delete fails on the
CHECK. A newer build cannot read an unmigrated one.

Cancelling and deleting are different things: a cancelled event is a live
event in its terminal `cancelled` status, still visible to whoever could see
it; a deleted event is visible to nobody.

**Read consistency.** An event is assembled from its row plus its co-host and
invite rows, read by separate statements, and a board is assembled from separate
event, user and registration reads. Each read sees committed data, but the
stitched aggregate is **not** a database-wide snapshot, so a concurrent change
can briefly show a mix of committed moments. The product accepts that for
rendering. It matters for writes in four different ways:

- **Capacity-sensitive writes** — taking a place, approving one, restoring a
  removed attendee — re-derive their decision inside the seat protocol, under
  the event-row lock, from state re-read there.
- **Invitation writes** — inviting and revoking — are not capacity-sensitive,
  but they re-derive their decision too: under the same event-row lock, from
  the event and invite list re-read there. See "Managing invitations" below.
- **Registration transitions** — withdrawing, rejecting, removing an attendee
  — authorise from the request's own pre-write read
  (`getEventDetailForViewer`), then write inside a short transaction that takes
  the event-row lock first and guards the row with an expected-status
  compare-and-set. They re-run no rule under the lock: the lock is there to
  order them against a soft delete of the event (C5).
- **Every other write** — editing, publishing, cancelling, deleting —
  authorises from the request's own pre-write read, and guards the transition
  itself, where there is one, with an expected-status compare-and-set on the
  event row, which also requires the event not to be deleted.

The mixed-moment window is narrow today. No product route writes co-host rows
on their own. Invite rows are written one person at a time by the invitation
routes, and only under the event-row lock, so a write that reads the list under
that lock sees a stable one — but a page render takes no lock, and can still
read a list that is changing. `db.events.update` cannot write either list: the
patch type has no such field. Do not treat a
loaded aggregate as though it were a stable snapshot or a lock.

**Errors.** In the application, one driver failure is a domain outcome, in two
places: a duplicate key in the seat claim, which the product already words as
"you already have a place", and a duplicate key on an invite row, which is
answered as "already invited". Every other driver failure — deadlock victims
(1205) included — propagates to `withErrorHandling` as a server error. The CLIs report their own
failures separately. Why a deadlock is deliberately not mapped:
[lib/data/errors.ts](../lib/data/errors.ts).

**Audit log.** User actions and page views go to `dbo.Events_AuditLog`
(migration 0004): one row per request, joined to the application log by the
request id.
- [lib/audit.ts](../lib/audit.ts) defines what a row may hold and the write
  policy. It has no database dependency, so `check:logging` tests it.
- `insertAudit` in [lib/data/audit.ts](../lib/data/audit.ts) is the one
  statement. It is an INSERT on the pool, never inside a business transaction.
- `db.audit.record` joins the two.
- `getCurrentUser()` records the actor in the request context (`noteActor`).
  A refused session records no actor: an API row is `denied`, 401, with the
  reason code; a refused page's row is the same (M13 S2) — see "Sessions and
  sign-in".
- **API actions (S4).** The 14 mutating handlers declare their operation where
  they are exported -- `withErrorHandling(handler, { audit: "event.publish" })`
  -- and `withErrorHandling` does the rest after the handler settles: it builds
  the response exactly as before, derives the row (outcome from the status,
  event and subject ids from the route parameters, actor from the request
  context, reason from the thrown `ApiError`'s internal `reason` or its `code`),
  awaits `db.audit.record`, and only then returns the response. A handler adds
  only two notes: `noteCommitted()` straight after its data call succeeds (a
  failure after that is `post_commit_error`), and `noteAuditEventId()` in
  `POST /api/events`. The session routes declare nothing and write no row.
  `ApiError.reason` never reaches a response.
- **Page views (S5).** The board, an event's detail page and the create form
  start with `const audit = await beginPageAudit(op)` from
  [lib/pageAudit.ts](../lib/pageAudit.ts). It reads the request id and the
  prefetch headers during the render, gives the render's request context
  that id (so a line logged later in the render carries it), keeps the
  context object for the actor, and registers an `after()` callback whose outcome
  starts as `error`; the page states `success`, `notFound()` or `denied()`
  before it renders or 404s. The row is written after the response, one per
  render, none for a prefetch. Nothing else -- `AppShell`, the `/` redirect,
  the not-found page, `/unauthorized`, `/server-error`, the proxy's redirect
  -- writes a row.

The table is append-only by convention, enforced on application SQL by
`check:tsql`. It has no foreign keys, and nothing clears it.
Why, and the write policy: [dec_log.md](dec_log.md) (2026-11-15).

**When a row can be missing.** The audit log is not a complete record; a row
is lost when:

- the write fails or misses its deadline with no retry left -- the
  `audit.write_failed` line, which omits the actor, is then the only trace
  (2026-11-15, S3);
- the process dies between an API action's commit and its audit write;
- the process is killed outright (SIGKILL, a crash) before a page view's
  `after()` write runs. Whether a graceful stop always lets an in-flight write
  finish is not verified (2026-11-17).

And a page row can say `success` although a child component then failed: the
`next.request_error` line with the same request id records that (2026-11-16,
D-S5-3).

**Application log.** Technical failures, not user actions, go to the
application log in [lib/log.ts](../lib/log.ts): one line each on stdout/stderr,
where PM2 collects them. The log takes only allowlisted fields and passes every
string through the connection-string redactor. [proxy.ts](../proxy.ts) gives
every request except static files a server-chosen `X-Request-Id`.
Each failure is logged once, where its cause is known:

- `withErrorHandling` covers the API;
- `lib/data/client.ts` covers pool and rollback failures;
- `lib/services/` covers mail;
- [instrumentation.ts](../instrumentation.ts) covers errors Next itself catches
  (page renders) and process start.

Next prints those page errors to stderr itself, unredacted, before the hook
runs. That is an accepted residual risk, recorded in
[dec_log.md](dec_log.md) (2026-11-12).

### API layer — `app/api/`

Route handlers — the default in [CLAUDE.md](../CLAUDE.md), and so far the
only kind — so the authorisation boundary is one obvious layer. Every
handler is wrapped in `withErrorHandling`, reads bodies with `readJson`,
throws `ApiError` for anything the caller got wrong, and returns a plain
object on success. Client code always goes through `fetchJson`, which
unwraps the payload and throws the server's message — as a `RequestError`,
an ordinary `Error` that also carries the HTTP status, for the caller that has
to tell a stale page (4xx) from a failed service behind the route (5xx).
[app/api/session/route.ts](../app/api/session/route.ts) is the worked example to
copy for the house style. The shared helpers are in [lib/api.ts](../lib/api.ts),
which Client Components also import. The server-only wrapper,
`withErrorHandling`, is in [lib/apiHandler.ts](../lib/apiHandler.ts), with the
list of route patterns the log names routes by. A new route needs a line in that
list, and `npm run check:logging` fails until it has one. A new *mutating*
handler also needs an audit operation (`{ audit: ... }`, added to the union in
`lib/audit.ts`), a reason on each refusal it throws, and `noteCommitted()` after
its write; `check:logging` holds the 14 existing ones to the approved list.

**Methods.** Reads are `GET`, editing an event is `PATCH`, and every other
change is a `POST`. Deleting an event, withdrawing and revoking an invitation
were HTTP `DELETE` until the organization's front end answered all three with
405; they are now `POST` to `/delete`, `/withdraw` and `/revoke`. Only the
method and path changed: who may do it, what it writes, the locking and the
audit operation names (`event.delete`, `registration.withdraw`,
`invitation.revoke`) are the same, so audit rows from before read the same way.
`PATCH` stayed because it works there.

**Every `POST` declares JSON.** `withErrorHandling` refuses a `POST` whose
`Content-Type` is not `application/json` (any case, with or without
parameters) with 415 `unsupported_media_type`, before the handler runs: no
session is read and nothing is written but the audit row, which has no actor.
It asks for the header, not for a body, so a bodyless action needs it too;
`fetchJson` always sends it. `GET` and `PATCH` are not checked.

It is one layer against forged requests, not a complete CSRF defence. A form on
another page cannot set that header, and a script on another origin can only
after a CORS preflight, which nothing here grants. `SameSite=Lax` already keeps
the session cookie off a cross-*site* `POST`; the header covers what `Lax` does
not, a page on another origin of the same site. Neither helps against a script
running on the board's own origin, and both assume that the front end adds no
permissive CORS headers. The session and permission checks are what authorise.

For a handler that has to **authorise** before it writes, the example is
[app/api/events/\[id\]/registrations/route.ts](../app/api/events/[id]/registrations/route.ts).
It answers none of the three questions itself — identity, visibility and the
registration rules all come from the shared modules the pages use — so the only
logic that lives in the route is turning that answer into a status code. See
"Registering" below.

### Component layers — `components/`

- `ui/` — generic primitives that know nothing about events. Import from the
  barrel: [components/ui/index.ts](../components/ui/index.ts).
- `events/` — anything that understands the domain: `EventCard`, `EventGrid`,
  `BoardFilters`, `BoardSectionNav`, `RegistrationPanel`, `RegistrationActions`,
  `EventForm`,
  `HostEventActions`, `ApprovalQueue`, `RequestDecisionActions`,
  `AttendeeList`, `AttendeeActions`, `InvitationList`, `InvitationActions`,
  `ShareEventActions` (`ShareMenu` and its email dialog), and the
  `EventMeta` family (`DateBlock`, `AccessBadge`, `EventStatusBadge`,
  `RegistrationBadge`, `ViewerRegistrationBadge`, `EventMetaLine`,
  `EventMetaDetails`, `CapacityMeter`), and `EventBackdrop`, the
  application's decorative illustration, rendered by the two page frames.
- `layout/` — the app frame: `AppShell` (the navigation rail, or the top bar on a
  narrow screen), `RailLink`, `PersonaSwitcher` (development only) and
  `CurrentUser` (its read-only replacement elsewhere, announced once at every
  width from one `srOnly` line, "מחובר/ת בתור" with the name and role, while
  the avatar and the visible text are `aria-hidden`); and, for pages with no
  session, `StandalonePage`, `NotFoundContent` and `PersonaPicker` (the
  development recovery on `/unauthorized`).

`EventCard` renders only what it is passed — deriving counts, attendees and the
viewer's own status is the caller's job. Check these three directories before
building anything new; it probably already exists.

**One choice, two modes.** `SegmentedControl` and `Chip` each come in a
**link** mode, for a choice that lives in the URL — the board's access and
category filters, marked with `aria-current` — and a **radio** mode, for a
choice in a form: a visually hidden native radio inside each segment or chip,
so the browser supplies the keyboard (one tab stop per group, the arrow keys
in the reading direction) and submits the checked value under its `name`.
A set of radios is not one control, so it sits in a `Field` with `group`, a
`<fieldset>` whose `<legend>` names it, rather than in `Field`'s usual
`<label>`. That fieldset is also the set's `role="radiogroup"`, and carries
`aria-invalid` while the field has an error, so the one group a screen reader
meets has both the name and the state; the segment track and the chip row
inside it are only layout. Each radio points at the field's hint or error
through `messageId`. The event form is the radio modes' only user.
`group="fields"` is the same fieldset without the radios' role, for a value
made of several controls: the date and time picker. Its message line keeps its
place while it is blank, because a date is judged as focus leaves it, in the
middle of a press on something else.

**The sliding choice.** In both modes the segmented control's navy pill is
[components/ui/SegmentIndicator.tsx](../components/ui/SegmentIndicator.tsx),
an `aria-hidden` client piece inside the track, which slides it to a new
choice over `--transition-base`. It measures the chosen option, since the
options are not always equal — the board's links are as wide as their labels
and sit two by two on a phone, the form's stack into a column — and a measured
position is right in either reading direction. Only a change of choice slides;
a resize, a breakpoint or the web font arriving puts it straight in place —
except while a slide is under way, when a resize that comes with the choice
(a section link turning heavier) moves where the slide is heading instead of
cutting it short. Until it has placed itself — before hydration, or without
JavaScript — the chosen option draws its own background, and the track's
`data-indicator` then hands that over, so there are never two.
`SegmentedControl` itself stays renderable from a Server Component. Reduced
motion is the global rule's.

`SegmentIndicator` only measures; what it draws is the caller's CSS. The
board's section navigation, `BoardSectionNav`, uses the same piece for the
navy underline under the current section, in its own `<nav>`, from its own
stylesheet — the links and their semantics are unchanged.

### Styling layer — `app/styles/tokens.css`

Every colour, space, radius, shadow and type size is a token, defined for light
and dark (via `prefers-color-scheme` and a `data-theme` attribute). Components
each have one `.module.css` beside them. The rules governing all of this are in
[CLAUDE.md](../CLAUDE.md). Rules that depend on reading direction have their own
conventions, in the next section.

An event's colour comes from its **category**: `tokens.css` maps each category
to one tone of the tinted scale (`--category-<category>-bg|fg|dot`), and
`categoryToneClass()` in `components/events/EventMeta.tsx` applies it. It tints
the board card's date tile and category label and the category filter's dots.
`EventRecord.accent` is still stored and still assigned on creation, but
nothing renders it any more. Why: [dec_log.md](dec_log.md).

### Language and direction — Hebrew, RTL

The product UI is Hebrew and the document is right-to-left.
[app/layout.tsx](../app/layout.tsx) sets `lang="he"` and `dir="rtl"` once on
`<html>`, and that is the only place a layout direction is declared outright: no
component hardcodes `dir="rtl"` or `dir="ltr"` of its own, and no layout is
mirrored by hand. The one `dir` a component may carry is `dir="auto"` on
free-form content, which delegates the decision to the content rather than
overriding the document — see "Free-form content" below. It is not an exception
to the convention; it is part of it. Email is not part of this document at all:
it is a separate rendering target that declares its own direction — see
"Email" below.

Rubik is the interface font, with Hebrew *and* Latin (and Latin Extended)
coverage, first in `--font-sans`, with only system faces behind it, so Latin
inside a Hebrew sentence keeps the same face. Geist Mono is loaded for
monospaced text alone (`code`, `kbd`, `pre`). Both are committed in
[app/fonts/](../app/fonts/README.md) — Google Fonts' own web subsets, with
their OFL licences — and loaded by `next/font/local` in
[app/fonts/fonts.ts](../app/fonts/fonts.ts), so a build needs no internet
access (M13 final review R2; the organization's network has none).

The seeded fixtures in [lib/seed.ts](../lib/seed.ts) are deliberately not
translated — their titles, names and venues are still English. That is what
makes the mixed-direction handling below load-bearing rather than theoretical.

**Presentation changed; the domain did not.** Every stored value, union member,
URL query value and `ApiError` `code` keeps its English identifier —
`open`/`approval`/`invite`, `draft`/`published`/`cancelled`,
`going`/`pending`/`rejected`, the categories, the roles, `not_found`,
`forbidden`. Hebrew lives only in the display layer:
[lib/labels.ts](../lib/labels.ts) maps each value to its word, the board's
`<option value>` is still the enum member so the query string stays English, and
only an `ApiError`'s `message` is Hebrew. Do not translate an internal value
because a screen shows it in Hebrew.

**Where the words are.** [lib/labels.ts](../lib/labels.ts) owns the product's
vocabulary, and the localization moved into it the strings the product UI had
been typing into JSX — the app frame, the nav, the document title, the UI kit's
own "close" and "loading", and the API's generic refusals. Import from there
rather than writing a string into a component. The one part with its own home is
[lib/date.ts](../lib/date.ts), which owns the wording of dates and relative
days. It imports nothing.

The domain maps are typed against their unions (`Record<EventAccess, string>`
and so on), so a new access mode, status or category is a **compile error** until
its Hebrew label exists. That is the guarantee that the display layer cannot
quietly fall behind the domain, and it is the reason a new domain value is added
in `lib/types.ts` and `lib/labels.ts` together.

`lib/labels.ts` is a vocabulary file, not a locale bundle. The app is
single-locale: one Hebrew UI, with `he-IL` and `dir="rtl"` static, no runtime
language switch and no i18n framework or message-catalog layer anywhere in the
dependencies. That is what the product currently asks for rather than a
prohibition — but nothing here is a translation system yet, so do not write code
that assumes one.

**Counted phrases go through a helper.** Hebrew inflects one and two separately
from everything above them, so there is no equivalent of `${n} events`. Every
counted phrase is built by a small function — for example `eventCount`,
`attendeeCount`, `placeCount`, `dayCount`. A new counted string
adds one of those rather than interpolating a number in front of a noun.

**Dates.** The locale is pinned to `he-IL` — still a literal, and still to stop
the server and the browser disagreeing; the header in
[lib/date.ts](../lib/date.ts) explains why. A time *range* is wrapped in
U+2066/U+2069 isolates, because an RTL paragraph otherwise resolves the neutral
dash to the paragraph direction and renders the range end-first.

**Every date shown is Jerusalem's.** One `TIME_ZONE` in
[lib/date.ts](../lib/date.ts) decides the calendar day, date and time on the
screens and in the email, and the day the relative labels ("היום", "מחר")
count from; neither the server's own zone nor the browser's decides any of them.
The event form reads and writes the same zone ("Dates" under managing an event).
`npm run check:dates` holds this in five zones.

**An event over several days** is one whose start and end fall on different
Jerusalem days (`isSameDay`), however short it is.

| Surface | Same day | Several days |
| --- | --- | --- |
| Board card | clock icon, `formatTimeRange` | calendar icon, `formatDateRange`: dates, no times |
| Detail page | `formatDateLong`, then the time range and relative day | "התחלה" and "סיום", each `formatDateTime`, then the relative day |
| Email | "תאריך" and "שעה" | "התחלה" and "סיום", each `formatDateTime` |

The date tile always shows the start day. No screen shows a duration.

**Logical CSS, not mirrored CSS.** Direction-sensitive rules use
`margin-inline-start`, `padding-inline-start`, `border-inline-start`,
`inset-inline-end` and `text-align: start`, so `dir` alone mirrors the app.
Rules that are not direction-sensitive are left alone — `Button`'s spinner keeps
`border-right-color`, because a rotating shape has no reading direction. Do not
mechanically reverse a layout that does not depend on direction. Directional
glyphs are *not* mirrored by `dir` and are authored for the reading
direction: the breadcrumb trail's separator is the `chevronLeft` icon, pointing
onward in RTL.

**Free-form content takes its own direction.** Anything a person wrote — an
event's title, summary, description, venue, address or link, a person's name or
job title, a request's message — is rendered with `dir="auto"`, and the
free-text inputs in `EventForm` carry it too. The structured controls (the
dates, the capacity, the pickers) do not.

**Free-form content can be one long word.** Nothing stops a title or a name
being typed without spaces, and such text must never widen the page. Where it
is shown whole — the detail page's title, summary and description, and a
checkbox label such as a name in the invite or share picker — it carries
`overflow-wrap: anywhere`; the board card's two-line title and summary carry it
too, so the clamp's ellipsis can appear. A person's name and job title in
`Person` stay on one line and truncate, capped at their column with
`max-width: 100%`, and the name carries a `title` with the full text.

`dir="auto"` sets the computed `direction` of the element it is placed on, and
`direction` governs the inline alignment of everything inside that element. That
is true of any container, not only a flex or grid one. So put it on **the text
run itself, rather than on a wrapper that lays out several independent lines or
items**: on a wrapper, one Latin value changes the direction context for its
siblings too, and they all align away from the document's start edge. That is
what pulled `LocationDetails`'s venue and address away from their icon.

Placement is not the only failure. Even with `dir="auto"` correctly on the text
runs, flex sizing can misplace them: a stretched column makes the short line as
wide as the long one, and a Latin value then sits at the far end of that box
rather than beside what it belongs to. A column of text next to an avatar or an
icon therefore shrink-wraps its children (`align-items: flex-start`) instead of
stretching them. When something looks wrongly spaced in RTL, the two questions
are "is `dir="auto"` on the run or on a wrapper?" and "is the box wider than its
text?".

**Typecheck, lint and build catch none of this.** A misplaced `dir="auto"` and a
stretched box both compile perfectly. Anything touching free-form text or
direction-sensitive layout is checked by looking at it, with both a Hebrew and a
Latin value in the same field — the seeded fixtures are English while the chrome
is Hebrew, so the mixed case is the one the app shows by default and costs
nothing to exercise.

### Email — `emails/`, `lib/emails/`, `lib/services/`

Added by M10 for sharing an event. Email is rendered and sent on the server;
`lib/services/` is marked `server-only`. Three parts with separate jobs:

- **Presentation** — [emails/](../emails/). `BaseEmail/` is the shell every
  email is rendered in, adapted from the organization's reference email
  implementation; `eventShareEmail.tsx` is the one template. They are React
  Email components rendered to HTML on the server, not pages, and they build no
  URL and read no environment.
- **Content** — [lib/emails/](../lib/emails/). `toEventShareEmailContent()`
  builds one content object, and both the HTML template and the plain-text
  part (`buildEventShareEmailText()`) are made from it, so the two cannot say
  different things.
- **Delivery** — [lib/services/](../lib/services/). `sendMail()` in
  `emailService.ts` is the organization's transport: one JSON `POST` to
  `${MAIL_SERVICE_URL}/sendMail` with the sender, recipients, subject and both
  parts, a caller-supplied timeout, and every expected failure *returned* as a
  result rather than thrown. **The recipient goes in `bcc`; `to` and `cc` are
  always empty** — an organizational requirement ([dec_log.md](dec_log.md),
  2026-12-28). A share is one request per person, so `bcc` holds one address.
  The `to` that `sendMail()` takes from its caller names who should receive the
  message, not the field that carries them. The sender is the Events Board system, read from
  configuration on every send with no default. `sendEventShareEmail()` in
  `lib/services/emails/sendEventShareEmail.ts` checks the recipient address,
  renders, and hands both parts to `sendMail()`. Neither decides who may send
  or receive — that is the route's, below.
- **Recipient override (M16 S1)** —
  [lib/emails/recipientOverride.ts](../lib/emails/recipientOverride.ts) reads
  `EVENTS_MAIL_RECIPIENT_OVERRIDE`: absent or empty is off; exactly one plain
  address is active; anything else (a list, a display name, only whitespace,
  a malformed address) is invalid. `sendMail()` applies it as the one
  exception to "nothing here decides to whom": active replaces the recipient
  with that address, in `bcc` like any other, and invalid refuses the send
  (`recipient_override_invalid`) before the request. It runs after every permission and
  eligibility check, so it grants nothing. The result's `redirected` flag
  reaches `shareEvent`, which calls `noteMailRedirected()`, and the audit row
  of the send gets `Metadata.mailRedirected: true` while its subject stays
  the person chosen. The address is never logged, audited or returned;
  `instrumentation.ts` logs only its state at start-up.

**Email is a separate rendering target**, built for Outlook 2016, which renders
HTML with Word's engine. That is why the templates are nested tables with inline
style objects of literal hex colours and pixel sizes, not tokens and CSS
Modules — the exception [CLAUDE.md](../CLAUDE.md) scopes to `emails/` — and why
images are `data:` URIs in `emails/images/`, generated by
[scripts/base64convertor.mts](../scripts/base64convertor.mts). The message is
Hebrew: `BaseEmail` declares `lang="he"` and `dir="rtl"` on `<Html>` and again
on its header tables, and the printed URL carries `dir="ltr"` — declarations of
the email's own, which the app's "no component hardcodes `dir`" convention above
does not govern. Its dates come from [lib/date.ts](../lib/date.ts), in Jerusalem
time like the screens': `isSameDay` and `formatDateTime` are shared with them,
while `formatEmailDate` and `formatEmailTimeRange` are the email's own. The
rules for each are
in the headers of `emails/BaseEmail/BaseEmail.tsx` and
`emails/BaseEmail/BaseEmailStyles.ts`.

**The look is M11's on the organization's structure** (M11 PR 5): a compact
navy header with the header label and the logo, a separate card that `BaseEmail`
opens with the email's `title` above a divider, and a footer line under the
card. The colours are the M11 tokens' values written as literals. Rounded
corners are progressive enhancement, square in Outlook. A cancelled event's
email says "האירוע הזה בוטל." at the end of its opening line, which is in the
HTML, the plain text and the inbox preview alike; the subject and the layout are the
same as any other's, and an event that is over gets no wording of its own.
The one `<style>` block
adds a narrow-screen media query to the MSO resets. Its `em-*` classes only
override values that are already inline, so a client that ignores it shows the
620px layout. The event-share email has no access note for any access mode,
in the HTML or in the plain text. Its "when" is a list of labelled rows built
once by `toEventShareEmailContent()` and printed as is by both parts: a
same-day event shows "תאריך" and "שעה", and an event that ends on a later
calendar day in Jerusalem shows "התחלה" and "סיום", each a full date and time.
Two spaces are kept for the organization's Outlook, where the owner has seen
both display correctly: the same-day range carries an RLM after the start time,
and a longer event's rows have a plain space before the time instead of
`formatDateTime()`'s no-break one, which that Outlook showed as no gap. Why it
loses them is not established. The comments in [lib/date.ts](../lib/date.ts) and
[eventShareEmailContent.ts](../lib/emails/eventShareEmailContent.ts) explain
each.

`npm run email:preview` serves the templates locally; see
[u_environment.md](u_environment.md).

## The derived layer — `lib/permissions.ts` and `lib/events.ts`

Between the store and the screens sit two modules with deliberately different
jobs. The split is what keeps authorisation reviewable in one place.

### Permission rules — `lib/permissions.ts`

`canViewEvent()`, `canManageEvent()`, `canCreateEvent()`,
`getRegistrationAvailability()`, `getRequestDecisionAvailability()`,
`getCancellationAvailability()`, `getAttendeeRemovalAvailability()`,
`getAttendeeRestoreAvailability()`, `getInvitationListAvailability()`,
`getInvitationAvailability()`, `getInvitationRevocationAvailability()` and
`getSharingAvailability()` are the single implementation of twelve separate
questions — may this person see the event, may they manage it, may they create
one at all, may they take a place at it, what may a host decide about somebody
else's request, may the event be cancelled right now, may a host take this
confirmed place back, may a host give this removed one back, may anybody be
added to the invite list right now, may this person be, may this person's
invitation be revoked, and may the event be shared right now — called from both
pages and route handlers so no two callers can drift apart.

Beside them sit the schedule rules: `getScheduleLocks()` (which of this
event's two dates may no longer change) and `checkEventSchedule()` (may it be
written with
these dates), with `isStartInFuture()` as the one piece the form mirrors. Unlike
the rest they take `now` from the caller instead of reading the clock, so a
request decides against a single reading — see "Managing events" below.

Nine of the twelve take something other than (event, viewer). `canCreateEvent()`
takes only a user: creation is role-based, because there is no event yet to be
a host of. The other eight take no *actor*: *whether* the actor may decide,
cancel, remove, restore, invite, revoke or share is `canManageEvent()`, and
every host gets the same answer about a given row or event, so folding the two
together would give one rule two reasons to say no.
`getRequestDecisionAvailability()`, `getCancellationAvailability()` and
`getAttendeeRestoreAvailability()` take no user at all, which is what lets the
seat protocol re-run the decision and restore rules inside its transaction;
`getInvitationListAvailability()` and `getSharingAvailability()` take none
either, being about the event alone. `getAttendeeRemovalAvailability()`
and `getInvitationAvailability()` do take a user — the *target* — because
someone who may manage the event is neither removable this way nor a
meaningful invitee. `getInvitationRevocationAvailability()` takes only the
target's id: nothing about who they are decides it, only whether they are on
the list. The invitation writes re-run their rules under the event-row lock,
just as the seat protocol re-runs its own.

They are **synchronous, with no store and no session**: the caller resolves the
viewer through `getCurrentUser()` and passes it in along with any counts, which
keeps the trusted-identity boundary at [lib/session.ts](../lib/session.ts)
rather than spreading it. The one impurity is the clock — availability asks
`hasEnded()` in [lib/date.ts](../lib/date.ts), which is true from the end
itself onwards.

The rules themselves are specified in [TASKS.md](../TASKS.md) §4, which is
authoritative and is not restated here or in the module.

### Context derivation — `lib/events.ts`

**Server only.** Builds the context declared in
[lib/types.ts](../lib/types.ts) — the event plus hosts, counts, the viewer's own
registration and whether they may manage it — for a whole board of events, and
for a single one with its attendees.

The ordering is the point: **visibility is applied before any context is
derived**, so an event the viewer may not see never reaches a page or a payload
at all. This is the never-leak constraint in [TASKS.md](../TASKS.md) §1, which
M2 extended from the board to a single event, enforced structurally rather than
by remembering to filter.

The single-event loader returns **`null` for an event that is missing and for one
the viewer may not see alike**, and leaves the response to its caller. That is
what lets a page answer with a 404 while a route handler answers with an API
error, from one authorisation decision. Why: [dec_log.md](dec_log.md).
That visibility gate is `getEventForViewer()`, which returns the event alone,
or `null`; the detail loader goes through it, and so does a route that needs
only the event — the share-email route — so neither loads context it would
throw away, and the two cannot disagree about who sees what.

```
page (server) → getCurrentUser() → lib/events → canViewEvent() → lib/db
                                              ↓
                                   context, or null
```

### The board — `/events`

Server-rendered end to end: the data, the filtering, the sections and the URL
state are all decided on the server, and no board data reaches client code.
It asks `lib/events.ts` for what the viewer may see, then filters that already-authorised set and sorts it
into three sections: **upcoming** (not over, so ongoing events too, earliest
start first), **cancelled** (the ones not over in the same order, then the ones
that are, latest start first) and **past** (over, latest start first).
Cancelled is grouping only: every cancelled event the viewer may see is still
there. The end is the boundary, as it is for closing registration, and one
clock reading sorts the whole page, so no event can fall between two sections
or into both. Nothing moves by itself: an event changes section at the next
navigation or refresh.

Above the title, [components/events/BoardGreeting.tsx](../components/events/BoardGreeting.tsx)
greets the viewer by the first word of the session's display name and the part of
the day in Jerusalem (`partOfDay` in [lib/date.ts](../lib/date.ts)), computed on the
server at each render, with no timer and no lookup; the backdrop's invitation
tokens add its height (`--backdrop-greeting-offset`).

From 761px the greeting, the title and the count are centred on the content
column, by `PageHeader`'s opt-in `centerGroup`, which only the board passes; the
new-event button stays at the end. The two filters are centred on the same line
by [BoardFilters.module.css](../components/events/BoardFilters.module.css): each
row is a grid whose outer columns are equal, with the label at the inner edge of
the first and the clear link at the inner edge of the last. Those columns are
never narrower than `--space-16`, which holds the clear link, so it comes and
goes without moving the chips. At phone width both keep their start alignment.

Only the selected section's cards are rendered. The section navigation,
[components/events/BoardSectionNav.tsx](../components/events/BoardSectionNav.tsx),
always shows all three with their counts, a zero included. The counts are
computed on the server from the filtered, authorised set, so a count — like a
card — can never reveal an event the viewer cannot see. Cards in the cancelled
and past sections are not dimmed; their pills carry the state.

The board's state is in the URL: `category`, `access` and `section`
(`cancelled` or `past`; upcoming is the default). The query string can only
narrow what the viewer was already allowed to see — never widen it.
[lib/board.ts](../lib/board.ts) parses it (anything unknown, empty or repeated
is the default) and builds each state's one canonical URL — parameters in that
order, defaults omitted, so the unfiltered upcoming board is plain `/events`.
[components/events/BoardFilters.tsx](../components/events/BoardFilters.tsx) and
the section navigation are links built from the whole current state, so
changing a filter keeps the section, changing the section keeps the filters,
and clearing the filters keeps the section. Every one of these links replaces
the history entry and keeps the scroll position; only restoring focus (below)
may move it, and only on a screen too short to show the section navigation.

An empty section explains itself: under filters, it offers the other sections
that have matches, with their counts, and clearing the filters; without
filters, an empty cancelled or past section offers the way back to upcoming
when upcoming has events. When nothing matches in any section — or the viewer
can see nothing at all — one board-level empty state replaces them.

**Two client pieces, for navigation only.** Neither filters, fetches nor
decides anything about the board's data; the links inside both are rendered by
the server as before.

- [components/ui/QueuedNavigation.tsx](../components/ui/QueuedNavigation.tsx)
  wraps the filters, the section navigation and the section. Each link's
  `href` is built from the state the page was rendered with, so a second click
  before the first navigation commits would follow an outdated link and undo
  the first choice. While a navigation to `/events` is pending it holds
  further board-link clicks, in order, and replays each on its link once the
  page has re-rendered, when that `href` is current. That needs a lasting link
  to keep its element across the navigation, so board links are keyed by what
  they stand for — an access option by its value, a chip by its category, a
  section by its name — never by their `href`. A held link that is gone
  by then — a jump out of an empty section, a clear link — is replayed through
  a remaining link with the same `data-nav-intent` (`lib/board.ts`): a section
  through that section's link, a clear through any clear link still shown, or
  not at all once no filters are left. Event cards and other routes are not
  held, and a navigation that has not committed after ten seconds no longer
  holds anything. Links carry the public prefix and the page's location does
  not, so it compares them as app paths.
- [components/ui/FocusRestoringNav.tsx](../components/ui/FocusRestoringNav.tsx)
  is the section navigation's `<nav>`. Those empty-state links and the filters'
  clear link navigate to a board on which they no longer exist, which would
  drop focus to the document body. After the board's URL changes, and only if
  focus was dropped, it moves focus to the current section's link — without
  the browser's default scroll, then scrolling only as far as it takes to
  bring the link into view if it is off-screen. On a narrow screen, where the
  shell's bar is pinned to the top, the section links' `scroll-margin` of the
  bar's height plus `--space-2` keeps the link and its focus ring below the
  bar. It holds no state and never takes focus on first render or from an
  element that still has it.

The access filter's sliding pill and the section navigation's sliding
underline (see "The sliding choice") are client code too, but presentation
only. Each follows the server-rendered `aria-current`, so it moves when a
navigation commits — with the results, never ahead of them — and a click
`QueuedNavigation` holds moves it only once replayed. The cards and the
section's content are not animated.

**The illustration.** Behind every page is a decorative drawing of an
invitation and of planning an event:
[components/events/EventBackdrop.tsx](../components/events/EventBackdrop.tsx),
a Server Component of static inline SVG that reads no data, so it can reveal
nothing. The two page frames, `AppShell` and `StandalonePage`, render it once
each, and no page does. It covers the frame's `<main>`, which is positioned for
it but is not a stacking context, at `z-index: -1`, and it lines its art up with the
content column through the shell's `--shell-padding-*` tokens. It is hidden from
assistive technology, ignores the pointer, and is hidden in forced colours and
in print. At phone width it becomes one small mark in the corner above the
page action, and is left out on a page with breadcrumbs, which run through that
corner: `PageHeader` marks its trail `data-breadcrumbs`, and the stylesheet
looks for it. A translucent tint laid straight on the page needs the page's
colour under it, as the cancelled notice and the form's error have, or the
drawing shows through in dark.

Why the board works this way: [dec_log.md](dec_log.md).

### The detail screen — `/events/[id]`

Server-rendered, with its interactive parts pushed down to client leaves. It
resolves the viewer, asks `lib/events.ts` for that one event, and calls
`notFound()` when the answer is `null` — so a hidden event and a nonexistent one
are indistinguishable, which [TASKS.md](../TASKS.md) §4 requires. Nothing about
an event the viewer may not see is ever assembled, let alone rendered.

The page decides nothing itself. It calls `getRegistrationAvailability()` for the
viewer's state and consumes the `viewerCanManage` the loader already derived;
[components/events/RegistrationPanel.tsx](../components/events/RegistrationPanel.tsx)
is presentation only and stays a Server Component, and the host-only section is
gated on manageability and absent from the markup for everyone else — hiding it
in CSS would still ship it.

**The panel is led by its status.** A band across its top, tinted by where the
viewer stands, says it in words with the note under it; the attendance and the
action follow. The words are `registrationHeadline()` in
[lib/labels.ts](../lib/labels.ts): the viewer's own status, or "ההרשמה פתוחה" /
"ההרשמה סגורה" from the availability when they have none to show. The tint and
the icon come from the availability alone, so a closed panel is always neutral.
The band has a minimum height, `--registration-status-min-height`, that holds a
note of two lines: registering and withdrawing therefore change neither the
panel's height nor the button's place. It is a minimum, so a longer note makes
the band taller and is never cut. The panel is an ordinary `Card` with the `md`
elevation, and gives the card's own edge a stronger colour through
`--color-card-edge`.

**"מתקיים כעת".** The "מתי ואיפה" card has a short line that says how far off
the event is. While a published event is ongoing it says "מתקיים כעת" instead,
for events of one day or several. `eventTimingLabel()` in
[lib/date.ts](../lib/date.ts) decides, and leaves everything else to
`formatRelativeDay()`: an event before its start or after its end, a draft and
a cancelled event. It is a label at render time, not a badge or a status, and
changes at the next navigation or refresh.

**Attendance once nobody can join.** An event that is cancelled or over
(`hasEnded()`) shows attendance as a plain headcount —
`closedAttendanceLabel()` on the board card, never "full", "be the first" or
places left. On the detail page an event that is over shows that headcount in place
of the capacity meter. A cancelled event otherwise keeps its own detail-page
presentation: no meter and no headcount in the registration panel.
Presentation only — what is open or closed is still decided by
`lib/permissions.ts`.

**Attendance includes the hosts (C6).** Every count a screen shows — the card,
the meter, the headcount, the badge on "Who is going" — is `attendanceCount`:
the event's hosts plus everyone `going`. Since the organizer always counts, it
is never zero, so no screen has an empty-attendance state any more: no "be the
first", no "nobody has registered", no empty "Who is going". "Who is going"
lists the hosts first — organizer, then co-hosts — then everyone `going`, in
registration order.

**A host's panel is read-only (C6).** For a viewer who hosts the event —
`isHost()`, not whichever closure `getRegistrationAvailability()` happened to
report — the registration panel becomes a participation panel titled
"משתתפים": the attendance (the meter, or a headcount once the event is past or
cancelled), no status, no action, and no note — except on a draft,
cancelled or past event, which keeps a short line saying so, worded without
registration (`hostParticipationNote()` in [lib/labels.ts](../lib/labels.ts)).
Everyone else gets the registration panel.

**Layout (M11 PR 3).** Breadcrumbs — the board, then the event, then "edit" in
edit mode — replace the back link. The title and summary are centred on the
whole header, with the category above them and the badges below; `PageHeader`
does this under its opt-in `centerTitle`, which moves the actions up to the
category's line so they never take width from the title. Below the header,
the registration panel comes first in the document, so on a narrow screen it
follows the header directly; from 921px a two-column grid places it in a
sticky side column, with the main column's section cards — when and where,
about, hosts, then the host lists and who is going — beside it. The desktop
width is the shell's 1120px column, unchanged by M11.

**Edit mode (M11 PR 4).** The header keeps the breadcrumbs, the category, a
centred title and the event-level badges (access, status), but not the
viewer's own registration badge — editing the event is not about where the
viewer stands — and has no description and no host actions. The form takes
the place of both columns; see "Managing events" below.

**The viewer's own status.** Where the viewer stands is a badge on their board
card and in the detail header, `ViewerRegistrationBadge`, and the headline of the
registration panel. Both ask `viewerFacingStatus()` in
[lib/labels.ts](../lib/labels.ts), which leaves out `removed` and `rejected`
in any event state. Those are a host's past decision, and next to a closed
panel they would read as its reason; the panel's action and note say what the
viewer can do. Presentation only: the stored status, availability and every
rule are unchanged, and host views — the queue, the removed group, the
invitation list — show every status through `RegistrationBadge`.

There are four host-only surfaces on the page, and they sit apart on purpose.
The **header actions** (`HostEventActions`, in `PageHeader`'s actions slot)
are the event's own: Publish for a draft, an Edit link, a Share menu — copy
the link and email it, or a disabled item whose note says why sharing is
closed; see "Sharing events" below — and a More menu holding Cancel and
Delete, each still confirmed through its dialog. Share and More are
`ActionMenu`s from the kit: a menu button whose items are actions, opening
towards the trigger's roomier side and kept inside the screen. They are
absent in edit mode, where the form is the page. Cancel is offered only where
`getCancellationAvailability()` says so, the same rule the cancel route
applies. The **approval queue** is a section of the main column, above "Who is
going", because a request carries a person and a message and needs the width,
and because the queue is the part of the screen waiting on the host. The
**host's attendee list** is "Who is going" itself, served in a host's version:
the same section with a remove action beside each confirmed attendee the host
may currently remove, and the removed people in a group of their own — see
"Managing attendees" below. The **invitation list** sits below "Who is going"
in the main column: who may see the event comes after who is coming to it — see
"Managing invitations" below.

This one route serves both audiences and both modes: it is the attendee's screen,
the host's management screen, and — under `?edit=1` — the edit form. "Managing
events", "Deciding requests", "Managing attendees", "Managing invitations" and
"Sharing events" below describe that half.
Which controls a given viewer gets is manageability; current state is in
[s_status.md](s_status.md).

The registration call to action acts through a client leaf, described next.

### Registering — `/api/events/[id]/registrations`

The registration write path. `POST` registers or requests a place, `POST` to
`/withdraw` beneath it withdraws, and both concern **the caller's own**
registration and nobody else's.

The handler answers nothing itself. It takes the acting user from
`getCurrentUser()`, the event from `lib/events.ts` — which returns `null` for
missing and invisible alike, so both refuse identically and the API cannot
confirm a hidden event exists — and what the viewer may do from
`getRegistrationAvailability()`. All three are re-derived from the store on every
request, so a stale page, a re-enabled button or a hand-written `curl` all get
the same answer: **the API is authoritative, not the UI**. Nothing in the request
body influences who acts, what status results, or whether the action is allowed.

That availability check is what the caller's message is based on, and it refuses
early where it can — but it runs on the snapshot the request loaded. The write
goes through `db.registrations.claimSeat`, which asks the same rule again inside
the seat protocol, and **that** answer is the authoritative one: a request that
loses the race for the last seat is refused with the same words it would have
got by arriving a moment later. Withdrawing frees a place rather than taking
one, so it is not a seat claim: it is an expected-status transition that takes
the event-row lock first only to be ordered against a soft delete — a delete
that committed first makes it a 404 that writes nothing.

Registering yields `going`, or `pending` where the access mode is `approval` —
the mode decides, never the caller. A person has at most one registration per
event, so withdrawing **transitions the row to `cancelled` rather than deleting
it**, and registering again revives that same row; a revived row starts a new
cycle, so the previous cycle's decision fields and message are cleared. Nothing
here writes `waitlisted`.

**Hosts are refused (C6).** A host takes part by role and holds no
registration, so `getRegistrationAvailability()` closes with reason `host` for
anyone who hosts the event — after the draft, cancelled and ended closures,
which still say so to hosts, and before everything else. Registering, requesting
and withdrawing all answer 409 with that note. `claimSeat` re-runs the same rule
after it has locked the event row and read its hosts in the same transaction,
so the refusal does not depend on the snapshot the route loaded. An admin who
does not host the event is not a host and registers normally.

A `rejected` or `removed` row is revived the same way, but only while the
event's access is `open`; on `approval` and `invite` it stays closed and only a
host can bring the person back. While that exception applies, the panel offers
the ordinary register button, with no note and without the person's old
status badge (see "The viewer's own status" above); an open register or
request button carries no note at all (`registrationCtaCopy` in
[lib/labels.ts](../lib/labels.ts)), while the registered and closed states
keep theirs. A changed access mode registers nobody by itself.

```
RegistrationActions (client) → fetchJson → route handler
      ↓                                        ↓
  toast + router.refresh()          getCurrentUser() → lib/events → lib/permissions
                                                   → db.registrations.claimSeat (seat protocol)
```

[components/events/RegistrationActions.tsx](../components/events/RegistrationActions.tsx)
is the client leaf, and it holds interaction only — it picks the route, reports
what came back, and asks the server to re-render. The refresh runs after a
failure as well as a success, because a refusal usually means the page it was
clicked from is out of date, and the control stays busy until that refresh has
landed, so an action the store has already moved past cannot briefly become
clickable again. No optimistic state: the server-rendered view is the truth.

Why each of these was decided this way, including how the final-seat race was
closed: [dec_log.md](dec_log.md).

### Managing events — creating, editing, publishing, cancelling, deleting

The host half of the product. Five write paths. The four that address an
existing event are authorised the same way; creating is role-based, because
there is no event to check yet:

```
POST   /api/events               create, always as a draft
PATCH  /api/events/[id]          the event's editable content
POST   /api/events/[id]/publish  draft -> published, no request body
POST   /api/events/[id]/cancel   published -> cancelled, no request body
POST   /api/events/[id]/delete   logical delete: the event ceases to exist for everyone, no request body
```

**Where creation and editing live.** A new event is created at its own route,
`/events/new`, because there is no detail page to edit in place until the event
exists. It arrives as a `draft` — visible to its hosts and to admins, nobody
else — and the host then lands on `/events/[id]` and continues in the ordinary
detail workflow. An *existing* event is edited **in place** on `/events/[id]`,
with edit mode carried in the URL as `?edit=1` the way the board carries its
filters. There is no separate edit route and no second management screen; the
detail page stays the canonical screen for every audience.

Both use the same `EventForm`, and a single `mode` prop is the whole difference
between them: the endpoint and method, the submit label, the toast wording, and
where Cancel goes. Both land on the event's detail page on success. The fields
and the rules are shared, so they cannot drift between creating and editing.

**The form's layout (M11 PR 4).** Both pages have breadcrumbs and a centred
title — the create page its description centred under it — and the form is
four section cards: the details (title, summary, description; untitled, as the
form always was), then "מתי", "איפה" and "מי יכול להיכנס", each headed like a
detail-page section. Location type and access are segmented choices, access
with its icons, and category is a row of colour-dot chips — the kit's radio
modes (see "Component layers"), submitting under the same names and values
the selects they replaced did, so nothing downstream of the form changed. A
field with an error marks its control `aria-invalid`; locked dates show a lock
beside their reason; a whole-form refusal from the server is a tinted notice
above the actions. On a phone the segments stack and the primary action
stretches beside Cancel, in source order. Switching the location type, or
ticking and unticking "no limit", slides the height of the fields it shows
(`useHeightTransition`, now shared in `components/ui/`, unchanged) rather than jumping: the fields are still
swapped at once and the ones that no longer apply leave the DOM as before, and
the inline height is only there while it slides. The "no limit" checkbox stays
outside the sliding wrapper, so its focus ring is never clipped.

**Shared validation.** [lib/eventInput.ts](../lib/eventInput.ts) turns untrusted
input into a valid event, and is deliberately free of the store, the session and
HTTP so the form and the route handlers can both run it. The form runs it to put
a message next to the field that caused it; the API runs it again and does not
trust the client having passed. Its rules come from the contracts documented in
[lib/types.ts](../lib/types.ts) and nothing else — notably `summary` has **no**
length limit: not in the form, the parser, the API or the schema. The board
card line-clamps a long one, and the form's hint only says it is the short
description the card shows.

**Authorisation.** Identity from `getCurrentUser()`, visibility from
`lib/events.ts`, manageability from `canManageEvent()` — the same answers the
pages get, re-derived from the store on the request that writes. The order is
the security property, and it runs before any request body is read: an event
that is missing and one the viewer may not see both answer **404**, so these
endpoints cannot be used to discover that somebody else has a draft; only then
does a viewer who can see the event but not manage it get **403**. Creating is
role-based rather than per-event, so `canCreateEvent()` answers it and refuses
with a 403. Host controls in the UI are affordances; they are absent from the
markup for everyone else, but the refusal that matters is the handler's.

**What a host may change.** `PATCH` accepts nine content fields — title,
summary, description, start, end, location, category, capacity and access.
Everything else is **absent from the parser**, so `status`, `accent`,
`organizerId`, `coHostIds` and `invitedUserIds` cannot be reached by any request
body; the store owns `id` and the timestamps. The protection is that the field
does not exist there, not that it is checked. Who is invited changes only
through the invitation routes, one person at a time — see "Managing
invitations" below.

**Lifecycle.** Each transition is its own bodyless route rather than a `status`
field on `PATCH`, which is what keeps the content editor free of lifecycle logic.
The product performs two: `draft -> published` and `published -> cancelled`.
Both are expected-status compare-and-set writes to the event row alone, so of
two requests that read the same status only one moves it. Cancelling is further
gated by `getCancellationAvailability()` — published and not over — read
before the write, and `cancelled` is terminal: nothing moves an event out of it.
A cancelled event can still be edited and deleted — its dates excepted, which
stay as they were — and because `PATCH` cannot reach `status`, editing it never
changes its status. Cancelling leaves every
registration row as it was; the event's status is what closes registering,
withdrawing and deciding, through the shared rules that close on it.

**Deleting is not a lifecycle transition.** It sets no status: it sets
`IsActive = 0` and stamps `DeletedAt` (see "Data layer"), after which every
read treats the event as
nonexistent — a cancelled event stays visible, a deleted one is visible to
nobody, admins included. Any event can be deleted, at any status and any date,
by whoever may manage it. `db.events.remove()` takes the event-row lock first
and stamps the row only if it is still live, so a second delete is a 404.

**Deleted is 404, stale is 409.** Editing, publishing and cancelling write the
event row with `IsActive = 1` in the predicate, so a delete that commits
between the route's read and its write leaves the update affecting nothing.
The route then asks `eventExists()` in [lib/events.ts](../lib/events.ts) —
the ordinary filtered read — and answers 404 if the event is gone and the
existing 409 if it is still there and its status moved first. These writes
touch the event row itself, the row the soft delete also writes, so the row's
own lock orders the two.

**Dates.** Whether a start or end may change is a lifecycle question, so it is
answered in [lib/permissions.ts](../lib/permissions.ts), not by the parser:
`checkEventSchedule()` takes the stored event (or none, on create), the dates
that would be written and the server's `now`, and judges only a date that
changes. The start and the end lock separately (`getScheduleLocks()`): once a
published event starts, its start is settled and its end may still move, to a
time later than now; once it ends, or is cancelled, neither moves. `POST` and
`PATCH` run it after
parsing and answer a 400 with field errors; publishing a draft whose start has
passed is a 409, even while its end is ahead, because publishing it would
announce an event already under way. The rules are in
[TASKS.md](../TASKS.md) §4 "Scheduling".
Before it runs, `parseEventBody` keeps the stored value wherever a `PATCH`
sends a date in the same minute, since the form cannot express seconds, so
"unchanged" there is exact and nothing can move a locked date by seconds. The
detail page asks `getScheduleLocks()` and passes the answer to the form,
which disables each locked date with its reason as the hint. The form also refuses a
changed start that is not in the future against the browser's clock, offers in
each picker only what these rules would accept, and shows the server's field errors
— carried on `RequestError` — beside their fields.

**What that does and does not protect.** The rule is judged against the stored
event, never against what the form believed, so a form opened before the start
or the end cannot move a date that has locked since; an omitted date is filled
in from the stored event, and saving other fields still works. But it is a
check before the write, not a lock: a request that passed it just before the
boundary may be written just after it, and an edit carries no version, so of
two hosts saving at once the last write wins, field by field as sent and
filled in. This is the accepted behaviour of every edit, not special to dates.

**Dates in the form are Jerusalem's, and an unchanged one is never sent.** A
date and time without a zone — what a `datetime-local` value holds — means
Jerusalem time in both directions, whatever zone the server and the browser are
in: `toDateTimeLocalValue()` fills the inputs and `fromDateTimeLocalValue()`
reads them, both in [lib/date.ts](../lib/date.ts). The form sends UTC, and
storage is UTC. `POST` and `PATCH` also accept a local `YYYY-MM-DDTHH:mm`, with
optional seconds, and read it the same way; a value with `Z` or an offset is
that instant. A bare date is midnight UTC, as JavaScript has it, and any other
text JavaScript happens to parse is no part of the contract. A time the spring
change skips moves forward an hour; one that happens twice in autumn is the
earlier.

**The picker holds the same value a native input did.** Each date is a
`DateTimePicker` ([components/ui/DateTimePicker.tsx](../components/ui/DateTimePicker.tsx)):
a button that opens a calendar, a text box for the time with quarter hours
suggested, and a hidden input under the field's name with `YYYY-MM-DDTHH:mm`, or
nothing while either half is missing or is not a time. It shows 31/12/2026 and
submits none of that. The hidden value is the initial one character for character
until something is chosen or typed, which `keepStoredDates()` depends on. Its
calendar arithmetic is on day texts, in [lib/calendar.ts](../lib/calendar.ts).

**The form owns both dates; the pickers do not know each other.** `EventForm`
holds each date's day and typed time in one `dates` state, because the start
decides which ends are on offer. A picker shows its `value` and reports back:
`onChange` for a keystroke, `onSettle` for a finished change. What it may offer
comes in as `after`, a moment a choice has to be later than, asked as a popup
opens. The picker states no rule about events, and never changes a value because
of `after`.

[lib/eventDates.ts](../lib/eventDates.ts) answers both questions by calling the
rules a save goes through -- `parseSchedule()`, `keepStoredDates()` and
`checkEventSchedule()` -- with the browser's clock. `dateLimits()` gives the
moments: later than now for a start; later than the start, and than now, for an
end. The exception is a draft whose stored start has passed, which may keep a past
end. A start with a day and no time yet counts from that day's first minute. `reviewDates()` gives at most one message to a date: a typed time that is not
one replaces "choose when". `settleDateErrors()` puts them on screen when a date
settles, never while a time is being typed: a new end judges the end, a new start
both, and every other field's error stays. A date still being filled in is called
missing only once a save has said so. `check:dates` holds what is offered to what a
save accepts, every quarter hour around each limit and both clock changes.

The inputs show whole minutes, so they cannot carry seconds or say which of the
two repeated hours is meant. `keepStoredDates()` in
[lib/eventInput.ts](../lib/eventInput.ts) therefore puts back the exact stored
timestamp for every date that still reads as it did when the form opened, and
for each one that is locked. The form validates those values and leaves the
dates out of the `PATCH`; the route fills them in from the stored event and
judges the two together.

**Accent** is assigned by the server when the event is created and is not
host-editable. It is a tint on the board card and date block, invisible on the
event's own page, and carries no domain meaning.

**Capacity.** `null` means unlimited. Over the API: `capacity: null` is
unlimited, omitting it on create is unlimited too, and omitting it on `PATCH`
keeps whatever is stored. In the form it takes ticking "no limit" — a blank
number box is a validation error rather than a silent removal of the event's
limit, so clearing the field to retype it cannot uncap the event by accident.
Capacity is measured against attendance — the hosts plus everyone `going`
(C6). Lowering it below current attendance, even below the number of hosts, is
allowed and removes nobody; the event simply reads as full.

**Location** is one value. Supplying it on a `PATCH` replaces the whole object,
and fields that are not meaningful to the chosen `kind` are dropped, so an event
moved from hybrid to online cannot keep a stale street address. Omitting it
keeps what is stored.

**Registrations survive edits.** Changing access keeps every registration row —
including when switching to `invite`, which removes visibility for people not on
the invite list while leaving their rows intact. Deleting keeps them too —
since C5 the rows stay in the database — but takes every one of them out of
reach with the event, so from the user's side the places and requests are
lost. That is why the UI puts a confirmation in front of it that first states,
in bold, the attendance — hosts included — and any pending requests
separately, and then says the event is removed for every user and cannot be
restored. The cancel confirmation opens with the same line. Both dialogs are
affordances; the delete and cancel handlers are what authorise and act.

### Deciding requests — the approval queue

The other host half. An `approval` event turns registering into a *request*, and
this is where a host resolves one.

```
POST /api/events/[id]/registrations/[registrationId]/approve   -> going
POST /api/events/[id]/registrations/[registrationId]/reject    -> rejected
```

Two routes rather than one endpoint carrying a decision, and **both read no
body**: the session says who is acting, the URL says which request, and the
route says which transition. That is the shape `publish` established, applied
again. The collection route above them stays the caller's *own* place at an
event; these item routes are a host acting on somebody else's row, so they
authorise on `canManageEvent()` rather than on registration availability — in
the order "Managing events" sets out, where missing and invisible both answer
404 before manageability is consulted.

**Who sees it.** The queue's rows are built in
[lib/events.ts](../lib/events.ts) **only when `viewerCanManage`** — everyone
else gets an empty array. Who asked, what they wrote, and whether they can still
see the event are therefore never assembled for a viewer with no business seeing
them, rather than assembled and then withheld.

**What is actionable.** The queue holds the two statuses a host can still act
on: `pending` requests, and `rejected` ones — [TASKS.md](../TASKS.md) §4 keeps a
turned-down person approvable while forbidding them to ask again, unless the
event is now `open`, where they may register on their own. `going`,
`cancelled`, `waitlisted` and `removed` rows are not a host's to decide.
Approving is therefore the only *decision* that takes a row out of the queue:
an approved person becomes a confirmed attendee and appears under "Who is
going" instead. Taking a confirmed place back is not a decision on a request
but a capability of its own — see "Managing attendees" below. A row can also
leave with no host acting at all: a pending requester may withdraw, which sets
their registration to `cancelled` — neither of the two statuses this queue
holds — and a rejected person on an `open` event may register, which sets it
to `going`.

**What closes it.** A draft, a cancelled event or one that is over
refuses both decisions, the same closure `getRegistrationAvailability()` applies
to registering and withdrawing. Capacity closes only approving, and only
approving: a full `approval` event still accepts new requests and still accepts
a rejection, but a host cannot approve past capacity — which is `TASKS.md` §4,
and is why a rejected request on a full event stays un-approvable until a seat
frees up.

**How the write is made safe.** Approving raises the `going` count, so it is a
seat claim performed by a host: the route's check words the refusal, and
`db.registrations.approve` re-reads the row and re-runs the same decision rule
inside the seat protocol, which is the answer that counts — two hosts cannot
approve into one seat. Rejecting cannot raise the count, so it is not a seat
claim: it is an expected-status transition that takes the event-row lock first
only to be ordered against a soft delete, and re-runs no rule under it. The two
are not symmetric when they race:

- **approve first, reject second** — if reject read `pending` before the
  approval landed, its expected-status write finds `going` and conflicts; if it
  reads after, it sees `going` and the decision rule refuses. Either way reject
  cannot overwrite the approval;
- **reject first, approve second** — approval re-reads the row under the lock,
  finds it `rejected`, and the shared rule allows approving a rejected request,
  so it may legitimately move it `rejected → going` if the locked checks pass.
- **approve against the person registering again on an `open` event** — both
  are seat claims, so they serialise on the event-row lock and each re-reads the
  row under it. The second finds the row already `going` and its rule refuses:
  the request is no longer decidable, or the person is already in. The loser
  gets a 409 through that refusal, not through the stale-write path.

What holds either way: **no decision is written against a status the operation
did not read and expect.**

**A requester who has lost sight of the event.** Access changes keep every
registration row (see "Managing events"), so a request can outlive its author's
ability to see what they asked to join. The queue says so on the row and leaves
it fully actionable. It does not hide it, decide it, or touch the invite list —
so approving that person makes them `going` without restoring their access.

**Server and client.** The queue is server-rendered and derives nothing: each
row arrives from `lib/events.ts` with its decision already worked out, so the
request messages and the timestamps stay on the server. Only the pair of buttons
is a Client Component, and it receives just what acting requires — the event and
registration ids, the two booleans, and the requester's name for the buttons'
accessible labels. It follows the same path as
`RegistrationActions` — `fetchJson`, a toast carrying the server's message, then
`router.refresh()` so the server re-derives and the counts, the capacity meter
and the attendee list become true again. No optimistic state.

Why each of these was decided this way: [dec_log.md](dec_log.md).

### Managing attendees — removing and restoring

The third part of the host half. Rejecting turns down somebody who asked;
removing takes back a place somebody already had, so it is its own capability
with its own rule rather than a third decision on a request.

```
POST /api/events/[id]/registrations/[registrationId]/remove    going -> removed
POST /api/events/[id]/registrations/[registrationId]/restore   removed -> going
```

The same shape as `approve` and `reject` beside them: **no body**, the session
says who is acting, the URL says which registration, and the route says which
transition. The order of refusals is theirs too — 404 for a missing or
invisible event, 403 for a viewer who may not manage it, 404 for a row that is
not this event's, then 409 when the transition's own rule says no. A target who
may manage the event is a 409, not a 403: the caller may remove people, just
not this one.

**The rules.** `getAttendeeRemovalAvailability()` and
`getAttendeeRestoreAvailability()` close on a draft, a cancelled event and one
that is over, like registering. Removing needs a
`going` row whose person may not manage the event; it never consults capacity.
Restoring needs a `removed` row and a seat — capacity closes it, as it closes
approving.

**The current access mode wins.** Both are closed on an `open` event, where a
host has no say over who attends. On `approval` and `invite` events a removed
person may not register again on their own — `getRegistrationAvailability()`
answers `removed` — so a host's restore is the only way back. Once an event is
`open`, the same rule lets them through, and they register through the ordinary
flow under its ordinary closures, including a full event. One way back per
mode.

**Who sees it.** The host's rows — registration ids, availability, and who was
removed — are built in [lib/events.ts](../lib/events.ts) as `managedAttendees`
**only when `viewerCanManage`**, exactly like the queue's; everyone else gets
an empty array, and the page hands `AttendeeList` `null` and renders the plain
list. The one client leaf, `AttendeeActions`, receives an id, a name and what
it may do.

**Hosts in the host's list (C6).** The host's version lists the hosts first —
the organizer, then the co-hosts, from the `hosts` the page already holds — as
plain rows with no remove or restore action, since they hold no registration
to act on; then the `going` rows, in registration order, each with whatever
the rule allows; then the removed group. `managedAttendees` itself is still
only registration rows. The badge is `attendanceCount`, so it matches the rows
above the removed group.

**How the writes are made safe.** Removing lowers the `going` count, so it
cannot overfill an event: it is an expected-status transition from `going`,
not a seat claim — it takes the event-row lock first only to be ordered against
a soft delete. Restoring raises the count, so it is the third
seat claim — `db.registrations.restore` locks the event row, re-counts,
re-runs `getAttendeeRestoreAvailability()` and writes only if the row is still
`removed`. Two restores, or a restore and anybody else taking the last seat,
cannot both succeed.

**The cycle survives.** Both change the status and refresh `updatedAt`, and
leave the rest of the row alone. `message`, `decidedBy` and `decidedAt` belong
to the request that got the person in, so a restored person returns to the
cycle they were removed from. A removed person registering again
on an `open` event goes through `claimSeat` instead, which — as for any revived
row — starts a new cycle and clears them.

**Invitations are not touched.** Neither route writes the invite list. On an
invite-only event a removed person keeps their invitation, can still see the
event, and sees that they were removed. Restoring grants a place, not
visibility. Every host row — `going` and `removed` alike — carries whether the
person can still see the event (`attendeeCanView`, from `canViewEvent()`), and
a row whose person cannot is flagged and stays actionable, the same way the
queue treats a requester who lost sight of the event. The way to give such a
person their access back is an invitation — see the next section.

Removing asks first through `ConfirmDialog`, because getting the place back
depends on a seat still being free; restoring does not.

Why each of these was decided this way: [dec_log.md](dec_log.md).

### Managing invitations — inviting and revoking

The fourth part of the host half. An invitation decides who may *see* an
invite-only event; it is not a registration and not a seat.

```
POST /api/events/[id]/invitations/[userId]          invite this person   -> 201
POST /api/events/[id]/invitations/by-username       the same, for an employee by username
POST /api/events/[id]/invitations/[userId]/revoke   revoke their invitation
```

An invitation is one `(event, person)` row, active or not, so it is
addressed by that pair. By id there is **no body**: the session says who is
acting, the URL says which event
and which person, and the path says which change. `[userId]` is the *target*,
never the actor. The order of refusals is `remove` and `restore`'s — 404 for a
missing or invisible event, 403 for a viewer who may not manage it — then 404
for a target who is not a person in the product, and 409 when the rule says no.

**Invitation and registration stay separate.** Inviting writes no
registration: the person can now see the event and registers through the
ordinary flow. Revoking sets `IsActive = 0` on the invite row alone — whatever registration
the person holds keeps its status, and a `going` place keeps counting against
capacity. Capacity plays no part in either. A confirmed attendee who has lost
sight of the event is flagged on the host's attendee list, not resolved; see
[s_status.md](s_status.md) "Known limitations" for what that leaves them able
to do. Inviting them again sets the same row back to 1; the primary key is the
pair, so there is never a second row, and no record on it of how often that
happened — the audit log has each action.

**The rules.** `getInvitationListAvailability()` asks whether anybody may be
added: only while access is `invite`, open on a draft, closed once the event is
cancelled or its end has passed — a draft's too.
`getInvitationAvailability()` asks that first, then
refuses a target who may manage the event or is already on the list.
`getInvitationRevocationAvailability()` needs `invite` access and the person
on the list, and nothing else — revoking is not closed by the lifecycle. On any
other access the list is **dormant**: kept exactly as it was, read-only, and
counting again if the event goes back to `invite`.

**Who sees it.** The detail loader builds `invitations` — who is on the list,
each one's registration status (read, never written) and what may be done
about each — **only when `viewerCanManage`**, and leaves it `null` for
everyone else, an invitee included. `null` rather than the queue's empty
array, because an empty list is meaningful to a host. Who may be *added* is
not built here since M13 S5: the picker asks the People search ("Finding
people" above), which applies the same rule the route runs, so it offers
nobody the server would refuse — but it is a projection of the rule, not the
authority; the route asks again.

**How the writes are made safe.** `db.events.invite` and
`db.events.revokeInvitation` change one row, never the whole list, so two hosts
cannot overwrite each other. Each
runs as one transaction that locks the event row with the seat claim's own
statement, reads the event and its invite list under that lock, re-runs the
same rule the route ran, and writes. They are **not seat claims** — they write
no registration and read no count — but sharing the lock means a seat claim,
which holds it while it reads the invite list, never decides on a list that is
changing. A duplicate key on the invite row is answered as "already invited",
and a revoke that changes nothing as "not invited", rather than as a server
error or a silent success.

**Server and client.** `InvitationList` is a Server Component that derives
nothing; it renders nothing at all on an event that is not invite-only and has
no dormant rows. Its one client leaf, `InvitationActions`, holds the picker and
the revoke buttons; the revoke buttons receive ids and names, the picker only
the event's id — never the event or anybody's email. The picker is a dialog in
which a host searches, ticks several people and invites them, but it sends
**one per-person request at a time** through the route that matches each
person (by id for a fixture, by username for an employee), best effort: a refusal for one does not stop or undo the
others, one toast sums up the batch, and the view refreshes once after the
last. The dialog closes when every invitation went through, stays open with
only the refused people still ticked when any did not, and cannot be
dismissed while a batch is going out. Revoking always asks first.

Why each of these was decided this way: [dec_log.md](dec_log.md).

Current position: [s_status.md](s_status.md).

### Sharing events — copy link and email

The fifth part of the host half, added by M10. Sharing hands somebody the
event's **share link** and changes nothing: no invitation, registration,
request or seat is written, and there is no schema change.

```
POST /api/events/[id]/share-emails/[userId]      email this person the link -> { sent: true }
POST /api/events/[id]/share-emails/by-username   the same, for an employee by username
```

**The link.** `buildEventShareUrl()` in [lib/shareLinks.ts](../lib/shareLinks.ts)
is the one place it is built: `<EVENTS_APP_BASE_URL><base path>/events/<id>` —
`http://company/MFT_EventsBoard/events/<id>` in the organization (M13 S6). The origin
is configuration, never the request's `Host` header, and only a bare
`http`/`https` origin is accepted; the base path comes from the build alone, so
a value with a path is still refused rather than becoming a second source of the
prefix. When it is missing or unusable the function returns `null`,
and the Share menu says sharing is unavailable — the rest of the page is
unaffected, and nothing falls back to another origin. Because the link is the
canonical URL, whoever opens it is answered by `canViewEvent()` as if they had
typed it: an invite-only event stays a 404 for anyone not on its list.

**The rule.** `getSharingAvailability()` closes sharing on a draft and nothing
else: an event that is upcoming, ongoing, over or cancelled may be shared,
whether or not registration is open, since the page is still there to be read.
A deleted event is a 404 before the question arises. *Who* may share is
`canManageEvent()`. On the detail page, `shareState()` asks it on the server
and hands the header's `ShareMenu` either the finished URL while it is open,
or the sentence naming the reason — or the "unavailable"
note when the base URL is not configured — which the menu shows as a disabled
item's note.

**Copy Link.** `ShareMenu` is a client leaf handed the finished URL; it builds
none and reads no `window.location`. Copying changes no server state, so it
does not refresh the page. `copyText()` in
[lib/copyText.ts](../lib/copyText.ts) copies it, in this order:

1. `navigator.clipboard`, where the browser offers it. It does so only in a
   secure context, which plain `http` on another machine is not — and that is
   how the organization serves the board.
2. Where it is missing or refuses, a temporary read-only text field and
   `execCommand("copy")`. It counts as copied only if that field really held
   the focus with all of the link selected, because a browser can answer "yes"
   having copied nothing. The field is then removed, and the focus and any
   selected text are put back.
3. If that fails too, the menu says so and opens a dialog with the link in a
   read-only field to copy by hand.

`execCommand` is deprecated and a browser or a policy may refuse it, so step 3
is part of the design, not an error case. Nothing reads the clipboard.

**Who can be emailed.** Since M13 S5 the dialog finds recipients through the
People search with `purpose: "share"`: people `isAddressable()` and
`canViewEvent()` admit — on an invite-only event its invitees, hosts and
admins — the caller included, and people with no usable address included
(M16 S2: the send then says why it was refused); nobody while sharing is
closed. That the event is over or cancelled changes none of this: on an
invite-only one it is still the people who can see it, and a revoked
invitation no longer counts. A result carries a
name, initials, an accent and an id or username, never an address. It is a
projection of the rules, not the authority: the route asks again.

**The routes.** Two since M13 S5 — by id, and by username for an employee —
which differ only in how they find the recipient and both run `shareEvent()`
([lib/shareEmail.ts](../lib/shareEmail.ts)). By id there is **no body**: the
URL names the person. By username the JSON body is `{ "username": "…" }`, so
that a username stays out of URLs and logs, and it is read only after steps 1
and 2. Either way the session says who is sending, the URL which event, and the
address, the names
and the link are all read on the server (an employee's from People). In the
order the code runs them, they refuse with:

1. 404 — the event is missing or the caller may not see it (`getEventForViewer()`);
2. 403 — the caller may not manage it;
3. 400 — the by-username body does not name anyone properly;
4. 409 — sharing is closed (a draft);
5. 404 — the recipient is not a person in the product, or is one nobody may
   start something new with (`isAddressable()`);
6. 409 — the recipient cannot see the event (`recipient_cannot_view`; the
   message suggests inviting them first only while they could be), or
   has no plausible address on file (`invalid_recipient_email`, M16-D16);
   being the caller refuses nothing since M16 S2;
7. 503 — no usable `EVENTS_APP_BASE_URL`;
8. 409 — the transport's own plausibility check (step 6 already refused
   anyone it would refuse; kept as the reference implementation's guard);
9. 500 — the email could not be rendered;
10. 503 — the mail service or sender is not configured;
11. 502 — the mail service timed out, was unreachable, or answered with an
    error.

Both write the same `share.email` audit row, whatever state the event is in.
Steps 8–11 happen inside `sendEventShareEmail()` and `sendMail()`, which return
a result `shareEvent()` maps to a status. Every refusal before step 11 is
decided without contacting the mail service, and neither route writes
anything. Each operational failure carries a short, fixed message; the mail
service's status and response stay in the server log. The header comment of
`lib/shareEmail.ts` lists the same statuses, but not in this order.

**Sending.** People are picked, counted and emailed inside one dialog, opened
from the Share menu. It sends **one request per recipient, in sequence**, best
effort: one failure does not stop the others, and one toast reports the batch
as sent, partly sent or failed — never calling a partial batch a success. The
dialog closes when every send went through, stays open with only the failed
people still ticked when any did not, and cannot be dismissed while a batch is
going out. Sent recipients leave the selection and failed ones stay selected
for the host to retry; nothing is retried automatically, because a send
that timed out may still have been delivered. A success changes nothing the page
shows, so it does not refresh. A 4xx means the page was stale, so it refreshes
then; a 5xx means the service behind the route failed, so it does not.

The email itself — its template, content, transport and sender — is "Email"
above. Why each of these was decided this way: [dec_log.md](dec_log.md).

Current position: [s_status.md](s_status.md).

## Seat-taking and concurrency

The capacity rule is a rule about seat-taking: **a seat-taking operation may add
a `going` registration only while the event's authoritative attendance is below
its capacity, or when capacity is unlimited.** Attendance is the event's unique
hosts — organizer and co-hosts — plus its `going` registrations
(`countAttendance()` in [lib/permissions.ts](../lib/permissions.ts), over
`getHostIds()` and the SQL `countGoing`); C6 added the hosts. It is not a
promise that attendance never exceeds capacity — see the last point below. The
rule spans rows and tables, so no database constraint can express it.
**Capacity is not enforced by the database.** It is held by an application
protocol, and the distinction is what a future change must not blur.

**What the database does guarantee**, by constraint: at most one registration
per person per event; valid enum values; a capacity that is unlimited or at
least one; an end after the start; and foreign keys that refuse to orphan a row
rather than cascading. The schema is [migrations/](../migrations/).

**What the application protocol guarantees.** At application runtime, the only
way to produce `going` is the seat protocol in
[lib/data/seats.ts](../lib/data/seats.ts), reached through
`db.registrations.claimSeat` (registering or requesting a place),
`db.registrations.approve` (a host's decision) and `db.registrations.restore`
(a host giving a removed attendee their place back). Lower-level `lib/data/`
helpers perform the physical write on its behalf. Each runs as one transaction
that:

1. locks the event row;
2. re-reads the authoritative state under that lock — the event with its
   co-hosts, the `going` count, the registration row — and works out
   attendance from them with `countAttendance()`, the same function the
   screens count with;
3. re-runs the same pure rule from [lib/permissions.ts](../lib/permissions.ts)
   the route already ran, so the business rule is never restated in T-SQL;
4. writes with the row's expected status as a predicate;
5. commits, atomically, which releases the lock.

The rest of the rules around it:

- **Writes that cannot raise the count** are compare-and-set transitions on
  the expected status, and none re-runs a rule under a lock. Publishing and
  cancelling write the event row alone. Withdrawing, rejecting and removing an
  attendee (`transitionRegistration` in
  [lib/data/registrations.ts](../lib/data/registrations.ts)) take the
  event-row lock — the same filtered `UPDLOCK` the seat claim takes — before
  writing their row, for one reason: to be ordered against a soft delete of the
  event (C5). A delete that committed first leaves no live row to lock, so the
  transition writes nothing and is `gone` (404); one that locked first makes
  the delete wait, so the transition is ordered before it. A row already moved
  is `stale` (409). The registration `UPDATE` also requires a live parent in
  the same statement, but only as a second line of defence: under
  `READ_COMMITTED_SNAPSHOT` with optimized locking (Azure SQL) that check is
  made before the statement waits on its row and is not repeated after the
  wait, which C5 reproduced as a write landing after a committed delete. Why
  the lock was chosen: [dec_log.md](dec_log.md).
- **Invitation writes take the lock without being seat claims.** Inviting and
  revoking write no registration and read no count, but they lock the event row
  before touching an invite row. Every seat claim reads the invite list while it
  holds that lock, so the list a claim decides visibility on cannot change
  before it commits. A new write to the invite rows must take the same lock.
- **Generic writes must not bypass the protocol.** The store offers no generic
  registration create, and `RegistrationUpdate` — the type
  `db.registrations.update` accepts — cannot express `going`, `eventId` or
  `userId`. That is a type-level restriction, not runtime validation: it keeps
  ordinary callers from being handed a seat-granting or re-parenting write. The
  wider internal update inside `lib/data/` exists for `seats.ts` and for
  `transitionRegistration`, which only ever receives the narrowed patch; a new
  runtime statement that sets `going` anywhere else breaks the invariant and
  nothing in the database will catch it. Add it to `seats.ts` instead.
- **Lock order starts from the event side**: deleting an event, inviting and
  revoking, and withdrawing, rejecting and removing each take its row before
  touching anything that references it, and no application transaction takes
  two event rows. Since C5 every runtime registration write takes its event's
  row first, so no transaction holds a registration row while it waits for
  that event's row, and the two cannot form a cycle.
- **The seed is out of band.** It only inserts the fixtures —
  including registrations already `going` — into an empty
  schema, under its own safety model ([u_environment.md](u_environment.md)).
  Its write transaction takes a lock on the whole events table before it
  writes anything and checks the tables are empty under that lock; the
  schema check is read beforehand outside it. It
  is bootstrap, not a runtime seat claim, so the seat-taking rule does not
  apply to it.
- **Capacity lowered by a host is not a seat claim.** M4 lets a host lower
  capacity below current attendance — even below the host count — and evicts
  nobody, so attendance above capacity stays a reachable state; what the
  protocol prevents is a seat-taking operation adding to it.
- **No host holds a registration on an event they host (C6).** Hosts are
  counted by role, so a host's own `going` row would count them twice. The
  invariant is held, not constrained: the seat claim refuses hosts under the
  lock; a new event has no rows; no product path changes an event's
  `organizerId` or co-hosts after creation (`POST /api/events` sets no
  co-hosts and `PATCH` cannot reach either); and the seed has none. If it is
  ever broken, attendance over-counts, which errs towards "full". A future
  feature that makes somebody a host — co-host management or transferring an
  event — must resolve that person's registration in the same transaction,
  under this event-row lock.

Deeper detail — the lock hints, why no range lock is needed, and how the
isolation level is left alone — is in the header of
[lib/data/seats.ts](../lib/data/seats.ts) and in "The seat-claim protocol" in
[docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md).
Why the protocol replaced the race M3 accepted: [dec_log.md](dec_log.md).

## Source-of-truth locations

| Concern | Lives in |
| --- | --- |
| Identity | [lib/session.ts](../lib/session.ts) — server only |
| Session tokens, the cookie, the secret, the IIS identity check, sign-in, page refusals | [lib/auth/](../lib/auth/) — server only, except [lib/auth/routes.ts](../lib/auth/routes.ts) (paths, `returnTo` checks and the proxy's rule, no secrets) |
| The People directory (read-only) and the employee mapping rows | [lib/data/people.ts](../lib/data/people.ts), [lib/data/peopleTable.mts](../lib/data/peopleTable.mts) and `insertUserMapping` in [lib/data/users.ts](../lib/data/users.ts) — server only |
| Reading and showing users: the People-backed user read, batching, and the resolver | [lib/data/users.ts](../lib/data/users.ts) and `toResolvedUser` in [lib/data/rows.ts](../lib/data/rows.ts) — server only |
| Initials, avatar accent, a People name and the role rule, shared by sign-in, the session and the lists | [lib/userDisplay.ts](../lib/userDisplay.ts) — pure |
| Who may be offered as a new invitee or share recipient | `isAddressable`, `canOfferInvitation`, `canOfferShare` in [lib/permissions.ts](../lib/permissions.ts) |
| The People search and acting on an employee by username | [lib/people.ts](../lib/people.ts) (server only), the search statement in [lib/data/people.ts](../lib/data/people.ts), the dialog part in [components/events/PeopleSearch.tsx](../components/events/PeopleSearch.tsx) |
| Sending a share email, for both share routes | [lib/shareEmail.ts](../lib/shareEmail.ts) — server only |
| Persistence boundary, ids and timestamps | [lib/db.ts](../lib/db.ts) — server only |
| SQL and data access | [lib/data/](../lib/data/) — server only; both connection strings and pools in [lib/data/client.ts](../lib/data/client.ts) |
| Logical deletion, the `IsActive = 1` read filter, revoking and reactivating an invitation, and the event-row lock (`lockEvent`) | [lib/data/events.ts](../lib/data/events.ts) |
| Withdraw, reject and remove under the event-row lock (`transitionRegistration`) | [lib/data/registrations.ts](../lib/data/registrations.ts) |
| The seat-claim protocol — the only runtime path that may produce `going` | [lib/data/seats.ts](../lib/data/seats.ts) |
| Schema | [migrations/](../migrations/) |
| The SQL Server target, rejected constructs and shared-database rules | [docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md) — **authoritative** |
| Visibility, manageability, creation rights, registration availability, request decisions, cancellation availability, attendee removal and restore availability, invitation and revocation availability, and sharing availability | [lib/permissions.ts](../lib/permissions.ts) — shared by pages and routes |
| Derived event context | [lib/events.ts](../lib/events.ts) — server only |
| Fixtures / personas | [lib/seed.ts](../lib/seed.ts) |
| API helpers | [lib/api.ts](../lib/api.ts) |
| The API boundary: errors, the audit row, and the JSON content type every `POST` declares | [lib/apiHandler.ts](../lib/apiHandler.ts) — server only |
| API house style, worked example | [app/api/session/route.ts](../app/api/session/route.ts) |
| Registration writes, and the authorised-mutation example | [app/api/events/\[id\]/registrations/route.ts](../app/api/events/[id]/registrations/route.ts) · withdrawing [.../withdraw/route.ts](../app/api/events/[id]/registrations/withdraw/route.ts) |
| Approving and rejecting a request | [app/api/events/\[id\]/registrations/\[registrationId\]/approve/route.ts](../app/api/events/[id]/registrations/[registrationId]/approve/route.ts) · [.../reject/route.ts](../app/api/events/[id]/registrations/[registrationId]/reject/route.ts) |
| Removing and restoring an attendee | [app/api/events/\[id\]/registrations/\[registrationId\]/remove/route.ts](../app/api/events/[id]/registrations/[registrationId]/remove/route.ts) · [.../restore/route.ts](../app/api/events/[id]/registrations/[registrationId]/restore/route.ts) |
| Inviting a person and revoking an invitation | [app/api/events/\[id\]/invitations/\[userId\]/route.ts](../app/api/events/[id]/invitations/[userId]/route.ts) · [.../by-username/route.ts](../app/api/events/[id]/invitations/by-username/route.ts) · [.../\[userId\]/revoke/route.ts](../app/api/events/[id]/invitations/[userId]/revoke/route.ts) · writes in [lib/data/events.ts](../lib/data/events.ts) |
| An event's share link, and its origin | [lib/shareLinks.ts](../lib/shareLinks.ts) — server only |
| Copying text to the clipboard, over HTTPS and plain HTTP | [lib/copyText.ts](../lib/copyText.ts) — client only |
| The public prefix, and adding it to a URL or taking it off | [lib/basePath.ts](../lib/basePath.ts) (the setting, `withBasePath`, `stripBasePath`, the cookie path; client-safe); links [components/ui/AppLink.tsx](../components/ui/AppLink.tsx), the router and pathname [lib/navigation.ts](../lib/navigation.ts), a page's redirect [lib/redirectTo.ts](../lib/redirectTo.ts); the start-up check in [lib/basePathGuard.ts](../lib/basePathGuard.ts) |
| Deploying in the organization: the steps, owners, checks, rollback and troubleshooting | [docs/deployment.md](../docs/deployment.md); the templates [.env.example](../.env.example), [.env.development.example](../.env.development.example) and [.env.production.example](../.env.production.example), and the layout check in [lib/envFiles.ts](../lib/envFiles.ts); what has been verified: the matrix in [s_status.md](s_status.md) |
| Emailing a person an event's link | [app/api/events/\[id\]/share-emails/\[userId\]/route.ts](../app/api/events/[id]/share-emails/[userId]/route.ts) · [.../by-username/route.ts](../app/api/events/[id]/share-emails/by-username/route.ts) |
| Email content, rendering and delivery | [lib/emails/](../lib/emails/) · [lib/services/](../lib/services/) — the latter server only |
| Email templates, their Outlook constraints and the email palette | [emails/](../emails/) — the headers of [BaseEmail.tsx](../emails/BaseEmail/BaseEmail.tsx) and [BaseEmailStyles.ts](../emails/BaseEmail/BaseEmailStyles.ts) |
| Event create / edit / publish / cancel / delete | [app/api/events/route.ts](../app/api/events/route.ts) · [app/api/events/\[id\]/route.ts](../app/api/events/[id]/route.ts) · [app/api/events/\[id\]/publish/route.ts](../app/api/events/[id]/publish/route.ts) · [app/api/events/\[id\]/cancel/route.ts](../app/api/events/[id]/cancel/route.ts) · [app/api/events/\[id\]/delete/route.ts](../app/api/events/[id]/delete/route.ts) |
| What a host may set, and the rules it must satisfy | [lib/eventInput.ts](../lib/eventInput.ts) — shared by the form and the routes |
| The create / edit form | [components/events/EventForm.tsx](../components/events/EventForm.tsx) |
| Domain model | [lib/types.ts](../lib/types.ts) |
| User-facing copy | [lib/labels.ts](../lib/labels.ts) |
| Date formatting and grouping, and when an event is over (`hasEnded`) or ongoing (`eventTimingLabel`) | [lib/date.ts](../lib/date.ts) |
| Design tokens | [app/styles/tokens.css](../app/styles/tokens.css) |
| Language, direction and fonts | [app/layout.tsx](../app/layout.tsx) — `lang`, `dir` and the font variables · font stack in [app/styles/tokens.css](../app/styles/tokens.css) |
| UI kit barrel | [components/ui/index.ts](../components/ui/index.ts) |
| Sliding a height when content swaps (the event form, the ticked people) | [components/ui/useHeightTransition.ts](../components/ui/useHeightTransition.ts) |
| A choice in a form — segments, chips, a labelled group | [components/ui/SegmentedControl.tsx](../components/ui/SegmentedControl.tsx) · [components/ui/Chip.tsx](../components/ui/Chip.tsx) · `Field` with `group` in [components/ui/Field.tsx](../components/ui/Field.tsx) |
| What the form offers and says about its two dates while they are chosen | [lib/eventDates.ts](../lib/eventDates.ts) |
| Picking a date and a time, and the calendar arithmetic under it | [components/ui/DateTimePicker.tsx](../components/ui/DateTimePicker.tsx) · [lib/calendar.ts](../lib/calendar.ts) |
| The viewer's own registration badge, and which statuses it leaves out | `viewerFacingStatus()` in [lib/labels.ts](../lib/labels.ts); the badge is `ViewerRegistrationBadge` in [components/events/EventMeta.tsx](../components/events/EventMeta.tsx) |
| The approval queue, and its decision buttons | [components/events/ApprovalQueue.tsx](../components/events/ApprovalQueue.tsx) · [components/events/RequestDecisionActions.tsx](../components/events/RequestDecisionActions.tsx) |
| "Who is going", its host version, and the remove and restore buttons | [components/events/AttendeeList.tsx](../components/events/AttendeeList.tsx) · [components/events/AttendeeActions.tsx](../components/events/AttendeeActions.tsx) |
| The host's invitation list, its picker and revoke buttons | [components/events/InvitationList.tsx](../components/events/InvitationList.tsx) · [components/events/InvitationActions.tsx](../components/events/InvitationActions.tsx) |
| The Share menu, Copy Link and the share-email dialog | [components/events/ShareEventActions.tsx](../components/events/ShareEventActions.tsx) |
| Event components | [components/events/](../components/events/) |
| App frame | [components/layout/](../components/layout/) |
