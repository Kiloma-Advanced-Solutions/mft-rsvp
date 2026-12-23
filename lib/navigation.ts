"use client";

/**
 * Next's router and pathname, in app paths.
 *
 * Next.js does not know the public prefix the board is reached under
 * (`lib/basePath.ts` says why), so its router would leave the application and
 * its pathname carries the prefix in the browser but not on the server. These
 * two hooks are where that is dealt with, so a component writes and compares
 * `/events` everywhere. ESLint refuses the originals anywhere else.
 */

import { usePathname, useRouter } from "next/navigation";
import { useMemo } from "react";

import { stripBasePath, withBasePath } from "./basePath";

type Router = ReturnType<typeof useRouter>;

/**
 * The current page's app path, the same during server rendering -- where the
 * proxy in front has already removed the prefix -- and in the browser, where
 * the address still has it.
 */
export function useAppPathname(): string {
  return stripBasePath(usePathname());
}

/**
 * Next's own client-side router, taking app paths: `push` and `replace` add
 * the prefix once and pass their options on; `refresh` is Next's, unchanged.
 */
export function useAppRouter(): Pick<Router, "push" | "replace" | "refresh"> {
  const router = useRouter();
  return useMemo(
    () => ({
      push: (path, options) => router.push(withBasePath(path), options),
      replace: (path, options) => router.replace(withBasePath(path), options),
      refresh: () => router.refresh(),
    }),
    [router],
  );
}
