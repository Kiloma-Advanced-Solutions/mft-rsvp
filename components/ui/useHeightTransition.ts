"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Slides an element's height from what it was to what it is after `key`
 * changes, so the card does not jump when a choice swaps the content under it:
 * the event form's location fields, the number box behind "no limit", the
 * people ticked in the invite and share dialogs.
 *
 * Put the returned ref on the element, and call the returned `measure` just
 * before the change -- in the handler, while the old content is still on
 * screen. After React has rendered the new content, the element is set to the
 * old height and transitioned to the new one, clipped while it moves, and then
 * given back its natural height: an inline height is never left behind, so
 * errors, wrapping and resizes go on reshaping it as before. A change
 * mid-slide starts from the height on screen. The content itself is swapped at
 * once, as it always was, so nothing is kept mounted for the animation's sake.
 * With reduced motion the global rule makes the transition instant.
 *
 * `automatic` is for content that changes from more places than one handler
 * -- a selection a dialog also trims after a batch. The element's height is
 * then watched as it is drawn (`ResizeObserver`), and a change of `key` slides
 * from the last height drawn whenever `measure` was not called. Without it,
 * the hook is exactly the event form's: only a measured change slides.
 *
 * The element needs `transition: height …` in its CSS, and `overflow: hidden`
 * while `data-resizing` is set.
 *
 * Moved here unchanged from `components/events/EventForm.tsx` (M13 S5), where
 * it was written for the location type's fields.
 */
export function useHeightTransition(
  key: unknown,
  { automatic = false }: { automatic?: boolean } = {},
) {
  const ref = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  // The height last drawn, for `automatic`; kept current by the observer,
  // which reports a change only after the layout effect below has run.
  const drawn = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!automatic || !element || typeof ResizeObserver === "undefined") return;
    drawn.current = element.getBoundingClientRect().height;
    const observer = new ResizeObserver(() => {
      drawn.current = element.getBoundingClientRect().height;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [automatic]);

  useLayoutEffect(() => {
    const element = ref.current;
    const start = from.current ?? (automatic ? drawn.current : null);
    from.current = null;
    if (!element || start === null) return;

    element.style.height = "";
    const end = element.getBoundingClientRect().height;
    if (Math.abs(end - start) < 0.5) {
      delete element.dataset.resizing;
      return;
    }

    element.dataset.resizing = "";
    element.style.height = `${start}px`;
    // Commit the old height before asking for the new one, or there is no
    // change for the transition to animate.
    void element.offsetHeight;
    element.style.height = `${end}px`;

    const sliding = () =>
      element
        .getAnimations()
        .some(
          (animation) =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === "height",
        );
    const finish = (event: TransitionEvent) => {
      if (event.target !== element || event.propertyName !== "height") return;
      // A cancel can be the earlier slide's, which this one replaced and
      // which is reported only now; this one is still running then.
      if (event.type === "transitioncancel" && sliding()) return;
      element.style.height = "";
      delete element.dataset.resizing;
      element.removeEventListener("transitionend", finish);
      element.removeEventListener("transitioncancel", finish);
    };
    element.addEventListener("transitionend", finish);
    element.addEventListener("transitioncancel", finish);
    return () => {
      element.removeEventListener("transitionend", finish);
      element.removeEventListener("transitioncancel", finish);
    };
    // `automatic` is fixed for an element's life; in practice only `key`
    // changes, and only a change of `key` starts a slide.
  }, [key, automatic]);

  function measure() {
    from.current = ref.current?.getBoundingClientRect().height ?? null;
  }

  return [ref, measure] as const;
}
