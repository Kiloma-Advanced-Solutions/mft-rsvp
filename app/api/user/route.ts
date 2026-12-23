/**
 * Organizational sign-in (M13 S3, M13-D7).
 *
 *   GET /api/user?returnTo=/events/…   -> 303 to the checked `returnTo`, or to
 *                                         /unauthorized or /server-error
 *
 * A browser arrives here, or a prefetch, never a navigation by script
 * (`needsPageLoad`): the proxy sends a page request with no session here, and
 * so does a page whose session ran out or was refused.
 * It signs in whoever IIS authenticated, if People lets them in, and sends
 * them back. Every step, and why nothing in the request but the IIS identity
 * decides who that is, is in `lib/auth/signIn.ts`.
 *
 * Always a redirect -- a sign-in that is refused goes to a page that explains,
 * not to a JSON error -- and never cached. Under `next dev` it sends the person
 * to choose a development persona and reads no identity at all.
 *
 * Wrapped in `withErrorHandling` like every handler, for the request id and
 * the log; not audited, like the persona routes (M12 D13). An unexpected
 * failure -- the database unreachable -- is logged and shown as
 * `/server-error`.
 */

import { withErrorHandling } from "@/lib/apiHandler";
import { loadAsPage, needsPageLoad, SERVER_ERROR_PATH } from "@/lib/auth/routes";
import { withBasePath } from "@/lib/basePath";
import { errorKind, log } from "@/lib/log";
import { signIn } from "@/lib/session";

/**
 * A relative `Location`: the browser resolves it against the address it used,
 * never a host the request claimed. `location` is an app path; a header Next
 * does not write is not prefixed by Next, so the base path is added here, once
 * (M13 S6).
 */
function redirectTo(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: withBasePath(location), "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(async (request: Request) => {
  // Next's client navigating, not prefetching: before anything else, so the page
  // load it makes instead is the only sign-in.
  if (needsPageLoad(request.headers)) return loadAsPage();

  const returnTo = new URL(request.url).searchParams.get("returnTo") ?? undefined;
  try {
    return redirectTo(await signIn({ returnTo }));
  } catch (error) {
    log.error("auth.sign_in_failed", { component: "auth", reason: "unexpected", err: errorKind(error) });
    return redirectTo(SERVER_ERROR_PATH);
  }
});
