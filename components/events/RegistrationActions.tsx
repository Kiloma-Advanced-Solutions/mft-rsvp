"use client";

import { useState, useTransition } from "react";

import { Button, useToast } from "@/components/ui";
import { fetchJson } from "@/lib/api";
import { REGISTRATION_ACTION_COPY } from "@/lib/labels";
import { useAppRouter } from "@/lib/navigation";
import type { RegistrationAvailability } from "@/lib/types";

/**
 * The register / request / withdraw button. The only client code on the event
 * detail screen.
 *
 * It decides nothing about whether the action is allowed. `availability` was
 * worked out on the server by `getRegistrationAvailability()`, and the route
 * handler works it out again from the store before it writes anything -- so
 * this component only picks the action to call and reports what came back. A
 * disabled or missing button is an affordance; the refusal that matters happens
 * on the server.
 *
 * `router.refresh()` runs after a failure as well as a success. A refusal
 * usually means the page it was clicked from is out of date -- the event filled
 * up, or ended -- and the refresh is what replaces it with the truth.
 *
 * The refresh goes through a transition, and the button stays busy for it as
 * well as for the request. Re-enabling on the response alone would leave the
 * button clickable while it still showed the previous render's label, and a
 * second click there would send an action the viewer has already taken.
 */
export function RegistrationActions({
  eventId,
  availability,
  label,
}: {
  eventId: string;
  availability: RegistrationAvailability;
  /** Already chosen by `registrationCtaCopy()`, so the wording has one home. */
  label: string;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const router = useAppRouter();
  const toast = useToast();

  const withdrawing = availability.state === "registered";
  // Busy until the request has answered *and* the server has re-rendered, so
  // the label the button shows is never one the store has already moved past.
  const busy = submitting || refreshing;

  async function submit() {
    setSubmitting(true);
    try {
      const path = `/api/events/${eventId}/registrations`;
      // No body: the server takes the actor from the session and the
      // resulting status from the event's access mode.
      await fetchJson(withdrawing ? `${path}/withdraw` : path, { method: "POST" });
      toast.success(successTitle(availability));
    } catch (error) {
      toast.error(
        failureTitle(availability),
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      // Both updates land in one batch, so `busy` stays true throughout: the
      // transition is already pending by the time `submitting` clears.
      setSubmitting(false);
      startTransition(() => router.refresh());
    }
  }

  return (
    <Button
      variant={withdrawing ? "secondary" : "primary"}
      size="lg"
      fullWidth
      loading={busy}
      onClick={submit}
    >
      {label}
    </Button>
  );
}

function successTitle(availability: RegistrationAvailability): string {
  if (availability.state === "registered") {
    return REGISTRATION_ACTION_COPY.withdrawn;
  }
  return availability.state === "open" && availability.action === "request"
    ? REGISTRATION_ACTION_COPY.requested
    : REGISTRATION_ACTION_COPY.registered;
}

function failureTitle(availability: RegistrationAvailability): string {
  if (availability.state === "registered") {
    return REGISTRATION_ACTION_COPY.withdrawFailed;
  }
  return availability.state === "open" && availability.action === "request"
    ? REGISTRATION_ACTION_COPY.requestFailed
    : REGISTRATION_ACTION_COPY.registerFailed;
}
