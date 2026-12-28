"use client";

import { useState, useTransition } from "react";

import {
  Button,
  ConfirmDialog,
  Modal,
  useToast,
} from "@/components/ui";
import { fetchJson } from "@/lib/api";
import {
  INVITATION_ACTION_COPY,
  INVITATION_LABELS,
  REVOKE_INVITATION_DIALOG,
  invitationFailuresLabel,
  invitationsAddedLabel,
  invitationsFailedLabel,
  invitationsPartlyAddedLabel,
  inviteSelectedLabel,
  revokeInvitationDialogMessage,
  revokeInvitationLabel,
  selectedCountLabel,
} from "@/lib/labels";

import { useAppRouter } from "@/lib/navigation";
import type { PersonResult } from "@/lib/types";

import styles from "./InvitationList.module.css";
import { PeopleSearch, personKey, personRequest } from "./PeopleSearch";

/**
 * The two interactive parts of the host's invitation list, and the only client
 * code in it. `InvitationList` renders them only from data `lib/events.ts`
 * builds for a viewer who may manage the event, so an ordinary viewer never
 * receives an invitee's id, and the picker's People search answers only a
 * manager (M13 S5).
 *
 * They decide nothing about whether an action is allowed. Who may be picked is
 * what the search's server worked out with `getInvitationAvailability()`;
 * whether a revoke button exists is `getInvitationRevocationAvailability()`;
 * and the route works both answers out again, under the event-row lock, before
 * it writes. A button is an affordance; the refusal that matters is the
 * server's.
 *
 * Both follow `AttendeeActions`: `fetchJson` with no body -- the actor is the
 * session, the event and the person are the URL -- a toast carrying the
 * server's own message, then `router.refresh()` inside a transition so the
 * server-rendered list becomes the truth again, after a failure as well as a
 * success. Busy until that refresh lands. No optimistic state. The picker sends
 * several such requests in a row and refreshes once after the last.
 */

/** A batch that did not all go out: its headline and who was refused, and why. */
type BatchFailure = { title: string; detail: string };

/**
 * Find people, tick several and invite them with one click.
 *
 * The people are searched for, picked, counted and invited in one dialog, so
 * the page holds a single button however large the directory is -- the same
 * shape as the share-email dialog. The search (`PeopleSearch`, M13 S5) asks the
 * server for at most five people it would accept; the browser never holds the
 * directory. Ticks outlive searches, and closing the dialog without inviting
 * keeps them for the next opening. When every invitation went through, the
 * dialog closes; when any was refused, it stays open with only the refused
 * people still ticked. It cannot be dismissed while a batch is going out.
 *
 * Each person is still one invitation: the button walks the selection **one
 * request at a time** through the per-person route -- by id for a development
 * fixture, by username for an employee (C1) -- so every one of them is
 * authorised, re-checked under the event-row lock and written on its own.
 * Sequential rather than parallel, because the requests would queue on that
 * one row anyway, and in this order the results line up with the ticks.
 *
 * Best effort: a refusal for one person -- invited a moment ago by another
 * host, or the event closed to invitations mid-way -- does not stop or undo the
 * others. The server's own words come back, and one toast sums the batch up.
 * The list is refreshed once, after the last request, and the controls stay
 * busy until it lands.
 */
