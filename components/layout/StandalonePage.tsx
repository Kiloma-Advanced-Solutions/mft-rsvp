import type { ReactNode } from "react";

import { EventBackdrop } from "@/components/events/EventBackdrop";
import { Icon } from "@/components/ui";
import { APP_LABELS } from "@/lib/labels";

import styles from "./StandalonePage.module.css";

/**
 * The frame for a page that renders without a session: `/unauthorized`,
 * `/server-error` and the 404 for an address that matches no route. The
 * board's own frame, `AppShell`, needs to know who is signed in; this one
 * knows nothing about anyone, so reaching it can never loop back to a session
 * check. It draws the same `EventBackdrop` as the board's frame, which reads
 * nothing either.
 */
export function StandalonePage({ children }: { children: ReactNode }) {
  return (
    <main className={styles.page}>
      <EventBackdrop />
      <p className={styles.brand}>
        <Icon name="board" size="lg" />
        {APP_LABELS.brand}
      </p>
      <div className={styles.content}>{children}</div>
    </main>
  );
}
