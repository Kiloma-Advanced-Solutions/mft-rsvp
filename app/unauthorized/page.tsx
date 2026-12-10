import Link from "next/link";

import { PersonaPicker } from "@/components/layout/PersonaPicker";
import { StandalonePage } from "@/components/layout/StandalonePage";
import { EmptyState, buttonClass } from "@/components/ui";
import { personasEnabled } from "@/lib/auth/mode";
import { parseUnauthorizedReason, type UnauthorizedReason } from "@/lib/auth/routes";
import { UNAUTHORIZED_LABELS } from "@/lib/labels";
import { listPersonas } from "@/lib/session";

export const metadata = {
  title: UNAUTHORIZED_LABELS.documentTitle,
};

/**
 * Where a request goes when the board cannot let someone in (M13 S2, S3).
 * Outside the board's frame and never reads the session, so it cannot
 * redirect anywhere itself.
 *
 *   no_session, session_expired  `next dev` only: no session, or one that was
 *                                refused. The five personas are the way in;
 *                                there is no default persona (M13 S3, C1).
 *   identity_unavailable         IIS sent no usable identity.
 *   not_eligible                 sign-in refused: not an active People user,
 *                                or a username this application cannot carry.
 *   session_not_stored           sign-in's loop guard: sessions were issued
 *                                and never came back.
 *
 * In a production build an expired session never lands here: it goes to
 * sign-in (`/api/user`) and straight back. `reason` only chooses which of the
 * fixed texts to show; anything unknown gets the generic one.
 */
const TEXTS = {
  no_session: [UNAUTHORIZED_LABELS.noSessionTitle, UNAUTHORIZED_LABELS.noSessionDescription],
  session_expired: [UNAUTHORIZED_LABELS.sessionExpiredTitle, UNAUTHORIZED_LABELS.sessionExpiredDescription],
  identity_unavailable: [UNAUTHORIZED_LABELS.identityUnavailableTitle, UNAUTHORIZED_LABELS.identityUnavailableDescription],
  not_eligible: [UNAUTHORIZED_LABELS.notEligibleTitle, UNAUTHORIZED_LABELS.notEligibleDescription],
  session_not_stored: [UNAUTHORIZED_LABELS.sessionNotStoredTitle, UNAUTHORIZED_LABELS.sessionNotStoredDescription],
  generic: [UNAUTHORIZED_LABELS.genericTitle, UNAUTHORIZED_LABELS.genericDescription],
} as const satisfies Record<UnauthorizedReason | "generic", readonly [string, string]>;

export default async function UnauthorizedPage({ searchParams }: PageProps<"/unauthorized">) {
  const reason = parseUnauthorizedReason((await searchParams).reason);
  const offersPersonas = personasEnabled() && (reason === null || reason === "no_session" || reason === "session_expired");
  const personas = offersPersonas ? await listPersonas() : [];

  const [title, description] = TEXTS[reason ?? "generic"];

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
