# Deploying the Events Board in the organization

The runbook for putting the board in front of the organization's employees at
`/MFT_EventsBoard` behind IIS: what to prepare, who does each step, how to tell it
worked, and what to do when it did not (M13 S7).

**What this file is, and what it is not.** It says *how* to deploy and *how*
to check. It does not say what has been checked: the status of every check is
the verification matrix in [memory/s_status.md](../memory/s_status.md), and
nowhere else. Other facts it relies on have their own homes, and this file
links to them rather than restating them:

| Fact | Home |
| --- | --- |
| What each environment variable means, and its format | [.env.example](../.env.example) |
| The environment files and their templates | [.env.example](../.env.example), [.env.development.example](../.env.development.example), [.env.production.example](../.env.production.example); [The environment files](#the-environment-files) below |
| How sessions, sign-in, the IIS identity check and the base path work | [memory/a_system.md](../memory/a_system.md) "Sessions and sign-in" |
| Why each M13 decision was made | [memory/dec_log.md](../memory/dec_log.md), the M13 register (2026-11-22) and the slice entries |
| The SQL Server 2008 R2 feature floor and shared-database rules | [sql-server-2008r2-compatibility.md](sql-server-2008r2-compatibility.md) |
| Local development, including the local prefixed check | [memory/u_environment.md](../memory/u_environment.md) |
| What M13 must achieve | [TASKS.md](../TASKS.md) §5 M13 |

**What is known to have happened in the organization** is what the Owner
reported: an earlier build, the one with the 2026-12-23 public-prefix change,
runs in its DEV environment over HTTP and opens at the full address, and
editing an event works there. No step of this runbook has a recorded result,
and nothing is recorded for QA or Production. The commands were checked
against this repository and, where marked, on a local machine with dummy
values.

**The next deployment is one consolidated release,** none of which is in the
organization yet: [The pending release](#the-pending-release) says what it
changes and in what order to do it. The steps themselves are A–F.

**The organization's network has no internet access, and the host runs
Windows** (confirmed by the Owner, 2026-11-30). So the dependencies are
installed outside the network, on a compatible Windows computer, and carried
in with the project ([A6](#a6-offline-package-connected-windows-computer));
inside, the board is built and run without reaching the internet (D1, D2).

**Two SQL Server instances, two connections (M14).** The organization's People
directory and the board's own tables are on **different SQL Server
instances**, not two databases on one (confirmed by the Owner, 2026-12-07):

| | People | Events |
| --- | --- | --- |
| Server | SQL Server 2008 R2 | SQL Server 2022 (16.0.4135.4) |
| Database | People's own (the organization's) | `EventsBoard` |
| Collation | database and `People.UserName`: `Hebrew_CI_AS` | database default: `Hebrew_CI_AS` |
| `People.UserName` | `nvarchar(50)` | — |
| Board's access | **SELECT only**, through its own login (`EVENTS_PEOPLE_DB_CONNECTION_STRING`) | read and write, and every migration (`EVENTS_DB_CONNECTION_STRING`) |
| State | the organization's; never created, migrated, seeded or written by the board | DEV: the board's tables exist, **without the `Events_` prefix** ([below](#where-the-organization-differs-from-this-repository)). Which migrations each environment has is for B3 to establish |

The versions and collations were checked by hand in the organization; nothing
in this repository has connected there. The board keeps one connection pool
per instance and never joins the two in SQL; how it combines them is in
[memory/a_system.md](../memory/a_system.md) "Two SQL Server instances". The
database names are not written anywhere in the board: each comes from its
connection string.

## Contents

- [The four stages and who decides](#the-four-stages-and-who-decides)
- [Information the organization supplies](#information-the-organization-supplies)
- [The environment files](#the-environment-files)
- [The pending release](#the-pending-release)
- [A. Local preparation](#a-local-preparation)
- [B. Organizational database pre-flight](#b-organizational-database-pre-flight)
- [C. Migrations](#c-migrations)
- [D. Application deployment](#d-application-deployment)
- [E. Post-deployment verification](#e-post-deployment-verification)
- [Go-live gate](#go-live-gate)
- [F. Rollback and troubleshooting](#f-rollback-and-troubleshooting)
- [Security notes for reviewers](#security-notes-for-reviewers)

## The four stages and who decides

| Stage | Steps | Outcome |
| --- | --- | --- |
| **Preparation** | A, B | A release candidate, the filled information sheet, a database known to be ready. Nothing changes in the organization except read-only checks. |
| **Technical deployment** | C, D | The schema migrated and the application running behind IIS. Users are not told yet; access is limited if IIS can limit it (field ORG-6). |
| **Post-deployment validation** | E | The security checks pass first; the functional checks follow. |
| **Go-live approval** | [Go-live gate](#go-live-gate) | The owner decides, on the recorded evidence, to open the board to employees. |

**Who.** *Dev* — the developer, on a development machine. *Ops* — whoever
runs the deployment host, IIS and PM2. *DBA* — the database administrator of
the production SQL Server. *Owner* — the project owner, who approves. *People
owner* — the owner of the organization's People directory. *Permissions
team* — the owners of the permissions-management application that writes
`Events_UserRoles`. These are roles; which person holds each is decided in the
organization.

**Approvals that are always required.** Every step that connects to
production, changes its schema, writes data in it, grants a role, sends a real
email or restores a backup needs the Owner's explicit approval *for that
step*, recorded before it runs. An approval for one step does not cover the
next.

## Information the organization supplies

None of these is known to this repository. Each is a field to fill in with the
named party before the step that needs it; never guess one. Secrets go only
into the environment file on the deployment host, never into this document,
a ticket or a chat.

| Field | What | Supplied by | Needed in |
| --- | --- | --- | --- |
| ORG-1 | The deployment host (Windows — confirmed), its Windows version and CPU architecture (`node -p "process.arch"`: `x64` or `arm64`), and the directory the application runs from | Ops | A6, D |
| ORG-2 | The exact Node.js version installed there (`node -v`; `package.json` requires `>=22.18.0`) — the preparation computer must run the same | Ops | A6, D1 |
| ORG-3 | The approved process that carries the prepared project into the network, and who prepares, transfers and builds it | Ops | A6, D1 |
| ORG-4 | PM2: whether it is already installed on the host and which version; the application name, fork or cluster mode, number of processes, stop signal and `kill_timeout`, log file paths, who can read them, log rotation, and how it starts with Windows | Ops | D2 |
| ORG-5 | The address and port Next.js listens on, and how direct access to it from anywhere but IIS is prevented | Ops | D2, E1 |
| ORG-6 | The IIS site and application serving `/MFT_EventsBoard`, where it forwards, and whether access can be limited to named testers before go-live | Ops | D3, E |
| ORG-7 | The exact identity IIS forwards: `DOMAIN\username` or a bare username, and the domain (→ `EVENTS_IIS_DOMAIN`) | Ops | A3, E2 |
| ORG-8 | The origin employees open (→ `EVENTS_APP_BASE_URL`); [TASKS.md](../TASKS.md) M13 names the address, to be confirmed | Ops / Owner | A3 |
| ORG-9 | **Events:** the SQL Server 2022 instance holding `EventsBoard` (known), and the connection string of the one SQL login the board uses there for the application and every database script, migrations included (→ `EVENTS_DB_CONNECTION_STRING`). No value may contain `$` | DBA | A3, B |
| ORG-10 | **People:** the SQL Server 2008 R2 instance and People's database (known), the connection string of a separate **SELECT-only** login there (→ `EVENTS_PEOPLE_DB_CONNECTION_STRING`), and the table's name if it is not `dbo.People` in that database (→ `EVENTS_PEOPLE_TABLE`). No value may contain `$`. That the deployment host can reach the instance (network, firewall, port) | DBA, Ops | A3, B |
| ORG-11 | Which of the permissions in B2 each of the two logins already holds, which are missing, and who grants them | DBA | B2, C |
| ORG-12 | The backup to take before C, and the restore procedure | DBA | B4, F |
| ORG-13 | The mail service settings (optional for go-live) | Mail service owner | A3, E6 |
| ORG-14 | What IIS (and any proxy) logs: URLs and query strings, request bodies, the `Authorization` header, and retention | Ops | E5 |
| ORG-15 | Who grants and revokes roles in the permissions-management application | Permissions team | B2, E4 |
| ORG-16 | The rollback candidate, if any (see A4) | Owner / Dev | A4, F1 |
| ORG-17 | The deployment window, and who is told before C and D | Owner | C, D |
| ORG-18 | The preparation computer: Windows, with internet access, the same Node.js version as ORG-2 and the same CPU architecture as ORG-1 | Ops | A6 |

## The environment files

### Three files: `.env`, `.env.development`, `.env.production` (M15)

The application's settings live in **three files in the application's root
directory**, all ignored by Git, each created from its tracked template:

| File | Template | Read by | Holds |
| --- | --- | --- | --- |
| `.env` | [.env.example](../.env.example) | every command: `next dev`, `next build`, `next start` and every `npm run db:*` script | the shared settings: **both connection strings, the People table, the fixture-database declaration** (database settings live here and only here), the session secret, the IIS domain, telemetry, mail, logging |
| `.env.development` | [.env.development.example](../.env.development.example) | `next dev` only, over `.env` | the authentication mode for development (`local` in the organization, `personas` outside it), the local username, the base path (empty) and the base URL for the development server |
| `.env.production` | [.env.production.example](../.env.production.example) | `next build` and `next start` only, over `.env` | `EVENTS_AUTH_MODE=iis`, `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_EventsBoard` and the organization's `EVENTS_APP_BASE_URL` |

On a developer's machine `.env.production` may instead say
`EVENTS_AUTH_MODE=local` with `EVENTS_LOCAL_USERNAME`, to test a production
build locally (M16 S3, "Authentication modes" below); on the deployment host
it is always `iis`.

Next.js chooses the mode file **by the command**, never by a setting: there is
no `NODE_ENV` in any file. They are created and filled only where they are
used, inside the network for the organization's hosts: the preparation
computer ([A6](#a6-offline-package-connected-windows-computer)) never holds
any of them or their values. [.env.example](../.env.example) stays the
authoritative description of every variable.

This replaced the single `.env.local` of M13 (M15; the decisions are in
[memory/dec_log.md](../memory/dec_log.md), M15). A host or workstation still
on the old layout is migrated as in
[Moving from `.env.local`](#moving-from-envlocal) before the M15 build runs
there: the application refuses to start, and every database script refuses
to run, while a `.env.local` exists.

**The layout is enforced.** The application (at start-up, `config.env_layout`)
and every database script (before it connects) refuse to run when:

- any `.env.local`, `.env.development.local` or `.env.production.local`
  exists -- Next.js would load it over the three files, and the scripts would
  not read it at all;
- `.env.development` or `.env.production` sets `EVENTS_DB_CONNECTION_STRING`,
  `EVENTS_PEOPLE_DB_CONNECTION_STRING`, `EVENTS_PEOPLE_TABLE` or
  `EVENTS_FIXTURE_DATABASE` -- the application would then use a different
  database from the one `db:migrate` and `db:check` use.

The log line and the script's message name the file and the variable, never
a value.

### Precedence, and the rules that follow from it

Next.js takes the first value it finds: the **process environment**, then
`.env.<mode>.local`, `.env.local`, `.env.<mode>`, `.env` -- where `<mode>` is
`development` under `next dev` and `production` under `next build` and
`next start`. The database scripts take the process environment first, then
`.env` (Node's `--env-file-if-exists=.env`, in `package.json`). So:

1. **The three files and the three templates are the only `.env*` files in
   the application directory.** The `.local` forms are refused (above).
2. **The database settings are in `.env` only,** so the application in both
   modes and every script read the same ones. Enforced (above).
3. **PM2 and the shell define none of the application's variables.** A value
   there silently wins over every file. For the base path the start-up guard
   catches it; for every other variable nothing does.
4. **No `$` in any value — a known limitation, checked by the operator.**
   Next.js and the database scripts currently read a `$` differently. Next.js
   expands `$NAME` and `${NAME}` inside values, in quotes too; the scripts
   (Node's `--env-file`) take the value as written. `Password=p$1` reaches the
   application as `Password=p` and the scripts as `Password=p$1`, and escaping
   it as `\$` fixes the application but breaks the scripts. So **a passing
   `db:check` or migration does not prove that the application received the
   same connection string.** With no `$` in any value, both read the same
   thing. Whoever prepares the files checks this (step 6 of
   [Populating them](#populating-them-owner-and-ops-on-the-deployment-host)).
   If the organization cannot supply a value without `$` — most likely a
   password — stop: that value cannot be used until the limitation is
   addressed. M15 kept Node's own loader for the scripts and did not close
   this (V28 in the matrix stays open).
5. **Build and start with the same `.env.production`,** on the host that
   holds it. `NEXT_PUBLIC_EVENTS_BASE_PATH` is frozen into the build; the
   guard stops a server whose start value differs. `.env.development` never
   affects a build.
6. **An empty value means unset** for every variable the templates list.

### Authentication modes (M15; M16 S3)

`EVENTS_AUTH_MODE` decides where a person's identity comes from. It is set in
the mode files, so the same checkout can run one mode under `next start` and
another under `next dev`:

| Mode | `npm run dev` | `npm run build` + `npm start` | Identity |
| --- | --- | --- | --- |
| `iis` (the default when unset or empty) | supported | supported | the `Authorization` header IIS forwards, on every request -- no development exemption |
| `local` | supported | supported (M16 S3) | `EVENTS_LOCAL_USERNAME`, through the real People lookup, eligibility, role and mapping -- **not authentication of the browser user** (below) |
| `personas` | supported | **refused** | the five development fixtures, outside the organization, against a fixture database |

`personas` needs a genuine development server: built by `next dev` **and**
started with `NODE_ENV=development`. A production build configured with it
refuses every sign-in and every session (`/server-error`,
`auth.misconfigured` `auth_mode_requires_development`), including when it is
started with `NODE_ENV=development`. `local` is accepted under a production
build too (M16-D8, superseding the part of M15-D5 that confined it to
`next dev`), with every other rule unchanged: a missing or invalid
`EVENTS_LOCAL_USERNAME` refuses every sign-in (`local_username_missing`,
`local_username_invalid`), the two tripwires below apply, fixtures and
persona tokens stay unavailable. Nothing ever falls back: not `iis` to the
configured username, not a refused mode to `iis`. Each server logs its mode
once at start (`auth.mode`; a **warning** in `local` mode).

**Organizational QA and Production run `iis`, always.** `local` under a
production build is for testing a production build on a developer's own
machine.

**What `local` mode is, and what it is not.** The configured username is a
statement by whoever controls the server's configuration, applied to every
request that reaches the server. It identifies nobody. The application adds
two tripwires and nothing more: in `local` mode a request is refused
(`identity_unavailable`) when it carries an `Authorization` header (so an IIS
site pointed at a local-mode server fails closed, because IIS sends one on
every request it forwards) or when its `Host` is not `localhost`,
`127.0.0.1` or `[::1]`. Neither is authentication or network access control:

- a direct HTTP client that can reach the port passes both by sending a
  loopback `Host` and no `Authorization` header;
- the absence of an `Authorization` header does not show that a request came
  from this machine;
- a reverse proxy may rewrite either header;
- the application cannot see which network interface the server is bound to.

**Network access to a `local`-mode server is the infrastructure's
responsibility**, under `next dev` and `next start` alike. The launch commands
are unchanged (`npm run dev`, `npm run build` and `npm start`), and the
application does not restrict the interface it listens on: `next start`
listens on every interface by default. Binding a local production server to
loopback is **recommended, not required** (M16-D10):
`npm start -- -H 127.0.0.1`. Allowing `local` in production builds removes the
development-only protection it had under M15; the owner accepted that
residual exposure on 2026-12-13. The residual risks:

- anyone who can reach a local-mode server's port acts as the configured
  employee, with that employee's permissions, on the database `.env` points
  at -- on a shared machine, every user who can open a connection to it;
- the audit log records that employee as the actor, and cannot tell a
  `local`-mode action from one signed in through IIS (the application log
  can: `auth.sign_in` reasons end in `_local`, and `auth.mode` is logged at
  start);
- anyone who can read `.env` already holds the session secret, and with it
  could sign a session for anyone -- `local` mode adds exposure only for
  those who can reach the port without being able to read the file.

Never run `local` mode on QA or Production, on an instance IIS forwards to, or
with someone else's username. Running a `local`-mode server and the
IIS-facing application side by side on the DEV server is not a supported
configuration.

**Testing a production build locally in `local` mode (M16 S3).** In this
checkout's `.env.production` (never the deployment host's):

```
EVENTS_AUTH_MODE=local
EVENTS_LOCAL_USERNAME=<your own People username>
NEXT_PUBLIC_EVENTS_BASE_PATH=
EVENTS_APP_BASE_URL=http://127.0.0.1:3000
```

then `npm run build` and `npm start` (recommended: `npm start -- -H
127.0.0.1`), and open `http://127.0.0.1:3000/events`. The base path stays empty
here: a build made with one expects something in front of it to remove the
prefix, and cannot be opened directly (since 2026-12-23). Changing the
mode, the username or the application URL needs a restart; changing the base
path needs a rebuild. Two practical notes:

- **Use `127.0.0.1`, not `localhost`, when a development server runs on
  `localhost`.** Browsers keep cookies per host, not per port, so the two
  servers would replace each other's `eb_session`. `127.0.0.1` is a separate
  cookie host.
- To test mail without the organization's mail service, point
  `MAIL_SERVICE_URL` at a loopback mock, or set
  `EVENTS_MAIL_RECIPIENT_OVERRIDE` (E6).

### What was verified, and how

The entries below are records of what was run at the time, under the prefix of
the time (`/MFT_Events`) and, before 2026-12-23, with Next.js's own `basePath`.

**M16 S3 (2026-12-13), locally, against DEV with a loopback mock mail
service; IIS headers simulated:**

- `npm run check:auth` (556 checks): the mode matrix; `local` under a
  production build with the same identity, role, tripwires, username rules,
  username-change refusal and persona-token refusal as under `next dev`;
  `personas` refused in a production build, started with
  `NODE_ENV=development` too; the persona route 404 in every production
  build;
- `npm run build` then `npm start -- -H 127.0.0.1 -p 3011`, `/MFT_Events`
  from `.env.production`:
  - `local`: the configured DEV test employee signed in, `eb_session`
    `Path=/MFT_Events`, every link and email link under `/MFT_Events` once;
    an `Authorization` header or another `Host` refused; a missing username
    `/server-error` with `local_username_missing`;
  - `personas`: `/server-error`, `auth_mode_requires_development`, the
    persona route 404;
  - `iis` with simulated headers: sign-in, a missing or mismatched header
    refused, no fallback to a configured `EVENTS_LOCAL_USERNAME`;
- `next dev` in `local` (changing the username ended the old session at the
  next request and signed in the new one), `iis` (simulated) and `personas`;
- **the standard commands, root path:** `NEXT_PUBLIC_EVENTS_BASE_PATH` empty
  and `EVENTS_APP_BASE_URL=http://127.0.0.1:3012` in `.env.production`,
  `npm run build` (`basePath: ""`), then `npm start` with no arguments --
  the port came from Next's own `PORT` variable, as 3000 was in use, and the
  server listened on every interface with the machine's firewall set to
  block all incoming connections. The configured employee signed in with
  their People name and role; `eb_session` and `eb_signin` `Path=/`; pages
  without a cookie redirected to `/api/user` and back, with no
  `/MFT_Events` in any redirect, page or email link; `/MFT_Events/events`
  404; a non-loopback `Host` refused; a share delivered to the recipient
  through the mock with an empty override, and redirected to the override
  (audited `mailRedirected`) with a valid one; a recipient with no address
  409.

Not verified: the real IIS (the headers were simulated), the organization's
mail service, and anything inside the organization.

**M15 (2026-12-09), locally, with dummy or synthetic values only:**

- `npm run check:env`: which names a file declares; every layout problem;
  that the scripts load `.env` and never a mode file, with the process
  environment winning; that seed and reset refuse without the fixture
  declaration, with it only on the command line, with any value but `yes`,
  under `NODE_ENV=production`, and with the reset opt-in in any env file --
  all before any connection; that `.env`, both mode files and every `.local`
  form are ignored by Git and exactly the three templates are tracked;
- `npm run check:auth`: every mode rule, including a production build started
  with `NODE_ENV=development` in `local` and `personas` mode, the two
  tripwires, and sessions carried across modes;
- a development server: `personas` mode (an organizer and a member persona);
  `iis` mode with simulated headers (no header, a malformed one and a
  synthetic unknown username are each refused, and the header is read --
  under `next dev`); `local` mode with a synthetic username (refused as not
  eligible through People; a request carrying an `Authorization` header or
  another `Host` refused by the tripwires);
- a production build: in `local` mode and in `personas` mode, started
  normally and with `NODE_ENV=development` -- `/server-error`, the persona
  route 404, `auth.misconfigured`; in `iis` mode with
  `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_Events` from `.env.production` while the
  development server served from the root -- redirects and refusals under
  `/MFT_Events`; with a stray `.env.local`, the server logged
  `config.env_layout` and exited at start.

Not verified: a successful `local`-mode sign-in as a real People account (the
three DEV test accounts are named only by PersonID, and reading a username was
not approved in this session); anything inside the organization.

**M13 (2026-11-30), in a throwaway copy with the single `.env.local` of the
time:** a build with the base path only in the file produced `basePath:
"/MFT_Events"`; a server started with another value logged
`config.base_path_mismatch` (reason `differs`) and exited with code 1; Node's
own `--env-file` lets a variable already in the process environment win over
the file; `NEXT_TELEMETRY_DISABLED=1` in an env file turns Next.js's telemetry
off (`next build` loads the files before it creates its telemetry, and
`next start` has none). Next.js loads `.env` and `.env.production` through the
same loader, so these carry over; they have not been repeated with the new
file names.

Not verified: PM2 itself, the deployment host's operating system, Windows line
endings in the files, and anything inside the organization.

### Populating them (Owner and Ops, on the deployment host)

1. In the application directory, copy the templates:
   `cp .env.example .env` and `cp .env.production.example .env.production`
   (or the host's equivalent). A host that only runs `next build` and
   `next start` has no `.env.development`.
2. Fill in `.env` from the information sheet (ORG-7 to ORG-10):
   `EVENTS_DB_CONNECTION_STRING`, `EVENTS_PEOPLE_DB_CONNECTION_STRING` (the
   two are different strings, for different logins on different servers —
   never the same value in the organization), `EVENTS_SESSION_SECRET`
   (generated fresh as [.env.example](../.env.example) describes, never
   reused from DEV), `EVENTS_PEOPLE_TABLE` only if People is not `dbo.People`
   in the People connection's database, and `EVENTS_IIS_DOMAIN` if IIS sends
   a domain. Keep `NEXT_TELEMETRY_DISABLED=1`. **Do not add
   `EVENTS_FIXTURE_DATABASE`**: its absence is what makes `db:seed`
   refuse against the organization's databases. Leave the mail
   values commented out unless ORG-13 is ready. Fill in `.env.production`:
   `EVENTS_AUTH_MODE=iis`, `NEXT_PUBLIC_EVENTS_BASE_PATH=/MFT_EventsBoard` as
   pre-filled, and `EVENTS_APP_BASE_URL`. Never `EVENTS_LOCAL_USERNAME`.
3. Restrict both files so only the account that builds and runs the board,
   and the operators, can read them (on a POSIX host, `chmod 600 .env
   .env.production`; on Windows, the equivalent file permissions).
4. If the directory is a Git checkout, confirm Git ignores them:
   `git check-ignore -v .env .env.production` must name the `.env*` rule for
   each, and `git status --short` must not list them. Never commit them,
   attach them or paste them anywhere.
5. Confirm there is no other `.env*` file next to them except the three
   templates — in particular no `.env.local` and no `.env.production.local`
   (the application and the scripts refuse those anyway).
6. Confirm no value contains `$` (rule 4). In the application directory, in
   a POSIX shell (`sh`, `bash` or `zsh`) with `awk`, run this once for each
   file that exists (`.env`, `.env.production`, and `.env.development` where
   there is one), replacing `.env` in all three places:

   ```bash
   if [ -f .env ] && [ -r .env ]; then awk '/^[ \t\r]*(#|$)/ { next } { n++ } index($0, "$") { bad++ } END { if (bad) { print "FAIL: " bad " of " n " setting lines contain $ (values not shown)"; exit 1 } print "OK: " n+0 " setting lines, none contains $" }' .env; else echo "ERROR: .env is missing, not a file, or unreadable"; (exit 2); fi
   ```

   It skips blank lines and comments (indented ones too), counts every other
   line, and never prints a line or a value — only one result:

   | Output | Exit code | Meaning |
   | --- | --- | --- |
   | `OK: <n> setting lines, none contains $` | 0 | Passed. A small number is normal for `.env.production` (three); a very small number for `.env` means a file that is empty or incomplete |
   | `FAIL: <k> of <n> setting lines contain $ (values not shown)` | 1 | At least one value has a `$` — quoted, single-quoted or escaped as `\$`, all refused |
   | `ERROR: <file> is missing, not a file, or unreadable` | 2 | Nothing was checked; this is not a pass |

   On a `FAIL`, do not build, start or run any database command with the
   file. Find the line in an editor, not in the terminal, and get a value
   without `$` from its owner. It is deliberately strict: a `$` anywhere on a
   setting line, even after an inline `#`, is a `FAIL`. The command was tested
   on 2026-11-30 with dummy files only, identically under macOS `sh`, `bash`
   and `zsh` (BSD `awk`); the deployment host's shell is ORG-1. If the host
   has no POSIX shell and `awk`, Ops supplies an equivalent that prints no
   values, checked against the same cases before use.

### Moving from `.env.local`

On a host or workstation that has the M13 layout, at the same time as the M15
build is deployed there:

1. Move every setting from `.env.local` into `.env`, **except**
   `NEXT_PUBLIC_EVENTS_BASE_PATH` and `EVENTS_APP_BASE_URL`, which go into
   `.env.production` (and, on a development machine, `.env.development`).
   Drop the `NODE_ENV=production` line: no file sets `NODE_ENV` any more, and
   the seed is kept away from the organization's databases by the
   missing `EVENTS_FIXTURE_DATABASE` instead.
2. Add `EVENTS_AUTH_MODE=iis` to `.env.production`; on a development machine,
   `EVENTS_AUTH_MODE=local` (with `EVENTS_LOCAL_USERNAME`) or `personas` to
   `.env.development`.
3. Delete `.env.local` (and any `.env.production.local`).
4. Confirm PM2 holds none of the application's variables.
5. Run step 6 of [Populating them](#populating-them-owner-and-ops-on-the-deployment-host)
   for each file, rebuild, start, and confirm the start-up log shows
   `auth.mode` with reason `iis` and no `config.env_layout`.
6. `npm run db:check`; and confirm `npm run db:seed` refuses ("needs .env to
   declare EVENTS_FIXTURE_DATABASE=yes") without connecting.

A development checkout follows its own procedure, which also handles
worktrees that link to its `.env.local`: [README.md](../README.md), "Moving an
existing checkout from `.env.local` (M15)".

### Database commands with these files

There are **two connection strings, both in `.env`** (M14):

| Variable | Login | Read by |
| --- | --- | --- |
| `EVENTS_DB_CONNECTION_STRING` | the board's one Events login (M13-D-S7-8): application and migrations | the application, `db:check`, `db:migrate` (every form), `db:seed` |
| `EVENTS_PEOPLE_DB_CONNECTION_STRING` | a separate SELECT-only login on People's instance | the application and `db:check` only |

No other environment file and no override on the command line is needed or
wanted. The migration runner and the seed never read the People
string, so they can neither reach nor change People, and a migration runs
whether or not the People string is set. From the application directory, the
npm scripts read `.env` by themselves (`package.json` runs each with
`node --env-file-if-exists=.env`), after checking the layout:

- `npm run db:check` — read-only; reports the Events target, the People
  target and the comparison of the two, under three headings (B1–B3). It runs
  before the Events tables exist.
- `npm run db:migrate -- --status` — read-only; lists applied and pending
  migrations. **Write the `--`**: without it npm swallows the flag and the
  command *applies* migrations.
- `npm run db:migrate -- --dry-run` — reports the plan without connecting;
  it needs no env file and skips the layout check.
- `npm run db:migrate` — applies every pending migration (C1, with approval).
- `npm run db:seed` refuses to run, because `.env` does
  not declare `EVENTS_FIXTURE_DATABASE=yes`. Never add it to make it run:
  it loads demonstration fixtures. Where the
  declaration is present, it also refuses when the tables hold any row, when
  the shell supplies an
  `EVENTS_DB_CONNECTION_STRING` other than the one in `.env`, and
  when `NODE_ENV=production` is set in the shell. There is no command that
  empties the tables. Windows treats
  variable names case-insensitively, so the layout and declaration checks do too:
  `events_db_connection_string` in a mode file is refused like the upper-case
  name.

The runner accepts at most one argument (`--status` or `--dry-run`); anything
else prints its usage and exits without connecting. What each login must be
allowed to do for all of this is B2.

### Pool and timeout options

Each connection string may carry the driver's pool and timeout options; the
board sets none in code and has no separate variable for them. The installed
driver (`mssql` 12.7.1) reads exactly these keys, checked by parsing a
connection string with it (2026-12-07):

| Key | Unit | Default when absent |
| --- | --- | --- |
| `Connect Timeout` | seconds | 15 seconds |
| `Request Timeout` | **milliseconds** | 15,000 ms |
| `Max Pool Size` | connections | 10 |
| `Min Pool Size` | connections | 0 |

Each PM2 process owns its own two pools, so with the defaults one process
holds at most 10 connections to each server, and *N* processes at most
10 × *N* to each. Leave them unset unless the DBA asks for limits (ORG-11).
The audit write's own short deadline is set per request and is not affected.

## The pending release

Approved on 2026-12-24 and implemented by 2026-12-27; why each part was decided
is in [memory/dec_log.md](../memory/dec_log.md), 2026-12-27. **Nothing below has
been done in the organization.**

| Part | What the deployment has to take care of |
| --- | --- |
| Logical deletion | Migration `0006`, applied with the old build stopped (C) |
| No physical deletion, no reset | The Events login needs no `DELETE` any more (B2) |
| Deleting, withdrawing and revoking are `POST` | The front end lets three new paths through (D3) |
| Every `POST` declares JSON | The front end keeps `Content-Type`, also on a request with no body (D3) |
| Copy Link over plain HTTP | Tried in the organization's own browser (E4) |
| Sharing past and cancelled events; events active until their end | Acceptance checks (E4) |
| Emails go out with the recipient in BCC, `to` and `cc` empty | One received message, once mail is configured (E6) |

**The schema and the build change together.** Migration `0006` and a build that
knows `IsActive` need each other, in both directions:

| | Database without `0006` | Database with `0006` |
| --- | --- | --- |
| **Older build** | works | **must never run.** It shows revoked invitations as standing ones, physically deletes the row when it revokes one, and fails to delete an event |
| **This release** | every page that reads events fails | works |

So the order is fixed. Each step has its own approval, as always:

1. A1–A3 and A6: the release candidate, checked, and adapted as below.
2. B1–B4, read-only but for the backup: the target, the permissions, which
   migrations are applied, a restorable backup.
3. Put the new build in place without starting it (D1 may be done here).
4. **Stop every process of the old build**, on every host that uses this
   database, and make sure nothing restarts it.
5. `--status`, then `--dry-run`, then — with approval for that run — apply
   (C1), and verify (C2).
6. Start this release (D2), check the front end (D3), then E1–E5.

If step 5 fails with a confirmed rollback, the old build may be started again.
Once `0006` is committed it may not: the way out is forward (F1, F2).

### Where the organization differs from this repository

Confirmed by the Owner. Whoever prepares the package adapts for these;
nothing here assumes that anything else is the same.

- **Table names have no `Events_` prefix** there (`Events_Events` here is
  `Events` there, and so on). The adaptation reaches every statement in
  `lib/data/`, the migrations — in `0006`, the two tables it alters and
  updates — the scripts that query the database, and the names in B2. Two
  things to settle first, on the target: whether the runner's history table
  exists, under which name and with which rows, because a wrong name there
  makes `--status` report everything as pending; and whether `0006`'s
  constraint names are free. **Run the checks before adapting:** they are written for
  the prefixed names, and `check:tsql` refuses a write to any other. After
  adapting, compare the files with the originals so that names are the only
  difference.
- **`next.config.ts` has settings of its own** there. Merge it; never
  overwrite it.
- **The environment files are the organization's own.** This release adds no
  variable and removes one: `EVENTS_DB_ALLOW_RESET` means nothing any more.
- **Some files of the previous package were not taken over** (documentation and
  the authentication checks among them). The next package carries complete files,
  those included, rather than a difference against an assumed baseline.

## A. Local preparation

### A1. Release candidate

- **Purpose:** a specific commit that is known to pass every local check.
- **Prerequisites:** M13 complete locally (S0–S7) and the pre-PR DEV checks
  (A5) done or deferred by the Owner.
- **Who:** Dev. **Approval:** none.
- **Procedure:** on the commit to deploy, run the command chain in
  [CLAUDE.md](../CLAUDE.md) "Before you say you are done", then
  `npm run db:check` against DEV.
- **Expected and evidence:** every command exits 0; `check:auth` reports all
  checks passed. Record the commit hash; it is the only thing D1 builds.
- **Failure:** any failing check stops the deployment; fix it in a new commit.

### A2. Prefixed rehearsal

- **Purpose:** the release candidate writes every URL under `/MFT_EventsBoard`
  and refuses a mismatched start, on a production build.
- **Who:** Dev. **Approval:** none (local only, 127.0.0.1).
- **Procedure:** the local prefixed build and start in
  [memory/u_environment.md](../memory/u_environment.md) "Persona-based
  development", "The base path"; then start the same build without the
  variable.
- **Expected and evidence:** `/unauthorized` (without the prefix, as the
  server receives it) answers 200, and in its HTML every script, style, icon
  and link address starts with `/MFT_EventsBoard/`; without the variable the
  server logs `config.base_path_mismatch` and exits 1. A click-through needs
  something in front that removes the prefix (u_environment.md, same place).

### A3. Information sheet and values

- **Purpose:** every ORG field filled, each by its owner, before B starts.
- **Who:** Owner, with Ops, DBA and the mail service owner.
- **Evidence:** the sheet with every field answered or explicitly "not
  applicable". Secret values are handed over through the organization's own
  channel and written only into `.env` (and `.env.production`) on the host.
- **Risk:** a guessed value (domain, People name, origin) fails closed —
  everyone refused, or every page 500 — rather than open; still, it must not be
  guessed.

### A4. Rollback candidate

- **Purpose:** know before deploying whether there is anything safe to roll
  back *to*. See [F1](#f1-rolling-back-the-application) for why most builds
  are not.
- **Who:** Dev and Owner.
- **Procedure:** name a specific earlier build (ORG-16) and show that it
  (a) contains the 2026-12-23 change, so its links work where the prefix is
  removed in front of Next.js; (b) **knows `IsActive`**, once migration 0006 is
  applied; (c) runs against the
  schema with migration 0005 and with organizational rows in `Events_Users`;
  (d) works with the same environment files. Without such evidence, record
  **"no established rollback candidate"**.
- **Today:** none is established, and for the pending release there cannot be
  one: no earlier build knows `IsActive`, the one running in organizational DEV
  included. The recovery after 0006 is roll-forward (F2). On a fresh installation
  there is no earlier board at all: "rolling back" means stopping the PM2
  processes (F1) while the cause is fixed.

### A5. Pre-PR DEV integration checks (separately approved)

The Owner decided (S7-5) that the remaining locally achievable checks run in
their own approved phase after S7 is committed and before the M13 pull request
is opened, with exact database-write limits, test identities, role
permissions and cleanup rules set in that approval. They are tracked in the
verification matrix:

1. a successful invitation by username, and the locally verifiable part of a
   share by username, under `/MFT_Events`;
2. a share to an eligible employee with no `Events_Users` row, showing it
   creates no row;
3. the production build driven over HTTP by an organizational test employee
   who manages an event.

Reaching `503 email_not_configured` locally proves every check before the
send; it is never evidence that sharing by email works.

### A6. Offline package (connected Windows computer)

- **Purpose:** the release candidate with its dependencies installed, ready to
  carry into a network with no internet access. `npm ci` is the only step that
  needs the internet (the npm registry); everything after it runs offline.
- **Prerequisites:** the A1 commit; ORG-1, ORG-2, ORG-3, ORG-18.
- **Who:** Dev or Ops, as ORG-3 says. **Approval:** none — no organizational
  system, value or secret is involved.
- **Why a Windows computer:** `npm ci` installs only the binaries for the
  operating system and CPU it runs on — Next.js's compiler
  (`@next/swc-win32-<arch>-msvc`, Turbopack included) and the binaries of
  `sharp`, `esbuild` and `unrs-resolver`. A `node_modules` installed on macOS
  or Linux, or for another architecture, cannot build on the host.
- **Procedure,** on the preparation computer:
  1. Check it matches the host: `node -v` prints exactly ORG-2, and
     `node -p "process.platform + ' ' + process.arch"` prints `win32` and
     ORG-1's architecture.
  2. Export the commit into a new, empty directory, so that only tracked files
     travel — the sources, the font files and their licences under
     `app/fonts/`, `package.json`, `package-lock.json`, the scripts, the
     migrations and the three `.env*` templates; no real env file, `.next`, cache
     or local file: `git archive --format=zip -o events-board.zip <commit>`,
     then unpack it.
  3. In that directory: `npm ci`. It installs exactly what
     `package-lock.json` lists, development packages included (the build needs
     TypeScript). Its two install scripts (`esbuild`, `unrs-resolver`) run
     here, where the registry is reachable.
  4. Check: `npm ls --all` exits 0 and reports nothing `missing` or `invalid`,
     and `node_modules/@next/swc-win32-<arch>-msvc` exists.
  5. Carry the whole directory, `node_modules` included, through the approved
     process (ORG-3), unchanged. Nothing else is added to it.
- **Expected and evidence:** the commit, the Node.js version and the
  architecture recorded; `npm ls --all` exits 0 here and again on the host
  (D1).
- **Never:** copy any real env file or any organizational value to the preparation
  computer; commit `node_modules`; run `npm ci` or `npm install` inside the
  network — there is no registry, and `npm ci` deletes `node_modules` before
  it installs, so it would leave nothing behind. A later dependency change
  goes through A6 again.

## B. Organizational database pre-flight

Every check here is read-only, but each **connects to the production
databases** — the Events database and People — which needs the Owner's
approval. A grant or revocation in B2 is a change, approved separately.

### B1. Identify the target

- **Purpose:** be sure which servers and databases the two connection strings
  point at before anything else runs against them.
- **Prerequisites:** `.env` populated on the host (or a machine the DBA
  approves), ORG-9, ORG-10.
- **Who:** DBA, or Ops with the DBA. **Approval:** Owner (production
  connection).
- **Procedure:** `npm run db:check`. It opens one connection per string and
  prints three sections: **Events** (server product and version, database,
  collation, user, isolation flavour, permissions, round trips, the username
  columns' collation), **People** (the same about its server, then the People
  checks) and **Cross-target** (whether the two reach the same server, and
  the username collation comparison). It never prints a connection string or
  a credential, and it is strictly read-only on both. On a fresh
  installation it runs before any Events table exists: "Events username
  collation" is then a `skip`.
- **Expected:** under **Events**, SQL Server 2022 (16.0.4135.4) and the
  database `EventsBoard`; under **People**, SQL Server 2008 R2 (product
  version 10.50) and People's database; under **Cross-target**, "different
  servers"; and **`db:check` exits 0 with no `FAIL` line.** Lines marked `ok`, `info` and `skip` do not
  stop it by themselves, but an `info` can still be a blocker named in this
  runbook (B3's collation).
- **Failure:** **any `FAIL` line or a non-zero exit stops the deployment
  here**, whatever the line is — either connection, the transport encryption,
  the collation's case sensitivity, a round-trip check, the People columns,
  `IsActive`'s or `UserName`'s type, the People connection not set, or the
  username collations differing. It is not passed by re-running until it goes away; the
  DBA (with Dev, for a check that is not about the server) resolves the cause
  first. A connection error (login, TLS, TDS negotiation, firewall) is the
  DBA's; the People connection to a SQL Server 2008 R2 is the likelier to need
  attention ([sql-server-2008r2-compatibility.md](sql-server-2008r2-compatibility.md)
  "Deployment preflight"). Never weaken encryption or certificate checks to
  make it pass. Note that `db:check` against Azure SQL DEV says nothing about
  TLS, certificates or TDS on 2008 R2 or 2022.

### B2. Permissions

The board uses **two SQL logins**, one per server (M14-D5). **Do not assume
either already holds everything below.** Which each has, and who grants what
is missing, is ORG-11, and checking it is V8 in the matrix.

**The Events login** — the one in `EVENTS_DB_CONNECTION_STRING` — serves the
running application and every database script, every migration included
(M13-D-S7-8, unchanged). It needs **no access to People** any more.

| Used by | The Events login needs | Derived from |
| --- | --- | --- |
| The application | On the Events tables: `SELECT` on `Events_Events`, `Events_Registrations`, `Events_EventCoHosts`, `Events_EventInvites`, `Events_Users` and `Events_UserRoles`; `INSERT` and `UPDATE` on `Events_Events`, `Events_Registrations` and `Events_EventInvites`; `INSERT` on `Events_EventCoHosts`, `Events_Users` and `Events_AuditLog`. **No `DELETE` on anything** | The statements in `lib/data/`, on 2026-12-27 |
| The migration runner (`npm run db:migrate`, every form that connects) | `SELECT` and `INSERT` on `dbo.Events_SchemaMigrations`. While that table does not exist yet — always, on a fresh installation: `CREATE TABLE` in the Events database and `ALTER` on schema `dbo` (the runner creates it before the first migration) | [lib/data/migrate.mts](../lib/data/migrate.mts) |
| Migrations 0001–0004 (fresh installation only, C-fresh) | `CREATE TABLE` in the database and `ALTER` on schema `dbo` — six tables, their CHECK constraints and the audit table's four indexes (an index needs `ALTER` on its table, which `ALTER` on the schema covers), and 0002 and 0003 alter two of them. **And `REFERENCES` on `dbo.Events_Users` and `dbo.Events_Events`** (or `REFERENCES` on schema `dbo`): 0001 declares eight foreign keys to those two tables | [migrations/](../migrations/) |
| Migration 0005 | `ALTER` on `dbo.Events_Users` (drop and re-add two CHECK constraints, `ALTER COLUMN` six columns, add `UserName`, two CHECK constraints and the filtered index; it also reads that table's column metadata); `CREATE TABLE` in the database and `ALTER` on schema `dbo`, to create `dbo.Events_UserRoles` | [migrations/0005_add_user_name_and_user_roles.sql](../migrations/0005_add_user_name_and_user_roles.sql) |
| Migration 0006 | `ALTER` on `dbo.Events_Events` and `dbo.Events_EventInvites` (one column with a named default on each, and one CHECK constraint); `SELECT` and `UPDATE` on `dbo.Events_Events`, which the application already has | [migrations/0006_add_is_active.sql](../migrations/0006_add_is_active.sql) |

**`DELETE` is no longer needed, and should not be held.** The application and the
scripts have no statement that deletes a row, and the rule is that no
application record is ever physically deleted. Until 2026-12-27 this table
listed `DELETE` on `Events_Registrations`, `Events_EventCoHosts` and
`Events_EventInvites`. If the login holds it, on those or any other
table of the board's, the DBA removes it, with the Owner's approval, **after**
this release is running: the build before it still deletes the row when an
invitation is revoked. Three different things stand behind the rule, and none
replaces another: the application's own code; `check:tsql`, which reads this
repository and cannot see SQL run from anywhere else; and this permission, the
only one that binds everybody who uses the login. The login that owns or may
alter a table can still get around it. **What the login holds today has not been
checked, and nothing has been changed.**

**What is documented and what is not about `REFERENCES`.** Microsoft's
permissions reference states that `REFERENCES` on a table is needed to create
a `FOREIGN KEY` constraint to it, and its permission hierarchy shows that
`ALTER` on a schema implies `ALTER` — not `REFERENCES` — on the objects in it
([Permissions (Database Engine)](https://learn.microsoft.com/en-us/sql/relational-databases/security/permissions-database-engine),
read 2026-12-07). What is **not** established here is whether the login is
spared it because it created the referenced tables a moment earlier: a table
created in schema `dbo` belongs to the schema's owner unless something says
otherwise, not to the login that ran `CREATE TABLE`, so this runbook does not
count on it. Never tested — DEV's login is `db_owner`. So the DBA either grants
`REFERENCES` as listed, or confirms on the target, before C, that the login
will not need it; a missing permission fails 0001, which then rolls back (C3).

**The People login** — the one in `EVENTS_PEOPLE_DB_CONNECTION_STRING` — is
used by the running application and by `db:check`, nothing else.

| Used by | The People login needs |
| --- | --- |
| The application and `db:check` | `SELECT` on the People table, as an object-level grant (`db:check` asks `HAS_PERMS_BY_NAME` about the table; a grant on columns only is reported as "could not be determined"). Nothing else on that server, and no access to the Events database |

Neither login **may** have: any `INSERT`, `UPDATE` or `DELETE` on People —
People stays SELECT-only; `UPDATE` or `DELETE` on `Events_AuditLog`
(append-only); `DELETE` on any table of the board's (above); `sysadmin`, `db_owner` or `db_ddladmin` on either database. Do
not grant those roles to make a step pass: they carry far more than the lists
above — `db_owner` can change or delete audit rows, and write People wherever
the People login holds it; `db_ddladmin` can alter or drop any table in the
database.

A separate login, the permissions-management application's, needs `INSERT`
and `UPDATE` on `Events_UserRoles` and nothing
else in the Events database. (M13-D3 allowed it `DELETE` as an option. A
revoked role can be recorded as `member` instead, which keeps the row; whether
the rule against physical deletion binds that application too is the
organization's to say.) It is that application's, not the board's; the
organization has confirmed that application can reach `EventsBoard`.

**The trade-off of one Events login, accepted by the Owner (M13-D-S7-8).** One
login and one connection string for the Events database match the
organization's existing setup and keep deployment simple. The cost: the
permissions the migrations need — `CREATE TABLE`, `ALTER` on schema `dbo`,
`REFERENCES`, `ALTER` on the tables 0005 and 0006 change — belong to the same login the
application runs as, so if they stay granted, the running board holds
schema-change rights it never uses, and a flaw in it, or a leaked connection
string, could alter or create tables in the Events database. The application
itself issues no schema-changing statement, but that is a property of its
code, not a database permission. The DBA and Owner may choose to grant the
migration permissions just for the C window and revoke them afterwards; that
is their call, not a requirement of this runbook. Separate runtime and
migration logins remain a possible later security improvement (V29), not a
deployment requirement. The People login is separate because People is on
another server, and it reaches nothing of the board's.

- **Who:** DBA. **Approval:** Owner, for any grant or revocation.
- **Evidence:** the DBA's record of the login's effective permissions against
  the table above, and these `npm run db:check` lines, read for this
  configuration:
  - **"People permissions"** (under **People**, so asked of the People login
    in People's own database) must read **"SELECT only"**: SELECT explicitly
    granted and INSERT, UPDATE and DELETE explicitly not. The two other
    results stop the deployment too:
    - **"this login can also INSERT, …"** — confirmed write permission. The
      script reports it only as information, because the DEV login is
      `db_owner`, but in production it is a **blocker**: People must stay
      SELECT-only.
    - **FAIL "could not be determined for …"** — SQL Server answered NULL for
      a permission, or did not confirm SELECT on a table it has just read
      (Azure SQL answers 0, not NULL, for a name it cannot resolve). Unknown
      is never treated as SELECT-only: the DBA establishes the effective
      permissions on People in its own database before B2 can pass. Since
      M14 the question is asked in People's own database, over its own
      connection; how SQL Server 2008 R2 answers is still not observed (V8).
  - **"CREATE TABLE permission"** (under **Events**) must be **OK**: the
    Events login has to create the runner's history table and the board's
    tables (C). A FAIL means the migration will fail; stop at B2.
    OK is necessary, not sufficient: the line checks `CREATE TABLE` (or
    membership of `db_owner` or `db_ddladmin`), not `ALTER` on schema `dbo` or
    on any table, which the DBA confirms from the grants. If the line shows
    `db_owner=true` or `db_ddladmin=true`, record it: the login has more than
    B2 asks for, and the Owner decides whether to accept that or have it
    reduced.
  - The DEV login is `db_owner`, so no DEV result is evidence about
    production's permissions.

  The functional checks in E4 exercise the application's part of the list.
- **Failure:** missing People `SELECT` on the People login fails sign-in and
  every page that shows an employee, with a generic 500; a missing Events grant fails the action that needs it; a
  missing migration permission fails C1, which then rolls back (C3).

### B3. People, collation and the migration state

- **Purpose:** the facts the sign-in and every user read depend on, and which
  migration path C takes.
- **Who:** DBA. **Approval:** Owner.
- **Procedure:** the **People** and **Cross-target** sections of
  `npm run db:check`, and `npm run db:migrate -- --status`.
- **Expected:**
  - "People readable" OK, with the table name and the six columns the board
    reads (`UserName`, `FirstName`, `LastName`, `Email`, `IsActive`,
    `PersonID`); "People.IsActive type" OK (`bit`: the driver hands any
    integer type over as a number, and the board would take everyone as
    inactive); "People.UserName type" OK (`nvarchar(50)`, as the board binds
    it; already verified by hand in the organization);
  - **"username collation" OK under Cross-target**: `People.UserName`'s
    collation equal to the Events database's default collation. Both were
    verified by hand as `Hebrew_CI_AS`; `db:check` confirms it with each
    login, and a mismatch is a `FAIL` (M14-D4). People's side is read from
    the catalog (`sys.columns` of the database holding the People table), so
    it holds for an empty table too; if the People login cannot see that
    column's metadata, "People.UserName collation" is a `FAIL`. Why it matters: no statement
    joins the two servers. The board finds a person in People in
    `People.UserName`'s collation, and matches that username to their role
    and their `Events_Users` row in the Events database's — the collation
    migration 0005 gives `Events_Users.UserName` and `Events_UserRoles.UserName`
    ("Events username collation" under Events, once 0005 has run). With two
    collations the two steps could disagree about whether two spellings are
    one username. The board does not work around a mismatch, and neither
    database's collation is changed for it;
  - "People duplicate usernames" and "usernames the sign-in accepts" recorded
    (each such person is refused at sign-in);
  - `--status` decides the path in C — **exactly one of these two**, anything
    else stops here:
    - **fresh installation:** nothing applied — the history table
      `dbo.Events_SchemaMigrations` does not exist yet (`--status` reports
      it as absent) and 0001–0006 are all pending, and the Events database
      holds no table of the board's, under either naming;
    - **upgrade:** the earlier ones applied and only 0006 pending, or 0005 and
      0006.

    Tables that exist while the history says nothing is applied are **neither**:
    the history has another name or was never written
    ([naming](#where-the-organization-differs-from-this-repository)). Applying
    would then fail or repeat work. Stop, and settle with the Owner how the
    history is to say what is true.
  - **before an upgrade**, the number of events with a `DeletedAt`, and of rows
    in the events and invitations tables, for C2 to compare with.
- **Also record:** People's size, for the search's performance. (No fixture
  person exists in a fresh installation: `db:seed` refuses to run there.)

### B4. Backup

- **Purpose:** the only way back from a committed migration (see C3).
- **Who:** DBA. **Approval:** Owner.
- **Expected and evidence:** a restorable backup of the Events database taken
  immediately before C1, its identifier recorded, and the restore procedure
  (ORG-12) known. On a fresh installation the database holds nothing of the
  board's yet, so the DBA may record instead that no backup is needed (or
  what else the database holds that one protects). People is not ours and is
  not touched — no step of this runbook writes to it.

## C. Migrations

The runner, [lib/data/migrate.mts](../lib/data/migrate.mts), applies every
pending file in `migrations/` once, in order, **one transaction per
migration**, and records each in `dbo.Events_SchemaMigrations`; its operating
contract is in [memory/u_environment.md](../memory/u_environment.md)
"Migration operating contract". It reads only `EVENTS_DB_CONNECTION_STRING`:
no migration reads, names or changes People. B3 decided which of the two
paths below applies; take only that one.

### C-fresh. A fresh installation: 0001–0006

A database with none of the board's tables (B3: nothing applied).

| File | What it creates or changes |
| --- | --- |
| 0001 | `Events_Users`, `Events_Events`, `Events_Registrations`, `Events_EventCoHosts`, `Events_EventInvites`: keys, CHECK constraints and eight foreign keys |
| 0002 | Replaces one CHECK constraint on `Events_Registrations` (adds the `removed` status) |
| 0003 | Adds `DeletedAt` to `Events_Events` |
| 0004 | `Events_AuditLog` and its four indexes |
| 0005 | The `UserName` mapping on `Events_Users` and `Events_UserRoles` (below) |
| 0006 | `IsActive` on `Events_Events` and `Events_EventInvites` (below) |

- **Prerequisites:** B1–B4 recorded, B3 showing the fresh path; the Events
  login holding what B2 lists for the runner and for 0001–0006 —
  `REFERENCES` included, or the DBA's confirmation that it is not needed.
- **Who:** DBA, or an operator the DBA and Owner approve. **Approval:**
  Owner, explicitly, for this run.
- **Procedure,** from the application directory, with the populated
  `.env`:
  1. `npm run db:migrate -- --status` — the fresh state of B3;
  2. `npm run db:migrate -- --dry-run` — lists 0001–0006 and their batches,
     without connecting;
  3. `npm run db:migrate` — creates the history table, then applies 0001 to
     0006 in order, each in its own transaction.

  **Write the `--`** in steps 1 and 2: without it npm swallows the flag and
  the command *applies* migrations. One operator only; no automatic retry.
  The application is not running yet, so nothing is blocked.
- **Expected:** exit 0; the output lists 0001–0006 as applied.
- **If it stops part-way:** each migration commits on its own, so the ones
  listed as `applied` before the failure stay applied. What happened to the
  failing one is the last line under its `FAILED` line, and it is not always
  a rollback (C3): only "Rolled back; nothing was applied and nothing was
  recorded for this migration." — or "Nothing was sent to the database for
  this migration" — says nothing changed. If the line says the migration
  "may or may not have been applied", the outcome is **unknown**: follow C3
  before anything else, and do not re-run. Otherwise read the error (a
  missing permission is the likeliest, B2), fix the cause with the Owner's
  approval, run `-- --status`, and run `npm run db:migrate` again: it applies
  only what is still pending. Nothing is to be dropped by hand.
- **Never:** `npm run db:seed` — it refuses here
  (`.env` does not declare `EVENTS_FIXTURE_DATABASE=yes`, and must not), and
  it loads demonstration fixtures.

### C-upgrade. An existing installation: 0006, and 0005 where it is pending

Where the earlier migrations are already applied (B3: upgrade). The runner
applies whatever is pending, in order; there is no way to ask it for one file.

Both were applied to the external Azure SQL DEV and verified there:
[0005](../migrations/0005_add_user_name_and_user_roles.sql) on 2026-11-23,
[0006](../migrations/0006_add_is_active.sql) on 2026-12-27
([memory/dec_log.md](../memory/dec_log.md), same dates). **There is no record of
either running on a real SQL Server — neither 2008 R2 nor 2022.** Both are
additive in intent, but that does not make them free of risk. The sections
below describe them for both paths; the locking and existing-data concerns
apply to an upgrade, where the tables hold rows.

### What 0006 changes

- On `dbo.Events_Events`: adds `IsActive bit NOT NULL` with the default 1
  (`DF_Events_Events_IsActive`); sets it to 0 on every event that has a
  `DeletedAt`; then adds `CK_Events_Events_IsActive_DeletedAt`, which allows
  only an active event without a `DeletedAt` or an inactive one with it, and
  checks every existing row against that.
- On `dbo.Events_EventInvites`: adds `IsActive bit NOT NULL` with the default 1
  (`DF_Events_EventInvites_IsActive`). Every existing row stays a standing
  invitation, because until now revoking removed the row. Those are gone, and
  nothing brings them back.

It removes no row, changes no timestamp (`UpdatedAt` included), key, foreign key
or index, and touches no other table. It is four batches in one transaction. It
expects `DeletedAt` to exist (0003), and neither `IsActive` column nor any of the
three constraint names to. The full reasoning is in the file's header.

### What 0005 changes

On `dbo.Events_Users`:
- drops the `Role` and `Accent` CHECK constraints and adds them back unchanged;
- makes the six display columns (`Name`, `Email`, `Title`, `Role`,
  `Initials`, `Accent`) nullable, restating each type and length;
- adds `UserName nvarchar(50) NULL`, a unique index filtered to non-null
  values (`IX_Events_Users_UserName`), and two CHECK constraints: `UserName`
  never empty, and a row either has a `UserName` or all six display values
  (`CK_Events_Users_LocalComplete`).

It creates `dbo.Events_UserRoles` (`UserName` primary key, `Role` limited to
`admin`, `organizer` or `member`, optional `UpdatedAt` and `UpdatedBy`; no
foreign key). It reads no People data and writes no row other than its own
history row.

### Transaction boundaries

The runner applies each pending migration in order, **one transaction per
migration**: every batch of the file and its row in
`dbo.Events_SchemaMigrations` commit or roll back together. On DEV, 0005 ran
as 16 batches. If several migrations are pending — always, on a fresh
installation — each commits on its own; a later failure does not undo an
earlier one (C-fresh, "If it stops part-way").

### Preconditions

For 0005 (0006's are above):

- The file's own check: all six display columns are `nvarchar` with their
  0001 lengths and the database's default collation, or it raises an error
  and nothing changes. On a fresh installation 0001 has just created them
  that way, in `EventsBoard`'s `Hebrew_CI_AS`. This refusal path has never
  been exercised against a real target.
- No other index, statistic created by hand, computed column or other object
  depends on those six columns: `ALTER COLUMN` would fail, and the migration
  roll back. The DBA checks before C1.
- No object named `IX_Events_Users_UserName`, `CK_Events_Users_UserName`,
  `CK_Events_Users_LocalComplete` or `Events_UserRoles` already exists.
- The Events server is SQL Server 2022, which accepts every construct of the
  2008 R2 floor the migrations are written to (filtered indexes arrived in
  2008); `check:tsql` enforces that floor statically, which is not
  execution. A filtered index requires the SET options listed in
  [sql-server-2008r2-compatibility.md](sql-server-2008r2-compatibility.md) for
  every later write to `Events_Users`; the application's driver sessions have
  them (checked on DEV), and any other writer must too.

### Locking and blocking

`ALTER TABLE` takes a schema-modification lock on the table it changes —
`dbo.Events_Users` in 0005, `dbo.Events_Events` and `dbo.Events_EventInvites` in
0006 — held until the transaction commits. It waits for every query already using
the table and blocks every new one — and every page of the board reads them.
Adding the CHECK constraints and building the index scan the table, and adding
a `NOT NULL` column may rewrite it. The tables
are small, so the hold should be short, but a long-running reader can keep the
migration waiting and everything behind it blocked. The runner sets no lock or
request timeout of its own, so the driver's default request timeout applies; a
batch that waits longer fails and the migration rolls back.

**So:** run C1 in the agreed window (ORG-17) with the application stopped or
not yet started, and with no other session using the Events tables. For 0006
stopping it is not only about locks: the old build must not run against the
new schema at all ([The pending release](#the-pending-release)). On a
fresh installation the tables are empty and nothing else uses them yet.

### C1. Apply (the upgrade path)

- **Prerequisites:** B1–B4 done and recorded, the backup from immediately
  before; the pending migrations exactly those B3 recorded; the window agreed
  and the people concerned told; **every process of the old build stopped** and
  not set to restart; the new build in place, not started. (A fresh
  installation follows C-fresh instead.)
- **Who:** DBA, or an operator the DBA and Owner approve. **Approval:** Owner,
  explicitly, for this run.
- **Procedure:** from the application directory, with the populated
  `.env` and the Events login (B2):
  1. `npm run db:migrate -- --status` — pending exactly as in B3;
  2. `npm run db:migrate -- --dry-run` — reports the files and their batches
     without connecting, so it cannot say which are already applied;
  3. `npm run db:migrate` — applies what is pending.

  Only `EVENTS_DB_CONNECTION_STRING` is used; no other environment file (see
  [Database commands with these files](#database-commands-with-these-files)). One
  operator only: the runner has no lock against a second, concurrent run.
  Do not retry automatically.
- **Expected:** exit 0; the output lists each pending migration as applied.

### C2. Verify the catalog

- **Both paths.** **Who:** DBA. **Evidence:** `npm run db:migrate -- --status`
  shows 0001–0006 applied and none pending, each recorded once;
  `npm run db:check` now shows "Events username collation" OK (both
  `UserName` columns in `Hebrew_CI_AS`) and still exits 0; and catalog
  queries show what the DEV record lists ([memory/dec_log.md](../memory/dec_log.md),
  2026-11-23): `UserName nvarchar(50) NULL`; the six display columns nullable
  with their original types, lengths and collation; the filtered unique index;
  all six CHECK constraints on the two tables enabled and trusted;
  `Events_UserRoles` with its primary key and zero rows; every existing row
  count and every object outside `Events_*` unchanged (on a fresh
  installation: every `Events_*` table empty but the history table, and
  every foreign key of 0001 present and trusted).
- **For 0006,** which `db:check` does not look at, the DBA's queries show: both
  `IsActive` columns `bit NOT NULL` with their named default of 1; the CHECK
  enabled and trusted; the inactive events exactly those with a `DeletedAt`, as
  many as B3 counted; every invitation active; and both tables with the same
  number of rows as before.

### C3. When it fails, and after it succeeds

The runner prints what it knows about the failing migration on the last line
under its `FAILED` line, and claims a rollback only when one is confirmed.

- **Confirmed rollback** — the line reads "Rolled back; nothing was applied
  and nothing was recorded for this migration." (a batch error, the
  precondition, a timeout, with the rollback acknowledged), or "Nothing was
  sent to the database for this migration; it was not started.": the
  database is as before, history included. Read the error, fix the cause,
  and get approval again before re-running.
- **Unknown outcome** — the line says the migration "may or may not have
  been applied": either the commit was sent and never acknowledged (the
  connection dropped while committing), or the work failed and the rollback
  could not be confirmed. This is **not** a rollback, and nothing is re-run
  on the strength of it. The DBA first confirms that no session of the
  board's login is still open on the Events database, since an open
  transaction still holds its changes and its locks. Then run
  `npm run db:migrate -- --status`: each migration writes its history row in
  the same transaction as its changes, so a migration the history lists is
  applied and one it does not list is not. If it is listed, it is done; if
  not, fix the cause and re-run with approval. If `--status` cannot answer,
  stop: the DBA inspects the database before anything else.
- **It committed.** There is **no down-migration**, and none is to be written
  in a hurry. Reversing it would need a new, separately reviewed migration, or
  a restore of the B4 backup by the DBA — which also discards every change made
  since the backup and needs its own approval. Never drop the new columns or
  delete rows by hand to "undo" it. Rolling back the *application*
  (F1) is a different operation and does not touch the schema — and after 0006 it
  is not available.

## D. Application deployment

### D1. Build

- **Purpose:** a production build of the release candidate, with the base
  path frozen in, made inside the network without internet access.
- **Prerequisites:** C2 done; the A6 package in the application directory;
  `.env` and `.env.production` populated there; Node per ORG-2.
- **Who:** Ops.
- **Procedure:** in the application directory — **no `npm ci` or `npm
  install`** (A6, "Never"):
  1. `npm ls --all` — exits 0, nothing `missing` or `invalid`: the transfer
     kept `node_modules` whole. It reads only the local files.
  2. `npm run build`.
- **Expected and evidence:** the build ends without error and needs no
  internet: the fonts are in the repository (`app/fonts/`), and telemetry is
  off (`NEXT_TELEMETRY_DISABLED`); `.next/required-server-files.json` contains
  `"assetPrefix":"/MFT_EventsBoard"` and `"basePath":""`.
- **Failure:**
  - "NEXT_PUBLIC_EVENTS_BASE_PATH must be empty or an absolute path…" — the
    value is malformed (a trailing slash, for instance);
  - "Failed to load SWC binary for win32/…", or a missing `@next/swc-…`
    module — `node_modules` was prepared on another operating system or
    architecture, or arrived incomplete. Next.js would then try to download a
    substitute compiler, which cannot work here. Repeat A6 on a computer that
    matches (ORG-18); do not install anything on the host.

### D2. Start under PM2

- **Purpose:** the application running from the same directory and file.
- **Prerequisites:** D1; ORG-4, ORG-5.
- **Who:** Ops.
- **Procedure:** PM2 starts `next start` (for example `npm start -- -H
  <address> -p <port>`, the address and port from ORG-5) **with the
  application directory as its working directory**, so Next.js finds
  `.env` and `.env.production`, and with **none of the application's variables in PM2's own
  environment**. The repository holds no PM2 configuration; Ops owns it.

  PM2 is not one of the application's dependencies. If it is not on the host
  already (ORG-4), it is prepared like the application: on the preparation
  computer, `npm install pm2@<version Ops chooses>` in a separate, empty
  directory, carried in through ORG-3 and run from there
  (`node_modules\.bin\pm2`) or from the operators' `PATH`. Never install it inside the network. How it
  starts with Windows is Ops's (ORG-4); none of this has been tried on Windows.
  Set:
  - the same `.env`, hence the same session secret, for every process —
    otherwise a session signed by one process is refused by the next;
  - the stop signal, and a `kill_timeout` of at least 1.6 s, 10 s
    recommended, so a pending audit write can use its 1,500 ms deadline; a
    process killed sooner loses the write, and a graceful stop letting an
    in-flight write finish has not been verified
    ([memory/dec_log.md](../memory/dec_log.md), 2026-11-17);
  - the log file paths and who can read them, and log rotation (whether
    `pm2-logrotate` is installed, with its size, retention and compression);
  - whether PM2 adds a timestamp or prefix to each line, which affects reading
    the JSON lines with `jq`.
- **Database connections:** each process opens its two pools — Events and
  People — on first use and keeps them for its lifetime; nothing about PM2
  changes for that. Their sizes are the connection strings' (see
  [Pool and timeout options](#pool-and-timeout-options)).
- **Expected and evidence:** each process logs `app.started` once and no
  `config.base_path_mismatch`; from the host,
  `http://<address>:<port>/unauthorized?reason=identity_unavailable` answers
  200 — without the prefix, as Next.js receives it.
- **Failure:** the process exits at start with `config.base_path_mismatch` —
  the base path at start differs from the build (a PM2 variable, a second env
  file, a build made elsewhere): fix it and rebuild (D1).

### D3. IIS

Changing IIS or AuthProxy is not part of this project. Ops confirms, in the
organization, what the application relies on (M13-D6, and the 2026-12-23
decision that replaced D10):

- Windows authentication on the `/MFT_EventsBoard` application;
- the prefix is **removed** before the request reaches Next.js:
  `/MFT_EventsBoard/events` arrives as `/events`, query included. On DEV this is
  confirmed; that AuthProxy is what removes it is inferred, not confirmed;
- every request header the browser sends arrives **unchanged**, Next.js's own
  among them (`RSC`, `Next-Router-State-Tree`, `Next-Router-Prefetch`,
  `Next-Router-Segment-Prefetch`, `Next-Url`), and so does the `_rsc` query
  parameter. **On DEV a test of these failed and is unexplained**
  ([F4](#f4-open-client-side-navigation-on-dev)). `Accept` counts too: by it
  the application tells a page load from a click when the session has ended;
- IIS **replaces** any `Authorization` header the browser sends with the
  identity it authenticated, on every request, POST included;
- relative `Location` headers in responses reach the browser unchanged;
- **the methods and paths of the pending release get through.** `GET`, `POST`
  and `PATCH` reach Next.js under the prefix. `PATCH` is known to work on DEV
  (editing an event); HTTP `DELETE` was answered 405 there, and the board no
  longer uses it. New are `POST` to `/api/events/<id>/delete`,
  `/api/events/<id>/registrations/withdraw` and
  `/api/events/<id>/invitations/<user id>/revoke`: if paths are allowed one by
  one, these need adding;
- **`Content-Type: application/json` arrives as sent on every `POST`, one with no
  body included.** Publishing, cancelling, registering, deciding, deleting,
  withdrawing and revoking all send the header with an empty body, and without
  it the board answers 415. A front end that drops the header from a request with
  no content would break all of them at once;
- no permissive CORS headers are added to the board's responses: part of the
  protection against forged requests rests on there being none;
- Next.js cannot be reached except through IIS (ORG-5).

The two about the release were tried locally only, through a throwaway proxy that
removes the prefix and refuses `DELETE`. That is evidence about the board, not
about the organization's front end.

Each is checked in E1–E3; until those pass, the board is not opened to users.

## E. Post-deployment verification

E1–E3 and E5 are the security checks. They must pass **before anyone but the
testers can reach the board**. E4 and E6 are functional and can follow, but
before go-live. Each result is recorded in the verification matrix in
[memory/s_status.md](../memory/s_status.md).

### E1. Only through IIS

- **Who:** Ops, with a tester.
- **Procedure:** from a machine that is not the deployment host, request the
  Next.js address and port directly.
- **Expected:** no connection. **Failure:** if it answers, anyone who can
  reach it can claim any identity in a header — stop and close it.

### E2. The trust boundary

- **Who:** a tester signed in to Windows as themselves, with Ops.
- **Procedure:** through IIS, send a request to the board carrying an
  `Authorization` header naming someone else (on a page and on an API POST).
- **Expected:** the board acts as the signed-in tester, or refuses; never as
  the named person. **Failure is a blocker.**

### E3. Sign-in, path and redirects

- **Who:** a tester (an active employee with a username in People), Ops.
- **Procedure:** open the board's address with no cookie for it; then
  `/MFT_EventsBoard` with another letter case.
- **Expected:**
  - first visit: redirected to `/MFT_EventsBoard/api/user`, then back to the page,
    signed in under the tester's People name;
  - the `eb_session` cookie has `Path=/MFT_EventsBoard`, `HttpOnly`,
    `SameSite=Lax`, `Max-Age=3600` and, over HTTP, no `Secure`;
  - other casings: record what happens; it is IIS's and AuthProxy's to decide;
  - **clicking** a link, a filter and "אירוע חדש" keeps the address under
    `/MFT_EventsBoard`, and so do Back and Forward (F4 when it does not);
  - `/MFT_EventsBoard/events/?section=past`, typed with the slash, ends at the
    same address without it, still under `/MFT_EventsBoard`;
  - every link, asset and API call stays under `/MFT_EventsBoard` — the fonts too,
    from `/MFT_EventsBoard/_next/static/media/` — and the browser's network panel
    shows no request to any other host;
  - no persona switcher anywhere, and `/MFT_EventsBoard/api/session` answers 404;
  - every process's start-up log has `auth.mode` with reason `iis`, and no
    `config.env_layout` or `auth.misconfigured` line (M15).
- **Failure:** see the [troubleshooting table](#f3-symptoms-and-causes).

### E4. Functional checks

- **Who:** testers, the Permissions team. **Approval:** Owner, for each role
  granted and for the test events created.
- **Checks:**
  - an action after the hour has passed reloads the page and writes nothing;
  - after the hour, or with the `eb_session` cookie deleted in the browser's
    developer tools: a click on an event is answered `204`, the page loads in
    full once, and the event opens, under the prefix; pointing at links or
    scrolling does not move the page;
  - the same with an event form open and filled in: nothing happens to it until
    Save, a click or a refresh. **Save then loses what was typed** -- known, see
    [s_status.md](../memory/s_status.md) "Known limitations"; use made-up text;
  - a role granted in the permissions-management application takes effect at
    the tester's next session, and its revocation likewise;
  - an employee made inactive in People is refused at their next session;
  - the board shows hosts and attendees by their People names, and a host
    sees an invited employee's name in the invite list — the user read across
    the two servers;
  - a host searches People, invites an employee who has never opened the
    board, and shares an event by username up to the mail step;
  - every action leaves an audit row whose `RequestId` matches the
    `X-Request-Id` response header and a log line with the same id.
- **Checks for the pending release,** on test events the Owner approved, by
  clicking, as a host and as a member. The test events and their rows stay:
  nothing is cleaned up by deleting rows.
  - **the three that answered 405:** withdraw a registration, revoke an
    invitation, delete an event. Each succeeds, and the network panel shows a
    `POST`. Afterwards the revoked person no longer finds the invite-only
    event, and the deleted event is a 404 for everyone;
  - **rows stay:** the DBA sees the event and the invitation with
    `IsActive = 0`, and the event's registrations unchanged. Inviting the same
    person again turns the same row back to 1;
  - editing an event still works, by `PATCH`; publishing and cancelling, which
    have no body, work too;
  - **Copy Link,** in the browser employees use, at the board's `http`
    address: paste the result somewhere and compare it with the address of the
    event's page. If the dialog with the link opens instead, copying by hand
    works, and the browser or a policy refused both ways of copying: record it;
  - **sharing:** the Share menu is open on an event that is over and on a
    cancelled one, and closed on a draft. (What a cancelled event's email says
    is seen only with E6.)
  - **lifecycle:** an event in progress is among the upcoming ones, says
    "מתקיים כעת" under "מתי ואיפה", takes a registration, and in the edit form
    has its start locked and its end open. After its end, and a refresh, it is
    among the past ones and takes none. The times shown are Israel's.

### E5. Logging and privacy

- **Who:** Ops.
- **Procedure:** compare what IIS and any proxy record (ORG-14) with what the
  board sends: the people search text and the by-username routes' usernames
  travel in POST bodies, never URLs; the identity travels in the
  `Authorization` header; the session token in a cookie.
- **Expected:** IIS logs no request bodies, cookies or `Authorization`
  headers, or the Owner accepts in writing what it does log. The application's
  own log carries no names, usernames, ids, headers or bodies, and the audit
  log records route patterns only.

### E6. Email (not a go-live blocker)

The organization's mail service is reachable only inside its network.
The board can be deployed and opened to employees **with the mail settings
empty**: sending an event by email then answers 503 "not configured" without
contacting anything, and everything else works. That behaviour is unchanged
and stays until the service is configured.

- **When the settings are ready:** set all four mail values in `.env`,
  restart, and send one share to a recipient the Owner approves.
- **The recipient is in BCC (2026-12-28).** Every request has empty `to` and
  `cc` and one address in `bcc`, as the organization requires. The Owner
  confirmed that the mail service delivers such a message. This build has been
  tried only against a local mock, so check that the message **arrives**, not
  only that the send succeeded, and that it shows no recipient address in To or
  CC. Earlier builds sent the address in `to`, so a message received from one of
  them is no evidence for this.
- **Recipient override (M16).** `EVENTS_MAIL_RECIPIENT_OVERRIDE` in `.env`
  sends every email to one address instead of the person chosen
  ([.env.example](../.env.example) describes it). On **QA and Production it
  must be absent** unless an override is intended there; confirm at start-up
  that the log has **no** `mail.recipient_override` line. An intentional QA
  override is set explicitly, the start-up line `mail.recipient_override`
  `reason="active"` is checked, and one share is confirmed received at the
  override address and **not** at the chosen person's. `reason="invalid"`
  means every send is refused (503 "not configured") until it is fixed. A
  change needs a restart, not a rebuild. A test or development server pointed
  at the real mail service sets the override first. The override is applied
  in the application's request; whether the mail service itself adds
  recipients (a system copy, say) is the mail service owner's to answer, and
  only a received message shows it.
- **Evidence:** that message received, the audit row of the send, and the
  `mail.*` log lines. Only a received message verifies the integration; a 503
  or a rendered email does not.
- **Separately:** what People's `AllowEmails` means is a business question for
  the People owner (M13-D13); the board does not read it.

## Go-live gate

The Owner opens the board to employees only when the verification matrix in
[memory/s_status.md](../memory/s_status.md) shows:

- every **deployment blocker** closed with recorded evidence (A6, B1–B4,
  C-fresh or C1, C2, D1–D3, E1–E3, E5) — B1–B3 for **both** connections,
  each to its own server;
- E4 done, or each open part explicitly accepted by the Owner;
- the pending release's checks in E4 done: no 405 or 415 on any action;
- the rollback position recorded (A4): a validated candidate, or "none —
  roll forward";
- `AllowEmails` (M13-D13) settled or explicitly carried forward by the Owner.

Email delivery (E6) is not part of the gate.

### What only the organization can verify (M14)

Everything about the two-instance split was verified on Azure SQL DEV with
two pools pointed at **the same database** — the same server, login and
collation (`SQL_Latin1_General_CP1_CI_AS`) on both sides. That proves the
code keeps the two connections apart, never joins them in SQL, and returns
what the former joined statements returned on the same data; it is **not**
a verification with two servers, and SQL Server 2008 R2 compatibility is
static evidence only (`check:tsql`). These remain open, and are checked in B
and E:

- TLS and TDS from the deployment host to the **SQL Server 2008 R2** People
  instance with the board's driver (B1). Encryption is never weakened to pass;
- that SQL Server 2008 R2 accepts the People statements as executed — the
  `VALUES` row constructor in the user read and the search's `TOP (n)` and
  subquery (both inside the 2008 R2 floor, executed only on DEV so far);
- the two logins' permissions as B2 lists them, `REFERENCES` for 0001's
  foreign keys included (V8);
- `People.UserName`'s collation and type, and `EventsBoard`'s default
  collation, as read by `db:check` with the board's own logins (verified by
  hand as `Hebrew_CI_AS` and `nvarchar(50)`);
- the migrations run on SQL Server 2022: 0001–0006 on a fresh installation
  (C-fresh), or the pending ones on an existing one (C-upgrade);
- an IIS sign-in end to end, and the user reads across the two servers (E3,
  E4).

## F. Rollback and troubleshooting

### F1. Rolling back the application

Stopping the application and starting an earlier build changes nothing in the
database. It is safe only with a build validated in A4.

- **Once migration 0006 is applied, no build without `IsActive` may be started**
  against that database, not even briefly and not from another host. It would
  count revoked invitations as standing, so people would see events they were
  taken off; revoking would physically delete rows; and deleting an event would
  fail. Every build before this release is one of those.

- **A build from before M13 must never be started** in the organization. It
  has no organizational sign-in — anyone could choose any persona, the admin
  included — and it assumes every `Events_Users` display column is filled,
  which stops being true at the first employee sign-in (those rows hold only a
  username).
- **A build from before the 2026-12-23 change** does not work where the prefix
  is removed in front of Next.js: with S6 every page is a 404, and before S6 no
  link carries the prefix.
- **An earlier M13 build with S6** is a candidate only once A4 has shown it
  works with the current schema, the rows created since, and the same
  environment files (an M13 build reads `.env.local`, which M15 refuses: a
  rollback to it needs its file layout back). No such build exists
  for the pending release (A4).

When there is no validated candidate, the recovery is to stop the
application (users can no longer reach the board; what IIS shows them then is
Ops's to say) and roll forward (F2).

### F2. Rolling forward

Fix the fault in a new commit, take it through A1–A2, and deploy it with D1–D2.
A configuration fault needs only a corrected `.env` or `.env.production` and a restart — a
rebuild as well if `NEXT_PUBLIC_EVENTS_BASE_PATH` changed.

### F3. Symptoms and causes

The refusal page's `reason`, the log event and its `reason` field name the
cause; the log never carries the person's identity.

| What is seen | Log | Likely cause | Action |
| --- | --- | --- | --- |
| The process exits at start | `config.base_path_mismatch` (`differs` or `invalid_at_start`) | Base path at start differs from the build, or is malformed | One `.env.production` for build and start, nothing in PM2; rebuild |
| The process exits at start | `config.env_layout` (`local_file_present:<file>` or `shared_variable_in_mode_file:<file>:<variable>`) | A `.env.local`-style file exists, or a mode file sets a database setting (M15) | Move the settings into `.env` / `.env.production` and delete the `.local` file; restart |
| Every page and sign-in go to the server error page | `auth.misconfigured` (`auth_mode_invalid`, `auth_mode_requires_development`, `local_username_missing` or `local_username_invalid`) | `EVENTS_AUTH_MODE` is not `iis`, `local` or `personas`; is `personas` in a production build; or is `local` without a valid `EVENTS_LOCAL_USERNAME` (M15; M16 S3) | `EVENTS_AUTH_MODE=iis` in `.env.production`, nothing in PM2; restart |
| `auth.mode` logged with reason `local` on QA or Production | `auth.mode` (warn, `local`) at start | `.env.production` says `EVENTS_AUTH_MODE=local` -- every request acts as one configured employee (M16 S3) | `EVENTS_AUTH_MODE=iis`, remove `EVENTS_LOCAL_USERNAME`; restart; confirm `auth.mode` `iis` |
| The build fails naming `NEXT_PUBLIC_EVENTS_BASE_PATH` | — | Malformed value | `/MFT_EventsBoard`, no trailing slash |
| `npm ls --all` reports `missing` or `invalid`, or the build fails with "Failed to load SWC binary" | — | `node_modules` incomplete, or prepared on another operating system, architecture or Node.js version | A6 again on a matching computer (ORG-18); never `npm ci` inside the network |
| `db:check` prints a `FAIL` line or exits non-zero | On the console | Whatever the line names (B1, B3) | Stop at B; the DBA, with Dev, resolves it |
| Everyone sees `reason=identity_unavailable` | `auth.sign_in_refused` `identity_unavailable` | IIS sends no identity, or a format `EVENTS_IIS_DOMAIN` does not match | Compare ORG-7 with the setting |
| Some people see `reason=not_eligible` | `auth.sign_in_refused` `unknown_user`, `ambiguous_user`, `inactive` or `username_unsupported` | Not in People, a duplicate username, inactive, or a username outside the accepted pattern (a blank or over-long People name never refuses: it is shown as the username or shortened) | A People data question for the People owner |
| `reason=session_not_stored` after a few redirects | `auth.sign_in_refused` `session_not_stored` | The browser never sends the cookie back: the cookie path does not match the path the browser sees (the setting differs from the address people open), or cookies are blocked | The setting must be the address's prefix, in its exact case (D3) |
| The sign-in loops until the browser gives up | — | The browser keeps no cookies at all (the loop guard cannot detect this) | Browser policy |
| Every page and sign-in go to the server error page | `auth.misconfigured` (`secret_missing`, `secret_too_short`, `secret_low_variety`, `secret_placeholder` or `domain_invalid`) | `EVENTS_SESSION_SECRET` or `EVENTS_IIS_DOMAIN` missing or invalid | Fix it in `.env`, restart |
| Sign-in goes to the server error page | `auth.misconfigured` `people_table_invalid` | `EVENTS_PEOPLE_TABLE` is not a valid two- or three-part name | Fix it in `.env`, restart; board pages fail with a 500 too |
| Sign-in goes to the server error page | `auth.misconfigured` `people_connection_missing` | `EVENTS_PEOPLE_DB_CONNECTION_STRING` is empty — there is no fallback to the Events string | Set it in `.env` (ORG-10), restart; board pages that show an employee fail with a 500 too |
| Sign-in goes to the server error page, or pages fail with a 500, while `db:check`'s Events section passes | at sign-in `auth.sign_in_failed` `unexpected`; possibly `db.pool_error` with `reason` `people` | People's server unreachable (network, firewall, TLS with 2008 R2), its login refused, or its `SELECT` grant missing — sign-in never treats this as "not eligible" | `npm run db:check`, People section (B1–B3) |
| Sign-in goes to the server error page | `auth.session_self_check_failed` | The token just signed did not verify with the same configuration | Not expected with a valid secret; keep the log line and report it to Dev |
| Board pages fail with a 500, sign-in may work | `db.pool_error` with `reason` `events`, or none specific | The Events connection | `npm run db:check`, Events section (B1–B3) |
| Every page that reads events fails with a 500, SQL error 207 (invalid column name) | `next.request_error` for a page, `api.unhandled_error` for an API call | This release is running against a database without migration 0006 | Stop it; C1, with approval |
| Deleting an event fails with a 500, SQL error 547 (a conflict with `CK_Events_Events_IsActive_DeletedAt`), or revoked people see an event again | `api.unhandled_error` for the delete, nothing for the rest | A build from before 0006 is running against the migrated database | **Stop that build at once**, on whichever host it runs; start this release (F1) |
| Deleting, withdrawing or revoking answers 405 | none, if the front end answered | An old page or build still sends `DELETE`, or the front end refuses the new paths | Reload the page; compare the method and path with D3 |
| Every action answers 415, or only the ones with no body | None: a 4xx is not logged. The audit row says outcome `invalid`, reason `unsupported_media_type`, with no actor | `Content-Type: application/json` did not reach Next.js | D3; the browser's network panel shows what it sent |
| Copy Link opens a dialog instead of copying | — | The browser or a policy refused both ways of copying | Copy from the dialog; record it (E4) |
| `npm run db:migrate` reports a permission error | On the console: `FAILED   000n_…` with the database's message, or `db:migrate aborted` | The Events login lacks a migration permission (B2) — on a fresh installation, `REFERENCES` for 0001's foreign keys is the likeliest | Earlier ones stay applied; for the failing one, go by its outcome line (C3) — only "Rolled back; …" confirms a rollback, and "may or may not have been applied" means C3's unknown-outcome steps first. Then the DBA grants what B2 lists, with the Owner's approval, and `npm run db:migrate` runs again (C-fresh or C1) |
| `db:check` or the migration works, but the application cannot connect or connects differently | `db.pool_error` | A `$` in `EVENTS_DB_CONNECTION_STRING` or `EVENTS_PEOPLE_DB_CONNECTION_STRING`, read differently by Next.js and the scripts | [Rule 4](#precedence-and-the-rules-that-follow-from-it): a value without `$` |
| A signed-in person is sent to sign in again | `auth.session_rejected` (`expired`, `identity_mismatch`, …) | The hour passed, or the cookie arrived with another person's identity | Expected behaviour |
| Every URL is a 404 | — | A build with Next.js's own `basePath` (before 2026-12-23), where the prefix is removed in front of Next.js | A build that contains the 2026-12-23 change; D3 |
| A page opens by its address, but clicking a link in it leads to an address without `/MFT_EventsBoard` | — | Hover over the link first. If its address lacks the prefix, the build predates 2026-12-23 or was made without the setting. If it has the prefix, Next.js redirected the click | The setting and a rebuild (D1), or [F4](#f4-open-client-side-navigation-on-dev) |
| A click loads the whole page once after the session's hour has passed, and lands where it should | — | Signing in again during a visit is one full page load, by design (since 2026-12-23) | Expected behaviour; within the hour it is not, see [F4](#f4-open-client-side-navigation-on-dev) |
| The same click leads to an address without `/MFT_EventsBoard` | — | The `Accept` header does not reach Next.js as the browser sent it, or the header problem of F4 | D3; F4 |
| An address with a `/` at its end leads out of the board | — | The browser remembers the permanent redirect of a build before 2026-12-23, or `skipTrailingSlashRedirect` is missing from `next.config.ts` | Clear the browser's cache for the site; check the merged `next.config.ts` |
| "Sharing unavailable" in the Share menu | — | `EVENTS_APP_BASE_URL` empty or not a bare origin | A3 |
| Email share answers 503 | `mail.not_configured` | Mail values empty — expected until E6 | E6 |
| Email share answers 503 with mail values set | `mail.not_configured` `reason="recipient_override_invalid"` | `EVENTS_MAIL_RECIPIENT_OVERRIDE` is not exactly one address | E6 |
| Shares arrive at one inbox, not at the person chosen | `mail.recipient_override` `reason="active"` at start-up | `EVENTS_MAIL_RECIPIENT_OVERRIDE` is set | E6 |
| Email share fails otherwise | `mail.send_failed` or `mail.render_failed` | The mail service, or the message | Mail service owner |

### F4. Open: client-side navigation on DEV

What is known (2026-12-23), so that nobody has to find it again:

- **Confirmed on DEV:** ordinary page requests work without Next.js's
  `basePath`; the `RSC` header reaches Next.js; a test request carrying Next's
  navigation headers and the matching `_rsc` value was answered with a redirect
  to an address without the prefix, a 404. So at least one of the values
  Next.js checks did not arrive as it was sent.
- **Not known:** which one, what changes it, and whether an ordinary click is
  affected the same way. That test was synthetic; E3's clicks are the real one.
- **Verified locally:** with those headers kept, navigation stays under the
  prefix. With them removed, the link's address is right and the click leads
  out of the board.
- **Why:** Next.js 16.3 and later compares `_rsc` with the headers and, on a
  difference, redirects to the path it received, which has no prefix. The check
  protects shared caches from being poisoned. Do not turn it off as a quick fix.
- **A click after the session's hour has passed** is a separate matter, solved
  2026-12-23 and verified locally only: the first request is answered `204`, the
  browser then loads the page in full, once, passes through sign-in and lands on
  the page that was clicked. It needs the `Accept` header to arrive unchanged. A
  full load **within** the hour is the header problem, not this.

What to do about it is decided after E3 has been run on DEV.

To follow one request, take its `X-Request-Id` (or the audit row's
`RequestId`) and search the PM2 logs for it; how is in
[memory/u_environment.md](../memory/u_environment.md) "Logs and the audit
table in operation".

## Security notes for reviewers

- **IIS is the authentication boundary.** The board trusts the identity in
  the `Authorization` header only because IIS replaces whatever the browser
  sent (E2) and Next.js is reachable only through IIS (E1). If either fails,
  anyone can be anyone. Both are checked before users are let in.
- **HTTP only, for now** (HTTPS is later work, outside M13). Everything between
  the browser and IIS travels unencrypted: page contents with names and event
  details, the usernames in request bodies, and the session token, which
  carries the person's username, name and role. A copied token is refused when
  presented with a different Windows identity, which limits replay; it does not
  stop anyone on the network path from reading what passes. This was accepted
  as a deployment decision, not shown to be negligible; the cookie becomes
  `Secure` once `EVENTS_APP_BASE_URL` is `https`.
- **The session secret** signs every session; whoever holds it can sign one
  for anyone, an admin included. It exists only in `.env` on the host,
  is generated for production only, and changing it ends every session.
- **Development personas** (M15) exist only under `next dev`, in
  `personas` mode: a production build renders no switcher, `/api/session`
  answers 404, a persona token is refused (E3), and `personas` configured in
  `.env.production` sends every sign-in to `/server-error`. This holds even
  if the server is started with `NODE_ENV=development`: the check also asks
  the build itself, whose mode `next build` fixes (M13 final review I1;
  checked on a local production build).
- **The local identity** (`local` mode) is accepted under a production build
  since M16 S3 (M16-D8, D10). It is a configured identity, not
  authentication; its two header tripwires are not network access control
  (see "Authentication modes"). Organizational QA and Production must log
  `auth.mode` `iis` at start; `auth.mode` `local` there is a
  misconfiguration (F3).
- **A username is a person for good.** The board identifies a person only by
  their People username, so it relies on the organization never giving a
  username that belonged to one employee to another (confirmed by the Owner,
  2026-11-30). If that ever changes, the identity model is reassessed first —
  [memory/a_system.md](../memory/a_system.md) "Sessions and sign-in" says
  what depends on it.
- **People is read-only to the board**, on its own server, through its own
  login that holds `SELECT` on the People table and nothing more (B2, M14-D5).
  No migration, seed or check reads its connection string except
  `db:check`, which only reads. The Events login has no access to People.
- **One SQL login for the application and migrations on the Events database**
  (M13-D-S7-8, accepted by the Owner). If the migration permissions stay granted, the running board
  holds schema-change rights it never uses — a wider reach for a flaw or a
  leaked connection string. `sysadmin`, `db_owner` and `db_ddladmin` are never
  granted for convenience. Separate logins are a possible later improvement
  (V29), not a requirement (B2).
- **A `$` in an environment value** is read differently by the application
  and the database scripts, so a script that works proves nothing about what
  the application received; the operator confirms no value contains one
  ([rule 4](#precedence-and-the-rules-that-follow-from-it)).
- **Nothing is physically deleted.** Deleting is `IsActive = 0`; the login should
  not hold `DELETE` (B2), which is what makes that more than a property of the
  code.
- **Forged requests.** A `POST` without `Content-Type: application/json` is
  refused before anything is read. Together with the `SameSite=Lax` cookie this
  is a layer, not a complete CSRF defence; what it covers and what it does not is
  in [memory/a_system.md](../memory/a_system.md) "API layer".
- **Roles** come only from `Events_UserRoles`, written by the permissions
  application; nobody without a row is more than a member.
- **Logs** carry reason codes, never identities; the audit log is append-only.
  What IIS logs is outside the application's control (E5).
