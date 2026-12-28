import { BoardFilters } from "@/components/events/BoardFilters";
import { BoardGreeting } from "@/components/events/BoardGreeting";
import { BoardSectionNav } from "@/components/events/BoardSectionNav";
import { EventBackdrop } from "@/components/events/EventBackdrop";
import { EventCard, EventGrid } from "@/components/events/EventCard";
import {
  AppLink,
  EmptyState,
  Icon,
  PageHeader,
  QueuedNavigation,
  buttonClass,
} from "@/components/ui";
import {
  BOARD_SECTIONS,
  CLEAR_FILTERS_INTENT,
  boardHref,
  parseAccess,
  parseCategory,
  parseSection,
  sectionIntent,
} from "@/lib/board";
import type { BoardSection, BoardState } from "@/lib/board";
import { hasEnded } from "@/lib/date";
import { getVisibleEventsWithContext } from "@/lib/events";
import {
  BOARD_LABELS,
  BOARD_SECTION_LABELS,
  MANAGE_LABELS,
  eventCountLabel,
  sectionJumpLabel,
} from "@/lib/labels";
import { beginPageAudit } from "@/lib/pageAudit";
import { canCreateEvent } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import type { EventWithContext } from "@/lib/types";

export const metadata = {
  /*
    `absolute` opts this page out of the root layout's "%s · לוח האירועים"
    template. The board's heading and the product's name are the same words, so
    the template would have the tab read them twice.
  */
  title: { absolute: BOARD_LABELS.title },
};

/** Ties the section's list to its heading, which only screen readers see. */
const SECTION_HEADING_ID = "board-section-heading";

/**
 * The board.
 *
 * A Server Component throughout: it resolves the viewer through
 * `getCurrentUser()`, asks `lib/events.ts` for the events that viewer is
 * allowed to see, and only then filters them and sorts them into sections.
 * Nothing the viewer may not see is ever rendered -- not a card, not a count
 * -- so nothing can be revealed by editing the query string or the DOM.
 *
 * The filters and the section live in the URL and are applied here, over the
 * already-authorised set. The filters and the section navigation are links to
 * the URLs of other board states, which `lib/board.ts` reads and writes, so no
 * board data and no filtering reach client code. Two small client pieces
 * handle navigation only: `QueuedNavigation`, around the board's controls,
 * holds a click made while an earlier one is still loading and replays it on
 * the refreshed links, so a quick second choice keeps the first; and the
 * section navigation's `<nav>` restores keyboard focus when a navigation
 * removes the link that had it -- see `BoardSectionNav`.
 */
export default async function BoardPage({ searchParams }: PageProps<"/events">) {
  // First, so a render that fails before deciding anything is audited as one.
  const audit = await beginPageAudit("board.view");
  const [viewer, query] = await Promise.all([getCurrentUser(), searchParams]);
  const visible = await getVisibleEventsWithContext(viewer);

  const state: BoardState = {
    category: parseCategory(query.category),
    access: parseAccess(query.access),
    section: parseSection(query.section),
  };
  const { category, access, section } = state;
  const filtering = category !== null || access !== null;

  const matching = visible.filter(
    ({ event }) =>
      (category === null || event.category === category) &&
      (access === null || event.access === access),
  );

  const sections = toSections(matching);
  const counts: Record<BoardSection, number> = {
    upcoming: sections.upcoming.length,
    cancelled: sections.cancelled.length,
    past: sections.past.length,
  };
  const items = sections[section];

  // The parsed state only, never the query string: each value is one of a
  // fixed set, or absent.
  const filters: Record<string, string> = {};
  if (category !== null) filters.category = category;
  if (access !== null) filters.access = access;
  audit.success({ section, filters });

  return (
    <div>
      {/* Only the board carries the illustration, and it takes no data. */}
      <EventBackdrop />

      <PageHeader
        // Above the title, which stays the page's heading. From the viewer
        // already resolved above: no lookup of its own.
        eyebrow={<BoardGreeting name={viewer.name} />}
        title={BOARD_LABELS.title}
        description={eventCountLabel(matching.length, visible.length)}
        actions={
          /*
            Only whoever may actually create one. The link is an affordance:
            `/events/new` and `POST /api/events` both authorise from the session
            on their own.
          */
          canCreateEvent(viewer) ? (
            <AppLink
              href="/events/new"
              className={buttonClass({ variant: "primary", size: "lg" })}
            >
              <Icon name="plus" />
              {MANAGE_LABELS.create}
            </AppLink>
          ) : undefined
        }
      />

      <QueuedNavigation location={boardHref(state)}>
        <BoardFilters state={state} />

        <BoardSectionNav state={state} counts={counts} />

        <section aria-labelledby={SECTION_HEADING_ID}>
          <h2 id={SECTION_HEADING_ID} className="srOnly">
            {BOARD_SECTION_LABELS[section].heading}
          </h2>

          {matching.length === 0 ? (
            <BoardEmptyState state={state} filtering={filtering} />
          ) : items.length === 0 ? (
            <SectionEmptyState
              state={state}
              filtering={filtering}
              counts={counts}
            />
          ) : (
            <EventGrid>
              {items.map(
                ({ event, hosts, attendanceCount, viewerRegistration }) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    attendanceCount={attendanceCount}
                    viewerStatus={viewerRegistration?.status ?? null}
                    hostName={hosts[0]?.name}
                  />
                ),
              )}
            </EventGrid>
          )}
        </section>
      </QueuedNavigation>
    </div>
  );
}

