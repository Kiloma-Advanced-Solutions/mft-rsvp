import Link from "next/link";

import { StandalonePage } from "@/components/layout/StandalonePage";
import { EmptyState, buttonClass } from "@/components/ui";
import { SERVER_ERROR_LABELS } from "@/lib/labels";

export const metadata = {
  title: SERVER_ERROR_LABELS.documentTitle,
};

/**
 * Where a page goes when the server cannot check anyone's session at all --
 * no valid session secret (M13 S2). Static: it reads no session, no database
 * and no configuration, so it renders whatever is wrong. The cause is in the
 * application log (`auth.misconfigured`), never on this page.
 */
export default function ServerErrorPage() {
  return (
    <StandalonePage>
      <EmptyState
        icon="⚠"
        title={<span role="heading" aria-level={1}>{SERVER_ERROR_LABELS.title}</span>}
        description={SERVER_ERROR_LABELS.description}
        actions={
          <Link href="/events" className={buttonClass({ variant: "secondary" })}>
            {SERVER_ERROR_LABELS.retry}
          </Link>
        }
      />
    </StandalonePage>
  );
}
