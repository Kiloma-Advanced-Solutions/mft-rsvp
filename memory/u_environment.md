# Operator Environment

How to run, test and work on this project. Development-environment context, not a
personal profile — no personal information is stored here.

## Running the app

The dev server is launched from the `events-board` configuration in
[.claude/launch.json](../.claude/launch.json), which runs `npm run dev` on
**port 3000**. Use that configuration rather than starting a server by hand.
Installation and the plain-terminal equivalent are in [README.md](../README.md).

Starting the process is not the same as serving a page. The pool opens on first
use, so the dev server starts with no database at all. But every board page sits
inside the app frame, `AppShell`, which resolves the signed-in persona from
the database — so no board page serves successfully until the connection
string is configured, the schema has been migrated and the fixtures have been
seeded. Since M13 S2 it also needs `EVENTS_SESSION_SECRET` in the untracked
`.env`, under `next dev` too: without a valid one a board page goes to
`/server-error` and an API call answers 500 ([.env.example](../.env.example)
says how to generate one; never copy a real value anywhere else).

**Environment files (M15).** Three, in the folder the command runs in, all
git-ignored: `.env` (shared, and the only place for the database settings),
`.env.development` (`next dev`) and `.env.production` (`next build`,
`next start`); the templates are `.env.example`, `.env.development.example`
and `.env.production.example`. Outside the organization, `.env.development`
sets `EVENTS_AUTH_MODE=personas`; in the organization, `local` with your own
`EVENTS_LOCAL_USERNAME`. A plain `npm run dev` with no mode set runs `iis`
and needs an IIS header on every request. Any `.env.local` stops the
application at start and makes every `db:*` script refuse.

