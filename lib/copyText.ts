/**
 * Puts text on the clipboard, over HTTPS and plain HTTP alike. Client only.
 *
 * A browser offers `navigator.clipboard` only in a secure context, which plain
 * `http` on anything but the local machine is not -- and that is how the
 * organization serves the board. There, and wherever the modern API refuses,
 * the text is copied the older way.
 *
 * Call it straight from the click: with no `navigator.clipboard`, everything
 * below runs before the first `await`, while the browser still counts it as the
 * person's own action. After a refusal some browsers no longer do; the older
 * way then answers `false` as well.
 *
 * `false` means the text may not be on the clipboard, and the caller has to
 * offer it some other way.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Refused: a denied permission, or a page that lost focus.
    }
  }
  return copyBySelecting(text);
}

/**
 * The older way: select the text in a field and have the browser copy the
 * selection. `execCommand` is deprecated, and nothing has replaced it where
 * `navigator.clipboard` is missing.
 *
 * Its `true` is not enough. Behind an open modal dialog the page is inert, so
 * the field cannot take focus, and Chrome still answers `true` with nothing
 * copied -- so the field must really hold the focus, with all of the text
 * selected.
 *
 * The field comes and goes within one task, so it is never painted. Focus and
 * any text the person had selected are put back.
 */
function copyBySelecting(text: string): boolean {
  const focused = document.activeElement;
  const selection = document.getSelection();
  const selected = selection && !selection.isCollapsed ? selection.getRangeAt(0) : null;

  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  // Out of the page's flow, so adding it cannot lengthen or scroll the page.
  field.style.position = "fixed";
  field.style.top = "0";

  try {
    document.body.append(field);
    field.focus({ preventScroll: true });
    field.select();
    return (
      document.activeElement === field &&
      field.selectionStart === 0 &&
      field.selectionEnd === text.length &&
      document.execCommand("copy")
    );
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    if (selected) {
      selection?.removeAllRanges();
      selection?.addRange(selected);
    }
  }
}
