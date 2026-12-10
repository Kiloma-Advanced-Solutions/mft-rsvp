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
 * WHICH REQUESTS. Everything except the build's static files
 * (`_next/static`, `_next/image`) and the favicon, which run no application
 * code and have nothing to correlate. API routes are included. Router
 * prefetches are included too, deliberately: a request the proxy skips would
 * reach the page with whatever `x-request-id` the client chose, and keeping
 * prefetches out of the *audit* log is the page-audit helper's job, not a
 * reason to let a client pick the id.
 *
 * UNDER A BASE PATH (M13 S6). Next strips the prefix before the matcher and
 * `request.nextUrl.pathname` see the path, so both work with app paths, and a
 * request outside the prefix never reaches this function.
 */

import { NextResponse, type NextRequest } from "next/server";

import { personasEnabled } from "./lib/auth/mode";
import { missingSessionRedirect, SESSION_COOKIE } from "./lib/auth/routes";
import { withBasePath } from "./lib/basePath";
import { newRequestId, REQUEST_ID_HEADER } from "./lib/requestId";

export function proxy(request: NextRequest): NextResponse {
  const requestId = newRequestId();

  // M13-D6: a page request with no session cookie at all goes straight to
  // where it would end up anyway, before any page code runs -- sign-in, or
  // the persona choice in personas mode (M15). It reads no cookie's
  // contents -- a cookie that is present is verified by the page -- and never
  // touches /api, which answers 401 itself. A convenience, not a check: the
  // pages refuse without it.
  const target = missingSessionRedirect({
    method: request.method,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    hasSessionCookie: Boolean(request.cookies.get(SESSION_COOKIE)?.value),
    personas: personasEnabled(),
  });
  if (target !== null) {
    // `target` is an app path, built from Next's pathname, which never carries
    // the base path; a redirect from here is not prefixed by Next (M13 S6), so
    // it is prefixed once here. Same origin, so Next sends it relative.
    const response = NextResponse.redirect(new URL(withBasePath(target), request.url));
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
