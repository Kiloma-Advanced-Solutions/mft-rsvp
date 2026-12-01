import { NotFoundContent } from "@/components/layout/NotFoundContent";

/**
 * A board page's `notFound()` -- a missing, hidden or deleted event, or a
 * member opening the create form -- renders here, inside the board's frame,
 * as it did before the route group. An address that matches no route at all
 * is `app/not-found.tsx`, outside it.
 */
export default function BoardNotFound() {
  return <NotFoundContent />;
}
