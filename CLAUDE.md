@AGENTS.md

# Events Board — project conventions

The brief is in `TASKS.md`. This file is the house style: how code in this repo
is written, so you do not have to say it again in every prompt.

## Stack

Next.js App Router, React, TypeScript, **CSS Modules**. No Tailwind, no CSS-in-JS,
no component library. If a dependency seems necessary, say why before adding it.

## Styling

- Every colour, space, radius, shadow and font size comes from a token in
  `app/styles/tokens.css`. No hex codes and no magic pixel values in components.
- One `.module.css` next to each component. Nothing new goes in `app/globals.css`.
- Check `components/ui/` (its barrel is `components/ui/index.ts`),
  `components/events/` and `components/layout/` before building a new
  component — it probably exists.
- Both themes have to work. Tokens handle that automatically if you use them.
- **One exception: email templates in `emails/`.** Email clients — Outlook 2016
  above all — ignore stylesheets, class names and CSS variables, so templates
  use inline style objects with literal hex colours and pixel values, nested
  tables for layout, and `data:` URI images, as the headers of
  `emails/BaseEmail/BaseEmail.tsx` and `emails/BaseEmail/BaseEmailStyles.ts`
  explain. Tokens, CSS Modules and both themes do not apply there. The
  exception covers `emails/` only — never anything under `app/` or
  `components/`.

## Components

- `components/ui/` — generic primitives that know nothing about events.
- `components/events/` — anything that understands the domain.
- `components/layout/` — the app frame.
- Server Components by default. Add `"use client"` only at the leaf that actually
  needs state, an effect or an event handler — not at the top of a page.
- Props are explicit. No prop spreading through several layers.
- Navigate with app paths (`/events/…`) through `AppLink`, `useAppRouter`,
  `useAppPathname` and `redirectTo`, never `next/link` or `next/navigation`'s
  own: Next.js does not know the public prefix, and a link without it works
  locally and breaks in the organization. ESLint refuses the originals. Why:
  the header of `lib/basePath.ts`.

## Data and permissions

- `lib/db.ts` and `lib/seed.ts` are **server only**. A Client Component that
  needs data calls an API route.
- `getCurrentUser()` from `lib/session.ts` is the only source of identity on the
  server. Never take a `userId` from a request body and trust it.
- Every rule in section 4 of `TASKS.md` is enforced on the server, never in the
  browser. Hiding a button is a UX affordance, not a permission check.
- **No application record is ever physically deleted**, in any environment or
  script. Deleting an event and revoking an invitation set `IsActive = 0`, so
  every read of `Events_Events` or `Events_EventInvites` filters on
  `IsActive = 1`. `check:tsql` refuses a deletion, and there is no reset.
- Visibility and permission rules are enforced in the route handler. Capacity is
  the exception: a seat can be taken between a handler's check and its write, so
  the authoritative check runs inside the transaction that holds the event row —
  see `lib/data/seats.ts`. It re-runs the same rule from `lib/permissions.ts`
  rather than restating it, so there is still one implementation.
- Answer "can this person see this event" and "can this person manage this event"
  in one shared place, and call it from both the pages and the API.

## API routes

Follow `app/api/session/route.ts`. Every handler is wrapped in
`withErrorHandling`; bodies are read with `readJson`; anything the caller got
wrong is thrown as an `ApiError`; success returns a plain object. Client code
calls `fetchJson` from `lib/api.ts`, which unwraps the payload and throws the
server's message on failure.

Reading is `GET`, editing an event is `PATCH`, and every other change is a
`POST`, to a path that names the action where one is needed (`/delete`,
`/revoke`). Never HTTP `DELETE`: the organization's front end answers it with
405. Every `POST` must declare `Content-Type: application/json`, with or
without a body, or `withErrorHandling` answers 415; `fetchJson` always does.

Route handlers are the default, so the authorisation boundary is a single
obvious layer and every action gets the request id, logging and audit of
`withErrorHandling`. A Server Action is allowed only where a concrete need
justifies one, and it checks identity and permissions exactly as a handler
does. Never put `"use server"` on a module of helpers — session and token
code, `lib/db.ts` or `lib/data/` — because every export of such a module
becomes an endpoint anyone can call.

## Logging and audit

- Technical events go through `log` from `lib/log.ts`, never `console.*`. It
  accepts only the fields named in `LogFields` and redacts every string. A
  log line never carries a person's name, email or id, a header, a cookie or
  a request body.
- Audit rows have exactly two sources: an API action declares its operation
  on its handler (`withErrorHandling(handler, { audit: "event.publish" })`),
  and an audited page starts with `const audit = await beginPageAudit(op)`
  and states its outcome before it renders or calls `notFound()`. Nothing
  else writes `Events_AuditLog`, and no audit write ever happens inside
  `inTransaction`.
- A handler calls `noteCommitted()` straight after its data write succeeds.
  A new mutating route needs an audit operation and a route pattern;
  `check:logging` fails until it has them. How the pieces fit:
  [memory/a_system.md](memory/a_system.md) "Audit log".
- The audit table is append-only: no `UPDATE`, `DELETE` or `TRUNCATE`
  against it (`check:tsql` refuses them).

## Copy

User-facing words live in `lib/labels.ts`. Import them rather than typing
strings into JSX, so the board and the detail page never disagree about what to
call a pending request.

## Before you say you are done

```bash
npm run typecheck && npm run lint && npm run build && npm run check:tsql \
  && npm run check:logging && npm run check:redaction && npm run check:auth \
  && npm run check:env && npm run check:dates && npm run check:soft-delete \
  && npm run check:http && npm run check:clipboard
```

`check:tsql` holds application SQL to the SQL Server 2008 R2 feature floor and
refuses a physical deletion written anywhere in the repository — see
[docs/sql-server-2008r2-compatibility.md](docs/sql-server-2008r2-compatibility.md)
for what it cannot see.
`check:logging` and `check:redaction` hold the logging, audit and redaction
rules above; neither needs a database. `check:auth` holds the session rules
(signed tokens, the authentication modes, the IIS identity check, the local
identity, development-only personas, page redirects, `fetchJson`'s
reload); it needs no database or server either. `check:env` holds the
three-file environment layout, the database scripts' loading, the seed guards,
that there is no reset, and Git's exclusion of real env files; it needs no
database.
`check:dates` holds every date shown, and every date typed into the event form
or sent to its API without a zone, to Asia/Jerusalem whatever zone the server or
the browser runs in, the date picker's calendar and typed times, that it offers
exactly the dates a save accepts and what the form says of them, the relative
labels across midnight and clock changes, the
moment an event starts and ends and which of its dates may then move, and
an edit to leaving untouched dates exactly as stored; it needs no database.
`check:soft-delete` holds deleting, revoking and inviting again to rows that
stay, and every read to `IsActive`. `check:http` holds the routes and their
methods, the JSON rule, the answers of the delete, withdraw and revoke
routes, and what an ongoing or ended event allows. `check:clipboard` holds
Copy Link and its fallback. All three run the real modules against stand-ins
for the database, the session, the mail service or the browser, so they prove
the code's logic and nothing about SQL Server, a browser or the organization.

Then click through the app as at least two personas — one organizer and one
member. Most of the bugs in this project are visible only when you switch.
