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
| `npm run check:tsql` | Hold the project's T-SQL to the SQL Server 2008 R2 feature floor, and refuse a physical deletion anywhere in the repository |
| `npm run check:logging` | Self-check the application log and the audit log (no database needed) |
| `npm run check:redaction` | Self-check that connection-string secrets and the server host are masked (no database needed) |
| `npm run check:auth` | Self-check sessions, the authentication modes, the IIS identity check, personas, page redirects and `fetchJson` (no database or server needed) |
| `npm run check:env` | Self-check the environment-file layout, how the database scripts load it, the seed guards, and that Git ignores every real env file (no database needed) |
| `npm run check:dates` | Self-check that the dates shown and the dates typed into the event form are Jerusalem's in any time zone, the date picker's calendar and typed times, when an event is ongoing or over, which dates may still move, and that an edit keeps untouched dates (no database needed) |
| `npm run check:soft-delete` | Self-check that deleting an event and revoking an invitation keep the row and hide it from every read, against an in-memory model of the database — not SQL Server |
| `npm run check:http` | Self-check the API's routes and methods, the JSON content type every `POST` needs, and the delete, withdraw and revoke answers (no database or server needed) |
| `npm run check:clipboard` | Self-check Copy Link and its plain-HTTP fallback, against a stand-in browser |
| `npm run db:check` | Read-only preflight against the configured SQL Server target |
| `npm run db:migrate` | Apply pending schema migrations (`-- --dry-run`, `-- --status`) |
| `npm run db:seed` | Insert the development fixtures into an empty SQL schema (`-- --status`) |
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

It needs one more setting, server-only, in `.env`:
`EVENTS_SESSION_SECRET`, at least 32 random bytes — generate one with
`openssl rand -base64 48`. Without a valid secret no session can be checked or
started, in any environment, `next dev` included: an API call answers 500, and
a page — and sign-in — go to `/server-error`.

**Where the identity comes from is a setting,** `EVENTS_AUTH_MODE`, never how
the server was started (M15; [lib/auth/mode.ts](lib/auth/mode.ts)):

| Mode | Runs under | Identity |
| --- | --- | --- |
| `iis` — the default | `npm run dev` and a production build | the Windows account IIS forwards |
| `local` | `npm run dev` and a production build run on your own machine (M16) | the configured `EVENTS_LOCAL_USERNAME`, looked up in People like an IIS identity |
| `personas` | `npm run dev` only | one of the five development fixtures |

A production build configured with `personas` refuses every
sign-in, even when started with `NODE_ENV=development`. One configured with
`local` works, for testing a production build locally; QA and Production always
run `iis`. Nothing ever falls
back from one source to another.

**In `iis` mode** people sign in with their Windows account, through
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
each request must carry the identity IIS authenticated, matching the session —
under `npm run dev` too.

**In `local` mode** — for working in the organization without IIS — the same
sign-in runs for the username in `EVENTS_LOCAL_USERNAME`: your own People
account, with your real role, on the database `.env` points at. It is a
configured development override, **not authentication of whoever is using the
browser**: every request that reaches the server acts as that person, so keep
the server, a local production one included, unreachable from other people (that is the
infrastructure's job; the application only refuses requests that carry an
`Authorization` header or a `Host` other than `localhost`, `127.0.0.1` or
`[::1]`). Open the board at `http://localhost:<port>`. The risks are spelled
out in [docs/deployment.md](docs/deployment.md), "Authentication modes".

**In `personas` mode** — for working outside the organization, against a
fixture database — you "sign in" by picking one of the five
development personas: a fresh browser, or one whose hour ran out, lands on a
page offering them, and the switcher in the navigation rail changes persona
afterwards. There is no default persona — with no session, a page asks you to
pick one and an API call answers `401`. Switching persona is how you verify the
visibility rules — an invite-only event should disappear entirely for someone
who was not invited.

Organizational sign-in is tested with the IIS identity simulated in a request
header, under `npm run dev` or a local production build; that proves the
application's logic, not that IIS is set up correctly.