**Worktrees.** A worktree under `.claude/worktrees/` has no env files of its
own. M15 is merged (PR #60, `e5fc182`), and the main checkout is on M15 with
its own `.env`, `.env.development` and `.env.production` (checked
2026-12-13, by variable names only). A worktree on an M15 branch therefore
symlinks the main checkout's `.env` -- the database settings and the secret,
unchanged -- and keeps its **own** `.env.development` (and `.env.production`
when needed), so its mode, base URL and test mail settings never change the
main checkout's. Checkouts still on a pre-M15 branch read `.env.local` and
keep their pre-M15 links. Moving any remaining checkout follows
[README.md](../README.md), "Moving an existing checkout from `.env.local`
(M15)". The `.env*`
rule in `.gitignore` covers files and links alike. A dev server started from a
worktree with none has no database and no session secret. Seeding is not optional in practice: the application has no way to
choose a development persona that does not exist, and the personas exist
only because the fixtures supply them. A framework error page rendering is not the app working. The sequence is in
[README.md](../README.md) "The database".

**Testing email without sending any (M16 S1).** There is still no mail
capture in the project. To see exactly what the application sends, point
`MAIL_SERVICE_URL` in the worktree's own `.env.development` at a throwaway
HTTP listener on `127.0.0.1` that records request bodies, with synthetic
sender values (`events-board@example.test`, system id `1`), and set
`EVENTS_MAIL_RECIPIENT_OVERRIDE` to a synthetic address; restart after each
change. Never point it at the organization's mail service from a
development machine. Delete the captured bodies afterwards. The main
checkout's dev server owns port 3000; a worktree's verification server uses
another port (3010 was used), started from a temporary launch configuration
that is reverted afterwards.

## The database

Data lives in SQL Server and survives a dev-server restart. It is a **shared
organizational database**, not a disposable local one.

- **Configuration** is two server-only variables for the database, set in
  the untracked local env file: `EVENTS_DB_CONNECTION_STRING` and
  `EVENTS_PEOPLE_DB_CONNECTION_STRING` (M14). **On DEV both hold the same
  value** — People and the Events tables share one Azure SQL database — and
  both must be set: there is no fallback, and without the People one sign-in
  and every page showing an employee fail. The migration and seed
  CLIs read only the Events one. Both live in `.env` and nowhere else (M15;
  see "Environment files" above for worktrees). Sharing and email have their own variables, below.
  [.env.example](../.env.example) is authoritative for which variables exist
  and what they mean.
- **Setup, migrate, seed and the read-only status checks** — the workflow
  and its commands are in [README.md](../README.md) "The database", which is
  authoritative. The fixtures — 12 events, 5 people, every state covered — are
  defined in [lib/seed.ts](../lib/seed.ts); seeding only ever fills an empty
  schema and never deletes.
- **There is no reset**, and no other command that deletes rows: application
  records are never physically deleted, in development or when cleaning up test
  data either ([dec_log.md](dec_log.md), 2026-12-27). Test data is deleted the
  way the product does it, logically, and stays. For a clean set of fixtures,
  use an empty database of its own.
- **The seed refuses** unless `.env`
  declares `EVENTS_FIXTURE_DATABASE=yes` (M15). **This database is shared, so
  whether to declare it is your decision, not yet taken**: the M15 worktree's
  `.env` does not declare it. It would refuse on DEV anyway, whose tables hold
  rows; logically deleted ones count.
- **Never run a build from before migration `0006` against DEV** — an older
  branch or worktree, or one started to compare behaviour. DEV has had `0006`
  since 2026-12-27: such a build counts revoked invitations as standing,
  physically deletes the row when it revokes one, and cannot delete an event.
  Bring the branch up to date first.
- **What we may and may not do to a shared database** — object naming, what
  destructive statements may target, migration history — is in
  [docs/sql-server-2008r2-compatibility.md](../docs/sql-server-2008r2-compatibility.md)
  "Shared-database safety rules".

### Verifying against DEV: what audit rows are acceptable

Policy since 2026-12-14, set by the owner. It applies to all development
verification in this project; the decision is in
[dec_log.md](dec_log.md), 2026-12-14 (M16-D27).

**Allowed without asking** on the shared DEV database, in controlled
testing:

- signing in as an existing development persona;
- opening and refreshing authenticated pages;
- navigation and other read-only interactions;
- the normal audit rows these produce, including those from Fast Refresh
  reloads and dev-server restarts.

These rows are expected. They are neither a side effect to report nor a
reason to hold back verification.

**Still needs the owner's approval:**

- creating, updating or deleting business data, including events,
  registrations, users and permissions;
- schema changes or migrations;
- touching audit rows by hand, whether inserting, updating or deleting;
- sending real email, since transport is verified against a local mock;
- any test against a QA or production database.

Audit logging is never disabled or bypassed to make a test quieter.

**Confirm it is DEV first.** Before signed-in testing, check that `.env`'s
connection strings point at DEV without printing them: compare the server
and database names against "dev", "qa" and "prod", and print only the
result. On DEV the two strings are equal (see "The database").

## Migration operating contract

The migration runner applies each pending file in `migrations/` once, in order,
one transaction per migration, and records it in its own history table. What it
does **not** do is as important:

- **It is a single-operator command.** There is no cross-process migration lock,
  so overlapping runs are not supported — serialize them yourself.
- **Atomicity is per migration, and qualified.** For transactional DDL and DML —
  which is all a migration here contains today — a migration's batches and its history row
  commit or roll back together. A commit whose acknowledgement never arrives is
  reported as unknown rather than as success or rollback. If two runs do
  overlap, the history table's primary key stops both from recording the same
  migration, so the expected cost is one failed run — not a guarantee against
  every failure mode.
- **A migration's identity is its file name.** Nothing records a checksum of an
  applied file's contents, so editing an applied migration goes undetected.
  Treating applied migrations as immutable is therefore a convention, not
  something the runner enforces: add a new migration instead.
- **After an interrupted or competing run, check the status report before
  deciding what to rerun** — a failure whose commit was never acknowledged is
  reported as unknown rather than guessed at.

The rules a migration must follow are in the runner's header,
[lib/data/migrate.mts](../lib/data/migrate.mts), and in the compatibility
document above.

**Migration `0003` (C5)** adds one nullable column,
`dbo.Events_Events.DeletedAt datetime2(3) NULL`, with no default, index or
constraint. It changes no data: every existing event reads `NULL` and stays
live, and nothing is removed from any table. It was applied to the shared Azure
SQL DEV database on 2026-10-26, from the C5 branch and with explicit approval,
after a `sys.tables` snapshot before and after showed that only
`Events_Events` changed. Since `0006` its column holds only the time of the
deletion; `IsActive` decides.

**Migration `0004` (M12)** creates `dbo.Events_AuditLog`: 17 columns, a
nonclustered primary key on `Id`, `UNIQUE(RequestId)`, three CHECK constraints
(`Channel`, `SubjectType`, `Outcome`), a clustered index on `OccurredAt` and
three nonclustered indexes -- no defaults, foreign keys or triggers. It was
applied to the shared Azure SQL DEV database on 2026-11-15 at 14:36:18 UTC,
from the M12 branch at `1b297e2`, with explicit approval and after the other
developers were notified, by running `node --env-file=<main checkout>/.env.local
lib/data/migrate.mts` once (exit 0, 5 batches, about one second): four
migrations applied, none pending, the new table empty and the existing
`Events_*` tables unchanged. The before-and-after checks and the first real
audit write are in [dec_log.md](dec_log.md) (2026-11-15, D11). From S5 on, a server
running this branch against DEV also writes a row for every render of the
board, an event's detail page and the create form -- browsing it locally
writes to DEV. The browser pane keeps its own cookies for `localhost`,
shared across ports, so a page opened there may run as whichever persona was
last chosen in the pane, not the default. The audit
table now holds test rows from M12's DEV sessions (827 rows after S6's
admin check), and DEV keeps 19
soft-deleted `[M12 test]` events with their registrations; the time windows
are in [dec_log.md](dec_log.md) (2026-11-16 and 2026-11-17). The same database holds another
application's `dbo.AuditLogs` (plural), which is unrelated. Run the runner with
`node` directly: `npm run db:migrate --status` without the `--` lets npm
swallow the flag and **applies** migrations instead.

