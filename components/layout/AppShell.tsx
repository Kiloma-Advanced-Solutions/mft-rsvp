import type { ReactNode } from "react";

import { EventBackdrop } from "@/components/events/EventBackdrop";
import { AppLink, Icon } from "@/components/ui";
import { tohenWhiteLogo } from "@/emails/images/tohenWhite";
import { personasEnabled } from "@/lib/auth/mode";
import { APP_LABELS, MANAGE_LABELS } from "@/lib/labels";
import { canCreateEvent } from "@/lib/permissions";
import { getCurrentUser, listPersonas } from "@/lib/session";

import { CurrentUser } from "./CurrentUser";
import { PersonaSwitcher } from "./PersonaSwitcher";
import { RailLink } from "./RailLink";
import styles from "./AppShell.module.css";

/**
 * The frame every page sits in: a navigation rail at the inline start and a
 * centred content column beside it. On a narrow screen the same rail becomes a
 * bar across the top, with the brand at the start and the persona at the end;
 * its destinations are left to the pages, whose headers carry "new event".
 *
 * The rail is first in the document and the frame is a flex row, so `dir`
 * alone puts it on the right in Hebrew -- nothing here is mirrored by hand.
 *
 * It is a Server Component so it can read the session and the user list
 * directly, and ask the shared permission rule who may create. Only the
 * persona switcher and the current-page marker cross into the client.
 *
 * The persona switcher exists only on a development server (M13-D9);
 * anywhere else the same place shows who is signed in, with nothing to
 * switch. It is rendered by `app/(board)/layout.tsx`, so the pages that need
 * no session never pass through it.
 *
 * The organization's logo closes the rail on wide screens (M16-D13, D21),
 * pushed to the bottom by the column's free space; on a narrow screen it is
 * hidden with the destinations, and on a very short one it gives way to them
 * (M16-D28). It is the same `data:` URI the emails use, so it costs no
 * request and no second copy of the image. It is a plain `<img>` rather than
 * `next/image`, which would bring client code and has nothing to optimise in
 * a fixed-size inline image. It comes last in the rail so the navigation and
 * the person's controls always come first.
 *
 * The illustration behind the content, `EventBackdrop`, is drawn here once
 * for every page in the frame, so no page renders its own.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  const [currentUser, users] = await Promise.all([
    getCurrentUser(),
    // The switcher's own order, not the store's -- see `listPersonas()`.
    listPersonas(),
  ]);

  return (
    <div className={styles.shell}>
      <header className={styles.rail}>
        <AppLink href="/events" className={styles.brand}>
          <Icon name="board" size="lg" />
          {APP_LABELS.brand}
        </AppLink>

        {personasEnabled() ? (
          <PersonaSwitcher currentUser={currentUser} users={users} />
        ) : (
          <CurrentUser user={currentUser} />
        )}

        <span className={styles.railDivider} aria-hidden />

        <nav className={styles.railNav} aria-label={APP_LABELS.mainNavigation}>
          <RailLink href="/events" icon="board" label={APP_LABELS.brand} />
          {canCreateEvent(currentUser) && (
            <RailLink
              href="/events/new"
              icon="plus"
              label={MANAGE_LABELS.create}
            />
          )}
        </nav>

        {/* eslint-disable-next-line @next/next/no-img-element -- see the note above */}
        <img
          src={tohenWhiteLogo}
          alt={APP_LABELS.organizationLogoAlt}
          width={52}
          height={46}
          className={styles.railLogo}
        />
      </header>

      <main className={styles.main}>
        <EventBackdrop />
        <div className={styles.page}>{children}</div>
      </main>
    </div>
  );
}
