/**
 * Holds the Share menu's Copy Link: over HTTPS, over plain HTTP, and when the
 * browser refuses.
 *
 *   npm run check:clipboard
 *
 * It runs the real `components/events/ShareEventActions.tsx`, `lib/copyText.ts`
 * and `lib/shareLinks.ts`. The browser is a stand-in: a document with a focus,
 * a selection and a clipboard, whose `execCommand` copies what is selected in
 * the focused field, as a real one does -- and which can be told to refuse, to
 * throw, or to answer `true` having copied nothing, as Chrome does behind an
 * open dialog.
 *
 *   1. what is copied, by which way, and what the person is told;
 *   2. that the page is left as it was: no field, the same focus and selection;
 *   3. the checks themselves: each defect in `DEFECTS` is put into a copy of
 *      the source in memory, and sections 1 and 2 must notice it.
 *
 * WHAT THIS DOES NOT PROVE. That a real browser puts the text on a real
 * clipboard: only opening the board at an `http://` address that is not
 * `localhost`, copying, and pasting shows that.
 *
 * Node built-ins and the project's own TypeScript only; no browser, server,
 * database, network or environment file.
 */

import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import ts from "typescript";

import { SHARE_LABELS } from "../lib/labels.ts";

type Check = { name: string; ok: boolean; detail?: string };
type Add = (name: string, ok: boolean, detail?: unknown) => void;

function collector(): { checks: Check[]; add: Add } {
  const checks: Check[] = [];
  return {
    checks,
    add: (name, ok, detail) => {
      checks.push({ name, ok, detail: detail === undefined ? undefined : JSON.stringify(detail) });
    },
  };
}

/* ---------------------------------------------------------------- the defects */

type Defect = { name: string; file: string; from: string; to: string };
const HELPER = "lib/copyText.ts";
const MENU = "components/events/ShareEventActions.tsx";

const DEFECTS: Defect[] = [
  { name: "plain HTTP has no way to copy", file: HELPER, from: "return copyBySelecting(text);", to: "return false;" },
  { name: "the older way is tried first", file: HELPER, from: "  if (navigator.clipboard) {", to: "  if (copyBySelecting(text)) return true;\n  if (navigator.clipboard) {" },
  { name: "a refusal by the modern way is final", file: HELPER, from: "    } catch {\n      // Refused", to: "    } catch {\n      return false;\n      // Refused" },
  { name: "the older way starts after the click is over", file: HELPER, from: "  return copyBySelecting(text);", to: "  await null;\n  return copyBySelecting(text);" },
  { name: "the text is changed on the way", file: HELPER, from: "field.value = text;", to: "field.value = encodeURI(text);" },
  { name: "the page's own address is copied", file: MENU, from: "await copyText(url)", to: "await copyText(window.location.href)" },
  { name: "execCommand's answer is ignored", file: HELPER, from: 'document.execCommand("copy")\n', to: '(document.execCommand("copy"), true)\n' },
  { name: "execCommand's true is believed without the focus", file: HELPER, from: "document.activeElement === field &&", to: "" },
  { name: "part of the text counts as all of it", file: HELPER, from: "      field.selectionEnd === text.length &&\n", to: "" },
  { name: "an exception escapes", file: HELPER, from: "  } catch {\n    return false;\n  } finally {", to: "  } finally {" },
  { name: "the field is left behind", file: HELPER, from: "    field.remove();\n", to: "" },
  { name: "the field is left behind after an exception", file: HELPER, from: "  } catch {\n    return false;\n  } finally {", to: "  } catch {\n    field.remove = () => {};\n    return false;\n  } finally {" },
  { name: "the focus is not put back", file: HELPER, from: "focused.focus({ preventScroll: true })", to: "void focused" },
  { name: "the selection is not put back", file: HELPER, from: "selection?.addRange(selected);", to: "" },
  { name: "focusing the field scrolls the page", file: HELPER, from: "field.focus({ preventScroll: true });", to: "field.focus();" },
  { name: "the field takes room on the page", file: HELPER, from: 'field.style.position = "fixed";', to: "" },
  { name: "success is always reported", file: MENU, from: "if (await copyText(url)) {", to: "if ((await copyText(url)) || true) {" },
  { name: "the dialog does not open after a failure", file: MENU, from: "      setLinkOpen(true);", to: "" },
  { name: "the dialog opens after a success", file: MENU, from: "toast.success(SHARE_LABELS.copied);", to: "toast.success(SHARE_LABELS.copied);\n      setLinkOpen(true);" },
  { name: "the dialog shows another address", file: MENU, from: "value={share.url}", to: "value={eventId}" },
];

