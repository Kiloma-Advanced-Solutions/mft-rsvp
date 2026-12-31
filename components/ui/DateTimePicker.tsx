"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import {
  addDays,
  addMonths,
  formatDay,
  formatFullDay,
  formatMonth,
  formatWeekday,
  monthWeeks,
  parseTypedTime,
  toDateTimeValue,
  weekdayOf,
} from "@/lib/calendar";
import type { DateTimeEntry } from "@/lib/calendar";
import { cx } from "@/lib/cx";
import { fromDateTimeLocalValue, toDayKey } from "@/lib/date";
import { DATE_TIME_LABELS } from "@/lib/labels";

import fieldStyles from "./Field.module.css";
import { Icon } from "./Icon";
import styles from "./DateTimePicker.module.css";

/**
 * A date and a time as one form value: a day chosen in a calendar, and a time
 * typed as HH:mm or taken from a list of quarter hours. Any minute can be
 * typed; the list only suggests.
 *
 * It submits what an `<input type="datetime-local">` would: a hidden input under
 * `name` holds "2026-12-31T14:30", or nothing while either half is missing or is
 * not a time. The value belongs to whoever renders it, and comes back exactly as
 * given until something is chosen or typed, which is what lets the form
 * recognise a date nobody changed. What is shown, 31/12/2026, is never submitted.
 *
 * It knows no rule about dates. It offers only what is later than `after`, but
 * never changes or clears a value because of it, and any time can still be
 * typed; saying what is wrong is the form's.
 *
 * It holds a button and a text box, so put it in a `Field` with `group="fields"`.
 */
