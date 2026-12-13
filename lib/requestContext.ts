/**
 * What the server knows about the request it is handling: its id, and who the
 * application resolved as the actor. SERVER ONLY.
 *
 * Two holders, because route handlers and page renders give different
 * guarantees, and neither one covers both:
 *
 *   - **Route handlers** get an `AsyncLocalStorage` store, entered explicitly by
 *     `runWithRequestContext` around the handler. It is visible to everything
 *     the handler awaits and to nothing outside it, so two concurrent requests
 *     never see each other's context.
 *   - **Page renders** get a React `cache()` store. React scopes `cache` to one
 *     server render, so the layout (`AppShell`) and the page share it, and the
 *     next request starts with a fresh one. There is no wrapper around a render
 *     to enter an `AsyncLocalStorage` from, which is why a page cannot use the
 *     first holder.
 *
 * `currentRequestContext` reads the `AsyncLocalStorage` store when there is one
 * and the render store otherwise. Outside both -- a route handler nobody wrapped,
 * a module initialiser -- React's `cache` does not memoise, so every call gets a
 * fresh, empty context: writes to it are lost and reads find nothing. That is
 * the safe direction to be wrong in: a missing request id or actor, never
 * another request's.
 *
 * Nothing here decides identity. `getCurrentUser()` in `lib/session.ts` remains
 * the only source of it; `noteActor` is how it will tell this module what it
 * resolved, so the audit log can record the actor without looking the user up
 * a second time.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";

/** The actor as resolved for this request, and the snapshot the audit log keeps. */
type ActorNote = {
  /** `Events_Users.Id`. */
  userId: string;
  /** The display name at the time of the request. */
  name: string;
  /**
   * True only when the development persona resolver fell back to the default
   * persona because the cookie was missing or named nobody.
   */
  fallback: boolean;
};

/**
 * What a route handler tells the audit step in `withErrorHandling` that the
 * wrapper cannot work out for itself. Everything else in the row -- operation,
 * route, ids from the URL, outcome, reason -- the wrapper derives.
 */
type AuditNote = {
  /** The event a request created; every other event id comes from the URL. */
  eventId: string | undefined;
  /**
   * The user a request acted on, when the URL names them by username rather
   * than by id (M13 S5). Never the username: only a user id is recorded.
   */
  subjectUserId: string | undefined;
  /**
   * The handler's business write has committed (or, for a share email, the
   * email went out). A failure after this point is `post_commit_error`.
   */
  committed: boolean;
  /** The audit row for this request has been handed to the writer. */
  recorded: boolean;
  /**
   * The email this request sent went to `EVENTS_MAIL_RECIPIENT_OVERRIDE`
   * instead of the person named (M16 S1). Never the address.
   */
  mailRedirected: boolean;
};

/**
 * A page whose session check refused (M13 S2): the page redirected instead of
 * rendering, and its audit row records why. Set by `getCurrentUser()` in a
 * render; never in a route handler, which answers the refusal itself.
 */
type PageRefusalNote = {
  status: 401 | 500;
  reason: string;
};

type RequestContext = {
  requestId: string | undefined;
  actor: ActorNote | undefined;
  audit: AuditNote;
  pageRefusal: PageRefusalNote | undefined;
};

function emptyContext(requestId?: string): RequestContext {
  return {
    requestId,
    actor: undefined,
    audit: {
      eventId: undefined,
      subjectUserId: undefined,
      committed: false,
      recorded: false,
      mailRedirected: false,
    },
    pageRefusal: undefined,
  };
}

const handlerContext = new AsyncLocalStorage<RequestContext>();

/** One per server render; see the header for why a page needs its own holder. */
const renderContext = cache((): RequestContext => emptyContext());

/**
 * Runs `work` with its own request context. For route handlers: everything
 * `work` awaits sees this context, and nothing outside it does.
 */
export function runWithRequestContext<T>(requestId: string, work: () => T): T {
  return handlerContext.run(emptyContext(requestId), work);
}

export function currentRequestContext(): RequestContext {
  return handlerContext.getStore() ?? renderContext();
}

/**
 * True inside a route handler wrapped in `withErrorHandling`; false in a page
 * render. How `getCurrentUser()` knows whether to throw a 401 for the
 * wrapper or redirect the page.
 */
export function inRouteHandler(): boolean {
  return handlerContext.getStore() !== undefined;
}

/**
 * Gives a render's context its request id, if it has none yet. A handler's
 * context is entered with one; a render's starts empty, and the page's audit
 * helper used to be the only thing that filled it -- so a line the layout
 * logged before the page started went out without an id.
 */
export function noteRequestId(requestId: string): void {
  currentRequestContext().requestId ??= requestId;
}

/** Records that this page render was refused a session; see `PageRefusalNote`. */
export function notePageRefusal(refusal: PageRefusalNote): void {
  currentRequestContext().pageRefusal ??= refusal;
}

/**
 * Runs `work` as if no request were being handled. For code that reports on
 * something no request owns -- a pool connection dropping while idle.
 *
 * Needed because `AsyncLocalStorage` follows asynchronous resources, not
 * requests: a socket opened while one request was being handled emits its
 * events in that request's context for as long as the socket lives, so
 * without this a failure an hour later would be logged under the id of
 * whichever request happened to open the connection.
 */
export function outsideRequestContext<T>(work: () => T): T {
  return handlerContext.exit(work);
}

/**
 * Records who the application resolved as the actor. The first note in a
 * request wins: a page and its layout each resolve the user, from the same
 * cookie, and a later call must not replace what an earlier one recorded.
 */
export function noteActor(
  user: { id: string; name: string },
  fallback: boolean,
): void {
  const context = currentRequestContext();
  if (context.actor !== undefined) return;
  context.actor = { userId: user.id, name: user.name, fallback };
}

/**
 * Records the id of the event this request created, for its audit row. Called
 * by `POST /api/events` once the event exists; nothing else creates an event.
 */
export function noteAuditEventId(eventId: string): void {
  currentRequestContext().audit.eventId = eventId;
}

/**
 * Records the user id a by-username route acted on, for its audit row's
 * subject -- the id route gets it from its URL. Only once the person has one:
 * a share with someone who has no user row records no subject.
 */
export function noteAuditSubjectUser(userId: string): void {
  currentRequestContext().audit.subjectUserId = userId;
}

/**
 * Records that this request's business write has committed. Called by an
 * audited route handler straight after its data call succeeds -- never inside
 * an `inTransaction` callback -- so that a failure after it is audited as
 * `post_commit_error` rather than as an ordinary error.
 */
export function noteCommitted(): void {
  currentRequestContext().audit.committed = true;
}

/**
 * Records that this request's email went to the recipient override instead of
 * the person named (M16 S1), so its audit row says so. Called by `shareEvent`
 * from the transport's result; the address is never passed here.
 */
export function noteMailRedirected(): void {
  currentRequestContext().audit.mailRedirected = true;
}
