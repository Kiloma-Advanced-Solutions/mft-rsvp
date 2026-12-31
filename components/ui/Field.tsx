import type {
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from "react";

import { cx } from "@/lib/cx";
import { UI_LABELS } from "@/lib/labels";

import styles from "./Field.module.css";

/**
 * Form building blocks.
 *
 * `Field` renders as a `<label>` wrapping its control, so the label is
 * associated implicitly and there are no ids to keep in sync. That also keeps
 * every one of these usable from a Server Component — none of them ships a
 * client boundary or a hook.
 *
 *   <Field label="Title" required error={errors.title}>
 *     <Input name="title" defaultValue={event.title} />
 *   </Field>
 *
 * A group of radios cannot sit in a `<label>`, which names one control. With
 * `group` the field is a `<fieldset>` instead and its label the `<legend>`,
 * which is what names a set of choices. The fieldset is also the set's
 * `radiogroup`, so the group the legend names is the one that carries
 * `aria-invalid` while there is an error -- a separate radiogroup inside it
 * would have no name of its own. The hint and the error are then outside any
 * label, so give the field a `messageId` and point the choices'
 * `aria-describedby` at it.
 *
 * A value made of several controls -- a date and its time -- cannot sit in a
 * `<label>` either. `group="fields"` is the same fieldset without the radios'
 * role: the legend names the group, and the controls carry `aria-invalid`. Its
 * message line is always there, blank when there is nothing to say: such a value
 * is judged as focus leaves it, which is while the mouse is being pressed on
 * something else, and a line that came or went then would move that thing out
 * from under the press and lose the click.
 */
type FieldProps = {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  /** Renders an "Optional" marker instead of the required asterisk. */
  optional?: boolean;
  /**
   * More than one control: a fieldset with a legend. `true` for a set of
   * radios, `"fields"` for controls that make up one value.
   */
  group?: boolean | "fields";
  /** The id of whichever of the hint and the error is showing. */
  messageId?: string;
  className?: string;
};

export function Field({
  label,
  children,
  hint,
  error,
  required = false,
  optional = false,
  group = false,
  messageId,
  className,
}: FieldProps) {
  const Root = group ? "fieldset" : "label";
  const LabelRow = group ? "legend" : "span";

  return (
    <Root
      className={cx(styles.field, group && styles.group, className)}
      role={group === true ? "radiogroup" : undefined}
      aria-invalid={group === true && error ? true : undefined}
    >
      <LabelRow className={styles.labelRow}>
        <span className={styles.label}>
          {label}
          {required && (
            <span className={styles.required} aria-hidden>
              *
            </span>
          )}
        </span>
        {optional && !required && <span className={styles.optional}>{UI_LABELS.optional}</span>}
      </LabelRow>

      {children}

      {error ? (
        <span className={styles.error} role="alert" id={messageId}>
          {error}
        </span>
      ) : (
        (hint || group === "fields") && (
          <span className={styles.hint} id={messageId}>
            {hint || "\u00a0"}
          </span>
        )
      )}
    </Root>
  );
}

export function Input({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(styles.control, styles.input, className)} />;
}

export function Textarea({
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea {...rest} className={cx(styles.control, styles.textarea, className)} />
  );
}

/** Checkbox carrying its own label. Does not go inside a `Field`. */
export function Checkbox({
  label,
  hint,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <label className={cx(styles.check, className)}>
      <input type="checkbox" {...rest} />
      <span className={styles.checkText}>
        <span className={styles.checkLabel}>{label}</span>
        {hint && <span className={styles.checkHint}>{hint}</span>}
      </span>
    </label>
  );
}

/** Puts two or three fields side by side, stacking on narrow screens. */
export function FieldRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cx(styles.row, className)}>{children}</div>;
}