export function DateTimePicker({
  name,
  value,
  onChange,
  onSettle,
  after,
  disabled = false,
  invalid = false,
  describedBy,
}: {
  name: string;
  value: DateTimeEntry;
  /** Each keystroke in the time, which may not be a time yet. */
  onChange: (value: DateTimeEntry) => void;
  /** A finished change: a day or time chosen, or typing that was left. */
  onSettle: (value: DateTimeEntry) => void;
  /**
   * The moment, as an ISO timestamp, that a choice has to be later than. Asked
   * each time a popup opens, so it can read the clock without the server's
   * markup ever carrying it.
   */
  after?: () => string;
  disabled?: boolean;
  invalid?: boolean;
  /** The id of the field's hint or error. */
  describedBy?: string;
}) {
  const { day, time } = value;
  const [open, setOpen] = useState<"calendar" | "times" | null>(null);
  /** The suggestion the arrow keys are on; `null` until one is pressed. */
  const [suggestion, setSuggestion] = useState<number | null>(null);
  /** For each quarter hour, whether it may be chosen; set as the list opens. */
  const [offered, setOffered] = useState<boolean[]>([]);

  const rootRef = useRef<HTMLDivElement>(null);
  const dayButtonRef = useRef<HTMLButtonElement>(null);
  /** Typed since the last time the value settled. */
  const typing = useRef(false);
  const listId = useId();

  const parsedTime = parseTypedTime(time);
  // A time that is not one is the time's fault alone, and the day looks right.
  const dayInvalid = invalid && (time.trim() === "" || parsedTime !== null);

  useEffect(() => {
    if (open === null) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function closeCalendar() {
    setOpen(null);
    dayButtonRef.current?.focus();
  }

  function openTimes() {
    setSuggestion(null);
    if (open === "times") return;
    setOffered(offeredTimes(day, after?.()));
    setOpen("times");
  }

  function settle(next: DateTimeEntry) {
    typing.current = false;
    onSettle(next);
  }

  function chooseTime(chosen: string) {
    settle({ day, time: chosen });
    setOpen(null);
  }

  /** Tidies "930" into "09:30"; what is not a time stays as typed. */
  function settleTyping() {
    if (typing.current) settle({ day, time: parsedTime ?? time });
  }

  function onTimeKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        if (open !== "times") {
          openTimes();
          break;
        }
        const step = event.key === "ArrowDown" ? 1 : -1;
        setSuggestion(
          nextOffered(
            offered,
            suggestion === null
              ? suggestionBeside(time, step)
              : wrapSuggestion(suggestion + step),
            step,
          ),
        );
        break;
      }
      case "Enter":
        // With the list open Enter answers it; closed, it submits the form, as
        // in any other field. Only a suggestion the arrows are on is taken:
        // what was typed is never swapped for the nearest one.
        if (open === "times") {
          event.preventDefault();
          if (suggestion !== null) chooseTime(QUARTER_HOURS[suggestion]);
          else setOpen(null);
        }
        if (suggestion === null || open !== "times") settleTyping();
        break;
    }
  }

  return (
    <div
      ref={rootRef}
      className={styles.root}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || open === null) return;
        event.preventDefault();
        if (open === "calendar") closeCalendar();
        else setOpen(null);
      }}
      onBlur={(event) => {
        // Focus moved to another control. A press on nothing focusable has no
        // `relatedTarget`, and is the pointer listener's to judge.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) setOpen(null);
      }}
    >
      <input
        type="hidden"
        name={name}
        value={toDateTimeValue(value)}
        disabled={disabled}
      />

      <button
        ref={dayButtonRef}
        type="button"
        className={cx(
          fieldStyles.control,
          fieldStyles.input,
          styles.dayButton,
          open === "calendar" && styles.active,
          dayInvalid && styles.invalid,
        )}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open === "calendar"}
        aria-label={
          day === ""
            ? DATE_TIME_LABELS.chooseDate
            : `${DATE_TIME_LABELS.date}: ${formatFullDay(day)}`
        }
        aria-describedby={describedBy}
        onClick={() => setOpen(open === "calendar" ? null : "calendar")}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          setOpen("calendar");
        }}
      >
        <span className={cx(styles.dayText, day === "" && styles.placeholder)}>
          {day === "" ? (
            DATE_TIME_LABELS.chooseDate
          ) : (
            <>
              <span className={styles.dayName}>{formatWeekday(day)}, </span>
              {formatDay(day)}
            </>
          )}
        </span>
        <Icon name="calendar" className={styles.icon} />
      </button>

      {/* Straight after its button, so Tab goes from the calendar to the time. */}
      {open === "calendar" && (
        <Calendar
          selected={day}
          after={after}
          onChoose={(chosen) => {
            settle({ day: chosen, time });
            closeCalendar();
          }}
        />
      )}

      <span className={styles.time}>
        <input
          type="text"
          role="combobox"
          inputMode="numeric"
          autoComplete="off"
          maxLength={5}
          placeholder={DATE_TIME_LABELS.timePlaceholder}
          className={cx(fieldStyles.control, fieldStyles.input, styles.timeInput)}
          value={time}
          disabled={disabled}
          aria-label={DATE_TIME_LABELS.time}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-expanded={open === "times"}
          aria-controls={open === "times" ? listId : undefined}
          aria-activedescendant={
            open === "times" && suggestion !== null
              ? `${listId}-${suggestion}`
              : undefined
          }
          onFocus={() => setOpen(null)}
          onClick={(event) => {
            // The first click selects a time already there, so typing replaces
            // it; a second one places the caret, to change a digit.
            if (open !== "times") event.currentTarget.select();
            openTimes();
          }}
          onChange={(event) => {
            typing.current = true;
            onChange({ day, time: event.target.value });
            openTimes();
          }}
          onBlur={() => {
            setOpen(null);
            settleTyping();
          }}
          onKeyDown={onTimeKeyDown}
        />
        <Icon name="clock" className={styles.icon} />
      </span>

      {open === "times" && (
        <TimeList
          id={listId}
          typed={time}
          chosen={parsedTime}
          offered={offered}
          suggestion={suggestion}
          onChoose={chooseTime}
        />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- calendar */

/**
 * One month, and the way to the others. Mounted only while it is open, so the
 * month being looked at is its own state and is forgotten on closing; the
 * picker hears only about a day that was chosen.
 *
 * One day at a time is a tab stop, and the keys move it as the ARIA date grid
 * has it: Left and Right a day, Up and Down a week, Home and End the week's
 * ends, Page Up and Page Down a month, with Shift a year. The interface is
 * right to left, so Left is the next day -- the one drawn there.
 */
function Calendar({
  selected,
  after,
  onChoose,
}: {
  selected: string;
  after?: () => string;
  onChoose: (day: string) => void;
}) {
  // Read once, on opening. Jerusalem's today, wherever the browser is.
  const [today] = useState(() => toDayKey(new Date().toISOString()));
  const [first] = useState(() => firstDayAfter(after?.()));
  // The chosen day, unless it can no longer be chosen: then where to go instead.
  const [cursor, setCursor] = useState(() => {
    if (selected !== "" && selected >= first) return selected;
    return today >= first ? today : first;
  });

  const popupRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLButtonElement>(null);
  /** Set on opening and by the keys; the month buttons keep their own focus. */
  const takesFocus = useRef(true);
  const monthId = useId();

  useEffect(() => {
    if (!takesFocus.current) return;
    takesFocus.current = false;
    cursorRef.current?.focus({ preventScroll: true });
  }, [cursor]);

  // A longer month can make it taller, so it is brought back into view then too.
  const month = cursor.slice(0, 7);
  useEffect(() => {
    popupRef.current?.scrollIntoView({ block: "nearest" });
  }, [month]);

  function onGridKeyDown(event: KeyboardEvent) {
    const next = dayForKey(event, cursor);
    if (next === null) return;
    event.preventDefault();
    if (next === cursor) return;
    takesFocus.current = true;
    setCursor(next);
  }

  return (
    <div
      ref={popupRef}
      role="dialog"
      aria-label={DATE_TIME_LABELS.chooseDate}
      className={cx(styles.popup, styles.calendar)}
    >
      <div className={styles.calendarHeader}>
        <span id={monthId} className={styles.month} aria-live="polite">
          {formatMonth(cursor)}
        </span>
        <span className={styles.monthButtons}>
          {MONTH_BUTTONS.map(({ label, icon, months }) => (
            <button
              key={label}
              type="button"
              className={styles.monthButton}
              aria-label={label}
              title={label}
              onClick={() => setCursor(addMonths(cursor, months))}
            >
              <Icon name={icon} />
            </button>
          ))}
        </span>
      </div>

      <div
        role="grid"
        aria-labelledby={monthId}
        className={styles.weeks}
        onKeyDown={onGridKeyDown}
      >
        <div role="row" className={styles.week}>
          {DATE_TIME_LABELS.weekdays.map(({ short, long }) => (
            <span
              key={long}
              role="columnheader"
              aria-label={long}
              className={styles.weekday}
            >
              {short}
            </span>
          ))}
        </div>
        {monthWeeks(cursor).map((week, index) => (
          <div key={index} role="row" className={styles.week}>
            {week.map((day, weekday) => {
              if (day === null) return <span key={weekday} role="gridcell" />;
              const unavailable = day < first;
              return (
                <button
                  key={day}
                  ref={day === cursor ? cursorRef : undefined}
                  type="button"
                  role="gridcell"
                  className={cx(
                    styles.day,
                    day === today && styles.today,
                    day === selected && styles.selected,
                  )}
                  tabIndex={day === cursor ? 0 : -1}
                  aria-label={formatFullDay(day)}
                  aria-selected={day === selected}
                  aria-current={day === today ? "date" : undefined}
                  // Still reachable by key, so the way past it stays open.
                  aria-disabled={unavailable || undefined}
                  onClick={() => {
                    if (!unavailable) onChoose(day);
                  }}
                >
                  {Number(day.slice(8))}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The first day with a minute later than this, or "" when any day will do. */
function firstDayAfter(after: string | undefined): string {
  if (after === undefined) return "";
  return toDayKey(new Date(Date.parse(after) + 60_000).toISOString());
}

/** Backwards first: on the right, pointing right, in a right-to-left row. */
const MONTH_BUTTONS = [
  { label: DATE_TIME_LABELS.previousYear, icon: "chevronsRight", months: -12 },
  { label: DATE_TIME_LABELS.previousMonth, icon: "chevronRight", months: -1 },
  { label: DATE_TIME_LABELS.nextMonth, icon: "chevronLeft", months: 1 },
  { label: DATE_TIME_LABELS.nextYear, icon: "chevronsLeft", months: 12 },
] as const;

/** The day a key moves to, or `null` for a key that is not the grid's. */
function dayForKey(event: KeyboardEvent, day: string): string | null {
  const months = event.shiftKey ? 12 : 1;
  switch (event.key) {
    case "ArrowLeft":
      return addDays(day, 1);
    case "ArrowRight":
      return addDays(day, -1);
    case "ArrowDown":
      return addDays(day, 7);
    case "ArrowUp":
      return addDays(day, -7);
    case "Home":
      return addDays(day, -weekdayOf(day));
    case "End":
      return addDays(day, 6 - weekdayOf(day));
    case "PageDown":
      return addMonths(day, months);
    case "PageUp":
      return addMonths(day, -months);
    default:
      return null;
  }
}

/* ------------------------------------------------------------------- times */

/**
 * The quarter hours, under the text box, which keeps the focus throughout. It
 * opens scrolled to the hour that is typed, or to the morning, and past what is
 * not on offer.
 */
function TimeList({
  id,
  typed,
  chosen,
  offered,
  suggestion,
  onChoose,
}: {
  id: string;
  typed: string;
  chosen: string | null;
  offered: boolean[];
  suggestion: number | null;
  onChoose: (time: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const nearest = quarterFor(typed);
  const shown = suggestion ?? nextOffered(offered, nearest, 1) ?? nearest;

  useEffect(() => {
    listRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

  // The list's own scroll only: `scrollIntoView` would move the page as well.
  useEffect(() => {
    const list = listRef.current;
    const option = list?.children[shown];
    if (!list || !(option instanceof HTMLElement)) return;
    list.scrollTop =
      option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
  }, [shown]);

  return (
    <div
      ref={listRef}
      id={id}
      role="listbox"
      aria-label={DATE_TIME_LABELS.time}
      className={cx(styles.popup, styles.times)}
      // Out of the tab order, where a browser would put a scrolling box.
      tabIndex={-1}
      // Pressing here, the scrollbar included, leaves focus in the text box.
      onMouseDown={(event) => event.preventDefault()}
    >
      {QUARTER_HOURS.map((quarter, index) => (
        <div
          key={quarter}
          id={`${id}-${index}`}
          role="option"
          aria-selected={quarter === chosen}
          className={cx(
            styles.option,
            index === suggestion && styles.optionActive,
          )}
          aria-disabled={!offered[index] || undefined}
          onClick={() => {
            if (offered[index]) onChoose(quarter);
          }}
        >
          {quarter}
        </div>
      ))}
    </div>
  );
}

/** "00:00", "00:15" … "23:45". */
const QUARTER_HOURS = Array.from({ length: 96 }, (_, index) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(index / 4))}:${pad((index % 4) * 15)}`;
});

/**
 * Whether each quarter hour of a day is later than `after`. Compared as
 * instants, so the night the clocks change is judged as a save would judge it.
 */
function offeredTimes(day: string, after: string | undefined): boolean[] {
  return QUARTER_HOURS.map(
    (quarter) =>
      day === "" ||
      after === undefined ||
      Date.parse(fromDateTimeLocalValue(`${day}T${quarter}`)) >
        Date.parse(after),
  );
}

/** `from`, or the first quarter hour on offer past it; `null` when none is. */
function nextOffered(
  offered: boolean[],
  from: number,
  step: 1 | -1,
): number | null {
  for (let moved = 0; moved < QUARTER_HOURS.length; moved += 1) {
    const index = wrapSuggestion(from + moved * step);
    if (offered[index]) return index;
  }
  return null;
}

/** 09:00, where the list opens with nothing typed. */
const MORNING = 36;

/** The quarter hour that what is typed falls in; for half a time, its hour. */
function quarterFor(typed: string): number {
  const time = parseTypedTime(typed);
  if (time !== null) {
    return Number(time.slice(0, 2)) * 4 + Math.floor(Number(time.slice(3)) / 15);
  }
  const hour = /^\d{1,2}/.exec(typed.trim());
  return hour && Number(hour[0]) < 24 ? Number(hour[0]) * 4 : MORNING;
}

/** Where the first arrow key lands: the next quarter hour, or the one before. */
function suggestionBeside(typed: string, step: 1 | -1): number {
  const quarter = quarterFor(typed);
  const time = parseTypedTime(typed);
  if (time === null) return quarter;
  const between = time !== QUARTER_HOURS[quarter];
  return wrapSuggestion(step === -1 && between ? quarter : quarter + step);
}

function wrapSuggestion(index: number): number {
  return (index + QUARTER_HOURS.length) % QUARTER_HOURS.length;
}
