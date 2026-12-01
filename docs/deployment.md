# Deploying the Events Board in the organization

The runbook for putting the board in front of the organization's employees at
`/MFT_Events` behind IIS: what to prepare, who does each step, how to tell it
worked, and what to do when it did not (M13 S7).

**What this file is, and what it is not.** It says *how* to deploy and *how*
to check. It does not say what has been checked: the status of every check is
the verification matrix in [memory/s_status.md](../memory/s_status.md), and
nowhere else. Other facts it relies on have their own homes, and this file
links to them rather than restating them:

| Fact | Home |
| --- | --- |
| What each environment variable means, and its format | [.env.example](../.env.example) |
| The production environment template | [.env.deployment.example](../.env.deployment.example) |
| How sessions, sign-in, the IIS identity check and the base path work | [memory/a_system.md](../memory/a_system.md) "Sessions and sign-in" |
| Why each M13 decision was made | [memory/dec_log.md](../memory/dec_log.md), the M13 register (2026-11-22) and the slice entries |
| The SQL Server 2008 R2 feature floor and shared-database rules | [sql-server-2008r2-compatibility.md](sql-server-2008r2-compatibility.md) |
| Local development, including the local prefixed check | [memory/u_environment.md](../memory/u_environment.md) |
| What M13 must achieve | [TASKS.md](../TASKS.md) §5 M13 |

**Nothing here has been run in the organization.** The commands were checked
against this repository and, where marked, on a local machine with dummy
values. Real IIS, the production database, PM2 on the deployment host and the
organization's mail service have never been exercised by this application.

