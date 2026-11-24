import { AppShell } from "@/components/layout/AppShell";

/**
 * The board's frame, for every page under `app/(board)/` (M13 S2). A route
 * group changes no URL: `app/(board)/events/page.tsx` is still `/events`.
 *
 * It lives here rather than in the root layout because `AppShell` needs to
 * know who is signed in. The pages that must render without a session --
 * `/unauthorized`, `/server-error` and the 404 for an unknown address -- sit
 * outside this group, so a refused session never loops back into a check.
 */
export default function BoardLayout({ children }: LayoutProps<"/">) {
  return <AppShell>{children}</AppShell>;
}