/* ---------------------------------------------------------------- the browser */

type Range = { text: string };
type Behaviour = {
  /** `absent`: an insecure context. */
  modern: "works" | "refuses" | "absent";
  /** `lies`: true, with nothing copied. `short`: selects only part of the text. */
  legacy: "works" | "false" | "throws" | "lies" | "short" | "append throws";
  /** A modal dialog is open, so the page behind it cannot take focus. */
  inert: boolean;
};

class FakeElement {
  style: Record<string, string> = {};
  value = "";
  readOnly = false;
  selectionStart = 0;
  selectionEnd = 0;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  focus(options?: { preventScroll?: boolean }) {
    if (this.name === "field" && (browser.behaviour.inert || !browser.children.includes(this))) return;
    if (!options?.preventScroll) browser.scrolled = true;
    browser.active = this;
  }
  select() {
    this.selectionStart = 0;
    this.selectionEnd = browser.behaviour.legacy === "short" ? this.value.length - 1 : this.value.length;
    // As in a real browser, selecting in a field drops what was selected in the page.
    browser.range = null;
  }
  remove() {
    browser.children = browser.children.filter((child) => child !== this);
    if (browser.active === this) browser.active = browser.body;
  }
}

type Browser = {
  behaviour: Behaviour;
  children: FakeElement[];
  body: FakeElement;
  trigger: FakeElement;
  active: FakeElement;
  range: Range | null;
  scrolled: boolean;
  inFlow: boolean;
  clipboard: string;
  calls: string[];
};
let browser: Browser;

const PAGE_SELECTION: Range = { text: "selected by the person" };
const STALE = "what was on the clipboard before";

function openBrowser(behaviour: Partial<Behaviour>, selected = false) {
  const body = new FakeElement("body");
  const trigger = new FakeElement("trigger");
  browser = {
    behaviour: { modern: "works", legacy: "works", inert: false, ...behaviour },
    children: [], body, trigger, active: trigger, range: selected ? PAGE_SELECTION : null,
    scrolled: false, inFlow: false, clipboard: STALE, calls: [],
  };
}

const documentStandIn = {
  get activeElement() {
    return browser.active;
  },
  body: {
    append: (element: FakeElement) => {
      if (browser.behaviour.legacy === "append throws") throw new Error("append refused");
      if (element.style.position !== "fixed") browser.inFlow = true;
      browser.children.push(element);
    },
  },
  createElement: () => new FakeElement("field"),
  getSelection: () => ({
    get isCollapsed() {
      return browser.range === null;
    },
    getRangeAt: () => browser.range,
    removeAllRanges: () => {
      browser.range = null;
    },
    addRange: (range: Range) => {
      browser.range = range;
    },
  }),
  execCommand: (command: string) => {
    browser.calls.push(`execCommand ${command}`);
    const { legacy } = browser.behaviour;
    if (legacy === "throws") throw new Error("execCommand refused");
    if (legacy === "false") return false;
    const field = browser.active;
    if (legacy !== "lies" && field.name === "field") browser.clipboard = field.value.slice(field.selectionStart, field.selectionEnd);
    return true;
  },
};
const navigatorStandIn = {
  get clipboard() {
    if (browser.behaviour.modern === "absent") return undefined;
    return {
      writeText: async (text: string) => {
        browser.calls.push("writeText");
        if (browser.behaviour.modern === "refuses") throw new DOMException("denied", "NotAllowedError");
        browser.clipboard = text;
      },
    };
  },
};
const define = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true });
define("document", documentStandIn);
define("navigator", navigatorStandIn);
define("window", { location: { href: "http://127.0.0.1:3000/internal" } });
define("HTMLElement", FakeElement);

/* --------------------------------------------------------- loading the source */

