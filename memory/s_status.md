# Current State

Where the project is right now. This file is **rewritten in place** as work
progresses — it is current state, not a changelog.

## Active milestone

**UI/UX refinements** (designs approved 2026-12-30) — on
`yardenah/ui-ux-refinements`, created from `yardenah/events-board` at `0cc6400`
(PR #68's merge, verified as the latest on the remote). Four slices, going out
as **one consolidated PR**; all are implemented, reviewed and approved.

| Slice | What | State |
| --- | --- | --- |
| S1 | The illustration behind every page | **approved**, committed as `cefdb2c` (2026-12-31) |
| S1.1 | The board's header and filters centred, "Option C" | **approved**, committed as `ca1a4be` (2026-12-31) |
| S2 | The registration panel, "Option A" | **approved**, committed as `49253a3` (2026-12-31) |
| S3 | A date and time picker of our own | **approved** (2026-12-31), with its date limits, shared date state and validation refinements; committed as `6136c3b` |

Desktop comes first: people use the application from desktop computers. Phone
width must not regress, but gets no design work of its own.

- **S1**: why and how in [dec_log.md](dec_log.md), 2026-12-30.
  - **Verified:** the full chain in [CLAUDE.md](../CLAUDE.md); a production build
    under `/MFT_EventsBoard` as well, whose `/server-error` and `/unauthorized`
    were served without the prefix, as a front end that strips it would ask. In a
    browser, the application's own pages over an in-memory copy of the fixtures,
    never a database: board, details, draft, cancelled, create, edit, not-found
    and the standalone pages, as an organizer and a member, at ten widths from
    375 to 1920 px. Every page had one illustration and no sideways scrolling.
    Both themes were looked at on representative pages.
  - **Not verified:** the organization's browser, a real phone, forced colours
    and print, and sign-in under the prefix.
- **S1.1**: why and how in [dec_log.md](dec_log.md), 2026-12-31. The
  illustration stays exactly where it was, by the owner's decision, although its
  dotted line now runs behind the centred greeting.
  - **Verified:** the full chain in [CLAUDE.md](../CLAUDE.md). In a browser, the
    application's own pages over an in-memory copy of the fixtures, never a
    database, measured against the same pages at `cefdb2c`: the board as an
    organizer and a member, in five filter states, at nineteen widths from 761 to
    1920 px, all centred, with no sideways scrolling and the illustration and the
    new-event button unmoved. From 1000 px the cards start where they did. Phone
    width, and every element of the details, create, edit, not-found and error
    pages, measured the same. Looked at in both themes, with long names, hover
    and keyboard focus.
  - **Differs below 1000 px:** the chips wrap to a second line at 981 px and
    under, so from 922 to 981 px the unfiltered board's cards start 40px lower
    than before. In exchange they no longer move when a filter is chosen.
  - **Not verified:** the organization's browser and a real phone.
- **S2**: why and how in [dec_log.md](dec_log.md), 2026-12-31. The
  status-led panel of the reviewed mockup, with its two new phrases, "ההרשמה
  פתוחה" and "ההרשמה סגורה", and no other new copy. Presentation only: the
  states, permissions, routes and `RegistrationActions` do not change.
  - **Verified:** the full chain in [CLAUDE.md](../CLAUDE.md). In a browser, the
    application's own pages and API routes over an in-memory store, never a
    database: 22 combinations of event and registration as a member, and hosts'
    and an administrator's views, at eight widths from 375 to 1920 px. The panel
    is 263px high through open, busy, registered, withdrawn and pending, and the
    button does not move; before, registering made it 48px taller. Nothing is cut
    off, the band's text is above 6:1 in both themes, and the rest of the page
    measured the same as at `ca1a4be`, only lower on one column, where the panel
    is above it. A failed registration and keyboard use were tried.
  - **Not verified:** the organization's browser, a real phone, and a screen reader.
  - **Seen, not S2's:** after the window is resized, a draft's page can scroll 6px
    sideways between 761 and 1280 px. A hidden tooltip of the host's buttons is the
    likely cause; `ca1a4be` does the same.
- **S3**: why and how in [dec_log.md](dec_log.md), 2026-12-31. The two native
  date inputs of the event form became `DateTimePicker`, with no new dependency.
  Values, parsing, payloads, time zone, validation, locks and untouched stored
  timestamps are as they were; **31/12/2026 is display only**, in the picker alone.
  - **Refined after the owner's review (2026-12-31):** the end calendar offered past
    days, because the end had never had a minimum, before S3 either. Each picker
    now offers only what a save would accept, the end following the chosen start;
    a date gets one message rather than two; and a corrected date's message goes at
    once. No selected value is changed or cleared.
  - **Verified:** the full chain in [CLAUDE.md](../CLAUDE.md), with `check:dates`
    extended to the calendar and typed times, and a production build under
    `/MFT_EventsBoard`. In a browser, the application's own form and API routes
    over an in-memory store, never a database, reading the requests sent: create,
    and editing an upcoming, ongoing, ended, cancelled and draft event. A title-only
    save, and one after browsing both calendars, sent no date and left stored
    seconds and the second 01:30 of the autumn change exact; moving one date sent
    only that one. After the refinement these were repeated, with a start moved past
    its end and back, each message corrected in place, and unavailable days and times
    refused to the mouse and the keyboard. Keyboard only, refused times, both themes, and twelve widths
    from 320 to 1440 px, with no popup cut off and no sideways scrolling.
  - **Not verified:** the organization's browser, a real phone, and a screen reader.
- **How the owner reviews a slice by hand:** the application itself in `personas`
  mode over an in-memory store, from a copy outside the repository, with the
  database module replaced, no environment file and no network. It is temporary:
  nothing in the repository depends on it, and it proves nothing about SQL Server.
- **Final review of the whole initiative (2026-12-31)**, `0cc6400` to `6136c3b`:
  one defect of its own found, a save click lost when a corrected date's message
  disappeared under it, and fixed in `Field` ([dec_log.md](dec_log.md), "A date's
  message line keeps its place"). **The owner approved the fix, its trade-off and
  the finished review (2026-12-31)**; committed as `fix: prevent layout shifts from
  interrupting form submission`. Only the two date fields use the reserved line.
  - **Verified against the DEV database:** the board, filters and details with the
    existing events, read only, in both themes; four dedicated events made, edited,
    registered for, approved, cancelled and ended through the application, then
    logically deleted. Title-only saves, and ones after browsing or putting a date
    back, sent no date and left stored milliseconds and the second 01:30 of the
    autumn change exact in SQL Server. Rows that existed before are unchanged.
    No email could be sent: the mail service is not configured there.
  - Members and hosts were the seeded personas, on a temporary second server with
    the same code; the application itself ran in its own `local` mode, whose
    configured identity is a member and so cannot open the create or edit form.
  - **Not verified:** the organization's browser and IIS, a real phone, a screen
    reader.
- **Next:** the pull request into `yardenah/events-board`, authorized by the owner on
  2026-12-31; its review and merge are still to come.

**Organizational compliance** (approved 2026-12-24) — **merged as PR #68
(`0cc6400`, 2026-12-28)**, from
`yardenah/organizational-compliance-fixes`, created from `b7e2318`. One body of
work in six slices, going out as **one consolidated deployment**.

| Slice | What | State |
| --- | --- | --- |
| 1 | Logical deletion: `IsActive`, migration `0006` | approved |
| 2 | No physical deletion: no reset, insert-only seed, `check:tsql` refuses it | approved |
| 3 | `DELETE` routes become `POST`; every `POST` declares JSON | approved |
| 4 | Copy Link over plain HTTP | approved |
| 5 | Sharing past and cancelled events; events active until their end; "מתקיים כעת" | approved |
| 6 | This documentation, and four small corrections after it | approved |
| — | Email recipients in BCC, an organizational requirement (2026-12-28) | approved |

Why: [dec_log.md](dec_log.md), 2026-12-27 (nine entries) and 2026-12-28. How to deploy it:
[docs/deployment.md](../docs/deployment.md) "The pending release".

- **Merged; no deployment is recorded here.** Migration `0006` is applied to the
  external DEV database only (2026-12-27).
- **Verified, slice by slice, as each was finished:** the check chain of the time;
  deletion, revoking and inviting again against the real external DEV database;
  the screens in a browser as personas, at the root and under the prefix through
  a throwaway proxy that refuses `DELETE`; pasted links on a plain-HTTP address in
  Chrome, Chromium and WebKit; the emails against a mock, none sent. "מתקיים כעת"
  is covered by `check:dates` only, which the owner accepted as enough.
- **Reviewed as a whole (2026-12-28):** the complete diff against `b7e2318`, with
  a second, independent reading of the code. No functional defect was found. Two
  comments the release had made inaccurate were corrected. The full chain in
  [CLAUDE.md](../CLAUDE.md) passes on the result, with production builds at the
  root and under `/MFT_EventsBoard`. The chain uses no
  database, browser or email.
- **Left as they are, both harmless:** a draft published in the exact millisecond
  of its start is let through, because `isPast()` is strict and the lifecycle is
  not; and a comment in `claimSeat` ([lib/data/seats.ts](../lib/data/seats.ts))
  still says withdrawing takes no lock, untrue since C5.
- **Not verified:** anything in the organization (V37–V41 below, and V21 for a
  delivered email).
- **Next, on its own approval:** one deployment package.
- **For that package:** what differs in the organization, and the files its last
  package did not carry over, are in the runbook, "Where the organization
  differs from this repository".

**M16, local testing, email configuration and branding** — two PRs, with
slices written PR1-S1–S3 and PR2-S1–S3 ([TASKS.md](../TASKS.md) "M16";
decisions in [dec_log.md](dec_log.md), 2026-12-13 and 2026-12-14).

- **PR 1 is merged** into `yardenah/events-board` as `1864825` (PR #61,
  2026-12-13). It covers the recipient override, Email Recipient
  Eligibility, and `local` under a production build.
- **PR 2** ("feat: M16 application and email branding") is on
  `yardenah/application-email-branding`, created from `1864825`.
  - **PR2-S1** (the logo and favicon) is implemented, verified locally and
    **approved by the owner** (2026-12-14), after their check of the favicon
    in their own Chrome. It adds the SVG master
    `docs/brand/events-board-logo.svg` (the borderless V1, M16-D18, with
    the board 25% larger, M16-D23) and
    replaces `app/favicon.ico` with 16, 32, 48 and 256 px images (M16-D19).
    It was checked on production builds under the root path and
    `/MFT_Events`.
  - **PR2-S2** (the email logo as BaseEmail's default, and the fallback
    wording; M16-D14 and D20) is implemented and verified at the template
    and mock-transport levels, with the logo at **32×32 from a 64×64 PNG**
    (M16-D24) and **decorative, `alt=""`** (M16-D25). **The owner approved
    it on 2026-12-14; the slice is complete.** It has not been checked end
    to end in the application or in the organization's Outlook.
  - **PR2-S3** (the sidebar `tohenWhite`; M16-D13, D21, D26 and D28) is
    **complete and visually approved by the owner** (2026-12-14). The logo
    is 52×46 at the bottom of the desktop rail. It is hidden at 760 px wide
    and below, and at 404 px tall and below. It was verified in the running
    application.
  - **The comprehensive review of PR 2 is done** (documentation fixes
    only), and the final verification passed. **The owner approved PR 2
    for commit (2026-12-14).** They accepted:
    - the 404 px threshold for every role;
    - the residual case of names that wrap to two lines;
    - about 17.6 KB of initial page overhead;
    - the organizational limitations.

    It was committed, pushed and **merged as PR #62 into
    `yardenah/events-board` (`53cdcf1`, 2026-12-14).**
  - DEV verification may sign in as personas and produce the normal audit
    rows (M16-D27; [u_environment.md](u_environment.md) "Verifying against
    DEV").

- **Branding refinements** ("fix: refine application and email branding")
  are on `yardenah/branding-refinements`, created from `53cdcf1`. The owner
  approved them and authorized their commit (2026-12-15). **Merged as PR #63
  into `yardenah/events-board` (`bcd03a6`, 2026-12-15).**
  - **Implemented:**
    - the fallback sentence "אם הכפתור אינו עובד, ניתן ללחוץ על הקישור." (M16-D29);
    - `docs/brand/events-board-logo-transparent.svg`, which is the master
      without its tile, with a 445×445 viewBox (M16-D30);
    - `app/favicon.ico`, regenerated from that derivative as variant C
      (M16-D31). It was verified under the root path and `/MFT_Events` on
      production builds.
    - `emails/images/eventsBoardLogo.ts`, regenerated from the same
      derivative (M16-D32). It is still a 64×64 PNG shown at 32×32, and
      still decorative.
  - The master SVG keeps its tile. The derivative is the shared source of
    the favicon and the email logo.
  - The comprehensive review and final verification are done
    (2026-12-15), including the full CLAUDE.md chain.
  - Not verified: the organization's Outlook, real mail delivery, the real
    IIS and the organization's browsers.

- **Event-share email fixes** (access notes removed, the RLM in the time
  range, start and end rows for an event over several days) **merged as PR #64
  into `yardenah/events-board` (`73db907`, 2026-12-15).**
- **The space before the time in that email's "התחלה" and "סיום" rows**
  (2026-12-17) — on `yardenah/multi-day-email-spacing-fix`, created from
  `3441bc7`. **Implemented, verified, approved by the owner and merged as PR #66
  (`beed6a2`).**
  The organization already runs the same two lines of code, committed there by
  the owner after seeing them work in its Outlook
  ([dec_log.md](dec_log.md), 2026-12-17). Only this repository has the comments,
  the `check:dates` checks and the Memory Bank updates that go with them.
  - **For the next deployment package:** the organization's baseline is still
    `3441bc7e03cfedffca9cb41571a6cf17072b9f5f`, but its
    `lib/emails/eventShareEmailContent.ts` already has those two lines, so that
    file's checksum there will not match the baseline's. The package's copy adds
    only the comment above them. The notes must say that the difference is
    expected and the file may be overwritten, once a comparison shows nothing
    else in it was changed.

M16 is not complete.

**The public prefix** (2026-12-23) — on `yardenah/public-prefix-management`,
created from `beed6a2`. **Merged as PR #67 (`b7e2318`) and deployed by the owner
to the organization's DEV,** where the board opens at its full address. Not every
navigation or session-expiry case has been tried there. Two changes, kept apart
([dec_log.md](dec_log.md), 2026-12-23, five entries):
- **The rename** `/MFT_Events` → `/MFT_EventsBoard` in current settings,
  instructions, comments and checks. The organization had already made it by
  hand; for it this is not a new change.
- **The explicit prefix:** no Next.js `basePath`; `assetPrefix` for Next's own
  files, and the application adds the prefix everywhere else.
- **Confirmed on DEV by the owner, before this change:** with `basePath` pages
  were 404s; without it they load, and links lose the prefix.
- **Added the same day:** the trailing slash keeps the prefix, and a click or a
  refresh that needs a new session becomes one full page load (approved).
- **Deferred by the owner, not started:** signing in again in the background so
  that unsaved input survives, and three older gaps found on the way; both under
  "Known limitations".
- **Outstanding:** whether every kind of click works on DEV with prefixed links
  (V3). A synthetic test of Next's navigation headers failed there, and nobody
  knows yet which header or parameter is altered, or by what. No setting was
  changed because of it.
- **For the next deployment package:** the organization's `next.config.ts` has
  its own `images`, `serverActions` and `reactStrictMode`, and its copies
  already carry the new name. The file must be merged there, not overwritten.

**Multi-day event display** (2026-12-16) — on
`yardenah/multi-day-event-display`, created from `73db907`. **Approved by the
owner and merged as PR #65 into `yardenah/events-board` (`3441bc7`,
2026-12-17), then deployed to the organization by the owner.** The board
card shows an event over several days as dates without times, the detail page as
a full start and end, no detail page shows a duration, and every date and
relative label is Jerusalem's. The owner approved the display in the running
application. **The event form's time zone** was then added to the same branch:
the form reads and writes Jerusalem time, and an edit never re-sends a date
nobody changed ([dec_log.md](dec_log.md), 2026-12-16, two entries).
- **Mock data** (the real components in an isolated copy, fixed clock): the
  board and detail page at 320, 375 and 1440 px in both themes, as a member;
  the host's detail page and approval queue at 1440 and 375 px; the same page
  text from servers in UTC and in Jerusalem.
- **DEV** (read-only, a development server in UTC): every board card and its
  detail page, 45 as an organizer and 40 as a member, 14 and 11 of them over
  several days.
- **The email**: HTML and plain text byte-identical to `73db907`'s, again after
  the form's change.
- **The form** (the real form, pages and API routes in an isolated production
  build, with the session and the store replaced by in-memory ones): creating,
  editing and the request bodies in Chrome set to Israel, UTC, London and Los
  Angeles, against servers in Israel time and in UTC.
- **The form against the real DEV SQL Server** (2026-12-17, with the owner's
  approval to write one event): the real interface, API and database, nothing
  replaced. One draft was created, then saved with only a new title and with only
  a new end, in Chrome set to Israel and again set to London. `StartsAt` and
  `EndsAt` were read back after each save: neither moved with the title, and only
  the end moved with the end. Every other event, registration and user was the
  same before and after. The draft, "TZ smoke test 3", is still on DEV.
- **Seconds and milliseconds** in a stored date are covered by automated checks
  only (`check:dates` and the in-memory build above): the form enters whole
  minutes, so every date the DEV test stored ended in `.000`.
- **Not verified:** the screens and the form in the organization's environment,
  including its server's time zone and its browsers; a screen reader; browsers
  other than Chrome.

**Unverified:**
- the real IIS (headers simulated);
- real delivery through the organization's mail service, and whether that
  service adds recipients of its own;
- the new favicon in the organization's browsers (the owner checked it in
  their own Chrome);
- the email in the organization's Outlook, with images on and blocked.

**M13, organizational users and sign-in — all eight local slices (S0–S7)
done, accepted and committed locally; the pre-PR DEV integration checks
(V18–V20) passed on 2026-11-30 and are accepted. M13 is not complete. PR #57
was merged into `yardenah/events-board` as `2f4cdcf` (and the greeting, PR
#58, as `13ee365`); nothing is deployed.**

**M14, People and Events on two SQL Server instances** — **merged** into
`yardenah/events-board` by PR #59 as `6ea74bc` (2026-12-08); nothing is
deployed ([dec_log.md](dec_log.md), 2026-12-07). Two pools and two required
connection strings, People SELECT-only and never joined to the Events
tables, fail-closed, `db:check` checking both targets and their collation.
Verified on DEV with both strings equal — two pools on one database, **not**
a two-server verification (V7, V8, V9, V33 stay open).

**M15, environment configuration and authentication modes** — **merged**
into `yardenah/events-board` by PR #60 as `e5fc182` (2026-12-10); nothing is
deployed ([dec_log.md](dec_log.md), 2026-12-09, "M15", and 2026-12-10, "M15
targeted verification and approval"). Three env
files (`.env`, `.env.development`, `.env.production`) replace `.env.local`,
with the database settings in `.env` only and the layout enforced by the
application and every database script; the seed needs
`EVENTS_FIXTURE_DATABASE=yes` in `.env`; `EVENTS_AUTH_MODE` (`iis` default,
`local`, `personas`) decides the identity source instead of `next dev`.
Verified locally and against the shared external DEV database (V34–V35
below), including a real employee's `local`-mode sign-in; nothing in the
organization (IIS, PM2, Windows, QA, Prod — V11, V35's E3 part, V36). **After
the merge every existing checkout must move from `.env.local`** ([README.md](../README.md),
"Moving an existing checkout from `.env.local` (M15)").

M13's states, kept apart:
1. **S7 documentation:** accepted and committed locally on 2026-11-30,
   including the refinements for one SQL login and one environment file.
2. **The eight local slices (S0–S7):** complete and committed locally.
3. **The pre-PR DEV integration checks** (V18–V20 in the matrix below):
   run on 2026-11-30 under their own approval, against DEV, on a local
   production build with `/MFT_Events` and simulated IIS identities — all
   three verified for what a local build can show (85 of 86 checks passed;
   the one failure was the test's wrong expectation of 404 for a DELETE the
   persona route does not support, which answers 405 — not a defect), and
   accepted by you on 2026-11-30 ([dec_log.md](dec_log.md), 2026-11-30,
   "M13 V18–V20" and "M13 V18–V20 accepted"). Not evidence for IIS,
   production or email delivery.
4. **M13 as [TASKS.md](../TASKS.md) defines it:** not complete; its last
   criterion is running the deployment checklist in the organization's
   environment.
5. **Deployment readiness:** not reached; every Blocker row in the matrix is
   open.
6. **Deployment and go-live:** not started.

**The final review (2026-11-30)** of the whole M13 diff found no Critical or
High issue. Your decisions on its findings, and the corrections made under
them, are in [dec_log.md](dec_log.md), 2026-11-30, "M13 final review".
Briefly: local fonts, telemetry off and an offline Windows deployment
workflow (R2); `db:check`'s People columns and `IsActive` type (R3) and its
failure rule (R4); the invite picker's stale answer (R6); personas closed in
a production build whatever `NODE_ENV` it is started with (I1); the username
invariant (R1) and the collation wording (I3) documented; R5 accepted and I2
reviewed, with no change. You accepted the corrections and their
verification on 2026-12-01, after the organizer/member click-through on the
development server passed ([dec_log.md](dec_log.md), 2026-12-01, "M13
final-review corrections accepted"). The branch is pushed and is
[PR #57](https://github.com/Kiloma-Advanced-Solutions/mft-rsvp/pull/57).
Its Copilot review's three findings are corrected, accepted by you and
pushed to the PR on 2026-12-01 ([dec_log.md](dec_log.md), 2026-12-01, "PR
#57 Copilot review"): `db:check` no longer passes unknown People permissions, the account
indicator is announced on a phone, and a People name no longer decides
eligibility. Its second round is corrected and pushed too: stale search
results keep AA contrast, and a NULL People name no longer breaks sign-in. The macOS offline build (V31) is not evidence for the
Windows deployment, which stays open (V32).

The S5, S6 and S7 work is accepted; the integration and deployment checks
are the matrix below.
On `yardenah/m13-organizational-auth`, created from `yardenah/events-board`
at `d439a79`. S0 (`552d283`) is documentation only — the M13 requirements,
the decision register and this plan. S1 (`c314a88`) is migration 0005, applied
to shared DEV on 2026-11-23 and verified there; it is **not** applied to
production (see [dec_log.md](dec_log.md), 2026-11-23). S2 (`fd2eed8`) is
signed sessions, the IIS identity check, page redirects and development-only
personas ([dec_log.md](dec_log.md), 2026-11-24). S3 (`9cf2b2e`) is
organizational sign-in at `/api/user`, the read-only People directory, employee
mapping rows, and the end of the development default persona
([dec_log.md](dec_log.md), 2026-11-25). S4 (`fd00391`) is People-backed user
display: one resolver for every user the board shows, batched reads of only
the people a screen needs, other employees' roles from `Events_UserRoles`, and
the signed-in user built from the token alone ([dec_log.md](dec_log.md),
2026-11-25, "M13 S4"). S5 — the People search behind the invite and share
pickers, inviting and sharing an employee by username (in the request body),
and no whole-directory read anywhere — is the local commit on top of
`fd00391` titled "feat(auth): implement M13 S5 People-backed invitation and
sharing search" ([dec_log.md](dec_log.md), 2026-11-26, "M13 S5" and "M13 S5
follow-up"; 2026-11-29, "M13 S5 refinement"). S6 — serving the board under a
base path from `NEXT_PUBLIC_EVENTS_BASE_PATH`, with the start-up guard — is
the local commit on top of it titled "feat(auth): implement M13 S6
application base path" ([dec_log.md](dec_log.md), 2026-11-29, "M13 S6" and
"M13 S6 accepted"). S7 — the deployment runbook, the production environment
template and the verification matrix, documentation only — is the local
commit on top of `4f1fa94` titled "docs(auth): document M13 S7 deployment
runbook and environment template" ([dec_log.md](dec_log.md), 2026-11-30,
"M13 S7", "M13 S7 follow-up" and "M13 S7 accepted"). How it all
works: [a_system.md](a_system.md) "Sessions and sign-in". The requirements are
in [TASKS.md](../TASKS.md) §5 M13, the approved decisions in the M13 register
in [dec_log.md](dec_log.md) (2026-11-22). Under M13, `next dev` ran on
development personas and a production build signed employees in through IIS;
since M15 the mode is configured (`EVENTS_AUTH_MODE`), not implied by
`next dev`.
Employees show their People name, with computed initials and no job title.

Slices, each finished with the command chain in [CLAUDE.md](../CLAUDE.md)
before the next starts, and each started only on explicit approval:

| Slice | Scope | Verified locally | Needs your approval or the organization's environment |
| --- | --- | --- | --- |
| S0 | Documentation: this file, [TASKS.md](../TASKS.md) M13, the M13 register, the Server Actions convention in [CLAUDE.md](../CLAUDE.md) and [a_system.md](a_system.md) | Review | Your review |
| S1 | Migration 0005, additive: `Events_Users.UserName` and nullable display columns; `Events_UserRoles` | `check:tsql`, script review; applied to shared DEV 2026-11-23 and verified | Applying it to production (SQL Server 2008 R2), after the checks below |
| S2 | Session core: `jose`, the server-only token module, cookie and identity helpers, `getCurrentUser()` from the token, the `proxy.ts` redirect, `/unauthorized` and `/server-error`, development personas on the same token, `401 session_expired` and the reload in `fetchJson`, a new `check:auth` self-test | Done (`fd2eed8`): the full chain with `check:auth`; all five personas against DEV; a local production build with simulated IIS headers | The IIS checks below |
| S3 | Sign-in: `/api/user`, the configured People name, creating the mapping row, auth logging, a `db:check` probe of People | Done (`9cf2b2e`): the full chain with `check:auth` and `db:check`; a local production build on 127.0.0.1 with simulated IIS headers against DEV, two People test accounts | The IIS checks below |
| S4 | Reading users: joined to People and the role table, only the users a page needs, no title for employees | Done (`fd00391`): the full chain with `check:auth` and `db:check`; the user read run read-only against DEV; an organizer and a member persona under `next dev`; a local production build on 127.0.0.1 with simulated IIS headers, the two People test accounts and one draft test event | The collation check below |
| S5 | People search with `purpose=invite` and `purpose=share`, inviting and sharing by username, the pickers; follow-up: one-character prefix search, a results area of fixed height; refinement: result and selection motion, delayed loading feedback, usernames in request bodies | Done, committed locally (not pushed); accepted by you in the browser on 2026-11-29 (below): the full chain with `check:auth`, `check:logging` and `db:check`, and three deliberate-breakage passes; the search statement timed read-only on DEV; under `next dev` as an organizer persona, an employee who had never opened the board found, invited by username (one user row created, then reused), and the page and colours checked; that employee's first sign-in on a local production build on 127.0.0.1 with a simulated IIS header reusing the row; a share by username to an invited test employee through every check up to the unconfigured mail service; fixture isolation on a local production build | No email was delivered; the integration checks below |
| S6 | Hosting: `basePath: "/MFT_Events"` from a build-time setting, the `fetchJson` prefix, absolute URLs from the configured application URL, the cookie path, share and email links with the prefix | Done, accepted by you and committed locally ([dec_log.md](dec_log.md), 2026-11-29, "M13 S6" and "M13 S6 accepted"): `NEXT_PUBLIC_EVENTS_BASE_PATH`, `lib/basePath.ts`, the start-up guard; the full chain with `check:auth` 414/414 and a 19-of-19 breakage pass; root and prefixed production builds on 127.0.0.1 with simulated IIS headers (sign-in, refusals, loop guard, cookies, assets, isolation, logs, audit); the guard against real starts; a browser click-through under the prefix on `next dev` with fixture personas and the S6 test event; your own browser acceptance, including no persona picker or persona API on the prefixed production build | Real IIS forwarding exactly `/MFT_Events`; build and start with the same value (S7 checklist) |
| S7 | Architecture and environment documentation; the deployment checklist | Done, accepted by you and committed locally ([dec_log.md](dec_log.md), 2026-11-30, "M13 S7", "M13 S7 follow-up" and "M13 S7 accepted"): the runbook [docs/deployment.md](../docs/deployment.md), the production template `.env.deployment.example` (removed in M15; its guidance is now in the three templates and docs/deployment.md), this file's verification matrix; the environment-file behaviour checked in an isolated copy with dummy values; the full chain | Running the checklist (the matrix below) |

**S5 manual acceptance (2026-11-29).** You reviewed S5 in the browser under
`next dev` and accepted the overall search experience: the one-character
prefix search, the restored placeholder "שם או שם משתמש", the result
transitions, the delayed loading feedback and the sliding, bounded area for
ticked people. You also checked the difference between the two searches on
the invite-only test event: an employee who was not invited did not appear in
the share search, and appeared once invited — sharing an invite-only event
reaches only people who can already see it, while the invite search offers
anyone who may be invited. That is the intended rule, not a bug. The
acceptance covers what you tried in the browser.

**S6 manual acceptance (2026-11-29).** You tested S6 under `next dev` with
the base path and on a prefixed production build in your own browser, and
accepted it; the production build showed no persona controls and
`/MFT_Events/api/session` answered 404 ([dec_log.md](dec_log.md),
2026-11-29, "M13 S6 accepted").

### M13 verification matrix

The one record of what has and has not been verified for M13's integration
and deployment. **How** each check is done is in
[docs/deployment.md](../docs/deployment.md) (the step column); this table
says only where each stands. Update a row when its evidence exists — never
because related documentation or a local test exists.

Classes: **Blocker** — must be closed with evidence before employees can
reach the board (the go-live gate in docs/deployment.md); **Pre-PR** — the
separately approved DEV integration phase after S7 is committed and before the
M13 pull request (decision S7-5); **Go-live gate** — settled or explicitly
accepted by you before go-live; **Open, not blocking** — open, but blocks
neither deployment nor go-live; **Deferred** — outside M13 or accepted.
"Org" is the organization's environment; nothing in this table has been run
there.

| # | Item | Status | Why it is open | Evidence that closes it | Where (step) | Who | Approval or dependency | Class |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V1 | IIS **replaces** a browser-sent `Authorization` header, POST included | Open | Only simulated locally (S2–S6); never exercised through IIS | A request through IIS naming someone else acts as the signed-in person | Org (E2) | Tester, Ops | Deployment done | Blocker |
| V2 | Next.js reachable only through IIS | Open | Depends on the host and network (ORG-5) | A direct request from another machine gets no connection | Org (E1) | Ops | — | Blocker |
| V3 | The board works under `/MFT_EventsBoard` with the prefix removed before Next.js, and clicks keep it | **Open; partly observed on DEV (2026-12-23):** page requests work without `basePath`, so Next.js receives paths without the prefix. This replaces the earlier assumption that IIS preserves it. Since then the owner deployed the explicit prefix to DEV and the board opens at its full address | The clicks below are not recorded one by one; that AuthProxy removes the prefix is inferred; a synthetic test of Next's navigation headers failed there, unexplained | Links, filters, Create, Back and Forward stay under the prefix by clicking; other casings recorded | Org (D3, E3) | Ops, tester | — | Blocker |
| V4 | Relative `Location` headers reach the browser unchanged | Open | Same; a change would break sign-in | Sign-in redirects through IIS land back on the page | Org (E3) | Tester | — | Blocker |
| V5 | The identity IIS sends: `DOMAIN\username` or bare, the `EVENTS_IIS_DOMAIN` value, and that the username is the person's `People.UserName` (compared without regard to case) | Open | S3's tests simulate the header | A real employee signs in under their People name | Org (A3, E3) | Ops, tester | — | Blocker |
| V6 | What IIS and any proxy log: query strings, request bodies (the search text and by-username usernames travel in bodies), cookies, `Authorization` | Open | Outside the application; nothing here can promise a body is never logged | Ops's description of the logged fields; your written acceptance of anything sensitive | Org (E5) | Ops, you | — | Blocker |
| V7 | Production SQL Server 2008 R2 target: version, driver, TLS and TDS connection | Open | Only Azure SQL DEV so far | `db:check` against the production target | Org (B1) | DBA | Your approval to connect | Blocker |
| V8 | Grants of the board's **two SQL logins** (M14-D5: the Events login, one for the application and migrations as M13-D-S7-8, with no People access; the People login, SELECT only on People) — originally M13's one login: SELECT only on People; the application's Events permissions; the runner's and migrations 0005's and 0006's permissions (B2); no `sysadmin`, `db_owner` or `db_ddladmin`, and since 2026-12-27 no `DELETE` on the board's tables. Separately, `INSERT` and `UPDATE` on `Events_UserRoles` for the permissions application's login | Open | The organization's existing login is not known to hold every B2 permission (ORG-11). The DEV login is `db_owner` and can write People (M13-D16), so DEV says nothing about production; the application never writes People, and `check:tsql` refuses a write through the interpolated People name | The DBA's record of the login's effective permissions against B2; `db:check` "People permissions" = SELECT only (since the PR #57 review, only an explicit SELECT 1 with INSERT, UPDATE and DELETE 0; an unknown answer is a FAIL, and how 2008 R2 answers for People in another database is not yet seen) and "CREATE TABLE permission" OK, with `db_owner` and `db_ddladmin` false or explicitly accepted by you; E4 exercising the actions | Org (B2) | DBA | Your approval for any grant or revocation | Blocker |
| V9 | Production People name, its six columns and `IsActive` as `bit`, and People's `UserName` collation equal to the Events database's | Open | A mismatch makes sign-in and the role match compare usernames by two collations, and stops index seeks on People for every user read (B3); a missing column or a non-`bit` `IsActive` is a `db:check` `FAIL` since the final review (R3) | `db:check` exits 0 with no `FAIL`; People lines OK, collations equal | Org (B1, B3) | DBA | Your approval to connect | Blocker |
| V10 | Migration 0005 on production: pending as B3 finds it (0006 follows it, V37), precondition, backup, apply, catalog check | Open; applied and verified on DEV only (2026-11-23) | Never run on SQL Server 2008 R2; the precondition's refusal path never exercised | `--status`, a backup id, exit 0, the catalog checks | Org (B3, B4, C1, C2) | DBA | Your approval for each of the backup and the run; window agreed | Blocker |
| V11 | The environment files for build, start and the database scripts (since M15: `.env` and `.env.production` on a host, the database settings in `.env` only, no `.local` file); nothing in PM2; the same base path at build and start; no `$` in values, checked by the operator in each populated file | Verified locally with dummy values (2026-11-30, S7, for the single `.env.local` of the time; 2026-12-09, M15, for the three-file layout and its guards — `check:env`, real starts); open on the host | PM2, the host's OS and Windows line endings untested; the `$` rule is a documented limitation (V28) that only the real values can satisfy | D1 manifest shows `/MFT_EventsBoard`; each process logs `app.started`, `auth.mode` `iis` and no `config.base_path_mismatch` or `config.env_layout`; the operator's check that no value contains `$` | Org (D1, D2) | Ops | — | Blocker |
| V12 | One session secret for every PM2 process; `NODE_ENV=production`; `kill_timeout` of at least 1.6 s; log paths and rotation | Open | The repository has no PM2 configuration | Ops's PM2 settings; sign-in survives requests served by different processes | Org (D2) | Ops | — | Blocker (secret, `NODE_ENV`); the rest go-live gate |
| V13 | Personas and fixtures absent from a production build | Verified locally: S2, S5 and S6 production builds, your own check on 2026-11-29, the V20 run on 2026-11-30 (persona route 404 for GET and POST, a signed persona token refused, fixtures neither invitable nor shareable), and since the final review (I1) also for a production build started with `NODE_ENV=development` (persona route 404, no-cookie pages to `/api/user`, a missing identity refused; before the fix it answered 401 and offered personas) | Not yet seen in the organization | No switcher; `/MFT_EventsBoard/api/session` answers 404 | Org (E3) | Tester | — | Blocker |
| V14 | End to end in the organization: real sign-in, reload after the hour, a role granted and revoked by the permissions application, an inactive employee refused, an invitation to someone who never opened the board | Open | Needs the deployed board and real identities | E4 recorded | Org (E3, E4) | Testers, permissions team | Your approval for each role and test event | Go-live gate |
| V15 | `X-Request-Id` through IIS; audit row and log line correlated | Open | Through IIS untested; correlation verified locally (M12) | E4 recorded | Org (E4) | Tester, Ops | — | Go-live gate |
| V16 | Rollback position | Open: **no rollback candidate established** | The first deployment has no earlier compatible build; builds before M13 must never run in production | A validated candidate (A4), or "none — roll forward" recorded | Local + Org (A4) | Dev, you | — | Go-live gate |
| V17 | `AllowEmails` — what it means | Open | A business question for People's owner (M13-D13); the board does not read it | A written answer, or your decision to carry it forward | — | People's owner, you | — | Go-live gate |
| V18 | A successful invitation by username, and the locally verifiable part of a share by username, under `/MFT_Events` | **Verified on DEV, local production build (2026-11-30)**; accepted by you 2026-11-30 | — (email delivery stays V21) | Recorded: invite and share searches; invitation by username 201 on PersonID 28185's existing row, exactly one invitation, no new `Events_Users` row; duplicate (both routes), self, unknown, malformed, empty and fixture refused; revoke and re-invite by id; shares by username and by id 503 `email_not_configured` after the server logged `mail.not_configured` (`no_api_url`), which comes only after the email rendered; the link `http://127.0.0.1:3001/MFT_Events/events/<id>` on the host's page and in an isolated render of the real template, prefix once ([dec_log.md](dec_log.md), 2026-11-30, "M13 V18–V20") | DEV (A5.1) | Dev | Done under your approval of 2026-11-30 | Pre-PR |
| V19 | A share to an eligible employee with no `Events_Users` row, creating no row | **Verified on DEV, local production build (2026-11-30)**; accepted by you 2026-11-30 | — | Recorded: the recipient, a People test record with no row, refused on the invite-only event (409 `recipient_cannot_view`); after the switch to public, offered by the share search by username only and shared to 503 `email_not_configured`; no `Events_Users`, role, invitation or registration row for them before, during or after; the audit rows carry no subject ([dec_log.md](dec_log.md), 2026-11-30, "M13 V18–V20") | DEV (A5.2) | Dev | Same | Pre-PR |
| V20 | The production build driven over HTTP by an organizational test employee who manages an event | **Verified on DEV, local production build (2026-11-30)**; accepted by you 2026-11-30 | — (real IIS is V1–V5) | Recorded: PersonID 28187 with a temporary `organizer` role row (removed afterwards) signed in through `/MFT_Events/api/user`, created, edited and published the dedicated event and managed its invitations and shares; refused: a member (PersonID 28185) on nine management actions, 28187 on another organizer's event, a missing identity, a mismatched identity, a persona token, the persona route, unprefixed paths; audit actor and subject as expected; no identity in any log line ([dec_log.md](dec_log.md), 2026-11-30, "M13 V18–V20") | DEV (A5.3) | Dev | Same | Pre-PR |
| V21 | A delivered share email | Open | No mail service locally, and it is reachable only inside the organization's network. A share by username to an invited test employee passed every check live (recipient resolved, able to see the event, link built, email rendered) and stopped at 503 `email_not_configured`, writing only its audit row — not evidence of delivery | One message received by a recipient you approve, sent by a build that puts the recipient in BCC (2026-12-28), with its audit row and `mail.*` log lines | Org (E6) | Tester, mail service owner | Your approval of the recipient | Open, not blocking: not a blocker for S7, the PR, merge, deployment or go-live (decision S7-4); required before claiming the email integration works |
| V22 | Production People size, and the search's performance on it | Open | The search reads all of People by name; DEV numbers are below | A timing on production | Org (B3, E4) | Tester, DBA | — | Open, not blocking |
| V23 | Whether production holds the five fixture rows | Open | Unknown; if it does, they are shown where they already appear, but nothing new can be started with them outside `next dev` (S5, D2) | Recorded in B3 | Org (B3) | DBA | — | Open, not blocking |
| V24 | Three eligible People usernames outside the accepted pattern (two with Hebrew letters, one with a `#`; counted by `npm run db:check`), refused as not eligible | Open | A data question for People's owner (S3, C4); the pattern was not widened | An answer; the pattern unchanged until then | — | People's owner | — | Open, not blocking |
| V25 | M12: an in-flight audit write flushed on a graceful stop; the D16 performance findings | Accepted risks | Accepted at M12's merge, not passed | — | — | — | — | Deferred |
| V26 | HTTPS, and `Secure` cookies | Not started | Outside M13 | — | — | — | — | Deferred |
| V27 | Cleaning up the S5, S6 and V18–V20 DEV test data | Kept by your decision of 2026-11-30: no consolidated cleanup, inventory or plan now; not done | Not causing a problem; production uses a separate database | — | DEV | Dev | Your approval, if ever wanted | Deferred, not blocking |
| V28 | Consistent environment loading: Next.js and the database scripts reading `$` in a value the same way | Deferred improvement (decided 2026-11-30, not part of M13; M15 kept Node's own loader for the scripts by decision, so it stays open) | Next.js expands `$`, Node's `--env-file` does not; fixing it means changing how the scripts load the file. Not a deployment blocker **provided no value contains `$`** (V11); if the organization cannot supply such values, this must be addressed before they are used | A separately approved change, verified with a value containing `$` | Local | Dev | Your approval | Deferred |
| V29 | Separate runtime and migration SQL logins | Deferred improvement (decided 2026-11-30) | One login for the application and migrations is the approved configuration (M13-D-S7-8); separate logins would keep schema-change rights away from the running board | — | Org | DBA, you | Your decision | Deferred |
| V30 | Offline readiness in the repository: fonts served locally with their licences; telemetry off in the production template; no other build- or run-time internet dependency | **Implemented locally and accepted by you** (final review R2, 2026-11-30; accepted 2026-12-01, committed locally) | — | `app/fonts/` (five Google Fonts web subsets, byte-identical to those `next/font/google` downloaded, and two OFL licences); `NEXT_TELEMETRY_DISABLED=1` in `.env.deployment.example`, read by `next build` from `.env.local` (since M15: pre-filled in `.env.example`, read from `.env`); inspection: the only other outbound requests are the internal mail service and SQL Server; external URLs in the build are documentation strings and source-map paths only | Local | Dev | — | Pre-PR |
| V31 | A production build with no network access | **Verified locally on macOS** (2026-11-30): a clean copy, a fresh home directory and a scratch `.env.local` from the template with dummy values, built inside a macOS process sandbox that refuses every IP connection; unchanged HEAD as the control failed there ("Failed to fetch Rubik/Geist Mono from Google Fonts"), the corrected tree built with exit 0 and no telemetry notice; started in a sandbox allowing only loopback, it served the page, CSS and the five fonts from `/MFT_Events/_next/static/media/`, the browser requested nothing from any other host, and Rubik's glyph widths for Hebrew, Latin and Latin Extended at weights 300–700, and Geist Mono's, equalled the HEAD build's | macOS, not Windows; the sandbox is not the organization's network; says nothing about Windows binaries, the transfer or PM2 | — | Local | Dev | — | Pre-PR |
| V32 | The offline Windows deployment: preparation on a connected Windows computer matching the host (A6), the transfer, `npm ls --all` and the build on the host without internet (D1), start under PM2 (D2), fonts and assets served locally (E3) | Open | The host's Windows version and CPU architecture, its Node.js version and the preparation computer are not yet confirmed (ORG-1, ORG-2, ORG-18); PM2's availability on the host is unknown (ORG-4); never run on Windows | A6 recorded (commit, Node version, architecture, `npm ls --all` exit 0 on both sides); D1 build exit 0 inside the network; D2 `app.started`; E3 network panel shows only the board's own address | Org (A6, D1, D2, E3) | Ops | — | Blocker |
| V33 | M14: People and Events on two SQL Server instances — the People pool reaching SQL Server 2008 R2 (TLS, TDS) and running the user read's `VALUES` constructor and the search there; the Events pool on SQL Server 2022 `EventsBoard`; `db:check` "different servers" and "username collation" OK; a fresh-installation run of 0001–0006 (C-fresh) | Open; on DEV only with both strings equal (2026-12-07): two pools on one database, not two servers | DEV proves the split, not the servers; collations verified by hand as `Hebrew_CI_AS` on both | `db:check` exit 0 with both sections on their own servers; C-fresh's `--status`; E3–E4 sign-in and user reads | Org (B1–B3, C-fresh, E3–E4) | DBA, Ops | Your approval to connect and to migrate | Blocker |
| V34 | M15: the three-file layout and its guards — the app stops at start (`config.env_layout`) and every `db:*` script refuses before connecting when a `.local` file exists or a mode file sets a database setting; seed and reset (the reset is gone since 2026-12-27) refuse without `EVENTS_FIXTURE_DATABASE=yes` in `.env`; Git ignores every real env file | **Verified locally** (2026-12-09): `check:env` 42/42 in scratch directories with dummy values (no case connects); **2026-12-10**, after PR #60's Copilot review, 58/58: seed and reset refuse an inherited connection string that differs from `.env`'s, and every name comparison ignores letter case as Windows does (Windows' own semantics reasoned from Next's loader, not run on Windows; the case-insensitive file system tested on macOS); a real `next start` with a stray `.env.local` exited with `config.env_layout`; `next build`/`next start` read the base path from `.env.production` while `next dev` read it (empty) from `.env.development` | Next.js's own precedence is verified by real starts, not re-implemented; Windows untested | On the host: the moved files, the start-up log, `db:seed` refusing (docs/deployment.md, "Moving from `.env.local`") | Org (D1, D2) | Ops | — | Blocker |
| V35 | M15: authentication modes — `iis` (default) under `next dev` and `next start` with no development exemption; `local` and `personas` only on a genuine development server (**superseded for `local` by M16 S3**: `local` is now accepted under a production build, re-verified 2026-12-13, see [dec_log.md](dec_log.md) "M16"); a production build refusing `personas` even when started with `NODE_ENV=development`; the local-mode tripwires (`Authorization` header, non-loopback `Host`); cross-mode sessions refused | **Verified locally** (2026-12-09): `check:auth` 548/548; `next dev` in each mode with simulated headers and synthetic usernames; production builds in `local` and `personas` (started normally and with `NODE_ENV=development`) and in `iis` under `/MFT_Events`. **2026-12-10:** a real People account (named by you) signed in through `local` mode under `next dev` against the shared external DEV database — eligible, a one-hour session, role `member`, the board and an event page served, an authenticated API request reaching its handler, both tripwires refusing that session; the same account through a simulated IIS header on a `/MFT_Events` production build in `iis` mode; share links `http://localhost:3000/events/<id>` from `.env.development` and `http://company/MFT_Events/events/<id>` from `.env.production` (the latter computed under Next's env loader, as only managers see the link and no role was granted) | Not on an organizational workstation or the organization's DEV; the residual risks of `local` mode are documented and accepted, not removed | On DEV/QA/Prod only `iis` (E3's `auth.mode` line) | Org (E3) | Ops | — | Blocker (E3) |
| V36 | M15: an organizational workstation in `local` mode against the organization's DEV databases | Open | Whether workstations may reach the organization's DEV databases (network, logins) is the organization's | A sign-in as the developer's own account; the `auth.mode` warning; refusal of a request through any other host name | Org | Dev, DBA | The organization's approval to connect | Not a go-live blocker |

Added for the pending release, 2026-12-27:

| # | Item | Status | Why it is open | Evidence that closes it | Where (step) | Who | Approval or dependency | Class |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V37 | Migration 0006 with the old build stopped, and no older build started afterwards | Open; applied and verified on the external DEV only (2026-12-27) | Never run on a real SQL Server or on the organization's table names; which migrations its databases record is unknown | `--status` before and after, a backup id, the catalog checks | Org (B3, B4, C1, C2) | DBA, Ops | Your approval for the backup and the run | Blocker |
| V38 | Deleting, withdrawing and revoking through the organization's front end as `POST`, `PATCH` still passing, and `Content-Type: application/json` arriving on requests with no body | Open; shown locally through a throwaway proxy that refuses `DELETE` | What answered 405 on DEV has not seen the new requests | Each action done by clicking, no 405 or 415 | Org (D3, E4) | Ops, tester | Test events you approve | Blocker |
| V39 | Copy Link in the organization's browser over HTTP | Open; pasted correctly from a plain-HTTP address in Chrome, Chromium and WebKit locally | A browser version or policy may refuse it; the dialog then opens | The pasted link equals the event's address | Org (E4) | Tester | — | Go-live gate |
| V40 | Sharing an event that is over or cancelled, and an event in progress: its section, "מתקיים כעת", registering, its dates | Open; verified locally | Not seen in the organization, nor under its server's clock and time zone | E4 recorded | Org (E4) | Testers | Test events you approve | Go-live gate |
| V41 | The Events login holds no `DELETE` | Open | What it holds is not known; nothing was changed | The DBA's record | Org (B2) | DBA | Your approval for the change; after this release runs | Open, not blocking |

Known limitations from M13 that are facts rather than checks:

- **DEV test data.** Kept permanently, as approved: three mapping rows in
  `Events_Users` for People test accounts — PersonID 28185 and 28187 (S3) and
  28188 (S5, created by the invitation under test, id
  `41c531ef-c8bd-415e-9297-9fe6a5bb5d9f`). Removed on 2026-11-25 with
  approval: the S3 temporary role row and the S4 draft event and its
  invitation. **Still in place, kept for manual testing:** the S5 test event
  `dc87fab9-0f9e-400d-94fa-f22601b45b89` ("M13 S5 test — draft, do not
  publish", organized by the Daniel persona), published by hand on
  2026-11-26, with its invitation of PersonID 28188's row and more
  invitations of employees (not test records) made by hand on 2026-11-26 and
  later, which created their mapping rows — 11 invitations and 21 rows in
  `Events_Users` when read during S6 on 2026-11-29 (five of the invitations
  were made by hand that morning, before S6 began). **The S6 test event**
  `5a40af0e-775a-4186-9085-2e0c16ed622a` ("M13 S6 test", organized by the
  Daniel persona), created for the S6 click-through: published, now
  invite-only, two fixture registrations (Priya `going`, Tom `rejected`), no
  invitations when S6 ended; fixtures only. Also on DEV, not ours: an invitation of
  28187's row to Daniel's event `231c9cf9-…`, added from a manual browser
  session on 2026-11-25 (left as instructed). **Read on 2026-11-30, before
  V18–V20 and not caused by it:** the S6 event has one invitation of an
  employee (added from a manual session on 2026-11-29), and `Events_Users`
  holds 22 rows (5 fixtures, 17 employees); both left as they are. **The
  V18–V20 test event** `75808d44-b9b8-4c37-bd40-771c2aadda46` ("M13 V18–V20
  test — keep (verification data)", organized by PersonID 28187's row),
  created through the application on 2026-11-30: published, **public**
  (`open`, switched from invite-only for V19), starting 2027-01-20, capacity
  12, with one dormant invitation of PersonID 28185's row, no registrations
  and no co-hosts. All of this DEV test data — events, mapping rows,
  invitations, registrations and audit rows — is kept by your decision of
  2026-11-30 (V27, deferred, not blocking). The V20 temporary `organizer` role row of 28187
  was removed the same day by guarded SQL; the role table is empty again.
- **The People search reads all of People by name** (no name index, and the
  trimmed name predicates could not use one; People is not ours to index).
  On DEV (2,677 rows, 1,823 active with a username), a prefix search takes
  27–124 ms; one Latin letter ("a") reaches the 500-row cap, the largest
  one-letter Hebrew search matched 488. Production's People size, and its
  behaviour under load, are unknown.
- **The username travels in the body of the by-username routes** (since the
  S5 refinement; it was in the URL path). Neither the URL, `next dev`'s
  request line, the application log nor the audit row carries it. Whether IIS
  or a proxy logs request bodies is a deployment check; nothing here can
  promise a body is never logged.
- **Every page now depends on People being readable**: an invalid
  `EVENTS_PEOPLE_TABLE`, or a login without SELECT on People, fails the board
  and the event pages with a generic 500 (and, under `next dev`, the persona
  page) — not only sign-in. Not named in the log as a People problem.
- **A signed-in session is a snapshot** (S4, C1): name and role are the ones
  sign-in put in the token, for up to an hour, as before; the board no longer
  reads the session's user row on every request.
- **No `$` in an environment value** (documented limitation, accepted
  2026-11-30): Next.js expands `$` in a value and the database scripts do
  not, so a passing `db:check` or migration does not prove the application
  received the same connection string. The operator checks the populated
  file; a value that cannot be supplied without `$` cannot be used until the
  loading is made consistent (V28, deferred; not part of M13).
- **`local` authentication mode identifies nobody** (M15; under production
  builds too since M16 S3): every request that reaches a `local`-mode server
  acts as the configured employee, and the audit log cannot tell it from an
  IIS sign-in. The application refuses requests with an `Authorization`
  header or a non-loopback `Host` -- checks any direct client can satisfy,
  not access control; keeping the server unreachable from other people is
  the infrastructure's job (docs/deployment.md, "Authentication modes").
  Allowing it in production builds removed its development-only protection;
  the owner accepted that residual exposure (M16-D10). `npm start -- -H
  127.0.0.1` is recommended, not enforced. QA and Production run `iis`.
- **One SQL login for the application and migrations** (M13-D-S7-8): the
  approved configuration, matching the organization's setup. If migration
  0005's permissions stay granted, the running board holds schema-change
  rights it never uses. Separate logins are a deferred improvement (V29);
  whether the login has what it needs is V8.

**M12, application logging and the audit log — merged** (PR #56, merge
commit `d439a79`, 2026-11-17). The D16 performance findings and the
unverified flush of an in-flight audit write on a graceful stop were accepted
as known risks, not passed. The decision register for M12 is in
[dec_log.md](dec_log.md) (2026-11-17).

**C6, host participation — merged** (PR #54). The last of the pre-M11
stabilization branches. Hosts — the organizer and each co-host — take part in
their own events by role, with no registration: attendance is the hosts plus
everyone `going`, capacity is measured against it, and a host cannot register,
request a place or withdraw there. The rules are in
[TASKS.md](../TASKS.md) §4, why in [dec_log.md](dec_log.md), the invariant it
relies on in [a_system.md](a_system.md) "Seat-taking and concurrency".

**M11, the system redesign — complete.** M11 restyled the whole UI to the
Iron Numbers design system, which was supplied, and changed presentation
only: no rule, API, schema or permission changes. It was delivered in five
sequential PRs and approved follow-ups. PR 1 — design foundations, the
shared UI kit and the navigation shell — is merged (PR #46). PR 2 — the
Events Board: its cards and badges, filters and section navigation — is
merged (PR #48). PR 3 — the
detail page, the host's actions and sharing, and host management — is merged
(PR #49). PR 4 — the create and edit forms, the approved removal of
explanatory copy, the viewer's own status badges and the S9 kit cleanup — is
merged (PR #50). PR 5 — the event-share email in the M11 look, from the
approved mockup's "Variant C", with the approval event's access note removed —
is merged (PR #51). PR 6 — the board's section navigation slides its bar to a
new section, as the segmented control slides its pill — is merged (PR #52).
PR 7 — the background visual identity: the approved "Option G" illustration,
on the Events Board only — is merged (PR #53), which completed M11. The
desktop widths are unchanged by
M11: the board, the detail page and the forms keep the shell's 1120px column.
What M11 delivered is in [TASKS.md](../TASKS.md) §5.

**Pre-M11 stabilization — C1–C6 merged.** Eleven fixes and
behaviour changes requested after M10 were planned in six branches, C1–C6; two
of them were deferred into M11 — category colours (done in M11 PR 2) and the
explanatory-note review (done in M11 PR 4). Their temporary plan is retired:
each branch's rules are in [TASKS.md](../TASKS.md) §4 and its decisions in
[dec_log.md](dec_log.md). M11 ran before C6, reversing the planned order.
Merged: C1 (removing the workshop pages, PR #41), C2 (UI text fixes, PR #42),
C3 (rejected users on open events, PR #43), C4 (event date rules, PR #44) and
C5 (soft deletion, PR #45, with migration `0003`). C6 is above.

M1–M10 are complete and merged into
`yardenah/events-board`: the original assignment's three `must` and two
`should` milestones; M6, the first post-assignment milestone, which moved
persistence to SQL Server (PR #24); M7, event cancellation (PR #28); M8,
removing and restoring attendees (PR #30); M9, invitation management
(PR #32), the third item on the original stretch list, promoted; and M10,
shareable event links and email sharing (PR #38). The UI is also
localized to Hebrew and RTL (PR #25), which changed presentation only; what it
fixed in place is in [a_system.md](a_system.md).

M13 is
specified in [TASKS.md](../TASKS.md) §5. The
rest of the original stretch list — the calendar view first, then the waitlist,
search, "my events", optimistic UI and a theme toggle — is unstarted.
Authoritative requirements for every milestone, extension and stretch goal:
[TASKS.md](../TASKS.md) §5.

## Status

Both screens are server-rendered end to end, and the controls on them act — for
attendees since M3, and for hosts since M4, M5, M7, M8, M9 and M10.

`/events` resolves the viewer, loads only the events that viewer may see, and
then filters them and sorts them into three sections — upcoming, cancelled and
past — shown one at a time, each with its count. The category and access
filters and the section live in the URL. Whoever may create an event gets a
**New event** action here.

`/events/[id]` shows one event to whoever may see it. An event that does not
exist and an event the viewer may not see produce the same 404, so the page
cannot confirm that a hidden event exists.

Attendees act: registering, requesting a place and withdrawing all go through
the registrations route, which enforces the [TASKS.md](../TASKS.md) §4 rules on
the server.

Hosts act too. A host can **create** an event, **edit** it in place, **publish**
a draft and **delete** it (M4), **decide the requests on it** (M5),
**cancel** a published event that is not over yet (M7), **remove** a
confirmed attendee or **restore** a removed one on an `approval` or `invite`
event (M8), **invite** existing people to an invite-only event or
**revoke** their invitations (M9), and **share** any event but a draft (M10).

An event is active until its **end**: while it is going on it stays among the
upcoming ones, takes registrations, and its page says "מתקיים כעת".

A new or moved start must be in the future (C4), and a draft whose start has
passed cannot be published until it is moved. A published event keeps its start
once it starts and its end once it ends, and a cancelled one keeps both — the
form shows a locked date disabled and says why. The rules are in [TASKS.md](../TASKS.md) §4 "Scheduling". The form's
dates are Jerusalem's on any computer, and a date nobody changed stays exactly as
stored.

**Nothing is physically deleted.** Deleting an event sets it inactive
(`IsActive`): the row
stays, and from then on it does not exist for anyone
— absent from the board, a 404 on its page and on every route, admins
included. Its registrations, co-hosts and invitations stay in the database,
unreachable. Nothing restores or purges a deleted event. A revoked invitation's
row stays the same way. How it works is in
[a_system.md](a_system.md) "Data layer" and "Managing events"; why, in
[dec_log.md](dec_log.md).

Since C6, hosts take part in their own events by role. Every count includes
them; "Who is going" lists the organizer, then the co-hosts, then everyone
`going`, and a host's version shows the hosts as plain rows with nothing to
remove or restore. A host's registration panel is a read-only "משתתפים"
panel. The cancel and delete confirmations open with the attendance, hosts
included, and any pending requests; the delete one then says the event is
removed for every user and cannot be restored.

A cancelled event stays on the board, in a section of its own, and its detail
page stays readable to whoever could see it before; registering, withdrawing
and deciding requests are closed on it, and its registrations are kept as they
were.

The approval queue is a host-only section of `/events/[id]` listing the requests
still waiting and the ones already turned down, with whatever message the
requester sent. A host approves or rejects each one, and the counts, the
capacity meter and "Who is going" re-derive on the spot. A person who was turned
down cannot ask again while the event is `approval` or `invite`, but if it is
switched to `open` they may register on their own, and their panel offers the
register button. A viewer is never shown their own "removed" or "rejected"
badge; hosts still see both. How it fits together is
in [a_system.md](a_system.md); why it behaves as it does is in
[dec_log.md](dec_log.md).

A host's "Who is going" carries a remove action beside each confirmed attendee
the host may currently remove, and a separate group of the people who were
removed, each with a restore action. A removed person cannot register again on
their own while the event is `approval` or `invite` — only a host can restore
them, and only while the event is published, is not over and has room —
but if the event is switched to `open`, ordinary registration is their way
back. Like the queue,
that host view is built only for people who may manage the event; everyone
else gets the plain attendee list.

Below "Who is going", a host of an invite-only event sees its **invitation
list**: who is invited and where each of them stands, a revoke action beside
each, and — while inviting is open — a picker for inviting one or several
people at once. Inviting does not register anybody — an invitee sees the event
and registers through the ordinary flow — and revoking leaves the person's
registration as it is. On an event that is no longer invite-only, a list left
over from when it was is shown read-only, and counts again if the event goes
back to `invite`. Like the queue, the list is built only for people who may
manage the event; an invitee sees nothing of it.

From the Share menu in the event's header, a host can **copy the event's
link**, over plain HTTP too — with the URL shown in a read-only field if the
browser refuses —
and **email it** to people picked from everyone who can already see the event.
The link is the event's own page and grants nothing: an invite-only event
stays a 404 for anyone not on its list, and nothing is invited, registered or
written. An event that is over or cancelled can be shared too, and the email
about a cancelled one says so. On a draft the Share menu
says why sharing is closed instead. How it fits together is in [a_system.md](a_system.md) "Sharing
events".

**Everything is persistent (M6).** Users, events and registrations live in SQL
Server behind the `lib/db.ts` contract the product was built on — kept, except
that registration writes were deliberately narrowed: there is no public
`registrations.create`, and generic updates take the restricted
`RegistrationUpdate`. Identifiers are UUIDs, and data survives a dev-server
restart. The product behaviour of
M1–M5 did not change. Taking a place and approving one are now safe under
concurrency, which closed the final-seat race earlier milestones had accepted.
The shape is in [a_system.md](a_system.md); running it is in
[u_environment.md](u_environment.md).

Nothing is inert: every control the product renders acts.

## What is actually implemented

Everything that is not the product was supplied. Do not rebuild it — see
[TASKS.md](../TASKS.md) §3 for the full inventory.

- Design tokens (light and dark) and the `components/ui/` kit.
- `components/events/` — cards, badges, date blocks, capacity meter; the
  board's cards, badges and date blocks restyled by M11 PR 2, the detail
  page's panel, sections, host actions and host lists by M11 PR 3, and the
  event form by M11 PR 4.
- `components/layout/` — app shell (the navigation rail, or a top bar on a
  narrow screen) and persona switcher; restyled by M11 PR 1, with the tokens
  and the `components/ui/` kit. Since M13 S2 the switcher renders on a
  development server only.
- The fixtures — 12 events and 5 people covering every state.
- `/api/session` (the API house-style example; development-only persona
  sessions since M13 S2).

The supplied start page at `/` and the `/styleguide` page were retired by C1:
`/` redirects to the board at `/events`, and the components the style guide
showed are kept in `components/`.

The product built on top of that: the board and the detail screen, the shared
permission and event-context layers beneath them, the registration write path,
the four host write paths added by M4, and the two request-decision routes added
by M5. M6 replaced the supplied in-memory store with the SQL Server persistence
layer, its schema and migration runner, the seed and reset tooling, and the
static SQL compatibility guard; the supplied HTTP reset endpoint was removed.
M7 added the cancel route, its shared rule, and the cancelled presentation on
the board and the detail screen, with no schema change.
M8 added the remove and restore routes, their two shared rules, and the host's
attendee list with its one client leaf, plus migration `0002` — the first schema
change since M6 — which admits the `removed` registration status.
M9 added the invitation route, its three shared rules, the host's invitation
list with its one client leaf, and a warning on a confirmed attendee who can no
longer see the event, with no schema change.
M10 added the sharing rule, the share-link builder, Copy Link and the
share-email picker (now in the header's Share menu, since M11 PR 3), the
share-email route, the email layer —
the organizational transport, the React Email shell and template, the HTML and
plain-text content, and Jerusalem-time email dates — plus the email preview
script and the image conversion script, with no schema change.
The shape of all of it is in [a_system.md](a_system.md).

## Deliberately absent

Not missing — decided against, for this milestone or for the exercise. A later
session should not treat any of these as an oversight to fix.

From C6's scope — why each was decided is in [dec_log.md](dec_log.md):

- **No host registration status.** A host is a participant by role; nothing
  new was added to `RegistrationStatus`.
- **No host badge or label.** Hosts appear as ordinary people in every list.
- **No filtering of legacy host registrations.** None is expected to exist;
  DEV's were removed once instead.
- **No host reassignment and no co-host management.** Nothing in the product
  changes an event's organizer or co-hosts after creation; a feature that did
  would have to resolve that person's registration under the event-row lock.

From M11 PR 4's scope — why each was decided is in [dec_log.md](dec_log.md):

- **No length limit on an event's summary.** A hard 110-character limit was
  proposed and dropped: nothing caps it in the form, the parser, the API or the
  schema, and the card line-clamps a long one.
- **No dropdowns in the event form, and no custom listbox in the kit.** Its
  choices are native radios shown outright; a select or a listbox for them was
  considered and not taken.

From C5's scope — why each was decided is in
[dec_log.md](dec_log.md):

- **No restore and no recycle bin.** A deleted event cannot be brought back
  through the product.
- **No retention period and no purge.** Deleted rows and their children stay for
  good; there is no reset.
- **No admin view of deleted events.** Deletion hides an event from admins too.
- **No new event status.** Deleted is not a lifecycle state; it is the event
  ceasing to exist for every reader.
- **No change to the delete confirmation** in C5 itself; C6 later reworded it
  (see "Status").

From M10's scope — why the sharing and email items were decided is in
[dec_log.md](dec_log.md). Send history was outside M10's scope rather than a
recorded decision, and extended `MAIL_SERVICE_URL` validation was deliberately
not implemented in this milestone:

- **No share token, slug or record.** The link is the event's own URL, so
  there is nothing to revoke or regenerate.
- **No access through sharing.** Copying or emailing a link invites nobody,
  registers nobody and takes no seat.
- **No sharing a draft.**
- **No emailing someone who cannot see the event.** (Emailing oneself is allowed
  since M16.)
- **No send history in the product and no notification record.** The
  product shows nothing about who shared what with whom. Since M12 the audit
  log records each email-share request -- who, which event, which recipient,
  when and the outcome -- readable through SQL only ([a_system.md](a_system.md) "Audit log").
- **No automatic retry and no bulk endpoint.** Emailing several people is one
  request per person, in sequence, best effort; a failed one stays selected for
  the host to send again by hand.
- **No `MAIL_SERVICE_URL` validation beyond a non-empty value.** The value is
  trimmed and trailing slashes are removed before `/sendMail` is appended, and
  nothing more is checked — unlike `EVENTS_APP_BASE_URL`, which must be a bare
  `http`/`https` origin. A malformed value is not rejected at startup or when
  read: it is found only when a send is attempted, and the send fails — the
  route reports it as a delivery failure (502). A well-formed but wrong URL is
  not detected either; the request goes wherever it points.

From M9's scope — why each was decided is in [dec_log.md](dec_log.md):

- **No registration changes.** Inviting registers nobody, and revoking never
  cancels or removes a registration, a `going` place included.
- **No inviting someone who may manage the event**, and nobody who is not
  already a user — the product has no way to create one.
- **No changing a dormant list.** While the event is not invite-only, its list
  is read-only: nothing can be added or revoked until access is `invite` again.
- **No inviting to a cancelled event or one that is over.** Revoking stays
  open there, so an invitation revoked then cannot be given back.
- **No inviting during event creation.** The list is managed on the detail page
  only.
- **No atomic bulk invite.** Inviting several people is one request per person,
  best effort; some may succeed while others are refused.
- **No invitation metadata in the product and no notifications.** Nobody is
  told they were invited. Since M12 the audit log records who invited or
  revoked whom, and when, readable through SQL only ([a_system.md](a_system.md) "Audit log").
- **No visibility of the list for invitees.** They cannot see who else is
  invited.

From M8's scope — why each was decided is in [dec_log.md](dec_log.md):

- **No removing or restoring on an `open` event.** An open event admits
  anyone, so a host has no say over who attends it; a removed person there
  registers again on their own.
- **No removing someone who may manage the event** — a host, a co-host or an
  admin. They step back out by withdrawing, like anyone else.
- **No invitation changes.** Removing and restoring write the registration row
  alone; neither revokes nor grants an invitation.
- **No removal metadata in the product.** Nothing stores why someone was
  removed. Since M12 the audit log records who removed or restored whom, and
  when, readable through SQL only ([a_system.md](a_system.md) "Audit log").
- **No confirmation on restore.** Removing asks first; restoring does not.

From M7's scope — why each was decided is in [dec_log.md](dec_log.md):

- **No restore.** Cancelling is terminal; nothing un-cancels an event, and
  editing a cancelled one leaves it cancelled.
- **No cancelling a draft or an event that is over.**
- **No registration rewrite.** Cancelling changes no registration row.
- **No cancellation metadata in the product.** Nothing stores why an event
  was cancelled. Since M12 the audit log records who cancelled it and when,
  readable through SQL only ([a_system.md](a_system.md) "Audit log").

From M6's scope:

- **No ORM.** The data layer is hand-written statements through the driver —
  see [dec_log.md](dec_log.md).
- **No event versioning or ETags**, so content edits stay last-write-wins.
- **No retry framework and no lock timeout.** With event-first lock ordering no
  known deadlock cycle currently requires one.
- **No schema beyond today's domain model** — no share-token or waitlist
  columns. Those belong to the milestones that decide them. M12's audit log is
  a separate table (migration 0004), not columns on the domain tables.
- **No database-level changes and no non-table objects.** The compatibility
  contract forbids `ALTER DATABASE` on the shared database and any view,
  procedure, function or trigger — see
  [docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md).

From M5's scope:

- **No request-message input.** The queue *displays* a message when a
  registration carries one, but nothing in the product writes one — only the
  fixtures do. Collecting them means reopening the registration write path.
- **No bulk approve or reject.** [TASKS.md](../TASKS.md) §5 asks for a decision
  on each request.
- **No optimistic UI** on any control, in M5 or anywhere else.

From earlier milestones, and still true: co-host management, and transferring
an event to another organizer.

Every remaining stretch goal is unstarted, including the **waitlist** with its
auto-promotion. **Managing invitations** was promoted to M9 and is delivered.
Note that approving somebody who can no longer see an invite-only event does
*not* add them to its invite list, and neither removing nor restoring an
attendee changes it; only a host's invitation does, and nothing invites anyone
on their behalf.

## Known limitations

Redirects that Next.js makes itself carry no public prefix, because it is not
told one (2026-12-23). Under a prefix these cases still leave the board for an
address outside it, a 404 in the organization. Loading a page by its address is
not affected, and none of them happens without a prefix.
- **An address with a doubled slash,** which Next repairs before the proxy runs.
- **Every click, if something in front of Next.js alters its navigation
  headers.** Suspected on DEV, not established.

Fixed the same day, verified locally only: an address ending in `/`; a click or
a refresh when the session has ended, whether its cookie is gone or refused; and
the blank board after a refused `router.refresh()`, which `beed6a2` had with or
without a prefix.

**Unsaved input is lost when the session ends** (measured 2026-12-23 against
`beed6a2`). The event form warns about nothing and stores nothing. While the
person stays on the form nothing reloads by itself; what is lost is lost on
Save, on a click away, or on a refresh.
- *Already so in `beed6a2`:* saving after the session ended. `fetchJson` reloads
  the page on `401 session_expired`; the server wrote nothing, and every typed
  value is gone without a word, on the create and edit forms alike. The share
  and invitation dialogs lose their ticked people the same way, and in a batch
  the summary of who was already reached. Leaving the form by a link loses it
  too, with a valid session as well.
- *New, under the prefix only. Accepted for now, a fix deferred*
  ([dec_log.md](dec_log.md), 2026-12-23, fifth entry): in `beed6a2` a prefetch
  -- scrolling a link into view, once the prefetched pages are over five
  minutes old -- renewed an ended session unnoticed, so a form open for more
  than an hour could often still be saved. Under the prefix a prefetch cannot
  renew it, so that Save loses the form. Without a prefix this still works.
- *New, and only if the session ends in the moment between a successful action
  and the refresh after it:* that refresh is now a page load, so the confirmation
  message disappears, or an open dialog closes. The action was done, once.

**Three separate gaps, all in `beed6a2` too, found in the same review and
deferred** (2026-12-23; read in the code, none reproduced):
- *Another person signing in from a second tab.* A page already open keeps
  showing what the first person saw, and its next action is done as whoever the
  session cookie names then. The server's checks are those of that person; the
  page is not told.
- *A stale edit overwrites a newer one.* Saving an event does not check whether
  somebody else saved it meanwhile. The form sends every field except a date
  nobody changed, so the last save wins, and the longer a form was open the
  likelier that is.
- *An uncertain outcome reads as a failure.* When the connection drops or the
  server answers 5xx after the work was done, the message says it failed.
  Repeating a registration is refused; creating an event or sending an email
  again does it a second time.

A build made with a prefix also cannot be opened directly, with nothing in front
that removes it: a page without a session redirects to sign-in without end.

Next.js prints an error from a page render, or an uncaught exception, to stderr
itself, unredacted, outside the application log. A database error during a
render can show the server host, port and login name there, and PM2 collects
it. This is accepted while the application is in development and must be
revisited before it handles sensitive production data. See
[dec_log.md](dec_log.md) (2026-11-12, M12 S2).

Migration 0004 (the audit table) is applied to the shared DEV database
(2026-11-15, see [u_environment.md](u_environment.md)). From then on, a server
running this branch against DEV writes a permanent audit row for every
audited API request and, with S5, for every render of the board, an event's
detail page and the create form; branches without S4 do not know the table
and are unaffected. A database without 0004 still serves every request, but each
audited one logs `audit.write_failed` (`sql_error`, SQL error 208). S4's
per-route outcomes and fault handling have been verified on DEV: the
E11 matrix's refusals and success paths for all 14 operations, and fault
injection -- a handler failure, a rolled-back transaction, a failure after the
commit (`post_commit_error`), a missing audit table and a timed-out audit
write, whose cancellation left nothing running on the server. One correct
audit row per request where one is due, none where the write failed, and the
API response unchanged throughout (see [dec_log.md](dec_log.md), 2026-11-15 D11
and 2026-11-16). S4's verification status on DEV, all 2026-11-16:

- **Passed** for the scenarios tested: refusals and success paths for all 14
  operations, fault injection, and a reduced race test (capacity, one winner
  per race, duplicate protection, audit rows).
- **D16 benchmark (D-S4-9):** passes at concurrency 1; **fails the p50
  criterion at concurrency 5** (Δp50 28.4 ms against a 25.4 ms limit; Δp95
  passes). The cause is not established; further investigation is deferred.
  Not a pass: accepted as a known risk for the merge (2026-11-17).
- **Unverified:** S4 at the original 20 concurrent requests (DEV's Basic tier
  saturates), latency under that contention (D-S4-8b has low-load evidence
  only), production performance, and SQL Server 2008 R2.

Page-view audit rows (S5) are written after the response. A child component
that fails after the page has recorded `success` leaves the row saying
`success` although the reader got an error page; the application log's
`next.request_error` with the same request id records the failure. A process
killed outright before the write loses the row. On DEV (session 1) every
page outcome except `error` was verified on a real render, and real browser
prefetches wrote no row; the `error` outcome is checked by `check:logging`
only. A graceful stop lost no rows and exited cleanly, but that test did not
show a write still in flight at the signal, so flushing in-flight writes is
unproven, as is PM2's `kill_timeout` on the server. The D16 page benchmark
ran only as an exploratory Stage 1 (concurrency 1, 50 measured requests per
run): the detail page was within the limits; the board's Δp95 (+42.7 ms) is
in the warning band and its Δp50 (+7.6 ms) is not conclusively within its
10 ms limit. The warning rerun, concurrency 5 and a formal page benchmark are
deferred. The thresholds are unchanged and none of this passed; the findings
are accepted as known risks and no longer block the merge (2026-11-17). A
graceful stop flushing a write still in flight is likewise accepted as an
unverified operational limitation. See [dec_log.md](dec_log.md) (2026-11-16,
M12 S5, S5 session 1 and S5 session 2).

The capacity invariant is held by an application protocol, not a database
constraint, and a host may still lower capacity below current attendance —
M4's rule, kept deliberately — so attendance above capacity remains a
reachable state. Since C6 attendance is the hosts plus everyone `going`, not
the `going` count alone, so an event whose capacity is below its host count is
full from the start. What cannot happen is a seat-taking operation adding to
it. Seat claims for one event serialize on its row. See
[a_system.md](a_system.md) "Seat-taking and concurrency".

C6 relies on an invariant nothing in the database enforces: no host holds a
registration on an event they host.

- **Older builds.** A pre-C6 build of the application writing to the DEV
  database could create new host registrations (and must not run there at all
  since migration `0006`). That over-counts the
  host, erring towards "full"; DEV's existing ones were removed once (see
  [dec_log.md](dec_log.md)), and one on a soft-deleted event was kept.
- **Co-hosts** are verified by pure rule checks and on a past seeded event,
  but by no database-backed test: no live event in DEV has a co-host, and the
  product cannot create one.
- **A capacity-label grammar quirk** is deferred: the meter's "N מתוך
  {capacity} משתתפים" reads "1 מתוך משתתף אחד" at capacity 1, and similarly
  awkwardly when attendance exceeds a capacity of two.
- **SQL Server 2008 R2.** C6's queries pass the static `check:tsql` floor and
  ran on Azure SQL DEV; they have not run on a real 2008 R2.

An event read is stitched from several reads of committed data, not one
snapshot; accepted for rendering. Only capacity-sensitive writes and invitation
writes re-decide under the event-row lock — see [a_system.md](a_system.md)
"Data layer". Since C5, withdrawing, rejecting and removing also take
that lock, to be ordered against a delete, but they do not re-decide under it.

Migrations are single-operator, and applied migrations are immutable by
convention only — see [u_environment.md](u_environment.md) "Migration operating
contract".

The SQL is written to the SQL Server 2008 R2 feature floor and statically
enforced; runtime verification has only been performed against Azure SQL DEV,
not a real 2008 R2 server. What remains unverified is listed in
[docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md)
"Deployment preflight".

C5's concurrency behaviour — soft delete against edits, lifecycle transitions,
seat claims and the three registration transitions — was verified only on
Azure SQL DEV, which runs `READ_COMMITTED_SNAPSHOT` and optimized locking. It
relies on `UPDLOCK` and lock ordering, both available on 2008 R2, but has not
been run against a real 2008 R2 server.

Migration `0006` is applied to the shared DEV database, so **a build without
`IsActive` must not run against it** — another worktree's dev server, the
integration branch until this work is merged. It would count revoked invitations
as standing, physically delete the row when it revokes one, and fail to delete an
event. A build from before C5 would try to delete events physically as well.

Concurrent edits to the same event are last-write-wins: `EventRecord` carries no
version, so M4 did not attempt optimistic concurrency, and M6 kept that. Named,
not solved.

Until 2026-12-16 the edit form could move an event's stored dates by the
difference between the server's and the browser's time zones, or by an hour in
autumn's repeated one. That is fixed, but dates it moved earlier are still
stored as moved, and nothing in the data tells them from dates a host chose. If
the server or a host's browser was ever outside Israel time, only the hosts can
say which events are wrong.

From the form, an event cannot be moved between autumn's two 01:30s: both read
the same, so the stored one is kept. A time the spring change skips is saved an
hour later without a message. Both accepted by the owner on 2026-12-16.

Nothing on a page moves by itself when an event starts or ends: its section, its
"מתקיים כעת" and its buttons change at the next navigation or refresh, and the
server refuses what has closed meanwhile. An event of several weeks stays at the
top of the upcoming ones for as long as it runs, since they are sorted by start.

The lifecycle and date rules are checked before the write, not under a lock, so a
request that passes just before an event ends may be stored just after. Only
seat-taking and invitations ask again under the event's lock.

A request left pending on an event that has been cancelled or is
over can no longer be decided by anyone, which is the accepted cost of
closing decisions the same way registration closes. Likewise, a `going`
registration on such an event cannot be withdrawn by its owner. Since M7 a host
can cancel an event in the product, so the cancelled case is reached through
ordinary use, not only through the fixtures. No cleanup behaviour exists. The
same holds for a `removed` row on such an event: removing and restoring close
with registration, so it stays removed.

Restoring gives a removed attendee their place back, not their access. If an
access change or a revoked invitation has since hidden the event from them, the
host's list warns about it on their row, `removed` or, once restored, `going`.
The fix is to invite them — possible only while inviting is open, so not once
the event is over or cancelled.

Revoking an invitation leaves a `going` registration standing. The person keeps
their seat and it counts against capacity, but they can no longer see the
event, so they cannot withdraw on their own — the registrations route answers
with a 404. While the event is neither over nor cancelled, a host can
still free the seat: by removing them, or by giving their sight of the event
back — re-inviting them, or moving the event off `invite` — after which they
can withdraw. Once the event is
over or cancelled, withdrawing, removing and inviting are all closed
while revoking stays open, so nothing frees that seat; deleting the event only
takes it out of reach together with the event — the row itself is kept. The host's list flags the row; nothing resolves it. This is the
accepted
cost of keeping invitation and registration independent — see
[dec_log.md](dec_log.md).

**Email delivery is implemented but not verified against the organization.**
What M10 verified, per PR #38: typecheck, lint, build and `check:tsql`; the
exact request shape, the error paths and Jerusalem-time dates against a
temporary local stand-in for the mail service; every refusal of the route
through a temporary route-level harness; and the UI as five personas against
that stand-in. None of it was kept as an automated test — the repository has no
test suite. **Not verified:** the real mail service, the real
`MAIL_SERVICE_URL` and sender values, actual delivery, and rendering in
Outlook 2016 — including the `data:` URI logo — none of which was available.
M11 PR 5's redesign was checked against the approved mockup in browsers only.
That covered desktop and phone widths, a simulated Outlook view (square
corners, no media query), images off and long content, plus static checks of
the rendered markup. Outlook 2016 rendering is still not verified. On
2026-12-13 the owner reported that the `tohenWhite` `data:` URI logo **is**
displayed in emails received in the organization's real environment (M16-D12);
the rest of the Outlook 2016 rendering has not been checked by this project.
The owner also saw the share email's time range as "11:40עד 13:40", and after
deploying PR #64 and PR #65 reported from the organization's Outlook
(2026-12-17) that the RLM fixed the same-day range, that the "התחלה" and "סיום"
rows had lost the space before the time, and that the rest of the email
displayed correctly. With a plain space there, the owner reports those rows
correct too ([dec_log.md](dec_log.md), 2026-12-17).
All of that was seen in emails sent with the recipient in `to`. Since 2026-12-28
the recipient is in `bcc`, with `to` and `cc` empty. The owner confirmed that the
mail service supports it; no email sent that way by this application has been
received yet (V21).

Sharing needs configuration in every deployment: `EVENTS_APP_BASE_URL` for the
link at all, and `MAIL_SERVICE_URL`, `EVENTS_MAIL_SENDER_NAME`,
`EVENTS_MAIL_SENDER_EMAIL` and `EVENTS_MAIL_SYSTEM_ID` for email. Without the
first, the Share menu says sharing is unavailable; without the others, every send
is refused as "not configured". [.env.example](../.env.example) is
authoritative.

Copying the link over plain HTTP rests on `execCommand("copy")`, which is
deprecated and which a browser or a policy may refuse. The URL is then shown in a
read-only field for copying by hand. The organization's own browser has not been
tried (V39).

A recipient who opens a shared link is not signed in by the link. In a
production build, with no session they are signed in through IIS on the way
and land on the event; under `next dev` they see it as whichever persona their
browser's session names, or are asked to pick one — see
[a_system.md](a_system.md) "Sessions and sign-in".

## Blockers

**The pending release** is blocked in the organization by V37 and V38, and here
only by the approvals under "Active milestone".

**None for M13's local work**: all eight slices are committed, and the
pre-PR DEV integration checks (V18–V20) passed on 2026-11-30 and are
accepted and committed. Next: the complete M13 review against the
integration branch, justified fixes and the full final verification chain,
then the M13 PR — each on your approval.
Migration 0005 is applied to shared DEV; on DEV, code from before M13 assumes
the display columns are never NULL, so the other developers are told before
S3 inserts the first organizational row. The checks that only the
organization's environment can answer are listed under "Active milestone";
they come before production, not before the slices.

Before production, carried over from M12: PM2's settings, `kill_timeout`
among them, must be checked ([u_environment.md](u_environment.md) "Logs and
the audit table in operation").

## Branches and worktrees

- Integration branch: **`yardenah/events-board`**. Milestone branches are created
  from it, and merged back through their own PR.
- The workflow and its conventions are in [u_environment.md](u_environment.md).

## Before saying you are done

Verification requirements and their sources are in
[c_conventions.md](c_conventions.md); the definition of done is
[TASKS.md](../TASKS.md) §7.

---

Last updated: 2026-12-30 — the UI/UX refinements: designs approved, S1
implemented and uncommitted. Before that, 2026-12-28 — the
organizational-compliance work, email recipients in BCC included, merged as
PR #68 (`0cc6400`). Before that, 2026-12-23 — the public
prefix, merged as PR #67 (`b7e2318`); 2026-12-17 — the space before the time in
the share email's start and end rows, merged as PR #66 (`beed6a2`).
Before that, multi-day event display
and the event form's time zone merged as PR #65 (`3441bc7`). Before that,
2026-12-15 — event-share email fixes merged as PR #64 (`73db907`). The branding
refinements merged as PR #63 (`bcd03a6`). Before that, PR 2 merged as PR #62
(`53cdcf1`); branding
refinements on `yardenah/branding-refinements`: fallback wording,
transparent SVG derivative, favicon (variant C) and transparent email
logo approved, implemented, reviewed and verified; the owner authorized
their commit and the pull request (PR #63). Before that, 2026-12-14 — M16 PR 1 merged (PR #61, `1864825`); PR2-S1
(logo and favicon) implemented, verified locally and approved by the owner;
PR2-S2 (email branding) complete, with a 32×32 decorative logo, and
approved; PR2-S3 (sidebar logo) complete and approved; PR 2 reviewed,
verified and approved by the owner, then committed on
`yardenah/application-email-branding` with a pull request into
`yardenah/events-board` (review and merge pending). Before that, 2026-12-13
— M16 planned and approved; PR 1 S1, S2 and S3
(override, recipient eligibility, local production build) implemented and
verified locally on `yardenah/local-testing-email-config`, uncommitted. M15 merged (PR #60,
`e5fc182`). Before that, 2026-12-10 — M15 approved and opened as a PR; M14
merged (PR #59, `6ea74bc`). Before that, 2026-11-30 — M13 S0–S6 committed locally on
`yardenah/m13-organizational-auth`, and S7 (documentation) accepted and
committed locally on 2026-11-30; the pre-PR DEV integration checks (V18–V20)
run, passed (85 of 86 checks, the miss a wrong test expectation) and accepted
on 2026-11-30, committed locally; DEV test data kept by decision (V27);
migration 0005 applied to shared DEV, not to production; nothing deployed.
M12 merged (PR #56, `d439a79`); M11 complete (PRs #46 and #48–#53); C6
(host participation) merged (PR #54).
