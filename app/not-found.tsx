import { NotFoundContent } from "@/components/layout/NotFoundContent";
import { StandalonePage } from "@/components/layout/StandalonePage";

/**
 * An address that matches no route. Outside the board's frame since M13 S2:
 * nothing about an unknown URL needs to know who is asking. A board page's
 * own `notFound()` renders `app/(board)/not-found.tsx`, inside the frame.
 */
export default function NotFound() {
  return (
    <StandalonePage>
      <NotFoundContent />
    </StandalonePage>
  );
}