**Migration `0005` (M13 S1)** adds `dbo.Events_Users.UserName nvarchar(50)
NULL` with a filtered unique index, makes the six display columns nullable
(types, lengths and collation unchanged), adds the UserName and
LocalComplete CHECK constraints, and creates `dbo.Events_UserRoles`. It was
applied to the shared Azure SQL DEV database (`AccessPoint`) on 2026-11-23 at
07:52:32 UTC, from the M13 branch at `c314a88`, with explicit approval and
after the other developers were notified, by the same single runner command
(exit 0, 16 batches): five migrations applied, none pending, the role table
empty, and existing rows, foreign keys and every object outside the `Events_*`
tables unchanged. It is **not** applied to production, and running on Azure
SQL does not show it runs on SQL Server 2008 R2. The checks and the
production prerequisites are in [dec_log.md](dec_log.md) (2026-11-23).

**Migration `0006` (logical deletion)** adds `IsActive bit NOT NULL`, default 1,
to `dbo.Events_Events` and `dbo.Events_EventInvites`, sets it to 0 on the events
that already had a `DeletedAt`, and adds the CHECK that keeps the two event
columns consistent. It was applied to the shared Azure SQL DEV database on
2026-12-27 at 08:25:19 UTC, with explicit approval, by the same single runner
command (four batches): six migrations applied, none pending. It is **not**
applied anywhere in the organization. The user is the only developer, so nobody
else had to be told; the rule about older builds is under "The database" above.
What it changes and the order to deploy it in:
[docs/deployment.md](../docs/deployment.md) "The pending release" and C.

`npm run db:check` reports the target's isolation flavour. On Azure SQL DEV it
reports `READ_COMMITTED_SNAPSHOT` on; C5 additionally observed that optimized
locking is on there (`DATABASEPROPERTYEX(DB_NAME(), 'IsOptimizedLockingOn')`),
which `db:check` does not report. Concurrency results from DEV are evidence about
that engine only; nothing has been run against a real SQL Server 2008 R2.

