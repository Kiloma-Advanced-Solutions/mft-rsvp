"use client";

import { useState, useTransition } from "react";

import {
  ActionMenu,
  Button,
  Input,
  Modal,
  useToast,
} from "@/components/ui";
import type { ActionMenuItem } from "@/components/ui";
import { RequestError, fetchJson } from "@/lib/api";
import {
  DETAIL_LABELS,
  SHARE_EMAIL_LABELS,
  SHARE_LABELS,
  invitationFailuresLabel,
  selectedCountLabel,
  sendShareEmailsLabel,
  shareEmailsFailedLabel,
  shareEmailsPartlySentLabel,
  shareEmailsSentLabel,
} from "@/lib/labels";

import { useAppRouter } from "@/lib/navigation";
import type { PersonResult } from "@/lib/types";

import { PeopleSearch, personKey, personRequest } from "./PeopleSearch";
import styles from "./ShareEventActions.module.css";

/** A batch that did not all go out: its headline and who was refused, and why. */
type BatchFailure = { title: string; detail: string };

/**
 * What the page decided about sharing, on the server: open, with the finished
 * URL and the people who can already see the event, or closed, with the
 * sentence that says why -- a draft, a cancelled or started event, or a base
 * URL this server was never given.
 */
export type ShareState =
  | { state: "open"; url: string }
  | { state: "closed"; note: string };

/**
 * The header's Share menu: copy the event's link, or email it.
 *
 * Interaction only. Whether sharing is on offer, the URL itself and who may be
 * emailed are all worked out on the server -- the page renders this only for
 * someone `canManageEvent()` allows, from `getSharingAvailability()`,
 * and `buildEventShareUrl()`. Nothing here builds a URL or reads
 * `window.location`.
 *
 * The link grants nothing, so this is not an authorisation boundary either: a
 * member who copies the address bar has the same URL and the same access.
 *
 * When sharing is closed the menu still opens, on its copy item, disabled,
 * with the reason under it.
 *
 * Copying changes no server state, so there is no `router.refresh()`. A
 * clipboard refusal -- a denied permission, or an origin that is not a secure
 * context once deployed -- is reported, and the URL opens in a dialog, in a
 * read-only field, selected, so the host can still copy it by hand.
 */