**Deploying in the organization** — the environment files (from
[.env.example](.env.example) and
[.env.production.example](.env.production.example)), the database pre-flight, the migrations, building and starting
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
they hold the same value. The migration and seed commands read only
the first. (Sharing and email have their own — see
[Email](#email).)

**Three environment files** (M15), all git-ignored, each copied from its
template:

| File | Template | Read by | Holds |
| --- | --- | --- | --- |
| `.env` | [.env.example](.env.example) | everything, the `db:*` scripts included | both connection strings, the People table, the fixture declaration, the session secret, and the rest of the shared settings |
| `.env.development` | [.env.development.example](.env.development.example) | `npm run dev` | the authentication mode (`personas` outside the organization, `local` inside it), the base path (empty) and the base URL |
| `.env.production` | [.env.production.example](.env.production.example) | `npm run build`, `npm start` | `EVENTS_AUTH_MODE=iis`, the base path and the base URL |

Database settings belong in `.env` only, which is the only file the database
scripts read; the app and the scripts refuse to run while a mode file sets
one, or while any `.env.local`-style file exists. No `NODE_ENV` in any file:
Next.js picks the mode file by the command. A real connection string lives in
`.env` and nowhere else.

### Moving an existing checkout from `.env.local` (M15)

A checkout set up before M15 has one `.env.local`. Once it is on a branch
with M15 (after the merge and `git pull`), that file is refused: `npm run dev`
logs `config.env_layout` and stops, and every `db:*` script refuses before
connecting. Move it once, in the checkout's own folder, with the dev server
stopped. None of these steps prints a value; do not `cat` the files.

1. **Find who else uses the file.** Worktrees made before M15 may link to it:

   ```bash
   find .claude/worktrees -maxdepth 2 -name .env.local -type l
   ```

   Each one listed is still on a pre-M15 branch and still needs
   `.env.local`. Give it its own copy before step 4, from inside that
   worktree (this replaces the link with a copy of what it points at):

   ```bash
   cp -pL .env.local .env.local.copy && mv -f .env.local.copy .env.local
   ```

   Once a worktree is on M15 itself, it needs `.env` and `.env.development`
   instead (copied, or linked to this checkout's).

2. **Create `.env`** from the old file, keeping its permissions:

   ```bash
   cp -p .env.local .env
   ```

   Then, in an editor, **delete** these lines from `.env` if present:
   `NEXT_PUBLIC_EVENTS_BASE_PATH`, `EVENTS_APP_BASE_URL`, `NODE_ENV`,
   `EVENTS_AUTH_MODE`, `EVENTS_LOCAL_USERNAME`, `EVENTS_DB_ALLOW_RESET`.
   Everything else stays: both connection strings, `EVENTS_PEOPLE_TABLE`,
   `EVENTS_SESSION_SECRET`, `EVENTS_IIS_DOMAIN`, logging and mail. Compare
   with [.env.example](.env.example) for anything new (`NEXT_TELEMETRY_DISABLED`).

3. **Create `.env.development`:**

   ```bash
   cp .env.development.example .env.development
   ```

   and set the mode — `EVENTS_AUTH_MODE=personas` outside the organization,
   or `EVENTS_AUTH_MODE=local` with your own `EVENTS_LOCAL_USERNAME` in it —
   and `EVENTS_APP_BASE_URL` to the dev server's origin (the value
   `.env.local` had, usually `http://localhost:3000`). Leave
   `NEXT_PUBLIC_EVENTS_BASE_PATH` empty.

4. **Decide the fixture declaration.** Add `EVENTS_FIXTURE_DATABASE=yes` to
   `.env` **only** if its connection string points at a disposable fixture
   database. For a shared DEV database, leave it out unless its owner agrees
   that the fixtures may be written to it; without it `db:seed` refuses.

5. **Remove `.env.local`** (only after step 1):

   ```bash
   rm .env.local
   ```

6. **Check, without printing values:**

   ```bash
   npm run check:env                 # the layout rules and the guards
   npm run db:check                  # read-only: both targets still reachable
   npm run dev                       # start-up log: auth.mode with your mode, no config.env_layout
   ```

   Then open the board: in `personas` mode the persona choice, in `local`
   mode yourself, signed in.

### From a fresh checkout

```bash
npm install
cp .env.example .env             # then set both connection strings and EVENTS_SESSION_SECRET,
                                 # and EVENTS_FIXTURE_DATABASE=yes if — and only if — it is a disposable fixture database
cp .env.development.example .env.development   # then EVENTS_AUTH_MODE=personas outside the organization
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
page view or action, kept indefinitely and only ever appended to. The
application has no screen for it — it is read with SQL.
What it records and why: [memory/a_system.md](memory/a_system.md) "Audit log".

Migration `0005` (M13) prepares the schema for the organization's users:
`dbo.Events_Users` gains a `UserName` that links a row to the organization's
People directory, its display columns become optional for those rows, and
`dbo.Events_UserRoles` holds the roles the organization's permissions
application grants. Existing rows, ids and relationships are unchanged. Why: the M13 register in
[memory/dec_log.md](memory/dec_log.md) (2026-11-22).

Migration `0006` adds `IsActive` to `dbo.Events_Events` and
`dbo.Events_EventInvites`: deleting an event or revoking an invitation sets it
to 0 and the row stays. **The schema and the application change together.** A
build from before `0006` must not run against a database that has it, and a
newer build cannot read a database without it. How it works:
[memory/a_system.md](memory/a_system.md) "Data layer".

### The fixtures

```bash
npm run db:seed
```

`db:seed` inserts the development fixtures into an **empty** schema. If the
tables already hold rows, logically deleted ones included, it says so and stops;
it never deletes or overwrites. There is no command that empties the tables:
application records are never physically deleted, in development either. For a
fresh set, point `.env` at an empty disposable database, run `db:migrate`, and
seed that.

It refuses unless `.env` declares `EVENTS_FIXTURE_DATABASE=yes` — a statement
that the database it points at is disposable fixture data. Never declare it for
an organizational database; its absence is what keeps the fixtures away from
one. It uses only the `EVENTS_DB_CONNECTION_STRING` written in `.env` beside that
declaration: a different one inherited from the shell makes it refuse before
connecting. It also refuses when `NODE_ENV=production` is set in the shell. Every
variable-name check here, and the layout check above, ignores letter case,
because Windows does. It runs in a single transaction, so a failure leaves the
database exactly as it was.

### It is a shared database

The development database is an organizational one, full of tables that are not
ours, reached with an account that has far more permission than this project
needs. Every safeguard is therefore on our side:

- every object the application creates is prefixed `Events_`, and so is every
  table it writes to — `npm run check:tsql` enforces both;
- the migration runner creates and alters only those objects. It never creates,
  drops or alters a database;
- nothing physically deletes application records, in development either —
  `npm run check:tsql` refuses it. Every table a statement writes to is named as
  a constant: no `LIKE 'Events_%'` sweep, no computed name;
- `db:seed` only reads `Events_SchemaMigrations`, so migration history survives;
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
`/MFT_EventsBoard` (`http://company/MFT_EventsBoard/events`): build **and** start with
`NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_EventsBoard`. The value is fixed at build time,
and a server started with a different one refuses to start
(`config.base_path_mismatch`). Locally leave it unset; links, API calls,
redirects and cookies then work from the root as before. Next.js itself is not
told the prefix: something in front of it has to remove it, as happens in the
organization, so a prefixed build cannot be opened directly. The mail service and sender variables are left
unset locally: sending is then refused as "not configured", and nothing else is
affected.

```bash
npm run email:preview            # the templates, with sample data, on port 3002
node scripts/base64convertor.mts <image> [exportName]   # an email image, as a data: URI module
```

Email markup is written for Outlook 2016, so it follows different styling rules
from the app — see the email exception in [`CLAUDE.md`](CLAUDE.md) and the
header of `emails/BaseEmail/BaseEmail.tsx`.
