"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Avatar, Checkbox, Field, Input, useHeightTransition } from "@/components/ui";
import { RequestError, fetchJson } from "@/lib/api";
import { cx } from "@/lib/cx";
import { PEOPLE_SEARCH_LABELS } from "@/lib/labels";
import type { PeopleSearchResult, PersonResult, SearchPurpose } from "@/lib/types";

import styles from "./PeopleSearch.module.css";

/**
 * The People search inside the invite and share dialogs (M13 S5).
 *
 * The host types the beginning of a name or username -- one character is
 * enough; after a 250 ms pause the server is asked (`POST
 * /api/events/[id]/people`, the text in the body, never in a URL) and answers
 * with at most five people it would accept for this purpose. An empty or
 * all-whitespace field asks nothing. The browser never holds a directory: only
 * what the last search returned, and whoever has been ticked.
 *
 * Ticks outlive searches. The dialog keeps the ticked people in its own state,
 * shown above the results, so typing a new search never drops anyone; the
 * results leave out whoever is already ticked.
 *
 * A stale answer never wins: every new search -- and closing the dialog --
 * aborts the request before it, and an answer is used only if it is for the
 * text in the field now. While the next one is on its way the last answer
 * stays on screen as it was; only a search still unanswered after 400 ms
 * dims it, or says "searching" where there was nothing (`SLOW_MS`), so a quick
 * answer replaces the last one without a flicker. Emptying the field forgets
 * the last answer. An expired session reloads the page (`fetchJson`).
 *
 * Motion, all from the project's own patterns and timing tokens, and all
 * instant under reduced motion (the global rule):
 *
 * - a person who was not in the last answer fades in (the menu's short
 *   fade-and-rise); whoever stays keeps their row and does not move or
 *   animate again -- rows are keyed by person -- and whoever leaves goes at
 *   once, as everywhere in the product;
 * - a note fades in when it appears or its words change;
 * - the results area keeps the height of five rows, so typing does not move
 *   the dialog. When a long name or a two-line note needs more, it slides
 *   taller once and stays that tall while the dialog is open;
 * - the ticked people sit in an area that slides open, grows and shrinks as
 *   people are ticked and unticked (`useHeightTransition`, the event form's),
 *   up to about three rows, and scrolls inside itself after that, bringing the
 *   newly ticked person into view. There is no limit on how many are ticked.
 *
 * A person ticked or unticked from the keyboard keeps the focus: it follows
 * them to their row in the other list, or goes back to the field when they
 * are in neither.
 *
 * Nothing here decides who may be invited or emailed: the route that acts on
 * each person asks every question again.
 */

// The server's `SEARCH_QUERY_MIN` and `SEARCH_QUERY_MAX` (`lib/people.ts`,
// server only), counted the same way: characters, after trimming.
const MIN = 1;
const MAX = 50;
const DEBOUNCE_MS = 250;
/** How long a search may take before the last answer is dimmed. Does not delay the request. */
const SLOW_MS = 400;

/** A stable key for a person, whichever way they are identified. */
export function personKey(person: PersonResult): string {
  return person.userId !== undefined ? `user:${person.userId}` : `username:${(person.username ?? "").toLowerCase()}`;
}

/**
 * The request that acts on one person: by id in the path for a development
 * fixture; for an employee, the by-username route with the username in the
 * JSON body, never in the URL, where access logs keep it (C1, S5 follow-up).
 * `kind` is the collection under the event.
 */
export function personRequest(
  eventId: string,
  kind: "invitations" | "share-emails",
  person: PersonResult,
): { path: string; init: RequestInit } {
  return person.userId !== undefined
    ? { path: `/api/events/${eventId}/${kind}/${person.userId}`, init: { method: "POST" } }
    : {
        path: `/api/events/${eventId}/${kind}/by-username`,
        init: { method: "POST", body: JSON.stringify({ username: person.username ?? "" }) },
      };
}

/** One answer, and the `refresh` round it was asked in. */
type Answer = { key: string; refresh: number; result?: PeopleSearchResult; message?: string };

type SearchState =
  | { status: "idle" }
  /**
   * Asked, not yet answered. `previous` is the last answer, shown as it was
   * until this one arrives; `slow` once it has taken `SLOW_MS`.
   */
  | { status: "loading"; previous: Answer | null; slow: boolean }
  | { status: "answered"; answer: Answer };

/**
 * The search for `query`, debounced and cancellable. `refresh` is bumped by the
 * dialog after a batch, so the results are asked for again.
 */