**Capacity of DEV** (read-only catalog queries, 2026-11-15, M12 S4). The
database is Azure SQL **Basic** (service objective `Basic`, not in an elastic
pool): a 2 GB size limit and a small, shared compute allowance (5 DTU). On that
day the data file was 64 MB allocated with about 41 MB used, the log file 72 MB
with about 3% used (5 GB limit, FULL recovery with Azure's own log backups),
and accelerated database recovery was on, so row versions live in the database
itself. The `Events_*` tables took under 1 MB. The database is shared with
other applications' tables. Measured load was close to idle (CPU peak about
1% over the previous hour). For anything that sends many requests -- a race
test, a benchmark -- the compute allowance, not storage, is the limit: the
application's pool opens at most 10 connections, and a Basic database also
caps concurrent workers. Watch `sys.dm_db_resource_stats` while such a test
runs. Measured on 2026-11-16: 20 concurrent seat claims sent back to back drove
CPU to 99.7% within the first minute, while 3-5 concurrent requests with a
3-second pause between rounds peaked at 21%. A `SELECT 1` through the
application's pool took a median of about 15 ms. That includes the `mssql`
driver's default connection check (`validateConnection: true`), which runs its
own `SELECT 1` each time a connection is taken from the pool, so every
database call is two round trips.

## Logs and the audit table in operation

- **The application log** goes to stdout and stderr. `LOG_LEVEL` and
  `LOG_FORMAT` are optional; [.env.example](../.env.example) is authoritative
  for their values and defaults. `LOG_LEVEL=debug` adds an `audit.written`
  line per audit row, with its timing -- useful when checking the audit
  writer, noisy otherwise.
- **The audit table** is read through SQL only; there is no screen for it.
  Its rows stay indefinitely, and nothing clears it.
- **Investigating an incident.** Find the audit row by user, event or time in
  `dbo.Events_AuditLog` and take its `RequestId`; then search the application
  log -- the PM2 log files -- for that id. The same id is the `X-Request-Id`
  response header. A request with no audit row can still be found in the log
  by its id; why a row can be missing is in [a_system.md](a_system.md) "When
  a row can be missing".
- **Retention differs.** Audit rows are kept indefinitely; how long log lines
  are kept is PM2's log configuration.

**PM2 in production** is configured by operations; the repository contains
none. What has to be settled with them -- the app name and mode, log paths
and readers, rotation, line prefixes, the stop signal and a `kill_timeout`
of at least 1.6 s for the audit write's 1,500 ms deadline -- is in
[docs/deployment.md](../docs/deployment.md) (ORG-4, D2), and its status in
the verification matrix in [s_status.md](s_status.md).

## Sharing and email