type Hooks = {
  resolve: (
    specifier: string,
    context: { parentURL?: string },
    next: (specifier: string, context: unknown) => { url: string },
  ) => { url: string; shortCircuit?: boolean };
  load: (url: string, context: unknown, next: (url: string, context: unknown) => unknown) => unknown;
};
// Missing from `@types/node` 20, as in `check-auth.mts`.
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: Hooks) => void };
const DEFECT = /\?defect=(\d+)$/;
const inline = (source: string) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? "";
    if (specifier === "server-only") return inline("");
    // The menu is called as a function, and what it renders is read as data.
    if (parent.includes(`/${MENU}`)) {
      if (specifier === "react") return inline("export const useState = (v) => globalThis.__copyCheck.useState(v); export const useTransition = () => [false, (f) => f()];");
      if (specifier === "react/jsx-runtime") return inline("export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'fragment';");
      if (specifier === "@/components/ui") {
        return inline("export const ActionMenu = 'ActionMenu', Modal = 'Modal', Input = 'Input', Button = 'Button'; export const useToast = () => globalThis.__copyCheck.toast;");
      }
      if (specifier === "@/lib/navigation") return inline("export const useAppRouter = () => ({});");
      if (specifier === "./PeopleSearch") return inline("export const PeopleSearch = 'PeopleSearch', personKey = 0, personRequest = 0;");
      if (specifier.endsWith(".css")) return inline("export default {};");
    }
    let target = specifier.startsWith("@/") ? new URL(`../${specifier.slice(2)}`, import.meta.url).href : specifier;
    if (/^(\.\.?\/|file:)/.test(target) && !/\.[cm]?[jt]sx?(\?.*)?$/.test(target)) target += ".ts";
    const resolved = next(target, context);
    const defect = DEFECT.exec(parent);
    return defect && resolved.url.endsWith(`/${HELPER}`) ? { ...resolved, url: `${resolved.url}?defect=${defect[1]}` } : resolved;
  },
  load(url, context, next) {
    const file = [HELPER, MENU].find((name) => url.replace(DEFECT, "").endsWith(`/${name}`));
    if (!file) return next(url, context);
    const index = DEFECT.exec(url);
    const defect = index ? DEFECTS[Number(index[1])] : undefined;
    let source = read(file);
    if (defect?.file === file) {
      if (source.split(defect.from).length !== 2) throw new Error(`the defect "${defect.name}" no longer fits ${file}`);
      source = source.replace(defect.from, () => defect.to);
    }
    const { outputText } = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

type ShareMenu = (props: { eventId: string; share: { state: "open"; url: string } }) => unknown;
const loadMenu = async (defect?: number) =>
  ((await import(new URL(`../${MENU}${defect === undefined ? "" : `?defect=${defect}`}`, import.meta.url).href)) as { ShareMenu: ShareMenu }).ShareMenu;

/* -------------------------------------------------------------- using the menu */

type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
function nodes(tree: unknown): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (typeof tree !== "object" || tree === null || !("props" in tree)) return [];
  return [tree as Node, ...nodes((tree as Node).props.children)];
}

const states: unknown[] = [];
let cursor = 0;
let toasts: string[] = [];
(globalThis as unknown as { __copyCheck: unknown }).__copyCheck = {
  useState: (initial: unknown) => {
    const index = cursor++;
    if (!(index in states)) states[index] = initial;
    return [states[index], (value: unknown) => (states[index] = value)];
  },
  toast: {
    success: (title: string) => toasts.push(`success ${title}`),
    error: (title: string, description: string) => toasts.push(`error ${title} ${description}`),
  },
};

const COPIED = `success ${SHARE_LABELS.copied}`;
const FAILED = `error ${SHARE_LABELS.copyFailed} ${SHARE_LABELS.copyFailedHint}`;

/** Opens the page, chooses Copy Link, and reports everything a person could tell. */
async function copyLink(menu: ShareMenu, url: string, behaviour: Partial<Behaviour>, selected = false) {
  openBrowser(behaviour, selected);
  states.length = 0;
  toasts = [];
  const render = () => {
    cursor = 0;
    return nodes(menu({ eventId: "e", share: { state: "open", url } }));
  };
  const items = render().find(({ type }) => type === "ActionMenu")?.props.items as { id: string; onSelect: () => unknown }[];
  let escaped = false;
  const running = Promise.resolve(items.find(({ id }) => id === "copy")?.onSelect()).catch(() => (escaped = true));
  // Before the click's own task is over.
  const duringClick = [...browser.calls];
  await running;
  const after = render();
  const dialog = after.find(({ type }) => type === "Modal");
  return {
    clipboard: browser.clipboard, calls: browser.calls, duringClick, toasts, escaped,
    dialogOpen: dialog?.props.open, dialogShows: nodes(dialog).find(({ type }) => type === "Input")?.props.value,
    leftBehind: browser.children.length, focus: browser.active.name, selection: browser.range,
    scrolled: browser.scrolled, inFlow: browser.inFlow,
  };
}

