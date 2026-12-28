-- 0006 -- IsActive: logical deletion of events and invitations.
--
-- The organization's rule is that no row is ever physically deleted: a row is
-- active (IsActive = 1) or logically deleted (IsActive = 0). Two tables gain
-- the column:
--
--   * Events_Events. IsActive decides whether an event exists for the
--     application. DeletedAt (0003) stays, as the time of the deletion only.
--     Every event 0003 already marked deleted starts as IsActive = 0 and keeps
--     its DeletedAt; every other event is active. Cancellation is a Status,
--     not a deletion, so a cancelled event stays active.
--   * Events_EventInvites. Revoking an invitation sets IsActive = 0, and
--     inviting the same person again sets it back to 1 on the same row -- the
--     primary key (EventId, UserId) admits no second one. Every existing row is
--     a standing invitation, because until now revoking removed the row.
--
-- Registrations and co-hosts gain nothing: a registration's lifecycle is its
-- Status, and the product never takes a co-host off an event.
--
-- The DEFAULTs are named and are 1, so a new row is active without every
-- INSERT saying so, and adding the NOT NULL column gives every existing row its
-- value. 0001's rule against defaults is about ids and timestamps, which the
-- application alone generates; this is neither.
--
-- CK_Events_Events_IsActive_DeletedAt holds the two event columns together:
-- active with no deletion time, or deleted with one. A statement that sets only
-- one of them -- an application build older than this migration, or an edit by
-- hand -- fails instead of leaving an event half deleted. It is created WITH
-- CHECK, the default, so it also verifies every existing row, and it comes
-- after the UPDATE that makes them satisfy it.
--
-- The batches are separate because SQL Server compiles a whole batch before
-- running it, and would refuse one that names a column the same batch adds. The
-- runner applies the file in one transaction, so every batch commits or none
-- does.
--
-- DEPLOYMENT. The application must be stopped while this is applied and started
-- again on the build that knows IsActive. That build cannot read a database
-- without the column; an older build would treat a revoked invitation as a
-- standing one.
--
-- No row is removed, no timestamp changes (UpdatedAt included), and no key,
-- foreign key or index changes: every read that filters on IsActive either
-- already seeks on a primary key or reads the whole table. 0001-0005 are not
-- edited: applied migrations are immutable.
--
-- Written to the SQL Server 2008 R2 feature floor and statically enforced by
-- `npm run check:tsql`. See docs/sql-server-2008r2-compatibility.md.

ALTER TABLE dbo.Events_Events
    ADD IsActive bit NOT NULL
        CONSTRAINT DF_Events_Events_IsActive DEFAULT (1);
GO

ALTER TABLE dbo.Events_EventInvites
    ADD IsActive bit NOT NULL
        CONSTRAINT DF_Events_EventInvites_IsActive DEFAULT (1);
GO

UPDATE dbo.Events_Events
SET    IsActive = 0
WHERE  DeletedAt IS NOT NULL;
GO

ALTER TABLE dbo.Events_Events
    ADD CONSTRAINT CK_Events_Events_IsActive_DeletedAt
        CHECK (   (IsActive = 1 AND DeletedAt IS NULL)
               OR (IsActive = 0 AND DeletedAt IS NOT NULL));
GO
