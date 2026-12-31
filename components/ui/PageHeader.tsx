import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { UI_LABELS } from "@/lib/labels";

import { AppLink } from "./AppLink";
import { Icon } from "./Icon";
import styles from "./PageHeader.module.css";

/** One step of a breadcrumb trail. The last step is the current page. */
export type Breadcrumb = {
  label: string;
  /** Where the step leads. Ignored on the last step, which is not a link. */
  href?: string;
};

/**
 * The top of a page: optional breadcrumbs, an optional eyebrow, the title, a
 * description, a row of meta (badges, say) under it and the page-level
 * actions. Every screen should use it so the vertical rhythm stays the same
 * across the app.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  meta,
  actions,
  centerTitle = false,
  centerGroup = false,
  breadcrumbs,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  /** Shown under the description, inside the title's column. */
  meta?: ReactNode;
  actions?: ReactNode;
  /**
   * Centres the title and the description under it on the whole header --
   * only those two; the eyebrow and the meta keep the start. The actions move
   * up to the eyebrow's line, at its end, so they never take width from the
   * title.
   */
  centerTitle?: boolean;
  /**
   * Centres the whole title group on the header -- the eyebrow, the title, the
   * description and the meta -- and leaves the actions beside it, at the end.
   * For a header whose eyebrow reads as part of the title, like the board's
   * greeting. An alternative to `centerTitle`: pass one or the other. At phone
   * width the header keeps its default layout.
   */
  centerGroup?: boolean;
  /** Where the page sits, as links back up the trail. */
  breadcrumbs?: Breadcrumb[];
  className?: string;
}) {
  return (
    <div className={cx(styles.header, className)}>
      {breadcrumbs && <Breadcrumbs steps={breadcrumbs} />}

      <div
        className={cx(
          styles.row,
          centerTitle && styles.centered,
          centerGroup && styles.centeredGroup,
        )}
      >
        <div className={styles.titleGroup}>
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          {/*
            `dir="auto"` because a title is as often an event's own name as it
            is one of our labels. The document is RTL, and an RTL paragraph
            puts an English sentence's trailing full stop at the wrong end;
            letting the element take its direction from its first strong
            character is right for either language and costs nothing when the
            content is already Hebrew.
          */}
          <h1 className={styles.title} dir="auto">
            {title}
          </h1>
          {description && (
            <p className={styles.description} dir="auto">
              {description}
            </p>
          )}
          {meta && <div className={styles.meta}>{meta}</div>}
        </div>

        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </div>
  );
}

/**
 * Where this page sits, as links back up the trail. An ordered list inside a
 * named `<nav>`, the last step marked `aria-current="page"` and not a link.
 * A step's label can be an event's own title, so each takes its own direction
 * with `dir="auto"`. The trail stays on one line: the first step and the
 * current page keep their width, and the steps between them give way and
 * truncate, with the full label in `title` -- so in edit mode the event's
 * title shortens while "the board" and "edit" stay whole. With one or two
 * steps, the current page is the one that gives way. The separator is
 * decorative. `data-breadcrumbs` is how a stylesheet outside this component
 * can tell that the page has a trail; `EventBackdrop` makes room for it.
 */
function Breadcrumbs({ steps }: { steps: Breadcrumb[] }) {
  const last = steps.length - 1;
  const flexible = (index: number) =>
    last <= 1 ? index === last : index > 0 && index < last;

  return (
    <nav
      aria-label={UI_LABELS.breadcrumbs}
      className={styles.breadcrumbs}
      data-breadcrumbs
    >
      <ol className={styles.trail}>
        {steps.map((step, index) => (
          <li
            key={index}
            className={cx(styles.step, flexible(index) && styles.stepFlexible)}
          >
            {index > 0 && (
              <Icon name="chevronLeft" size="sm" className={styles.separator} />
            )}
            {index === last || !step.href ? (
              <span
                className={styles.current}
                aria-current={index === last ? "page" : undefined}
                dir="auto"
                title={step.label}
              >
                {step.label}
              </span>
            ) : (
              <AppLink
                href={step.href}
                className={styles.crumb}
                dir="auto"
                title={step.label}
              >
                {step.label}
              </AppLink>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
