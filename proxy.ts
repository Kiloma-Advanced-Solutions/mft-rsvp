/**
 * Gives every request the server handles a request id of the server's choosing.
 *
 * Next 16's Proxy (formerly Middleware) runs before routing, on the Node.js
 * runtime. This one does one thing: it generates a UUID, puts it on the
 * request under `x-request-id` -- **replacing** any value the client sent, so a
 * caller cannot choose or reuse an id -- and puts the same value on the
 * response as `X-Request-Id`, so a person reporting a problem can quote it.
 * Route handlers, pages and `instrumentation.ts` read it from the request
 * headers (`lib/requestId.ts`); the application log and the audit log carry it.
 *
 * It decides nothing about who may see what. Authorisation stays in the route
 * handlers and pages; a proxy is not an authorisation boundary. Since M13 it
 * does one more thing: a page request with no session cookie at all is
 * redirected -- to sign-in (`/api/user`), or to the persona choice on
 * `/unauthorized` in personas mode (`lib/auth/mode.ts`, M15) -- see
 * `missingSessionRedirect` in `lib/auth/routes.ts`. The redirect carries the
 * request id too.
 *
 * It also removes a trailing slash (`trailingSlashRedirect`), which Next would
 * do without the public prefix, and tells a page its own path, for the way back
 * from sign-in (`REQUEST_PATH_HEADER`).
 *
 * WHICH REQUESTS. Everything except the build's static files
 * (`_next/static`, `_next/image`) and the favicon, which run no application
 * code and have nothing to correlate. API routes are included. Router
 * prefetches are included too, deliberately: a request the proxy skips would
 * reach the page with whatever `x-request-id` the client chose, and keeping
 * prefetches out of the *audit* log is the page-audit helper's job, not a
 * reason to let a client pick the id.
 *
 * UNDER A PUBLIC PREFIX (M13 S6). In the organization the prefix is removed
 * before a request reaches Next.js, so the matcher and
 * `request.nextUrl.pathname` work with app paths. Next itself is not told the
 * prefix (`lib/basePath.ts`).
 */

import { NextResponse, type NextRequest } from "next/server";

import { personasEnabled } from "./lib/auth/mode";
import {
  isPageLoad,
  loadAsPage,
  missingSessionRedirect,
  REQUEST_PATH_HEADER,
  SESSION_COOKIE,
  trailingSlashRedirect,
} from "./lib/auth/routes";
import { builtBasePath, withBasePath } from "./lib/basePath";
import { newRequestId, REQUEST_ID_HEADER } from "./lib/requestId";

/** A redirect inside the application, to an app path; carries the request id. */
function redirectWithin(target: string, request: NextRequest, requestId: string, status: 307 | 308): NextResponse {
  // `target` is built from a pathname that arrived without the prefix; nothing
  // else adds it to a redirect, so it is added once here. Same origin, so Next
  // sends it relative.
  const response = NextResponse.redirect(new URL(withBasePath(target), request.url), status);
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export function proxy(request: NextRequest): Response {
  const requestId = newRequestId();
  const { pathname, search } = request.nextUrl;

  // First, so everything after it, `returnTo` included, sees one form of a path.
  const withoutSlash = trailingSlashRedirect({ pathname, search });
  if (withoutSlash !== null) return redirectWithin(withoutSlash, request, requestId, 308);

  // M13-D6: a page request with no session cookie at all goes straight to
  // where it would end up anyway, before any page code runs -- sign-in, or
  // the persona choice in personas mode (M15). It reads no cookie's
  // contents -- a cookie that is present is verified by the page -- and never
  // touches /api, which answers 401 itself. A convenience, not a check: the
  // pages refuse without it.
  const target = missingSessionRedirect({
    method: request.method,
    pathname,
    search,
    hasSessionCookie: Boolean(request.cookies.get(SESSION_COOKIE)?.value),
    personas: personasEnabled(),
  });
  if (target !== null) {
    if (builtBasePath() === "" || isPageLoad(request.headers.get("accept"))) {
      return redirectWithin(target, request, requestId, 307);
    }
    // Under the public prefix Next's client cannot follow this redirect; it
    // loads the page itself.
    const response = loadAsPage();
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);
  requestHeaders.set(REQUEST_PATH_HEADER, `${pathname}${search}`);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
