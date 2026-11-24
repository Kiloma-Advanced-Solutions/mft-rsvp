import Link from "next/link";

import { PersonaPicker } from "@/components/layout/PersonaPicker";
import { StandalonePage } from "@/components/layout/StandalonePage";
import { EmptyState, buttonClass } from "@/components/ui";
import { isDevelopment, parseUnauthorizedReason } from "@/lib/auth/routes";
import { UNAUTHORIZED_LABELS } from "@/lib/labels";
import { listPersonas } from "@/lib/session";

export const metadata = {
  title: UNAUTHORIZED_LABELS.documentTitle,
};

/**
 * Where a page goes when the board cannot tell who is asking (M13 S2): the
 * session expired, was refused, or -- in production -- does not exist, or IIS
 * sent no usable identity. Outside the board's frame and never reads the
 * session, so it cannot redirect anywhere itself.
 *
 * `reason` only chooses which of the fixed texts to show; anything unknown
 * gets the generic one. Under `next dev` the five personas are offered as the
 * way back; elsewhere the person reloads the board, which S3 will turn into
 * signing in again.
 */
export default async function UnauthorizedPage({ searchParams }: PageProps<"/unauthorized">) {
  const reason = parseUnauthorizedReason((await searchParams).reason);
  const personas = isDevelopment() && reason !== "identity_unavailable" ? await listPersonas() : [];

  const [title, description] =
    reason === "session_expired"
      ? [UNAUTHORIZED_LABELS.sessionExpiredTitle, UNAUTHORIZED_LABELS.sessionExpiredDescription]
      : reason === "identity_unavailable"
        ? [UNAUTHORIZED_LABELS.identityUnavailableTitle, UNAUTHORIZED_LABELS.identityUnavailableDescription]
        : [UNAUTHORIZED_LABELS.genericTitle, UNAUTHORIZED_LABELS.genericDescription];

  return (
    <StandalonePage>
      <EmptyState
        icon="🔒"
        title={<span role="heading" aria-level={1}>{title}</span>}
        description={description}
        actions={
          personas.length > 0 ? (
            <PersonaPicker users={personas} />
          ) : (
            <Link href="/events" className={buttonClass({ variant: "secondary" })}>
              {UNAUTHORIZED_LABELS.retry}
            </Link>
          )
        }
      />
    </StandalonePage>
  );
}
