import { Avatar } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/labels";
import type { User } from "@/lib/types";

import styles from "./CurrentUser.module.css";

/**
 * Who is signed in, shown where the persona switcher sits under `next dev`.
 * Outside development there is no switching (M13-D9): just the avatar, the
 * name and the role, and nothing to click.
 */
export function CurrentUser({ user }: { user: User }) {
  return (
    <div className={styles.root}>
      <Avatar user={user} size="lg" className={styles.avatar} />
      <span className={styles.text}>
        <span dir="auto">{user.name}</span>
        <span className={styles.role}>{ROLE_LABELS[user.role]}</span>
      </span>
    </div>
  );
}