export function ShareMenu({
  eventId,
  share,
}: {
  eventId: string;
  share: ShareState;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const toast = useToast();

  async function copy(url: string) {
    try {
      // Absent outside a secure context, so it fails here rather than later.
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(url);
      toast.success(SHARE_LABELS.copied);
    } catch {
      toast.error(SHARE_LABELS.copyFailed, SHARE_LABELS.copyFailedHint);
      setLinkOpen(true);
    }
  }

  const items: ActionMenuItem[] =
    share.state === "closed"
      ? [
          {
            id: "copy",
            label: SHARE_LABELS.copyLink,
            icon: "link",
            disabled: true,
            note: share.note,
          },
        ]
      : [
          {
            id: "copy",
            label: SHARE_LABELS.copyLink,
            icon: "link",
            onSelect: () => copy(share.url),
          },
          {
            id: "email",
            label: SHARE_EMAIL_LABELS.menuItem,
            icon: "mail",
            onSelect: () => setEmailOpen(true),
          },
        ];

  return (
    <>
      <ActionMenu
        icon="share"
        label={DETAIL_LABELS.share}
        items={items}
        note={share.state === "open" ? SHARE_LABELS.hint : undefined}
      />

      {share.state === "open" && (
        <>
          <Modal
            open={linkOpen}
            onClose={() => setLinkOpen(false)}
            title={SHARE_LABELS.linkField}
            size="sm"
          >
            <Input
              readOnly
              value={share.url}
              aria-label={SHARE_LABELS.linkField}
              // A URL is left-to-right; `auto` lets the content say so rather
              // than overriding the document's direction.
              dir="auto"
              // Focused on opening and selected on focus, so one keystroke
              // copies it.
              data-initial-focus
              onFocus={(event) => event.currentTarget.select()}
            />
          </Modal>

          <ShareEmailDialog
            open={emailOpen}
            onClose={() => setEmailOpen(false)}
            eventId={eventId}
          />
        </>
      )}
    </>
  );
}

/**
 * Pick people who can already see the event and email each of them its link,
 * in one dialog: the ticks, the count and the button that sends them.
 *
 * Mirrors the invitation picker (`InvitePicker`): the button walks the
 * selection **one request at a time** through the per-person route, so every
 * send is authorised and re-checked on its own and the results line up with
 * the list. Best effort -- one refusal does not stop the others -- and one
 * toast sums the batch up, never calling a partial batch a success. Nothing is
 * retried automatically: a send that timed out may still have been delivered,
 * and a second email is the host's call.
 *
 * When every send went, the dialog closes. When any failed, it stays open with
 * only the failed people still ticked, so sending again reaches them and
 * nobody who already has the email. It cannot be dismissed while a batch is
 * going out.
 *
 * Who is offered is the server's People search (`PeopleSearch`, M13 S5): only
 * people who can already see the event, at most five at a time -- the host
 * included, and people with no usable address too (M16 S2), whose send is
 * refused with a sentence saying so, shown here beside their name. The results
 * are an affordance; the route asks every question again before it sends.
 *
 * A successful send changes nothing the page shows, so it does not refresh. A
 * refusal (4xx) usually means the page was out of date -- the event closed to
 * sharing, or someone lost sight of it -- so the page refreshes then; for a
 * missing address the refresh changes nothing, and is harmless. A failure of the
 * mail service itself (5xx) refreshes nothing: the page was right, the email
 * simply did not go.
 */
function ShareEmailDialog({
  open,
  onClose,
  eventId,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
}) {
  const [selected, setSelected] = useState<PersonResult[]>([]);
  const [query, setQuery] = useState("");
  const [searchRound, setSearchRound] = useState(0);
  const [sending, setSending] = useState(false);
  // The last batch's refusals, shown inside the dialog: the toasts live
  // outside it, where a native modal leaves them inert and under its backdrop.
  const [failure, setFailure] = useState<BatchFailure | null>(null);
  const [refreshing, startTransition] = useTransition();
  const router = useAppRouter();
  const toast = useToast();

  const busy = sending || refreshing;

  function toggle(person: PersonResult, checked: boolean) {
    const key = personKey(person);
    setSelected((current) =>
      checked
        ? current.some((other) => personKey(other) === key)
          ? current
          : [...current, person]
        : current.filter((other) => personKey(other) !== key),
    );
  }

  function close() {
    onClose();
    setQuery("");
    setFailure(null);
  }

  async function send() {
    if (selected.length === 0 || busy) return;
    const chosen = selected;
    setSending(true);
    setFailure(null);

    const sent = new Set<string>();
    const failures: { name: string; message: string }[] = [];
    let stale = false;

    try {
      for (const person of chosen) {
        try {
          // Who, and nothing else -- a fixture's id in the path, an employee's
          // username in the body; the route reads the address, the names and
          // the link on the server, an employee's from People (M13 S5).
          const { path, init } = personRequest(eventId, "share-emails", person);
          await fetchJson(path, init);
          sent.add(personKey(person));
        } catch (error) {
          if (
            error instanceof RequestError &&
            error.status >= 400 &&
            error.status < 500
          ) {
            stale = true;
          }
          failures.push({
            name: person.name,
            message: error instanceof Error ? error.message : "",
          });
        }
      }
    } finally {
      if (failures.length === 0) {
        toast.success(shareEmailsSentLabel(sent.size));
      } else {
        const summary = {
          title:
            sent.size > 0
              ? shareEmailsPartlySentLabel(sent.size, chosen.length)
              : shareEmailsFailedLabel(chosen.length),
          detail: invitationFailuresLabel(failures),
        };
        toast.error(summary.title, summary.detail);
        setFailure(summary);
      }

      // Whoever was emailed leaves the selection, so a second click cannot
      // email them again; whoever was not stays ticked for the host to retry.
      setSelected((current) => current.filter((person) => !sent.has(personKey(person))));
      setSending(false);
      if (failures.length === 0) close();
      if (stale) {
        setSearchRound((round) => round + 1);
        startTransition(() => router.refresh());
      }
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={SHARE_EMAIL_LABELS.pickerTitle}
      description={`${SHARE_EMAIL_LABELS.pickerDescription} ${SHARE_EMAIL_LABELS.hint}`}
      // A batch that is going out finishes before the dialog can go.
      dismissible={!sending}
      footer={
        <div className={styles.dialogFooter}>
          <div className={styles.dialogActions}>
            <Button
              onClick={send}
              loading={sending}
              disabled={selected.length === 0 || busy}
            >
              {selected.length === 0
                ? SHARE_EMAIL_LABELS.send
                : sendShareEmailsLabel(selected.length)}
            </Button>
            <Button variant="secondary" onClick={close} disabled={sending}>
              {SHARE_EMAIL_LABELS.done}
            </Button>
          </div>
          <p className={styles.dialogCount} aria-live="polite">
            {selectedCountLabel(selected.length)}
          </p>
        </div>
      }
    >
      {/*
        The same words as the toast, inside the dialog, where a screen reader
        can reach them and hears them as they appear. Cleared by the next send
        and by closing.
      */}
      {failure && (
        <div role="alert" className={styles.failure}>
          <p className={styles.failureTitle}>{failure.title}</p>
          <p>{failure.detail}</p>
        </div>
      )}

      {open && (
        <PeopleSearch
          eventId={eventId}
          purpose="share"
          query={query}
          onQueryChange={setQuery}
          selected={selected}
          onToggle={toggle}
          disabled={sending}
          refresh={searchRound}
          label={SHARE_EMAIL_LABELS.pickerTitle}
        />
      )}
    </Modal>
  );
}
