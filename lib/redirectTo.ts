import "server-only";

import { redirect } from "next/navigation";

import { withBasePath } from "./basePath";

/**
 * `redirect()` for a page or layout, taking an app path.
 *
 * Next.js does not know the public prefix the board is reached under
 * (`lib/basePath.ts` says why), so its own `redirect()` would send the browser
 * out of the application. This adds the prefix, once; like Next's, it never
 * returns. ESLint refuses the original anywhere else.
 *
 * Not for route handlers or `proxy.ts`, which build their own `Location` with
 * `withBasePath`.
 */
export function redirectTo(path: string): never {
  redirect(withBasePath(path));
}
