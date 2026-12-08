# Events Board

An internal events board: organizers publish events, everyone else finds them
and registers. Events open up in one of three ways — freely, behind an approval
step, or by invitation only.

The board and the event detail screen are built, backed by SQL Server: hosts
create, edit, publish, cancel and delete events, decide registration requests,
manage attendees and invitations, and share links; everyone else registers.

- **The brief:** [`TASKS.md`](TASKS.md)
- **The house style:** [`CLAUDE.md`](CLAUDE.md)

## Getting started

**Node 22.18 or newer.** The floor is set by one thing: the database scripts are
TypeScript and Node runs them directly, which needs no flag only from 22.18.
(They also use `--env-file-if-exists`, which has a lower requirement of its own.)
`engines` in `package.json` records the minimum.

```bash
npm install
```

The app reads and writes a real database, so it needs a connection string and a
schema before it will serve a page — [The database](#the-database) has that
sequence. Then:

```bash
npm run dev
```

Then open <http://localhost:3000>, which redirects to the board at `/events`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build |
| `npm run typecheck` | Generate route types, then `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run check:tsql` | Hold the project's T-SQL to the SQL Server 2008 R2 feature floor |
| `npm run check:logging` | Self-check the application log and the audit log (no database needed) |
| `npm run check:redaction` | Self-check that connection-string secrets and the server host are masked (no database needed) |
| `npm run check:auth` | Self-check sessions, the IIS identity check, personas, page redirects and `fetchJson` (no database or server needed) |
| `npm run db:check` | Read-only preflight against the configured SQL Server target |
| `npm run db:migrate` | Apply pending schema migrations (`-- --dry-run`, `-- --status`) |
| `npm run db:seed` | Insert the development fixtures into an empty SQL schema (`-- --status`) |
| `npm run db:reset` | Clear this application's event data and re-seed it (the audit log is kept) |
| `npm run email:preview` | Preview the email templates on port 3002 |

## How it fits together

```
app/
  page.tsx              Redirects `/` to the board at `/events`
  (board)/              The board's frame (`AppShell`); a route group, not part of any URL
    events/             The board and the event detail screen
  unauthorized/         Shown when nobody can be identified; needs no session
  server-error/         Shown when the server cannot check sessions at all
  api/session/          Development persona switching, and the API house style to copy
  styles/tokens.css     Design tokens, light and dark
components/
  ui/                   Generic primitives
  events/               Event cards, badges, date blocks, capacity meters
  layout/               App shell, brand link, persona switcher, the frame for pages with no session
emails/                 Email templates, their shared shell and images
lib/
  types.ts              The domain model
  db.ts                 The persistence boundary (server only)
  data/                 SQL: the statements, the pool, the CLIs
  seed.ts               12 events, 5 people, every state covered
  session.ts            Who the current user is
  auth/                 Session tokens, the cookie, the IIS identity check (server only)
  api.ts                Route handler and fetch helpers
  labels.ts             User-facing copy
  date.ts               Date formatting and grouping
  emails/               Email content and its plain-text part
  services/             Sending email through the mail service (server only)
```

## Who is signed in

A person is identified by a **signed session**: the `eb_session` cookie holds a
token the server signed, and every page and API request verifies it on the
server before anything is read or written. Nobody can edit the cookie to
become someone else. The details are in [memory/a_system.md](memory/a_system.md)
"Sessions and sign-in".

It needs one more setting, server-only, in `.env.local`:
`EVENTS_SESSION_SECRET`, at least 32 random bytes — generate one with
`openssl rand -base64 48`. Without a valid secret no session can be checked or
started, in any environment, `next dev` included: an API call answers 500, and
a page — and sign-in — go to `/server-error`.

**In a production build** people sign in with their Windows account, through
IIS. A page with no valid session goes to `/api/user`, which reads the identity
IIS forwarded, looks the person up once in the organization's People directory
(`EVENTS_PEOPLE_TABLE`, read-only), and — if they are an active employee with a
username — issues a one-hour session and sends them back to the page they
wanted. Their role is `organizer` or `admin` only if the organization's
permissions application recorded one in `Events_UserRoles`; otherwise they are
a `member`. The first sign-in creates their row in `Events_Users`, holding the
People username and nothing else — or their first invitation does, since a
host can invite any active employee by typing the beginning of their name or
username; the search returns at most five people and never an address. Someone People does
not know, or knows as inactive, sees `/unauthorized`. Everywhere the board
shows an employee it
shows their People name, with initials and an avatar colour computed from it,
and no job title; the session carries only who signed in, so nothing about the
signed-in person is looked up again until their next sign-in. There are no personas: the switcher is not
rendered, the persona route answers 404 and persona sessions are refused, and
each request must carry the identity IIS authenticated, matching the session.

**On `npm run dev`** there is no IIS, and the board never trusts an
organizational identity there. You "sign in" by picking one of the five
development personas: a fresh browser, or one whose hour ran out, lands on a
page offering them, and the switcher in the navigation rail changes persona
afterwards. There is no default persona — with no session, a page asks you to
pick one and an API call answers `401`. Switching persona is how you verify the
visibility rules — an invite-only event should disappear entirely for someone
who was not invited.

Organizational sign-in is tested on a local production build bound to
`127.0.0.1`, with the IIS identity simulated in a request header; that proves
the application's logic, not that IIS is set up correctly.

**Deploying in the organization** — the environment file
([.env.deployment.example](.env.deployment.example), copied to `.env.local`
on the host), the database pre-flight, migration 0005, building and starting
with the base path, the checks after deployment, rollback and troubleshooting —
is [docs/deployment.md](docs/deployment.md).

## The database

Data lives in SQL Server and survives a dev-server restart. `lib/db.ts` is the
persistence boundary and the only thing product code imports: pages, route
handlers and `lib/events.ts` talk to `db` and know nothing about the driver.

```
Server Component / Route Handler → lib/db.ts → lib/data/* → mssql → SQL Server
```

The database needs two configuration variables, server-only:
`EVENTS_DB_CONNECTION_STRING` (the board's own tables) and
`EVENTS_PEOPLE_DB_CONNECTION_STRING` (the read-only People directory; in the
organization it is on another SQL Server). Both are required; in development
they hold the same value. The migration, seed and reset commands read only
the first. (Sharing and email have their own — see
[Email](#email).) Copy `.env.example` to `.env.local` and fill it
in; `.env.local` is git-ignored and is the only place a real connection string
ever lives.

### From a fresh checkout

```bash
npm install
cp .env.example .env.local       # then set both connection strings and EVENTS_SESSION_SECRET
npm run db:check                 # read-only: can we reach the target at all?
npm run db:migrate               # create this application's tables
npm run db:seed                  # 12 events, 5 people — into an empty schema
npm run dev
```

### Looking without touching

Every one of these is read-only:

```bash
npm run db:check                 # what the target says about itself
npm run db:migrate -- --dry-run  # what would run, without connecting
npm run db:migrate -- --status   # what is applied, what is pending
npm run db:seed -- --status      # row counts in our tables
```

Migrations are the numbered files in `migrations/`, applied once each, in order,
one transaction apiece, and recorded in `dbo.Events_SchemaMigrations`.

Migration `0004` adds `dbo.Events_AuditLog`, the audit log: one row per audited
page view or action, kept indefinitely and only ever appended to. No reset
clears it, and the application has no screen for it — it is read with SQL.
What it records and why: [memory/a_system.md](memory/a_system.md) "Audit log".

Migration `0005` (M13) prepares the schema for the organization's users:
`dbo.Events_Users` gains a `UserName` that links a row to the organization's
People directory, its display columns become optional for those rows, and
`dbo.Events_UserRoles` holds the roles the organization's permissions
application grants. Existing rows, ids and relationships are unchanged, and
no reset clears the role table. Why: the M13 register in
[memory/dec_log.md](memory/dec_log.md) (2026-11-22).

### Putting the fixtures back

```bash
EVENTS_DB_ALLOW_RESET=yes npm run db:reset
```

`db:seed` never deletes: if the tables already hold rows it says so and stops.
`db:reset` is the one that deletes, and it needs two separate conditions —
`NODE_ENV` must not be `production`, **and** `EVENTS_DB_ALLOW_RESET=yes`
supplied for that invocation. Both run in a single transaction, so a failure
leaves the database exactly as it was.

"For that invocation" is enforced, not asked for: reset reads `.env.local` and
**refuses if the variable is declared there at all**, because Node merges the
env file into the environment and a value parked in a file would pre-authorise
every future reset. `.env.local` remains where `EVENTS_DB_CONNECTION_STRING`
belongs — it is only this one variable that may not live there.

Reset is a command, and only a command. There is no HTTP endpoint that resets
anything: the opt-in above is stated at the moment of the reset, which is
precisely what a web request cannot do.

Stop the dev server first. Reset takes an exclusive lock on the events table
before it deletes anything, which removes the known deadlock cycle between a
reset and an application seat claim — it is not a proof that no deadlock is
possible. And it still empties every table the app is reading, so a request that
lands mid-reset either waits on the lock or sees a half-finished world.

### It is a shared database

The development database is an organizational one, full of tables that are not
ours, reached with an account that has far more permission than this project
needs. Every safeguard is therefore on our side:

- every object the application creates is prefixed `Events_`, and so is every
  table it writes to — `npm run check:tsql` enforces both;
- the migration runner creates and alters only those objects. It never creates,
  drops or alters a database;
- `db:reset` deletes from five tables named as constants in the source. There is
  no `LIKE 'Events_%'` sweep and no table name that is ever computed;
- no statement in the seed or reset tool changes `Events_SchemaMigrations` — it
  is read, and a reset checks it is unchanged afterwards, so migration history
  survives;
- unrelated tables are never read or written by any of this.

Read
[docs/sql-server-2008r2-compatibility.md](docs/sql-server-2008r2-compatibility.md)
before writing any SQL. The short version: application SQL is written to the
SQL Server 2008 R2 feature floor and statically enforced; runtime verification
has only been performed against Azure SQL DEV.

## Email

Hosts can email an event's link. The message is a React Email template in
`emails/`, rendered on the server and sent through the organization's mail
service by `lib/services/`.

Configuration is in `.env.example`, which names every variable.
`EVENTS_APP_BASE_URL` is the origin used for every event link — set it to
`http://localhost:3000` locally. In the organization the board is served under
`/MFT_Events` (`http://company/MFT_Events/events`): build **and** start with
`NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_Events`. The value is fixed at build time,
and a server started with a different one refuses to start
(`config.base_path_mismatch`). Locally leave it unset; links, API calls,
redirects and cookies then work from the root as before. The mail service and sender variables are left
unset locally: sending is then refused as "not configured", and nothing else is
affected.

```bash
npm run email:preview            # the templates, with sample data, on port 3002
node scripts/base64convertor.mts <image> [exportName]   # an email image, as a data: URI module
```

Email markup is written for Outlook 2016, so it follows different styling rules
from the app — see the email exception in [`CLAUDE.md`](CLAUDE.md) and the
header of `emails/BaseEmail/BaseEmail.tsx`.
