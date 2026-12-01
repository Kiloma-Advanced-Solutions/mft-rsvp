import Link from "next/link";

import { EmptyState, buttonClass } from "@/components/ui";
import { NOT_FOUND_LABELS } from "@/lib/labels";

/** The 404 message, shared by the board's not-found page and the app-wide one. */
export function NotFoundContent() {
  return (
    <EmptyState
      icon="⌀"
      title={NOT_FOUND_LABELS.title}
      description={NOT_FOUND_LABELS.description}
      actions={
        <Link href="/events" className={buttonClass({ variant: "secondary" })}>
          {NOT_FOUND_LABELS.back}
        </Link>
      }
    />
  );
}