- **Configuration.** [.env.example](../.env.example) is authoritative for the
  variables, what each means and their format. Locally, set
  `EVENTS_APP_BASE_URL` to the dev server's origin, or the Share menu reports
  sharing as unavailable ("שיתוף האירוע לא זמין כרגע: כתובת האתר לא הוגדרה
  בשרת.", `SHARE_LABELS.unavailable`). For the dev server that is one line in
  the git-ignored `.env.development` (M15; a production build takes it from
  `.env.production`):
  `EVENTS_APP_BASE_URL="http://localhost:3000"` — a bare http(s) origin, no
  path; `lib/shareLinks.ts` refuses anything else. The base path is never part
  of it: links get it from `NEXT_PUBLIC_EVENTS_BASE_PATH` (below). Restart `npm run dev`
  after changing it. The mail
  variables (`MAIL_SERVICE_URL`, `EVENTS_MAIL_SENDER_NAME`,
  `EVENTS_MAIL_SENDER_EMAIL`, `EVENTS_MAIL_SYSTEM_ID`) are left unset locally
  on purpose: their real values belong to the organization's mail service,
  and unset, every send is refused as "not configured" (503
  `email_not_configured`) after every other check and the rendering, before
  any request is made. There is no mail-capture mechanism; setting the real
  values without `EVENTS_MAIL_RECIPIENT_OVERRIDE` would email the real People
  address of whoever is picked (M16 S1: set the override first, and see
  "Testing email without sending any" above).
- **Previewing an email.** `npm run email:preview` starts the React Email
  preview server on **port 3002**, separate from the dev server, and shows the
  templates in [emails/](../emails/) with their built-in sample data. It needs no
  database and no mail configuration.
- **Email images** are `data:` URI modules in `emails/images/`, generated with
  [scripts/base64convertor.mts](../scripts/base64convertor.mts), which has no
  npm script; its header gives the usage.

Seeing the email in the preview is not seeing it in Outlook, and delivery
through the organization's real mail service has not been verified — see
[s_status.md](s_status.md) "Known limitations".

## Persona-based development

In personas mode (`EVENTS_AUTH_MODE=personas` in `.env.development`; M15),
under `next dev`, you "sign in" by picking a persona from the switcher at the top
of the navigation rail — the avatar in the top bar on a narrow screen. Since
M13 S2 a choice asks `/api/session` for a **signed one-hour session** for that
fixture (the `eb_session` cookie, HttpOnly, so it cannot be read or edited in
the browser); the old `eb_persona` cookie is ignored and deleted.
`getCurrentUser()` in [lib/session.ts](../lib/session.ts) verifies the session
on every request. How it works, and what a production build does instead:
[a_system.md](a_system.md) "Sessions and sign-in".

What to expect while working:

- **No session** — a fresh browser, or one whose session ran out (the browser
  drops the cookie after its hour) — means you pick a persona: a page sends
  you to `/unauthorized`, which offers all five, and an API call answers 401.
  There is no default persona any more (M13 S3, C1).
- **A cookie that is present but refused** — tampered with, signed with another
  secret, or naming someone whose row is gone — is the same: never a different
  person. An action pressed on a page whose session is refused this way
  reloads the page instead of showing an error; pick a persona and repeat it.
- **Changing `EVENTS_SESSION_SECRET`** ends every session signed with the old
  value.
- **Organizational sign-in is not available in personas mode.** `/api/user`
  sends you to the persona choice and never reads an identity header there
  (M13 S3, C3). To exercise it (M15), run `next dev` in `iis` mode (no
  `EVENTS_AUTH_MODE` in `.env.development`), or a production build in `iis`
  mode, and send the identity as `Authorization: Bearer <username>` -- from a
  machine nobody else can reach, because without IIS in front anyone who can
  reach the server could claim any identity in a header. `local` mode signs
  in as `EVENTS_LOCAL_USERNAME` with no header at all -- under `next dev` or,
  since M16 S3, a production build (`EVENTS_AUTH_MODE=local` and
  `EVENTS_LOCAL_USERNAME` in `.env.production`, then `npm run build` and
  `npm start -- -H 127.0.0.1`). Leave the base path empty for that and open
  `http://127.0.0.1:<port>/events`. Use `127.0.0.1`, not `localhost`: cookies
  are per host, not per port, so a local dev server's and this one's would
  replace each other. Stop that server afterwards. It shows the application's logic works; it says
  nothing about IIS. Deploying in the organization is a different procedure:
  [docs/deployment.md](../docs/deployment.md).
- **The base path (M13 S6; changed 2026-12-23).** Under `next dev`
  `NEXT_PUBLIC_EVENTS_BASE_PATH` stays empty (`.env.development`) and the board
  is served from the root; a production build takes it from `.env.production`
  (M15), or from the command, at build **and** start:
  `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_EventsBoard npm run build`, then the same
  variable for `npx next start -H 127.0.0.1 -p 3001`. Started without it, that
  build logs `config.base_path_mismatch` and exits — on purpose.
  - **A prefixed build cannot be used by opening it directly**, because Next.js
    is not told the prefix: `http://127.0.0.1:3001/MFT_EventsBoard/events`
    redirects to sign-in without end, and at `/events` every link leads to a
    path the server does not serve. It needs something in front that removes
    the prefix from the path and changes nothing else — headers, `Location`
    and `Set-Cookie` as they are. The repository has no such tool; the
    2026-12-23 verification used a throwaway one ([dec_log.md](dec_log.md)).
  - Click through as personas without a prefix. A production build and
    `next dev` keep separate output (`.next` and `.next/dev`), but run one
    build and one dev server at a time, and rebuild without the variable before
    the usual chain: the last build is what `.next` holds.

**Organizational test data on DEV (M13).** Three People rows that are plainly
test records (PersonID 28185, 28187 and 28188) are the board's test
identities. Each has a permanent `Events_Users` mapping row: 28185 and 28187
from their first sign-ins (S3), 28188 from an invitation by username (S5, id
`41c531ef-c8bd-415e-9297-9fe6a5bb5d9f`) — created by the application, as
approved, and kept. None has a role row. On 2026-11-25, with approval, one
guarded transaction removed the S3 temporary `organizer` role row of 28187
(the role table was empty before S3, and is again) and the S4 draft event
`e8bb1eb6-…` with its one invitation; their audit rows stay, as audit rows
always do.

**Still in place, kept for manual testing:** the S5 test event
`dc87fab9-0f9e-400d-94fa-f22601b45b89` ("M13 S5 test — draft, do not
publish", organized by the Daniel persona, invite-only). It has since been
published by hand, on purpose, and more employees (not test records) were
invited to it by hand, which created their mapping rows: 11 invitations and 21
`Events_Users` rows when read on 2026-11-29 during S6 (five of those
invitations were made by hand that morning, before S6 started). Leave it, and
them, until a cleanup is approved.

**The S6 test event** `5a40af0e-775a-4186-9085-2e0c16ed622a` ("M13 S6 test",
organized by the Daniel persona), created for the S6 base-path click-through
on 2026-11-29: published, now invite-only, with two fixture registrations —
Priya `going` (requested, approved, removed and restored) and Tom `rejected` —
and no invitations (one to Tom was made and revoked). Fixtures only; no
employee, mapping row or role was touched. Leave it until a cleanup is approved.
Details: the 2026-11-25 and 2026-11-26 entries in [dec_log.md](dec_log.md).
Read again on 2026-11-30: it now also has one invitation of an employee, made
from a manual session on 2026-11-29 — not by any slice or check; leave it.

**The V18–V20 test event** `75808d44-b9b8-4c37-bd40-771c2aadda46` ("M13
V18–V20 test — keep (verification data)"), created through the application
on 2026-11-30 by PersonID 28187 while that account held a temporary
`organizer` role row (`UpdatedBy = 'M13-V20 temporary test role'`, removed
the same day by guarded SQL — the role table is empty again, and 28187 signs
in as a member). Its organizer is 28187's mapping row; it is published and
public (`open`), starts 2027-01-20, capacity 12, with one dormant invitation
of PersonID 28185's row from when it was invite-only, and no registrations or
co-hosts. Because 28187 no longer has a role, the event can still be managed
as its organizer (hosting is by event, not by role), but 28187 cannot create
new events. Keep it: on 2026-11-30 the owner decided against a consolidated
cleanup of M13's DEV test data for now — it causes no problem, and production
uses a separate database — so all of the above stays (V27, deferred).
Details: [dec_log.md](dec_log.md), 2026-11-30, "M13 V18–V20".

**Why this matters for every task:** switching persona is how visibility and
permission rules get verified. An invite-only event must vanish entirely for
someone who was not invited — not be hidden in the browser, but be absent from
the page and from the API response. No amount of typechecking catches that; only
switching does. This is why [TASKS.md](../TASKS.md) §7 asks you to click through
as more than one persona before claiming done.

The five seeded personas and what each is useful for testing are tabulated in
[TASKS.md](../TASKS.md) §3, with the records in [lib/seed.ts](../lib/seed.ts).
Between them they cover an organizer hosting, an organizer looking at someone
else's event, a plain member, a member with a rejected request, and an admin
managing an event they do not host.

## Claude Code configuration

[.claude/settings.json](../.claude/settings.json) lists the commands pre-approved
in this repository — the everyday npm scripts (dev, build, lint, typecheck,
install), common git commands, and `localhost:3000` curls. Anything outside that
list prompts, and that includes the `check:*` and `db:*` scripts and
`email:preview`. [.claude/launch.json](../.claude/launch.json) has no
configuration for the email preview server.

## Branch and worktree workflow

Development happens on a personal feature branch;
[TASKS.md](../TASKS.md) §2 states the `<yourname>/events-board` convention. Claude
Code sessions may work in isolated task branches, each in its own worktree under
`.claude/worktrees/`, based on the current development or task branch — so a
session's work stays separable until it is deliberately brought back.

Which branch is current is state, not configuration: see
[s_status.md](s_status.md).
