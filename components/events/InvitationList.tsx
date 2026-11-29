import { Badge, Card, EmptyState, Person } from "@/components/ui";
import {
  INVITATION_LABELS,
  invitationClosedNote,
} from "@/lib/labels";
import type { EventInvitations, InvitedPerson } from "@/lib/types";

import { RegistrationBadge } from "./EventMeta";
import { InvitePicker, RevokeInvitationButton } from "./InvitationActions";
import styles from "./InvitationList.module.css";

/**
 * The host's invitation list: who may see this invite-only event, where each of
 * them stands, and the way to add more.
 *
 * A Server Component, and it derives nothing. `invitations` is built by
 * `lib/events.ts` only for a viewer who may manage the event -- everyone else,
 * an invitee included, gets `null` and the page renders nothing -- and every
 * answer in it was already worked out by the rules in `lib/permissions.ts`.
 * This file only chooses how to say it, the same contract `ApprovalQueue` and
 * `AttendeeList` follow.
 *
 * What it decides is whether there is a list worth showing at all, the way
 * `ApprovalQueue` does: an invite-only event always has one, empty or not,
 * because that is where inviting starts; any other event only while it still
 * holds invitations from when it was invite-only, shown read-only.
 *
 * The client parts are the picker and the revoke buttons. The picker receives
 * only the event's id and finds people through the server's People search;
 * the revoke buttons receive an id, a name and the one flag the dialog needs
 * -- never the event, the list, or anybody's email.
 */
export function InvitationList({
  eventId,
  invitations,
}: {
  eventId: string;
  invitations: EventInvitations;
}) {
  const { active, inviting, invitees } = invitations;
  if (!active && invitees.length === 0) return null;

  return (
    <Card>
      <section>
        <div className={styles.head}>
          <h2 className={styles.title}>{INVITATION_LABELS.title}</h2>
          {invitees.length > 0 && (
            <Badge tone="neutral">{invitees.length}</Badge>
          )}
        </div>
        {!active && (
          <p className={styles.description}>
            {INVITATION_LABELS.dormantDescription}
          </p>
        )}

        {invitees.length === 0 ? (
          <EmptyState
            compact
            title={INVITATION_LABELS.emptyTitle}
            description={INVITATION_LABELS.emptyDescription}
          />
        ) : (
          <div className={styles.rows}>
            {invitees.map((person) => (
              <InviteeRow
                key={person.invitee.id}
                eventId={eventId}
                person={person}
                reinviteClosed={inviting.state === "closed"}
              />
            ))}
          </div>
        )}

        {/*
          Adding people. A dormant list says why it is inactive above and offers
          nothing here; an active one either offers the picker -- a People
          search, so there is no list of candidates to send (M13 S5) -- or says
          why the list is closed to additions.
        */}
        {active && (
          <div className={styles.adding}>
            {inviting.state === "closed" ? (
              <p className={styles.note}>
                {invitationClosedNote(inviting.reason)}
              </p>
            ) : (
              <InvitePicker eventId={eventId} />
            )}
          </div>
        )}
      </section>
    </Card>
  );
}

/**
 * One invitee: the person, their registration status -- or that they have not
 * registered, since an invitation does not imply one -- and a revoke button
 * wherever the rule allows it.
 */
function InviteeRow({
  eventId,
  person,
  reinviteClosed,
}: {
  eventId: string;
  person: InvitedPerson;
  reinviteClosed: boolean;
}) {
  const { invitee, registrationStatus, revocation } = person;

  return (
    <div className={styles.row}>
      <Person user={invitee} />
      <div className={styles.rowEnd}>
        {registrationStatus === null ? (
          <Badge tone="neutral" variant="outline">
            {INVITATION_LABELS.notRegistered}
          </Badge>
        ) : (
          <RegistrationBadge status={registrationStatus} />
        )}
        {revocation.state === "open" && (
          <RevokeInvitationButton
            eventId={eventId}
            userId={invitee.id}
            inviteeName={invitee.name}
            reinviteClosed={reinviteClosed}
          />
        )}
      </div>
    </div>
  );
}