/**
 * The board's three sections.
 *
 * The end is the boundary, as it is for the card's "past" badge and for closing
 * registration, so an event in progress is still among the upcoming ones. All of
 * them are decided at one clock reading: an event that ends while the page is
 * being built is in exactly one section.
 */
function toSections(
  items: EventWithContext[],
): Record<BoardSection, EventWithContext[]> {
  const now = Date.now();
  // A cancelled event gets its own section rather than sitting among the ones
  // that are still going to happen or did happen. Grouping only: every
  // cancelled event the viewer may see is still here, and in one section.
  const active = items.filter(({ event }) => event.status !== "cancelled");
  const cancelled = items.filter(({ event }) => event.status === "cancelled");

  return {
    upcoming: activeSoonestFirst(active, now),
    // The two orders, one after the other: a cancellation that was still to
    // come is the one someone might have been planning around.
    cancelled: [
      ...activeSoonestFirst(cancelled, now),
      ...endedMostRecentFirst(cancelled, now),
    ],
    past: endedMostRecentFirst(active, now),
  };
}

/** Events that have not ended yet, the earliest start first. */
function activeSoonestFirst(
  items: EventWithContext[],
  now: number,
): EventWithContext[] {
  return items
    .filter(({ event }) => !hasEnded(event.endsAt, now))
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
}

/** Events that have ended, the latest start first. */
function endedMostRecentFirst(
  items: EventWithContext[],
  now: number,
): EventWithContext[] {
  return items
    .filter(({ event }) => hasEnded(event.endsAt, now))
    .sort((a, b) => b.event.startsAt.localeCompare(a.event.startsAt));
}

/**
 * A link styled as a small button, to another state of the board. `intent` is
 * its `data-nav-intent`, so a click held by `QueuedNavigation` can still be
 * replayed after the empty state it sits in has gone.
 */
function BoardLink({
  href,
  intent,
  variant,
  children,
}: {
  href: string;
  intent: string;
  variant: "secondary" | "ghost";
  children: string;
}) {
  return (
    <AppLink
      href={href}
      replace
      scroll={false}
      data-nav-intent={intent}
      className={buttonClass({ variant, size: "sm" })}
    >
      {children}
    </AppLink>
  );
}

/**
 * Nothing on the board at all, in any section. Two different dead ends, and
 * only one of them is the viewer's to fix: the filters exclude everything, or
 * there is nothing this viewer may see.
 */
function BoardEmptyState({
  state,
  filtering,
}: {
  state: BoardState;
  filtering: boolean;
}) {
  if (filtering) {
    return (
      <EmptyState
        title={BOARD_LABELS.noMatchesTitle}
        description={BOARD_LABELS.noMatchesDescription}
        actions={
          <AppLink
            href={boardHref({ ...state, category: null, access: null })}
            replace
            scroll={false}
            data-nav-intent={CLEAR_FILTERS_INTENT}
            className={buttonClass({ variant: "secondary" })}
          >
            {BOARD_LABELS.clearFilters}
          </AppLink>
        }
      />
    );
  }

  return (
    <EmptyState
      title={BOARD_LABELS.emptyTitle}
      description={BOARD_LABELS.emptyDescription}
    />
  );
}

/**
 * The selected section is empty while another is not. Under filters, the
 * matches are elsewhere: offer each section that has some, with how many, and
 * clearing the filters. Without filters, this section simply has nothing in
 * it; from cancelled or past, offer the way back to upcoming if anything is
 * there. Every offer is a section with matching events -- never one that
 * would lead to another empty page.
 */
function SectionEmptyState({
  state,
  filtering,
  counts,
}: {
  state: BoardState;
  filtering: boolean;
  counts: Record<BoardSection, number>;
}) {
  const labels = BOARD_SECTION_LABELS[state.section];

  if (filtering) {
    const others = BOARD_SECTIONS.filter(
      (other) => other !== state.section && counts[other] > 0,
    );
    return (
      <EmptyState
        title={labels.filteredEmptyTitle}
        description={BOARD_LABELS.otherSectionsMatch}
        actions={
          <>
            {others.map((other) => (
              <BoardLink
                key={other}
                href={boardHref({ ...state, section: other })}
                intent={sectionIntent(other)}
                variant="secondary"
              >
                {sectionJumpLabel(other, counts[other])}
              </BoardLink>
            ))}
            <BoardLink
              href={boardHref({ ...state, category: null, access: null })}
              intent={CLEAR_FILTERS_INTENT}
              variant="ghost"
            >
              {BOARD_LABELS.clearFilters}
            </BoardLink>
          </>
        }
      />
    );
  }

  const offersUpcoming = state.section !== "upcoming" && counts.upcoming > 0;
  return (
    <EmptyState
      title={labels.emptyTitle}
      description={labels.emptyDescription}
      actions={
        offersUpcoming ? (
          <BoardLink
            href={boardHref({ ...state, section: "upcoming" })}
            intent={sectionIntent("upcoming")}
            variant="secondary"
          >
            {BOARD_LABELS.toUpcoming}
          </BoardLink>
        ) : undefined
      }
    />
  );
}
