-- 0005 -- organizational users: the UserName mapping and the role table (M13 S1).
--
-- M13 replaces the demo personas with the organization's own users. People,
-- an organization-owned table this application only ever reads, is the source
-- of their names, email addresses and activity. Events_Users stays as the
-- application's identity table -- its Id is what five foreign keys and the
-- append-only audit log point at -- and becomes a mapping: a row for an
-- organizational user holds its Id and the People UserName, and copies nothing
-- else. The decisions are M13-D1 and M13-D3 in memory/dec_log.md (2026-11-22).
--
-- What changes, all on application-owned tables:
--
--   * Events_Users gains UserName nvarchar(50) NULL -- the width of
--     People.UserName -- unique wherever it is set. NULL is a local user: the
--     five development fixtures, which exist only here.
--   * Its six display columns become nullable, each keeping its exact type and
--     length, so a row for an organizational user can leave them empty and
--     People can stay the only copy of a person's details.
--   * A row is either organizational (it has a UserName) or local (it has all
--     six display columns): CK_Events_Users_LocalComplete. A UserName is never
--     empty: CK_Events_Users_UserName.
--   * Events_UserRoles is new: the elevated role of an organizational user,
--     written by the organization's permissions application. A user with no row
--     is a member -- that default is the application's rule, not a column
--     default -- and a row saying 'member' means the same.
--
-- What does not change: Events_Users.Id and its primary key, the five foreign
-- keys that reference it, every existing row and value, and every other table.
-- Nothing is backfilled or deleted, and no object outside this application's
-- Events_ tables is read, altered or referenced -- People included.
--
-- CK_Events_Users_Role and CK_Events_Users_Accent are dropped and re-created
-- with the names and value lists 0001 gave them. SQL Server refuses to alter a
-- column a CHECK constraint depends on, and both depend on columns made
-- nullable here. A NULL passes either one, as it passes any CHECK, and a
-- non-NULL value must still be one of the same values. The runner applies this
-- file in one transaction and DDL is transactional, so the columns are never
-- left unconstrained: every batch commits or none does. Every existing row
-- already satisfies every constraint here, so each one is created WITH CHECK --
-- the default -- and is trusted.
--
-- ALTER COLUMN without a COLLATE clause gives the column the database's default
-- collation, and restates the type it is given. 0001 created these columns
-- with that default and these types, and on DEV they still have both -- but a
-- database whose default was changed since, or a column changed by hand, would
-- have its collation or type silently replaced, and with it how names compare
-- and sort. So the first batch checks, and refuses the whole migration unless
-- each of the six columns still has its 0001 type and length and the
-- database's default collation. It reads the catalog only; it fixes nothing
-- and hardcodes no collation. A refusal rolls everything back and names what
-- to inspect.
--
-- The unique index on UserName is filtered to non-NULL values, because every
-- local user has a NULL UserName and a plain unique index admits only one NULL.
-- Filtered indexes are a SQL Server 2008 feature; inserts and updates on this
-- table need the standard SET options, which the driver's sessions have (see
-- docs/sql-server-2008r2-compatibility.md).
--
-- No IF OBJECT_ID guards: the runner applies each file once and records it, and
-- a second run by hand should fail loudly, as 0001 explains. 0001-0004 are not
-- edited: applied migrations are immutable.
--
-- Written to the SQL Server 2008 R2 feature floor and statically enforced by
-- `npm run check:tsql`. See docs/sql-server-2008r2-compatibility.md.

/* --------------------------------------------------------------- precondition
   The six columns must be exactly as 0001 created them -- nvarchar, the same
   length in bytes (twice the character length), and the database's default
   collation -- or ALTER COLUMN below would change more than their
   nullability. Collation names are compared as binary strings, so the check
   does not depend on the collation of the catalog itself. */

IF (SELECT COUNT(*)
    FROM   sys.columns AS c
    WHERE  c.object_id = OBJECT_ID(N'dbo.Events_Users')
      AND  TYPE_NAME(c.user_type_id) = N'nvarchar'
      AND  c.collation_name COLLATE Latin1_General_BIN
             = CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS sysname)
               COLLATE Latin1_General_BIN
      AND  (   (c.name = N'Name'     AND c.max_length = 400)
            OR (c.name = N'Email'    AND c.max_length = 640)
            OR (c.name = N'Title'    AND c.max_length = 400)
            OR (c.name = N'Role'     AND c.max_length = 32)
            OR (c.name = N'Initials' AND c.max_length = 16)
            OR (c.name = N'Accent'   AND c.max_length = 32))) <> 6
    RAISERROR (N'0005 refused: a display column of dbo.Events_Users does not have its 0001 type, length or the database default collation, so ALTER COLUMN would change it. Compare sys.columns for Name, Email, Title, Role, Initials and Accent with DATABASEPROPERTYEX(DB_NAME(), ''Collation''). Nothing was changed.', 16, 1);
