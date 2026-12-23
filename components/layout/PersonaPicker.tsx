"use client";

import { useState } from "react";

import { Avatar, Button, useToast } from "@/components/ui";
import { fetchJson } from "@/lib/api";
import { ROLE_LABELS, UNAUTHORIZED_LABELS } from "@/lib/labels";
import { useAppRouter } from "@/lib/navigation";
import type { User } from "@/lib/types";

import styles from "./PersonaPicker.module.css";

/**
 * Development only: the way back from `/unauthorized` under `next dev`.
 *
 * A session that expired or was refused is never quietly replaced by the
 * default persona (M13-D-S2-1), so the person chooses who to continue
 * as. Choosing asks `/api/session` for a new signed session -- the same route
 * the switcher uses, which overwrites the refused cookie -- and then moves to
 * the board, whose Server Components render with the new one. `replace`, so
 * Back does not return to this page.
 *
 * `/unauthorized` renders this only on a development server; anywhere else
 * the route it calls answers 404.
 */
export function PersonaPicker({ users }: { users: User[] }) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const toast = useToast();
  const router = useAppRouter();

  async function choose(user: User) {
    setPendingId(user.id);
    try {
      await fetchJson("/api/session", {
        method: "POST",
        body: JSON.stringify({ userId: user.id }),
      });
      router.replace("/events");
    } catch (error) {
      setPendingId(null);
      toast.error(UNAUTHORIZED_LABELS.personaFailed, error instanceof Error ? error.message : undefined);
    }
  }

  return (
    <section className={styles.picker} aria-label={UNAUTHORIZED_LABELS.choosePersona}>
      <p className={styles.heading}>{UNAUTHORIZED_LABELS.choosePersona}</p>
      <ul className={styles.list}>
        {users.map((user) => (
          <li key={user.id}>
            <Button
              variant="secondary"
              className={styles.option}
              loading={pendingId === user.id}
              disabled={pendingId !== null}
              onClick={() => void choose(user)}
            >
              <Avatar user={user} size="sm" />
              <span dir="auto">{user.name}</span>
              <span className={styles.role}>{ROLE_LABELS[user.role]}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