function usePeopleSearch(eventId: string, purpose: SearchPurpose, query: string, refresh: number): SearchState {
  const q = query.trim();
  const length = [...q].length;
  const ready = length >= MIN && length <= MAX;
  const key = `${purpose}\n${refresh}\n${q}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [slowKey, setSlowKey] = useState<string | null>(null);

  // An emptied field forgets the last answer, so the next search does not
  // briefly bring back results for text that is no longer there. (React's
  // pattern for adjusting state to a change seen while rendering.)
  if (!ready && answer !== null) setAnswer(null);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchJson<PeopleSearchResult>(`/api/events/${eventId}/people`, {
        method: "POST",
        body: JSON.stringify({ q, purpose }),
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted) setAnswer({ key, refresh, result });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          // The server's own fixed words for a refusal it decided (a closed
          // list, say); anything else -- the network -- the generic one.
          const message =
            error instanceof RequestError && error.status < 500 ? error.message : PEOPLE_SEARCH_LABELS.failed;
          setAnswer({ key, refresh, message });
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [eventId, purpose, q, ready, key, refresh]);

  // A clock of its own, from the moment the text changed: it never holds the
  // request back, and a new text, an emptied field or closing the dialog
  // clears it. Firing after the answer has come changes nothing -- `slow`
  // only means anything while this very text is unanswered.
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setSlowKey(key), SLOW_MS);
    return () => clearTimeout(timer);
  }, [ready, key]);

  // Nothing typed asks nothing. Longer than the field allows cannot be typed
  // (`maxLength`); it would ask nothing either.
  if (!ready) return { status: "idle" };
  if (answer?.key !== key) return { status: "loading", previous: answer, slow: slowKey === key };
  return { status: "answered", answer };
}

/**
 * What one answer shows: the people not already ticked, and the one line under
 * them. A cut-off search is never presented as "nobody matches", and a search
 * whose every result is already ticked says so -- the server does not know the
 * ticks, so there may be more to find.
 *
 * `outdated` is who to leave out because the answer predates them: people a
 * batch has just reached, shown in an answer asked before it, while the search
 * asked again is on its way. Leaving them out says nothing about the rest of
 * the answer, so it adds no note.
 */
function viewOf(
  answer: Answer | null,
  ticked: ReadonlySet<string>,
  outdated: ReadonlySet<string>,
): { people: PersonResult[]; note: string | null } {
  if (answer === null) return { people: [], note: null };
  if (!answer.result) return { people: [], note: answer.message ?? PEOPLE_SEARCH_LABELS.failed };
  const unticked = answer.result.people.filter((person) => !ticked.has(personKey(person)));
  const people = unticked.filter((person) => !outdated.has(personKey(person)));
  if (answer.result.incomplete) return { people, note: PEOPLE_SEARCH_LABELS.incomplete };
  if (answer.result.people.length === 0) return { people, note: PEOPLE_SEARCH_LABELS.noMatches };
  return { people, note: unticked.length === 0 ? PEOPLE_SEARCH_LABELS.allSelected : null };
}

const NOBODY: ReadonlySet<string> = new Set();

function PersonCheckbox({
  person,
  checked,
  disabled,
  onChange,
}: {
  person: PersonResult;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean, focused: boolean) => void;
}) {
  return (
    <Checkbox
      // Mounted once per person per list, so the entrance plays when someone
      // arrives and never again while they stay.
      className={styles.enter}
      checked={checked}
      onChange={(event) => onChange(event.target.checked, event.target === document.activeElement)}
      disabled={disabled}
      data-person={personKey(person)}
      label={
        <span className={styles.person}>
          <Avatar user={person} size="xs" />
          <span dir="auto">{person.name}</span>
        </span>
      }
    />
  );
}

/**
 * The field, the ticked people and the results. The dialog owns the ticks
 * (`selected`, in the order they were ticked) and the text (`query`), so it can
 * clear the text on closing and send the ticks.
 */
export function PeopleSearch({
  eventId,
  purpose,
  query,
  onQueryChange,
  selected,
  onToggle,
  disabled,
  refresh,
  reached = NOBODY,
  label,
}: {
  eventId: string;
  purpose: SearchPurpose;
  query: string;
  onQueryChange: (query: string) => void;
  selected: PersonResult[];
  onToggle: (person: PersonResult, checked: boolean) => void;
  disabled: boolean;
  refresh: number;
  /**
   * Keys (`personKey`) of the people the dialog's batches have reached since
   * it opened. Left out only of an answer asked before the latest `refresh` --
   * the one still on screen while the search asked again is on its way -- so
   * an answer asked since is always the server's word as it is.
   */
  reached?: ReadonlySet<string>;
  /** The accessible name of the results group. */
  label: string;
}) {
  const search = usePeopleSearch(eventId, purpose, query, refresh);
  const ticked = new Set(selected.map(personKey));
  const loading = search.status === "loading";
  const slow = loading && search.slow;
  const shown = search.status === "answered" ? search.answer : search.status === "loading" ? search.previous : null;
  const view = viewOf(shown, ticked, shown !== null && shown.refresh < refresh ? reached : NOBODY);
  const people = view.people;
  // A slow search with nothing to dim says so; otherwise the last line stays.
  const note = slow && people.length === 0 ? PEOPLE_SEARCH_LABELS.searching : view.note;

  const rootRef = useRef<HTMLDivElement>(null);

  // The ticked people's area slides to its new height whatever changed it --
  // a tick here, or the dialog dropping whoever a batch reached.
  const [selectedRef] = useHeightTransition(selected.map(personKey).join("\n"), { automatic: true });
  const scrollerRef = useRef<HTMLDivElement>(null);
  const selectedCount = useRef(selected.length);
  useEffect(() => {
    const scroller = scrollerRef.current;
    const added = selected.length > selectedCount.current;
    selectedCount.current = selected.length;
    if (!added || !scroller) return;
    // The newly ticked person is the last row; past three rows it would be
    // out of sight in the area's own scroll.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [selected.length]);

  // The results area: five rows high at least; taller once, smoothly, if a
  // long name or a two-line note needs it, and never shorter again while the
  // dialog is open, so it does not grow and shrink under the host's typing.
  const [resultsRef] = useHeightTransition(`${people.map(personKey).join("\n")}\n${note ?? ""}`, { automatic: true });
  const contentRef = useRef<HTMLDivElement>(null);
  const reserved = useRef<number | null>(null);
  useLayoutEffect(() => {
    const area = resultsRef.current;
    const content = contentRef.current;
    if (!area || !content) return;
    const style = getComputedStyle(area);
    reserved.current ??= parseFloat(style.minHeight) || 0;
    // The area's own padding counts: its box is border-box, like everything.
    const needed = content.getBoundingClientRect().height + (parseFloat(style.paddingBottom) || 0);
    if (needed > reserved.current) {
      reserved.current = needed;
      area.style.minHeight = `${needed}px`;
    }
  });

  // Keyboard focus follows the person just ticked or unticked (see above).
  const focusAfter = useRef<string | null>(null);
  useLayoutEffect(() => {
    const key = focusAfter.current;
    focusAfter.current = null;
    const root = rootRef.current;
    if (key === null || !root) return;
    const target =
      [...root.querySelectorAll<HTMLInputElement>("input[data-person]")].find((input) => input.dataset.person === key) ??
      root.querySelector<HTMLInputElement>("input:not([type=checkbox])");
    target?.focus();
  });

  function toggle(person: PersonResult, checked: boolean, focused: boolean) {
    if (focused) focusAfter.current = personKey(person);
    onToggle(person, checked);
  }

  return (
    <div ref={rootRef} className={styles.search}>
      <div className={styles.field}>
        <Field label={PEOPLE_SEARCH_LABELS.fieldLabel}>
          {/*
            A plain text field rather than `type="search"`: in a search field
            the browser spends the first Escape clearing the text, so it would
            take two to close the dialog. No `dir="auto"`: it is a query, and an
            empty `auto` field would put the Hebrew placeholder on the left.
          */}
          <Input
            value={query}
            maxLength={MAX}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={PEOPLE_SEARCH_LABELS.placeholder}
          />
        </Field>
      </div>

      {/*
        Always in the page, empty -- and so no height -- until someone is
        ticked: the area slides open, then grows and shrinks with the ticks.
      */}
      <div ref={selectedRef} className={styles.selectedArea}>
        {selected.length > 0 && (
          <div className={styles.selectedGroup}>
            <p className={styles.heading}>{PEOPLE_SEARCH_LABELS.selected}</p>
            <div ref={scrollerRef} className={styles.selectedScroller}>
              <div className={styles.list} role="group" aria-label={PEOPLE_SEARCH_LABELS.selected}>
                {selected.map((person) => (
                  <PersonCheckbox
                    key={personKey(person)}
                    person={person}
                    checked
                    disabled={disabled}
                    onChange={(checked, focused) => toggle(person, checked, focused)}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/*
        The people are outside the live region and only the short note inside
        it, so a screen reader hears "nobody matches" rather than the whole
        list again.
      */}
      <div ref={resultsRef} className={styles.results} aria-busy={loading}>
        <div ref={contentRef} className={styles.resultsContent} data-stale={slow ? "" : undefined}>
          {people.length > 0 && (
            <div className={styles.list} role="group" aria-label={label}>
              {people.map((person) => (
                <PersonCheckbox
                  key={personKey(person)}
                  person={person}
                  checked={false}
                  disabled={disabled}
                  onChange={(checked, focused) => toggle(person, checked, focused)}
                />
              ))}
            </div>
          )}
          <div aria-live="polite">
            {note && (
              // Keyed by its words, so a new message fades in.
              <p key={note} className={cx(styles.note, styles.enter)}>
                {note}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