**The organization's network has no internet access, and the host runs
Windows** (confirmed by the Owner, 2026-11-30). So the dependencies are
installed outside the network, on a compatible Windows computer, and carried
in with the project ([A6](#a6-offline-package-connected-windows-computer));
inside, the board is built and run without reaching the internet (D1, D2).

## Contents

- [The four stages and who decides](#the-four-stages-and-who-decides)
- [Information the organization supplies](#information-the-organization-supplies)
- [The environment file](#the-environment-file)
- [A. Local preparation](#a-local-preparation)
- [B. Organizational database pre-flight](#b-organizational-database-pre-flight)
- [C. Migration 0005](#c-migration-0005)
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
| ORG-6 | The IIS site and application serving `/MFT_Events`, where it forwards, and whether access can be limited to named testers before go-live | Ops | D3, E |
| ORG-7 | The exact identity IIS forwards: `DOMAIN\username` or a bare username, and the domain (→ `EVENTS_IIS_DOMAIN`) | Ops | A3, E2 |
| ORG-8 | The origin employees open (→ `EVENTS_APP_BASE_URL`); [TASKS.md](../TASKS.md) M13 names the address, to be confirmed | Ops / Owner | A3 |
| ORG-9 | The SQL Server instance and version, the Events database, and the connection string of the one SQL login the board uses for everything — the application and the database scripts, migrations included (→ `EVENTS_DB_CONNECTION_STRING`). No value may contain `$` | DBA | A3, B |
| ORG-10 | People's three-part name (→ `EVENTS_PEOPLE_TABLE`) | DBA | A3, B |
| ORG-11 | Which of the permissions in B2 that login already holds, which it is missing, and who grants them | DBA | B2, C |
| ORG-12 | The backup to take before C, and the restore procedure | DBA | B4, F |
| ORG-13 | The mail service settings (optional for go-live) | Mail service owner | A3, E6 |
| ORG-14 | What IIS (and any proxy) logs: URLs and query strings, request bodies, the `Authorization` header, and retention | Ops | E5 |
| ORG-15 | Who grants and revokes roles in the permissions-management application | Permissions team | B2, E4 |
| ORG-16 | The rollback candidate, if any (see A4) | Owner / Dev | A4, F1 |
| ORG-17 | The deployment window, and who is told before C and D | Owner | C, D |
| ORG-18 | The preparation computer: Windows, with internet access, the same Node.js version as ORG-2 and the same CPU architecture as ORG-1 | Ops | A6 |

## The environment file

### The recommendation: `.env.local`, from `.env.deployment.example`

On the deployment host, the application's settings live in **one file,
`.env.local`, in the application's root directory**, created from
[.env.deployment.example](../.env.deployment.example). Nothing in the
application, its scripts or its build has to change for this. It is created
and filled only there, inside the network: the preparation computer
([A6](#a6-offline-package-connected-windows-computer)) never holds it or any
of its values.

It is the only file that every tool reads (verified on 2026-11-30 against Next
16.3.1 and this repository's scripts, in an isolated copy with dummy values):

| Tool | Reads `.env.local` | Reads `.env.production.local` | Reads `.env.production` |
| --- | --- | --- | --- |
| `next build`, `next start` | yes | yes, **and it wins** over `.env.local` | yes, below `.env.local` |
| `npm run db:check` | yes | no | no |
| `npm run db:migrate` (and `-- --status`, `-- --dry-run`) | yes | no | no |
| `npm run db:seed`, `npm run db:reset` | yes | no | no |
| The reset guard's check that the opt-in is not parked in a file | inspects `.env.local` only | — | — |

`.env.production.local` would configure the application but leave every
database script without a connection string ("`EVENTS_DB_CONNECTION_STRING`
is not set") unless each command named the file itself, and the reset guard
would not inspect it. `.env.production` is meant for committed defaults, not
secrets. `.env.local` needs no special command anywhere.

The template is named `.env.deployment.example`, not `.env.local.example`,
so it cannot be confused with [.env.example](../.env.example), the
development template that is also copied to `.env.local`. Next.js never loads
either template (it loads only `.env`, `.env.local`, `.env.<mode>` and
`.env.<mode>.local`), and `.gitignore` tracks both templates while ignoring
every other `.env*` file.

### What was verified, and how

In a throwaway copy of the repository, with dummy values and no database:

- a build with the base path only in `.env.local` produced `basePath:
  "/MFT_Events"`; the session secret and the connection string did not appear
  in the build output, and the build printed no warning about `NODE_ENV` in
  the file;
- started with the same file, the server logged `app.started` and served
  `/MFT_Events/unauthorized`; started with the file removed, with the variable
  set empty in the shell, or set to another path, it logged
  `config.base_path_mismatch` (reason `differs`) and exited with code 1;
- with both files present, `.env.production.local` won over `.env.local` at
  build time;
- `npm run db:check` and `migrate --status` read the connection string from
  `.env.local` (and found nothing when it was only in `.env.production.local`);
  `db:reset` refused because `NODE_ENV=production` came from the file;
- Node's own `--env-file` lets a variable already in the process environment
  win over the file;
- `NEXT_TELEMETRY_DISABLED=1` in `.env.local` turns Next.js's telemetry off:
  `next build` loads the file before it creates its telemetry, and `next start`
  has none (read in Next 16.3.1's source and checked in a copy, 2026-11-30).

**Not verified:** PM2 itself (not installed on the development machine), the
deployment host's operating system, Windows line endings in the file, and
anything inside the organization.

### Precedence, and the rules that follow from it

Next.js takes the first value it finds: the **process environment**, then
`.env.production.local`, `.env.local`, `.env.production`, `.env`. The database
scripts take the process environment first, then `.env.local`. So:

1. **`.env.local` is the only env file in the application directory.** Remove
   any `.env`, `.env.production` or `.env.production.local`, which would
   override or silently supply values the scripts never see.
2. **PM2 and the shell define none of the application's variables.** A value
   there silently wins over the file. For the base path the start-up guard
   catches it; for every other variable nothing does.
3. **No `$` in any value — a known limitation, checked by the operator.**
   Next.js and the database scripts currently read a `$` differently. Next.js
   expands `$NAME` and `${NAME}` inside values, in quotes too; the scripts
   (Node's `--env-file`) take the value as written. `Password=p$1` reaches the
   application as `Password=p` and the scripts as `Password=p$1`, and escaping
   it as `\$` fixes the application but breaks the scripts. So **a passing
   `db:check` or migration does not prove that the application received the
   same connection string.** With no `$` in any value, both read the same
   thing. Whoever prepares the file checks this (step 6 of
   [Populating it](#populating-it-owner-and-ops-on-the-deployment-host)).
   If the organization cannot supply a value without `$` — most likely a
   password — stop: that value cannot be used until the limitation is
   addressed, which means a code change to how the scripts load the file, a
   separate decision. Making the two readers consistent is a recorded deferred
   improvement (V28 in the matrix), not part of M13.
4. **Build and start on the host that holds the file,** or give the build the
   identical file. `NEXT_PUBLIC_EVENTS_BASE_PATH` is frozen into the build;
   the guard stops a server whose start value differs.
5. **An empty value means unset** for every variable the template lists.

### Populating it (Owner and Ops, on the deployment host)

1. In the application directory, copy the template:
   `cp .env.deployment.example .env.local` (or the host's equivalent).
2. Fill in every empty REQUIRED value from the information sheet (ORG-7 to
   ORG-10): `EVENTS_DB_CONNECTION_STRING`, `EVENTS_SESSION_SECRET` (generated
   fresh as [.env.example](../.env.example) describes, never reused from DEV),
   `EVENTS_PEOPLE_TABLE`, `EVENTS_APP_BASE_URL`, and `EVENTS_IIS_DOMAIN` if IIS
   sends a domain. Leave `NODE_ENV`, `NEXT_TELEMETRY_DISABLED` and
   `NEXT_PUBLIC_EVENTS_BASE_PATH` as pre-filled. Leave the mail values empty
   unless ORG-13 is ready.
3. Restrict the file so only the account that builds and runs the board, and
   the operators, can read it (on a POSIX host, `chmod 600 .env.local`; on
   Windows, the equivalent file permissions).
4. If the directory is a Git checkout, confirm Git ignores the file:
   `git check-ignore -v .env.local` must name the `.env*` rule, and
   `git status --short` must not list it. Never commit it, attach it or paste
   it anywhere.
5. Confirm there is no other `.env*` file next to it except the two templates.
6. Confirm no value contains `$` (rule 3). In the application directory, in
   a POSIX shell (`sh`, `bash` or `zsh`) with `awk`, run:

   ```bash
   if [ -f .env.local ] && [ -r .env.local ]; then awk '/^[ \t\r]*(#|$)/ { next } { n++ } index($0, "$") { bad++ } END { if (bad) { print "FAIL: " bad " of " n " setting lines contain $ (values not shown)"; exit 1 } print "OK: " n+0 " setting lines, none contains $" }' .env.local; else echo "ERROR: .env.local is missing, not a file, or unreadable"; (exit 2); fi
   ```

   It skips blank lines and comments (indented ones too), counts every other
   line, and never prints a line or a value — only one result:

   | Output | Exit code | Meaning |
   | --- | --- | --- |
   | `OK: <n> setting lines, none contains $` | 0 | Passed. A copy of the template gives 14; a much smaller number means a file that is empty or incomplete |
   | `FAIL: <k> of <n> setting lines contain $ (values not shown)` | 1 | At least one value has a `$` — quoted, single-quoted or escaped as `\$`, all refused |
   | `ERROR: .env.local is missing, not a file, or unreadable` | 2 | Nothing was checked; this is not a pass |

   On a `FAIL`, do not build, start or run any database command with the
   file. Find the line in an editor, not in the terminal, and get a value
   without `$` from its owner. It is deliberately strict: a `$` anywhere on a
   setting line, even after an inline `#`, is a `FAIL`. Tested on 2026-11-30
   with dummy files only, identically under macOS `sh`, `bash` and `zsh`
   (BSD `awk`); the deployment host's shell is ORG-1. If the host has no
   POSIX shell and `awk`, Ops supplies an equivalent that prints no values,
   checked against the same cases before use.

### Database commands with this file

There is **one SQL login and one connection string**,
`EVENTS_DB_CONNECTION_STRING` in `.env.local`, used by the application and
by every database script, migration 0005 included (decision M13-D-S7-8). No
second connection string, second environment file or override on the command
line is needed or wanted. From the application directory, the npm scripts read
`.env.local` by themselves (`package.json` runs each with
`node --env-file-if-exists=.env.local`):

- `npm run db:check` — read-only; reports the target and People (B1–B3).
- `npm run db:migrate -- --status` — read-only; lists applied and pending
  migrations. **Write the `--`**: without it npm swallows the flag and the
  command *applies* migrations.
- `npm run db:migrate -- --dry-run` — reports the plan without connecting.
- `npm run db:migrate` — applies every pending migration (C1, with approval).
- `npm run db:seed` and `npm run db:reset` refuse to run, because the file sets
  `NODE_ENV=production`. Never remove that line to make them run: they load
  demonstration fixtures and empty the tables.

The runner accepts at most one argument (`--status` or `--dry-run`); anything
else prints its usage and exits without connecting. What the one login must be
allowed to do for all of this is B2.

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

- **Purpose:** the release candidate serves under `/MFT_Events` and refuses
  a mismatched start, on a production build.
- **Who:** Dev. **Approval:** none (local only, 127.0.0.1).
- **Procedure:** the local prefixed build and start in
  [memory/u_environment.md](../memory/u_environment.md) "Persona-based
  development", "The base path"; then start the same build without the
  variable.
- **Expected and evidence:** `/MFT_Events/events` answers; without the
  variable the server logs `config.base_path_mismatch` and exits 1.

### A3. Information sheet and values

- **Purpose:** every ORG field filled, each by its owner, before B starts.
- **Who:** Owner, with Ops, DBA and the mail service owner.
- **Evidence:** the sheet with every field answered or explicitly "not
  applicable". Secret values are handed over through the organization's own
  channel and written only into `.env.local` on the host.
- **Risk:** a guessed value (domain, People name, origin) fails closed —
  everyone refused, or every page 500 — rather than open; still, it must not be
  guessed.

### A4. Rollback candidate

- **Purpose:** know before deploying whether there is anything safe to roll
  back *to*. See [F1](#f1-rolling-back-the-application) for why most builds
  are not.
- **Who:** Dev and Owner.
- **Procedure:** name a specific earlier build (ORG-16) and show that it
  (a) contains S6, so it can serve under `/MFT_Events`; (b) runs against the
  schema with migration 0005 and with organizational rows in `Events_Users`;
  (c) works with the same `.env.local`. Without such evidence, record
  **"no established rollback candidate"**.
- **Today:** none is established. For the first M13 deployment there is no
  earlier M13 build in the organization, and every M13 build before S6 lacks
  the base path. The recovery is roll-forward (F2).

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
     migrations and the two `.env` templates; no `.env.local`, `.next`, cache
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
- **Never:** copy `.env.local` or any organizational value to the preparation
  computer; commit `node_modules`; run `npm ci` or `npm install` inside the
  network — there is no registry, and `npm ci` deletes `node_modules` before
  it installs, so it would leave nothing behind. A later dependency change
  goes through A6 again.

## B. Organizational database pre-flight

Every check here is read-only, but each **connects to the production
database**, which needs the Owner's approval. A grant or revocation in B2 is a
change, approved separately.

### B1. Identify the target

- **Purpose:** be sure which server and database the configuration points at
  before anything else runs against it.
- **Prerequisites:** `.env.local` populated on the host (or a machine the DBA
  approves), ORG-9, ORG-10.
- **Who:** DBA, or Ops with the DBA. **Approval:** Owner (production
  connection).
- **Procedure:** `npm run db:check`. It prints the server product and version,
  edition, database, current user, collation, isolation flavour and the
  People checks, and never prints the connection string. It is strictly
  read-only.
- **Expected:** the server is the SQL Server 2008 R2 instance named in ORG-9
  and the database is the Events database, not People's; and **`db:check`
  exits 0 with no `FAIL` line.** Lines marked `ok`, `info` and `skip` do not
  stop it by themselves, but an `info` can still be a blocker named in this
  runbook (B3's collation).
- **Failure:** **any `FAIL` line or a non-zero exit stops the deployment
  here**, whatever the line is — the connection, the transport encryption,
  the collation's case sensitivity, a round-trip check, the People columns or
  `IsActive`'s type. It is not passed by re-running until it goes away; the
  DBA (with Dev, for a check that is not about the server) resolves the cause
  first. A connection error (login, TLS, TDS negotiation, firewall) is the
  DBA's. Note that `db:check` against Azure SQL DEV says nothing about TLS,
  certificates or TDS on 2008 R2.

### B2. Permissions

The board uses **one SQL login** — the one in `EVENTS_DB_CONNECTION_STRING` —
for the running application and for the database scripts, migration 0005
included (M13-D-S7-8). It exists already in the organization; **do not assume
it already holds everything below.** Which of these it has, and who grants
what is missing, is ORG-11, and checking it is V8 in the matrix.

| Used by | The one login needs | Derived from |
| --- | --- | --- |
| The application | `SELECT` on People, and nothing else there. On the Events tables: `SELECT` on `Events_Events`, `Events_Registrations`, `Events_EventCoHosts`, `Events_EventInvites`, `Events_Users` and `Events_UserRoles`; `INSERT` and `UPDATE` on `Events_Events` and `Events_Registrations`; `DELETE` on `Events_Registrations`; `INSERT` and `DELETE` on `Events_EventCoHosts` and `Events_EventInvites`; `INSERT` on `Events_Users` and `Events_AuditLog` | The statements in `lib/data/`, on 2026-11-30 |
| The migration runner (`npm run db:migrate`, every form that connects) | `SELECT` and `INSERT` on `dbo.Events_SchemaMigrations`. Only if that table does not exist yet: `CREATE TABLE` in the Events database and `ALTER` on schema `dbo` (the runner creates it before the first migration) | [lib/data/migrate.mts](../lib/data/migrate.mts) |
| Migration 0005 itself (step C1 only) | `ALTER` on `dbo.Events_Users` (drop and re-add two CHECK constraints, `ALTER COLUMN` six columns, add `UserName`, two CHECK constraints and the filtered index; it also reads that table's column metadata); `CREATE TABLE` in the Events database and `ALTER` on schema `dbo`, to create `dbo.Events_UserRoles` | [migrations/0005_add_user_name_and_user_roles.sql](../migrations/0005_add_user_name_and_user_roles.sql) |

The login **must not** have: any `INSERT`, `UPDATE` or `DELETE` on People —
People stays SELECT-only; `UPDATE` or `DELETE` on `Events_AuditLog`
(append-only); `sysadmin`, `db_owner` or `db_ddladmin`. Do not grant those
roles to make a step pass: they carry far more than the list above —
`db_owner` can change or delete audit rows, and write People wherever People
is in the same database (as on DEV); `db_ddladmin` can alter or drop any
table in the database.

A separate login, the permissions-management application's, needs `INSERT`
and `UPDATE` on `Events_UserRoles` (`DELETE` optional, M13-D3) and nothing
else in the Events database. It is that application's, not the board's.

**The trade-off of one login, accepted by the Owner (M13-D-S7-8).** One login
and one connection string match the organization's existing setup and keep
deployment simple. The cost: the permissions migration 0005 needs — `ALTER` on
`Events_Users`, `CREATE TABLE`, `ALTER` on schema `dbo` — belong to the same
login the application runs as, so if they stay granted, the running board
holds schema-change rights it never uses, and a flaw in it, or a leaked
connection string, could alter or create tables in the Events database. The
application itself issues no schema-changing statement, but that is a
property of its code, not a database permission. The DBA and Owner may choose to grant the
migration permissions just for the C1 window and revoke them afterwards; that
is their call, not a requirement of this runbook. Separate runtime and
migration logins remain a possible later security improvement (V29), not a
deployment requirement.

- **Who:** DBA. **Approval:** Owner, for any grant or revocation.
- **Evidence:** the DBA's record of the login's effective permissions against
  the table above, and these `npm run db:check` lines, read for this
  configuration:
  - **"People permissions"** must read **"SELECT only"**: SELECT explicitly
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
      permissions on People in its own database before B2 can pass. How
      SQL Server 2008 R2 answers for a People table in another database is
      not verified yet (V8).
  - **"CREATE TABLE permission"** must be **OK**: the one login has to create
    `Events_UserRoles` in C1. A FAIL means the migration will fail; stop at B2.
    OK is necessary, not sufficient: the line checks `CREATE TABLE` (or
    membership of `db_owner` or `db_ddladmin`), not `ALTER` on schema `dbo` or
    on `Events_Users`, which the DBA confirms from the grants. If the line shows
    `db_owner=true` or `db_ddladmin=true`, record it: the login has more than
    B2 asks for, and the Owner decides whether to accept that or have it
    reduced.
  - The DEV login is `db_owner`, so no DEV result is evidence about
    production's permissions.

  The functional checks in E4 exercise the application's part of the list.
- **Failure:** missing People `SELECT` fails *every page*, not only sign-in,
  with a generic 500; a missing Events grant fails the action that needs it; a
  missing migration permission fails C1, which then rolls back (C3).

### B3. People, collation and existing data

- **Purpose:** the facts the sign-in and every user read depend on.
- **Who:** DBA. **Approval:** Owner.
- **Procedure:** the People section of `npm run db:check`, and
  `npm run db:migrate -- --status`.
- **Expected:**
  - "People readable" OK, with the three-part name and the six columns the
    board reads (`UserName`, `FirstName`, `LastName`, `Email`, `IsActive`,
    `PersonID`), and "People.IsActive type" OK (`bit`: the driver hands any
    integer type over as a number, and the board would take everyone as
    inactive);
  - **"People.UserName collation" equal to the Events database collation.**
    `db:check` reports a difference only as information, but a mismatch is a
    **blocker**. The joins do not fail: every comparison of a People username
    with one stored by the board names the Events database's collation
    (`COLLATE DATABASE_DEFAULT`) and is made in it. With two collations,
    though, the board compares usernames by two sets of rules: finding the
    person signing in (`People.UserName = @userName`) follows People's, while
    matching them to their role and their `Events_Users` row follows the
    Events database's — so case or accent sensitivity can differ between the
    two steps. And SQL Server cannot seek an index on `People.UserName` for a
    comparison in another collation, so reading users — every page does — may
    scan People instead. Whether the collation is case-insensitive also decides
    whether usernames differing only in case match;
  - "People duplicate usernames" and "usernames the sign-in accepts" recorded
    (each such person is refused at sign-in);
  - `--status`: what is applied. **0005 must be the only pending migration**;
    if earlier ones are pending too, stop — each needs its own review and
    approval.
- **Also record:** whether the five fixture people exist in production (they
  can be shown where they already appear but can never sign in outside
  `next dev`), and People's size, for the search's performance.

### B4. Backup

- **Purpose:** the only way back from a committed migration (see C3).
- **Who:** DBA. **Approval:** Owner.
- **Expected and evidence:** a restorable backup of the Events database taken
  immediately before C1, its identifier recorded, and the restore procedure
  (ORG-12) known. People is not ours and is not touched.

## C. Migration 0005

[migrations/0005_add_user_name_and_user_roles.sql](../migrations/0005_add_user_name_and_user_roles.sql)
is applied by the runner, [lib/data/migrate.mts](../lib/data/migrate.mts),
whose operating contract is in
[memory/u_environment.md](../memory/u_environment.md) "Migration operating
contract". It was applied to Azure SQL DEV on 2026-11-23 and verified there
([memory/dec_log.md](../memory/dec_log.md), 2026-11-23); **it has never run on
SQL Server 2008 R2**. It is additive in intent, but that does not make it free
of risk.

### What it changes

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
as 16 batches. If several migrations are pending, each commits on its own; a
later failure does not undo an earlier one (B3 requires 0005 to be the only
one).

### Preconditions

- The file's own check: all six display columns are `nvarchar` with their
  0001 lengths and the database's default collation, or it raises an error
  and nothing changes. This refusal path has never been exercised against a
  real target.
- No other index, statistic created by hand, computed column or other object
  depends on those six columns: `ALTER COLUMN` would fail, and the migration
  roll back. The DBA checks before C1.
- No object named `IX_Events_Users_UserName`, `CK_Events_Users_UserName`,
  `CK_Events_Users_LocalComplete` or `Events_UserRoles` already exists.
- SQL Server 2008 R2 accepts every construct (filtered indexes arrived in
  2008); `check:tsql` enforces the feature floor statically, which is not
  execution. A filtered index requires the SET options listed in
  [sql-server-2008r2-compatibility.md](sql-server-2008r2-compatibility.md) for
  every later write to `Events_Users`; the application's driver sessions have
  them (checked on DEV), and any other writer must too.

### Locking and blocking

`ALTER TABLE` takes a schema-modification lock on `dbo.Events_Users` that is
held until the transaction commits. It waits for every query already using
the table and blocks every new one — and every page of the board reads users.
Adding the CHECK constraints and building the index scan the table. The table
is small, so the hold should be short, but a long-running reader can keep the
migration waiting and everything behind it blocked. The runner sets no lock or
request timeout of its own, so the driver's default request timeout applies; a
batch that waits longer fails and the migration rolls back.

**So:** run C1 in the agreed window (ORG-17) with the application stopped or
not yet started, and with no other session using the Events tables.

### C1. Apply

- **Prerequisites:** B1–B4 done and recorded; 0005 the only pending
  migration; the window agreed and the people concerned told.
- **Who:** DBA, or an operator the DBA and Owner approve. **Approval:** Owner,
  explicitly, for this run.
- **Procedure:** from the application directory, with the populated
  `.env.local` and the one login (B2):
  1. `npm run db:migrate -- --status` — 0005 the only pending migration;
  2. `npm run db:migrate -- --dry-run` — optional; reports the plan without
     connecting;
  3. `npm run db:migrate` — applies it.

  No other connection string or environment file is used (see
  [Database commands with this file](#database-commands-with-this-file)). One
  operator only: the runner has no lock against a second, concurrent run.
  Do not retry automatically.
- **Expected:** exit 0; the output lists 0005 as applied.

### C2. Verify the catalog

- **Who:** DBA. **Evidence:** `npm run db:migrate -- --status` shows
  0001–0005 applied and none pending, 0005 recorded once; and catalog queries
  show what the DEV record lists ([memory/dec_log.md](../memory/dec_log.md),
  2026-11-23): `UserName nvarchar(50) NULL`; the six display columns nullable
  with their original types, lengths and collation; the filtered unique index;
  all six CHECK constraints on the two tables enabled and trusted;
  `Events_UserRoles` with its primary key and zero rows; every existing row
  count and every object outside `Events_*` unchanged.

### C3. When it fails, and after it succeeds

- **It fails before committing** (a batch error, the precondition, a
  timeout): the runner rolls the transaction back, and the database is as
  before, history included. Read the error, fix the cause, and get approval
  again before re-running.
- **The outcome is unknown** (the connection dropped while committing): the
  runner says so and does not guess. Run `--status` before anything else; it
  answers from the history table.
- **It committed.** There is **no down-migration**, and none is to be written
  in a hurry. Reversing it would need a new, separately reviewed migration, or
  a restore of the B4 backup by the DBA — which also discards every change made
  since the backup and needs its own approval. Rolling back the *application*
  (F1) is a different operation and does not touch the schema.

## D. Application deployment

### D1. Build

- **Purpose:** a production build of the release candidate, with the base
  path frozen in, made inside the network without internet access.
- **Prerequisites:** C2 done; the A6 package in the application directory;
  `.env.local` populated there; Node per ORG-2.
- **Who:** Ops.
- **Procedure:** in the application directory — **no `npm ci` or `npm
  install`** (A6, "Never"):
  1. `npm ls --all` — exits 0, nothing `missing` or `invalid`: the transfer
     kept `node_modules` whole. It reads only the local files.
  2. `npm run build`.
- **Expected and evidence:** the build ends without error and needs no
  internet: the fonts are in the repository (`app/fonts/`), and telemetry is
  off (`NEXT_TELEMETRY_DISABLED`); `.next/routes-manifest.json` contains
  `"basePath": "/MFT_Events"`.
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
  `.env.local`, and with **none of the application's variables in PM2's own
  environment**. The repository holds no PM2 configuration; Ops owns it.

  PM2 is not one of the application's dependencies. If it is not on the host
  already (ORG-4), it is prepared like the application: on the preparation
  computer, `npm install pm2@<version Ops chooses>` in a separate, empty
  directory, carried in through ORG-3 and run from there
  (`node_modules\.bin\pm2`) or from the operators' `PATH`. Never install it inside the network. How it
  starts with Windows is Ops's (ORG-4); none of this has been tried on Windows.
  Set:
  - the same `.env.local`, hence the same session secret, for every process —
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
- **Expected and evidence:** each process logs `app.started` once and no
  `config.base_path_mismatch`; from the host,
  `http://<address>:<port>/MFT_Events/unauthorized?reason=identity_unavailable`
  answers 200.
- **Failure:** the process exits at start with `config.base_path_mismatch` —
  the base path at start differs from the build (a PM2 variable, a second env
  file, a build made elsewhere): fix it and rebuild (D1).

### D3. IIS

Changing IIS is not part of this project. Ops confirms, in the organization,
what the M13 decisions rely on (M13-D6, D10):

- Windows authentication on the `/MFT_Events` application;
- IIS forwards the path **unchanged and in its exact case** — Next.js's prefix
  is case-sensitive, so `/mft_events` is a 404 — and does not strip it;
- IIS **replaces** any `Authorization` header the browser sends with the
  identity it authenticated, on every request, POST included;
- relative `Location` headers in responses reach the browser unchanged;
- Next.js cannot be reached except through IIS (ORG-5).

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
  `/MFT_Events` with another letter case.
- **Expected:**
  - first visit: redirected to `/MFT_Events/api/user`, then back to the page,
    signed in under the tester's People name;
  - the `eb_session` cookie has `Path=/MFT_Events`, `HttpOnly`,
    `SameSite=Lax`, `Max-Age=3600` and, over HTTP, no `Secure`;
  - other casings answer 404 (or whatever IIS does with them — record it);
  - every link, asset and API call stays under `/MFT_Events` — the fonts too,
    from `/MFT_Events/_next/static/media/` — and the browser's network panel
    shows no request to any other host;
  - no persona switcher anywhere, and `/MFT_Events/api/session` answers 404.
- **Failure:** see the [troubleshooting table](#f3-symptoms-and-causes).

### E4. Functional checks

- **Who:** testers, the Permissions team. **Approval:** Owner, for each role
  granted and for the test events created.
- **Checks:**
  - an action after the hour has passed reloads the page and writes nothing;
  - a role granted in the permissions-management application takes effect at
    the tester's next session, and its revocation likewise;
  - an employee made inactive in People is refused at their next session;
  - a host searches People, invites an employee who has never opened the
    board, and shares an event by username up to the mail step;
  - every action leaves an audit row whose `RequestId` matches the
    `X-Request-Id` response header and a log line with the same id.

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

- **When the settings are ready:** set all four mail values in `.env.local`,
  restart, and send one share to a recipient the Owner approves.
- **Evidence:** that message received, the audit row of the send, and the
  `mail.*` log lines. Only a received message verifies the integration; a 503
  or a rendered email does not.
- **Separately:** what People's `AllowEmails` means is a business question for
  the People owner (M13-D13); the board does not read it.

## Go-live gate

The Owner opens the board to employees only when the verification matrix in
[memory/s_status.md](../memory/s_status.md) shows:

- every **deployment blocker** closed with recorded evidence (A6, B1–B4,
  C1–C2, D1–D3, E1–E3, E5);
- E4 done, or each open part explicitly accepted by the Owner;
- the rollback position recorded (A4): a validated candidate, or "none —
  roll forward";
- `AllowEmails` (M13-D13) settled or explicitly carried forward by the Owner.

Email delivery (E6) is not part of the gate.

## F. Rollback and troubleshooting

### F1. Rolling back the application

Stopping the application and starting an earlier build changes nothing in the
database. It is safe only with a build validated in A4.

- **A build from before M13 must never be started** in the organization. It
  has no organizational sign-in — anyone could choose any persona, the admin
  included — and it assumes every `Events_Users` display column is filled,
  which stops being true at the first employee sign-in (those rows hold only a
  username).
- **An M13 build before S6** cannot serve under `/MFT_Events`.
- **An earlier M13 build with S6** is a candidate only once A4 has shown it
  works with the current schema, the rows created since, and the same
  `.env.local`. No such build exists for the first deployment.

When there is no validated candidate, the recovery is to stop the
application (users can no longer reach the board; what IIS shows them then is
Ops's to say) and roll forward (F2).

### F2. Rolling forward

Fix the fault in a new commit, take it through A1–A2, and deploy it with D1–D2.
A configuration fault needs only a corrected `.env.local` and a restart — a
rebuild as well if `NEXT_PUBLIC_EVENTS_BASE_PATH` changed.

### F3. Symptoms and causes

The refusal page's `reason`, the log event and its `reason` field name the
cause; the log never carries the person's identity.

| What is seen | Log | Likely cause | Action |
| --- | --- | --- | --- |
| The process exits at start | `config.base_path_mismatch` (`differs` or `invalid_at_start`) | Base path at start differs from the build, or is malformed | One `.env.local`, nothing in PM2; rebuild |
| The build fails naming `NEXT_PUBLIC_EVENTS_BASE_PATH` | — | Malformed value | `/MFT_Events`, no trailing slash |
| `npm ls --all` reports `missing` or `invalid`, or the build fails with "Failed to load SWC binary" | — | `node_modules` incomplete, or prepared on another operating system, architecture or Node.js version | A6 again on a matching computer (ORG-18); never `npm ci` inside the network |
| `db:check` prints a `FAIL` line or exits non-zero | On the console | Whatever the line names (B1, B3) | Stop at B; the DBA, with Dev, resolves it |
| Everyone sees `reason=identity_unavailable` | `auth.sign_in_refused` `identity_unavailable` | IIS sends no identity, or a format `EVENTS_IIS_DOMAIN` does not match | Compare ORG-7 with the setting |
| Some people see `reason=not_eligible` | `auth.sign_in_refused` `unknown_user`, `ambiguous_user`, `inactive` or `username_unsupported` | Not in People, a duplicate username, inactive, or a username outside the accepted pattern (a blank or over-long People name never refuses: it is shown as the username or shortened) | A People data question for the People owner |
| `reason=session_not_stored` after a few redirects | `auth.sign_in_refused` `session_not_stored` | The browser never sends the cookie back: the cookie path does not match the path the browser sees (IIS changing the prefix), or cookies are blocked | D3; the prefix must reach the browser unchanged |
| The sign-in loops until the browser gives up | — | The browser keeps no cookies at all (the loop guard cannot detect this) | Browser policy |
| Every page and sign-in go to the server error page | `auth.misconfigured` (`secret_missing`, `secret_too_short`, `secret_low_variety`, `secret_placeholder` or `domain_invalid`) | `EVENTS_SESSION_SECRET` or `EVENTS_IIS_DOMAIN` missing or invalid | Fix it in `.env.local`, restart |
| Sign-in goes to the server error page | `auth.misconfigured` `people_table_invalid` | `EVENTS_PEOPLE_TABLE` is not a valid two- or three-part name | Fix it in `.env.local`, restart; board pages fail with a 500 too |
| Sign-in goes to the server error page | `auth.session_self_check_failed` | The token just signed did not verify with the same configuration | Not expected with a valid secret; keep the log line and report it to Dev |
| Board pages fail with a 500, sign-in may work | `db.pool_error` or none specific | The Events connection, or People unreadable (name or `SELECT` grant) | B1–B3 |
| `npm run db:migrate` reports a permission error | On the console: `FAILED   0005_…` with the database's message, or `db:migrate aborted` | The one login lacks a migration permission (B2) | C3: it rolled back; the DBA grants what B2 lists, with the Owner's approval, then C1 again |
| `db:check` or the migration works, but the application cannot connect or connects differently | `db.pool_error` | A `$` in `EVENTS_DB_CONNECTION_STRING`, read differently by Next.js and the scripts | [Rule 3](#precedence-and-the-rules-that-follow-from-it): a value without `$` |
| A signed-in person is sent to sign in again | `auth.session_rejected` (`expired`, `identity_mismatch`, …) | The hour passed, or the cookie arrived with another person's identity | Expected behaviour |
| Every URL is a 404 | — | IIS strips the prefix or changes its case | D3 |
| "Sharing unavailable" in the Share menu | — | `EVENTS_APP_BASE_URL` empty or not a bare origin | A3 |
| Email share answers 503 | `mail.not_configured` | Mail values empty — expected until E6 | E6 |
| Email share fails otherwise | `mail.send_failed` or `mail.render_failed` | The mail service, or the message | Mail service owner |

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
  for anyone, an admin included. It exists only in `.env.local` on the host,
  is generated for production only, and changing it ends every session.
- **Development personas** exist only under `next dev`: a production build
  renders no switcher, `/api/session` answers 404, and a persona token is
  refused (E3). This holds even if the server is started with
  `NODE_ENV=development`: the check also asks the build itself, whose mode
  `next build` fixes (M13 final review I1; checked on a local production
  build).
- **A username is a person for good.** The board identifies a person only by
  their People username, so it relies on the organization never giving a
  username that belonged to one employee to another (confirmed by the Owner,
  2026-11-30). If that ever changes, the identity model is reassessed first —
  [memory/a_system.md](../memory/a_system.md) "Sessions and sign-in" says
  what depends on it.
- **People is read-only to the board**; the board's one SQL login holds
  `SELECT` on it and nothing more (B2).
- **One SQL login for the application and migrations** (M13-D-S7-8, accepted
  by the Owner). If the migration permissions stay granted, the running board
  holds schema-change rights it never uses — a wider reach for a flaw or a
  leaked connection string. `sysadmin`, `db_owner` and `db_ddladmin` are never
  granted for convenience. Separate logins are a possible later improvement
  (V29), not a requirement (B2).
- **A `$` in an environment value** is read differently by the application
  and the database scripts, so a script that works proves nothing about what
  the application received; the operator confirms no value contains one
  ([rule 3](#precedence-and-the-rules-that-follow-from-it)).
- **Roles** come only from `Events_UserRoles`, written by the permissions
  application; nobody without a row is more than a member.
- **Logs** carry reason codes, never identities; the audit log is append-only.
  What IIS logs is outside the application's control (E5).
