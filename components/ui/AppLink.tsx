import Link from "next/link";
import type { ComponentProps } from "react";

import { withBasePath } from "@/lib/basePath";

type AppLinkProps = Omit<ComponentProps<typeof Link>, "href" | "as"> & {
  /** An app path -- `/events`, `/events/<id>?edit=1` -- without the public prefix. */
  href: string;
};

/**
 * A link to another page of the board: `next/link`, given the public prefix.
 *
 * Next.js does not know the prefix the board is reached under (there is no
 * `basePath` in `next.config.ts`; `lib/basePath.ts` says why), so a bare
 * `next/link` would leave the application. This adds it, once, and changes
 * nothing else: client-side navigation, prefetching, `replace`, `scroll`, the
 * `ref` and every other prop are `next/link`'s own. ESLint refuses `next/link`
 * anywhere else.
 *
 * For app paths only. `withBasePath` throws for another site's address, a
 * fragment alone or a path that already carries the prefix; a link to another
 * site is an ordinary `<a>`.
 */
export function AppLink({ href, ...linkProps }: AppLinkProps) {
  return <Link {...linkProps} href={withBasePath(href)} />;
}