/* ------------------------------------------------------------ sections 1 and 2 */

const { buildEventShareUrl } = await import("../lib/shareLinks.ts");
const EVENT = "7a1b2c3d-1111-4222-8333-444455556666";
process.env.EVENTS_APP_BASE_URL = "http://company.example";
const ROOT = buildEventShareUrl(EVENT, "") ?? "";
const PREFIXED = buildEventShareUrl(EVENT, "/MFT_EventsBoard") ?? "";

async function behaviour(menu: ShareMenu): Promise<Check[]> {
  const { checks, add } = collector();
  type Result = Awaited<ReturnType<typeof copyLink>>;
  const untouched = (got: Result) => got.leftBehind === 0 && got.focus === "trigger" && !got.scrolled && !got.inFlow && !got.escaped;
  const copied = (got: Result, url: string) =>
    got.clipboard === url && got.toasts.join() === COPIED && got.dialogOpen === false && untouched(got);
  const refused = (got: Result, url: string) =>
    got.toasts.join() === FAILED && got.dialogOpen === true && got.dialogShows === url && untouched(got);

  for (const [name, url] of [["root", ROOT], ["prefixed", PREFIXED], ["any characters", "http://company.example/events/a b?x=%20&y=א"]]) {
    const modern = await copyLink(menu, url, {});
    add(`${name}: the modern way copies the exact link, alone`, copied(modern, url) && modern.calls.join() === "writeText", modern);
    const http = await copyLink(menu, url, { modern: "absent" });
    add(`${name}: over plain HTTP the older way copies the exact link`, copied(http, url) && http.calls.join() === "execCommand copy", http);
    add(`${name}: ... within the click itself`, http.duringClick.join() === "execCommand copy", http.duringClick);
    const denied = await copyLink(menu, url, { modern: "refuses" });
    add(`${name}: a refusal by the modern way falls back to the older one`, copied(denied, url) && denied.calls.join() === "writeText,execCommand copy", denied);
  }

  for (const modern of ["absent", "refuses"] as const) {
    for (const [name, how] of [
      ["answers false", { legacy: "false" }],
      ["throws", { legacy: "throws" }],
      ["cannot add its field", { legacy: "append throws" }],
      ["selects only part of the link", { legacy: "short" }],
      ["answers true behind an open dialog, having copied nothing", { legacy: "lies", inert: true }],
    ] as const) {
      const got = await copyLink(menu, PREFIXED, { modern, ...how });
      add(`modern ${modern}, older ${name}: says so, and opens the dialog on the exact link`, refused(got, PREFIXED), got);
    }
  }

  for (const legacy of ["works", "false", "throws"] as const) {
    const got = await copyLink(menu, ROOT, { modern: "absent", legacy }, true);
    add(`older way ${legacy}: text selected in the page stays selected`, got.selection === PAGE_SELECTION && untouched(got), got);
  }
  return checks;
}

/* ------------------------------------------------------------------------ run */

const { checks, add } = collector();
add("links: built by lib/shareLinks.ts, with and without the prefix",
  ROOT === `http://company.example/events/${EVENT}` && PREFIXED === `http://company.example/MFT_EventsBoard/events/${EVENT}`, [ROOT, PREFIXED]);
checks.push(...(await behaviour(await loadMenu())));

for (const [index, defect] of DEFECTS.entries()) {
  const found = (await behaviour(await loadMenu(index))).filter((check) => !check.ok);
  add(`noticed: ${defect.name}`, found.length > 0, found.map((check) => check.name));
}

for (const check of checks) {
  if (!check.ok) console.log(`FAIL  ${check.name}${check.detail ? `  (${check.detail})` : ""}`);
  else if (process.argv.includes("--verbose")) console.log(`  ok  ${check.name}${check.name.startsWith("noticed") ? `  <- ${check.detail}` : ""}`);
}
const passed = checks.filter((check) => check.ok).length;
console.log(`check:clipboard -- ${passed}/${checks.length} checks passed`);
process.exitCode = passed === checks.length ? 0 : 1;