export function InvitePicker({ eventId }: { eventId: string }) {
  const [selected, setSelected] = useState<PersonResult[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchRound, setSearchRound] = useState(0);
  // Who this opening's batches invited, so the search's last answer, asked
  // before them, does not offer them again while it is asked anew.
  const [reached, setReached] = useState<ReadonlySet<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  // The last batch's refusals, shown inside the dialog: the toasts live
  // outside it, where a native modal leaves them inert and under its backdrop.
  const [failure, setFailure] = useState<BatchFailure | null>(null);
  const [refreshing, startTransition] = useTransition();
  const router = useAppRouter();
  const toast = useToast();

  const busy = submitting || refreshing;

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

  async function invite() {
    if (selected.length === 0 || busy) return;
    const chosen = selected;
    setSubmitting(true);
    setFailure(null);

    const invited = new Set<string>();
    const failures: { name: string; message: string }[] = [];

    try {
      for (const person of chosen) {
        try {
          const { path, init } = personRequest(eventId, "invitations", person);
          await fetchJson(path, init);
          invited.add(personKey(person));
        } catch (error) {
          failures.push({
            name: person.name,
            message: error instanceof Error ? error.message : "",
          });
        }
      }
    } finally {
      if (failures.length === 0) {
        toast.success(invitationsAddedLabel(invited.size));
      } else {
        const summary = {
          title:
            invited.size > 0
              ? invitationsPartlyAddedLabel(invited.size, chosen.length)
              : invitationsFailedLabel(chosen.length),
          detail: invitationFailuresLabel(failures),
        };
        toast.error(summary.title, summary.detail);
        setFailure(summary);
      }

      // Whoever was invited leaves the selection now, so a second click cannot
      // send them again. Whoever was refused stays ticked for a retry, and the
      // search is asked again so it no longer offers who was just invited;
      // until it answers, the answer on screen leaves them out (`reached`).
      setSelected((current) => current.filter((person) => !invited.has(personKey(person))));
      setReached((current) => new Set([...current, ...invited]));
      setSearchRound((round) => round + 1);
      setSubmitting(false);
      if (failures.length === 0) closePicker();
      startTransition(() => router.refresh());
    }
  }

  // Every way out -- "סיום", Escape, the backdrop -- keeps the selection and
  // forgets the search.
  function closePicker() {
    setPickerOpen(false);
    setQuery("");
    setFailure(null);
    setReached(new Set());
  }

  return (
    <div className={styles.picker}>
      <p className={styles.pickerLabel}>{INVITATION_LABELS.pickerLabel}</p>
      <Button
        variant="secondary"
        onClick={() => setPickerOpen(true)}
        // Not while the list refreshes after a batch: the dialog closes as
        // that refresh starts and hands focus back to this button, which a
        // disabled button cannot take. Inviting stays disabled until it lands.
        disabled={submitting}
        aria-haspopup="dialog"
      >
        {INVITATION_LABELS.choosePeople}
      </Button>

      {/*
        The shared `Modal`: the native dialog gives focus trapping, Escape, the
        backdrop and focus returning to the button above. Inviting happens from
        its footer, and nothing dismisses it mid-batch.
      */}
      <Modal
        open={pickerOpen}
        onClose={closePicker}
        title={INVITATION_LABELS.pickerTitle}
        description={INVITATION_LABELS.pickerDescription}
        dismissible={!submitting}
        footer={
          <div className={styles.dialogFooter}>
            <div className={styles.dialogActions}>
              <Button
                onClick={invite}
                loading={submitting}
                disabled={selected.length === 0 || busy}
              >
                {selected.length === 0
                  ? INVITATION_LABELS.invite
                  : inviteSelectedLabel(selected.length)}
              </Button>
              <Button
                variant="secondary"
                onClick={closePicker}
                disabled={submitting}
              >
                {INVITATION_LABELS.done}
              </Button>
            </div>
            <p className={styles.dialogCount} aria-live="polite">
              {selectedCountLabel(selected.length)}
            </p>
          </div>
        }
      >
        {/*
          The same words as the toast, inside the dialog, where a screen
          reader can reach them and hears them as they appear. Cleared by the
          next batch and by closing.
        */}
        {failure && (
          <div role="alert" className={styles.failure}>
            <p className={styles.failureTitle}>{failure.title}</p>
            <p>{failure.detail}</p>
          </div>
        )}

        {pickerOpen && (
          <PeopleSearch
            eventId={eventId}
            purpose="invite"
            query={query}
            onQueryChange={setQuery}
            selected={selected}
            onToggle={toggle}
            disabled={submitting}
            refresh={searchRound}
            reached={reached}
            label={INVITATION_LABELS.pickerLabel}
          />
        )}
      </Modal>
    </div>
  );
}

/**
 * Revoke one invitation, always behind a confirmation: it hides the event from
 * the person, and once the event has ended or been cancelled it cannot be
 * given back. The dialog says what it leaves alone too -- their registration,
 * and any place they hold.
 */
export function RevokeInvitationButton({
  eventId,
  userId,
  inviteeName,
  reinviteClosed,
}: {
  eventId: string;
  userId: string;
  /** For the accessible name and the dialog. */
  inviteeName: string;
  /** No new invitations can be added, so this one could not be given back. */
  reinviteClosed: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const router = useAppRouter();
  const toast = useToast();

  const busy = submitting || refreshing;

  async function revoke() {
    setSubmitting(true);
    try {
      await fetchJson(`/api/events/${eventId}/invitations/${userId}/revoke`, {
        method: "POST",
      });
      toast.success(INVITATION_ACTION_COPY.revoked);
    } catch (error) {
      toast.error(
        INVITATION_ACTION_COPY.revokeFailed,
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      // Closed after a failure too, as the remove dialog is: a refusal means
      // the list moved, and the refresh below is what shows how.
      setSubmitting(false);
      setConfirmOpen(false);
      startTransition(() => router.refresh());
    }
  }

  return (
    <>
      <Button
        variant="dangerGhost"
        size="sm"
        onClick={() => setConfirmOpen(true)}
        disabled={busy}
        aria-label={revokeInvitationLabel(inviteeName)}
      >
        {INVITATION_LABELS.revoke}
      </Button>

      <ConfirmDialog
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={revoke}
        title={REVOKE_INVITATION_DIALOG.title}
        message={revokeInvitationDialogMessage(inviteeName, reinviteClosed)}
        confirmLabel={REVOKE_INVITATION_DIALOG.confirm}
        cancelLabel={REVOKE_INVITATION_DIALOG.cancel}
        destructive
        // Also makes the dialog undismissable mid-request.
        loading={submitting}
      />
    </>
  );
}