GO

/* ------------------------------------------- the display columns become optional
   The two CHECK constraints on these columns are dropped first, and come back
   below, in the same transaction. Each ALTER COLUMN restates the column's
   existing type and length; only the nullability changes. */

ALTER TABLE dbo.Events_Users
    DROP CONSTRAINT CK_Events_Users_Role;
GO

ALTER TABLE dbo.Events_Users
    DROP CONSTRAINT CK_Events_Users_Accent;
GO

ALTER TABLE dbo.Events_Users ALTER COLUMN Name nvarchar(200) NULL;
GO

ALTER TABLE dbo.Events_Users ALTER COLUMN Email nvarchar(320) NULL;
GO

ALTER TABLE dbo.Events_Users ALTER COLUMN Title nvarchar(200) NULL;
GO

ALTER TABLE dbo.Events_Users ALTER COLUMN Role nvarchar(16) NULL;
GO

ALTER TABLE dbo.Events_Users ALTER COLUMN Initials nvarchar(8) NULL;
GO

ALTER TABLE dbo.Events_Users ALTER COLUMN Accent nvarchar(16) NULL;
GO

ALTER TABLE dbo.Events_Users
    ADD CONSTRAINT CK_Events_Users_Role
        CHECK (Role IN (N'admin', N'organizer', N'member'));
GO

ALTER TABLE dbo.Events_Users
    ADD CONSTRAINT CK_Events_Users_Accent
        CHECK (Accent IN (N'violet', N'blue', N'emerald', N'amber', N'rose', N'cyan'));
GO

/* ------------------------------------------------------------- the UserName map
   The column is added in a batch of its own, because a batch that names a
   column is compiled before it runs: the index and constraints that use
   UserName come in the batches after it. */

ALTER TABLE dbo.Events_Users
    ADD UserName nvarchar(50) NULL;
GO

CREATE UNIQUE NONCLUSTERED INDEX IX_Events_Users_UserName
    ON dbo.Events_Users (UserName)
    WHERE UserName IS NOT NULL;
GO

-- Not empty. `<>` compares with trailing spaces ignored, so N'' and a value of
-- spaces only are both refused. NULL -- a local user -- passes, as NULL passes
-- any CHECK. No format rule: what a valid username looks like is the
-- application's check at sign-in, not the schema's.
ALTER TABLE dbo.Events_Users
    ADD CONSTRAINT CK_Events_Users_UserName
        CHECK (UserName <> N'');
GO

-- Organizational, or a complete local user. A row with no UserName must carry
-- all six display columns, as every fixture does; a row with a UserName may
-- leave them empty. This does not require an organizational row to leave them
-- empty -- that is the application's rule (M13-D1), not one the schema needs.
ALTER TABLE dbo.Events_Users
    ADD CONSTRAINT CK_Events_Users_LocalComplete
        CHECK (UserName IS NOT NULL
               OR (Name IS NOT NULL AND Email IS NOT NULL AND Title IS NOT NULL
                   AND Role IS NOT NULL AND Initials IS NOT NULL
                   AND Accent IS NOT NULL));
GO

/* --------------------------------------------------------------- the role table
   One row per organizational user with a role recorded, keyed by the People
   UserName, so a role can be granted before the person first opens the board.
   No foreign key -- to Events_Users or to People -- for the same reason, and
   no IsActive: People is the only authority on whether someone is active.
   No defaults: the permissions application writes UpdatedAt and UpdatedBy when
   it can, and leaves them NULL when it cannot. Not cleared by db:reset, whose
   target list names its tables one by one. */

CREATE TABLE dbo.Events_UserRoles (
    UserName    nvarchar(50)     NOT NULL
                    CONSTRAINT PK_Events_UserRoles PRIMARY KEY,
    Role        nvarchar(16)     NOT NULL,
    UpdatedAt   datetime2(3)     NULL,
    -- The permissions application's own record of who changed the row.
    UpdatedBy   nvarchar(50)     NULL,
    CONSTRAINT CK_Events_UserRoles_Role
        CHECK (Role IN (N'admin', N'organizer', N'member')),
    -- Not empty, with the same trailing-space behaviour as Events_Users.
    CONSTRAINT CK_Events_UserRoles_UserName
        CHECK (UserName <> N'')
);
GO
