import { Avatar } from "@/components/ui";
import { ROLE_LABELS, SIGNED_IN_AS_LABEL } from "@/lib/labels";
import type { User } from "@/lib/types";

import styles from "./CurrentUser.module.css";

/**
 * Who is signed in, shown where the persona switcher sits under `next dev`.
 * Outside development there is no switching (M13-D9): just the avatar, the
 * name and the role, and nothing to click.
 *
 * Announced from one visually hidden line, the same at every width. The
 * avatar is `aria-hidden`, and so is the visible name and role, which narrow
 * screens remove anyway: the account is announced exactly once, on a phone as
 * on a desktop.
 */
export function CurrentUser({ user }: { user: User }) {
  const role = ROLE_LABELS[user.role];
  return (
    <div className={styles.root}>
      <span className="srOnly">
        {SIGNED_IN_AS_LABEL} <span dir="auto">{user.name}</span>, {role}
      </span>
      <Avatar user={user} size="lg" className={styles.avatar} />
      <span className={styles.text} aria-hidden>
        <span dir="auto">{user.name}</span>
        <span className={styles.role}>{role}</span>
      </span>
    </div>
  );
}
