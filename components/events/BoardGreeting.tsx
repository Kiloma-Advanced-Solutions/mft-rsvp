import { partOfDay } from "@/lib/date";
import { GREETING_LABELS } from "@/lib/labels";
import { firstWordOf } from "@/lib/userDisplay";

import styles from "./BoardGreeting.module.css";

/**
 * The board's greeting: the part of the day in Jerusalem and the signed-in
 * person's first name -- "ערב טוב, ירדן". It sits in the page header's eyebrow
 * line, above the board's title, which stays the page's heading.
 *
 * A Server Component that reads the clock as it renders, so it is current on
 * every load and on every filter or section change, which re-render the board
 * on the server. A page left open past a boundary keeps its greeting until
 * then: there is no timer, and nothing about it reaches client code.
 *
 * The name is the session's display name, already resolved for the page, so
 * there is no lookup. It is isolated with `<bdi>`: a Latin name inside the
 * Hebrew sentence keeps the comma where the sentence puts it.
 */
export function BoardGreeting({ name }: { name: string }) {
  const firstName = firstWordOf(name);

  return (
    <span className={styles.greeting}>
      {GREETING_LABELS[partOfDay()]}
      {firstName !== "" && (
        <>
          , <bdi>{firstName}</bdi>
        </>
      )}
    </span>
  );
}
