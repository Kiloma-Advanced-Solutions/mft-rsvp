/**
 * Proves that deleting an event and revoking an invitation are `IsActive = 0`
 * on a row that stays, and that such a row is gone for every reader.
 *
 *   npm run check:soft-delete
 *
 * It runs the real modules -- `lib/events.ts`, `lib/db.ts`, `lib/data/events.ts`,
 * `registrations.ts` and `seats.ts` -- with one thing replaced: `./client`, the
 * database, is a small model in this file. The model keeps rows in memory and
 * evaluates the statements the modules send, `WHERE` clause included, so a
 * statement that lost its `IsActive` filter returns the wrong rows here as it
 * would there. Its defaults and its CHECK constraint are read out of
 * `migrations/0006_add_is_active.sql`. SQL it does not understand, a `DELETE`
 * included, is an error rather than a guess.
 *
 *   1. the migration as written -- its batches, its backfill, its constraint;
 *   2. every read of the two tables in `lib/data/` carries the filter;
 *   3. events: deleting, and what a deleted or a cancelled event still allows;
 *   4. invitations: revoking, inviting again, and what each leaves alone;
 *   5. the order concurrent writers are forced into;
 *   6. the checks themselves: each defect in `DEFECTS` is put into a copy of the
 *      source in memory, and sections 3 to 5 must notice it.
 *
 * WHAT THIS DOES NOT PROVE. The model is not SQL Server. Its row lock does what
 * `UPDLOCK` is documented to do, so section 5 shows that the code takes the
 * lock before it decides, not that the server honours it. Nor is the migration
 * run: that it applies, and how it behaves on a database with data, needs a
 * real one.
 *
 * Node built-ins and the driver's type constants only; no database, server,
 * network or environment file.
 */

import { readdirSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";

import type { EventRecord, User } from "../lib/types.ts";

/* ----------------------------------------------------------------- results */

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

/* ------------------------------------------------------------ the migration */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Comments out, and every run of white space one space. */
const flatten = (sqlText: string) =>
  sqlText.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--.*$/gm, " ").replace(/\s+/g, " ").trim();

const MIGRATION = read("migrations/0006_add_is_active.sql");

function batchesOf(migration: string): string[] {
  return migration.split(/^\s*GO\s*$/m).map((batch) => flatten(batch).replace(/;$/, "")).filter(Boolean);
}

const ADD_COLUMN = /^ALTER TABLE dbo\.(\w+) ADD IsActive bit NOT NULL CONSTRAINT (\w+) DEFAULT \(1\)$/;
const ADD_CHECK = /^ALTER TABLE dbo\.Events_Events ADD CONSTRAINT CK_Events_Events_IsActive_DeletedAt CHECK \((.+)\)$/;

/* ---------------------------------------------------------------- the model */

type Value = string | number | boolean | Date | null;
type Row = Record<string, Value>;
type Params = Record<string, unknown>;

const TABLES: Record<string, { columns: string[]; keys: string[][] }> = {
  Events_Events: {
    columns: [
      "Id", "Title", "Summary", "Description", "StartsAt", "EndsAt", "LocationKind", "LocationVenue",
      "LocationAddress", "LocationUrl", "LocationPlatform", "Category", "Accent", "Capacity", "Access",
      "Status", "OrganizerId", "CreatedAt", "UpdatedAt", "DeletedAt", "IsActive",
    ],
    keys: [["Id"]],
  },
  Events_EventInvites: { columns: ["EventId", "UserId", "IsActive"], keys: [["EventId", "UserId"]] },
  Events_EventCoHosts: { columns: ["EventId", "UserId"], keys: [["EventId", "UserId"]] },
  Events_Registrations: {
    columns: ["Id", "EventId", "UserId", "Status", "Message", "CreatedAt", "UpdatedAt", "DecidedBy", "DecidedAt"],
    keys: [["Id"], ["EventId", "UserId"]],
  },
};

const tableOf = (name: string) => {
  const table = TABLES[name];
  if (!table) throw new Error(`model: unknown table ${name}`);
  return table;
};

/** Ids compare whatever their case, dates by value, and a bit is 0 or 1. */
const comparable = (value: unknown): unknown =>
  value instanceof Date ? value.getTime()
  : typeof value === "string" ? value.toLowerCase()
  : typeof value === "boolean" ? Number(value)
  : value ?? null;

function operand(text: string, params: Params): unknown {
  if (text.startsWith("@")) {
    if (!(text.slice(1) in params)) throw new Error(`model: ${text} was never bound`);
    return params[text.slice(1)];
  }
  if (/^\d+$/.test(text)) return Number(text);
  const literal = /^N'([^']*)'$/.exec(text);
  if (literal) return literal[1];
  throw new Error(`model: cannot read the value ${text}`);
}

/** One `AND` list of `Column = value`, `IS NULL` and `IS NOT NULL`. */
function matches(where: string, row: Row, params: Params = {}): boolean {
  return where.split(/ AND /).every((term) => {
    const parsed = /^(?:e\.)?(\w+) (?:= (\S+)|IS (NOT )?NULL)$/.exec(term.trim());
    if (!parsed) throw new Error(`model: cannot read the condition ${term}`);
    const [, column, value, not] = parsed;
    if (!(column in row)) throw new Error(`model: Invalid column name '${column}'`);
    if (value === undefined) return (row[column] === null) === (not === undefined);
    const wanted = comparable(operand(value, params));
    return row[column] !== null && wanted !== null && comparable(row[column]) === wanted;
  });
}

/** The CHECK as written: `(a AND b) OR (c AND d)`. */
function satisfiesCheck(expression: string, row: Row): boolean {
  return expression.split(/ OR /).some((side) => matches(side.trim().replace(/^\( ?/, "").replace(/ ?\)$/, ""), row));
}

class SqlError extends Error {
  readonly number: number;
  constructor(number: number, message: string) {
    super(message);
    this.number = number;
  }
}

/**
 * Rows as committed, a transaction's own changes over them, and one lock per
 * row, held to the end of the transaction. Reads take no lock and see committed
 * rows, which is `READ_COMMITTED_SNAPSHOT`: the least protective setting the
 * code has to be right under.
 */
class Model {
  committed: Record<string, Map<string, Row>> = {};
  locks = new Map<string, { owner: Transaction; waiting: Array<() => void> }>();
  /** Called after each statement, so a test can act in the middle of a transaction. */
  afterStatement: ((runner: Transaction | null, text: string) => Promise<void> | void) | null = null;
  check: string;

  constructor(check: string) {
    this.check = check;
    for (const name of Object.keys(TABLES)) this.committed[name] = new Map();
  }

  keyOf(table: string, row: Row, key = tableOf(table).keys[0]): string {
    return key.map((column) => String(comparable(row[column]))).join("|");
  }

  put(table: string, values: Row): void {
    const row = this.complete(table, values);
    this.committed[table].set(this.keyOf(table, row), row);
  }

  complete(table: string, values: Row): Row {
    const row: Row = {};
    for (const column of tableOf(table).columns) {
      row[column] = values[column] ?? (column === "IsActive" && !(column in values) ? 1 : null);
    }
    this.constrain(table, row);
    return row;
  }

  constrain(table: string, row: Row): void {
    if (table === "Events_Events" && !satisfiesCheck(this.check, row)) {
      throw new SqlError(547, "The CHECK constraint CK_Events_Events_IsActive_DeletedAt was violated.");
    }
  }

  rows(table: string, transaction: Transaction | null): Row[] {
    const own = transaction?.changes[table];
    return [...new Map([...this.committed[table], ...(own ?? [])]).values()];
  }

  async lock(table: string, key: string, transaction: Transaction): Promise<void> {
    const name = `${table}:${key}`;
    for (;;) {
      const held = this.locks.get(name);
      if (held === undefined) {
        this.locks.set(name, { owner: transaction, waiting: [] });
        return;
      }
      if (held.owner === transaction) return;
      transaction.blocked = true;
      await new Promise<void>((resolve) => held.waiting.push(resolve));
      transaction.blocked = false;
    }
  }

  release(transaction: Transaction): void {
    for (const [name, held] of [...this.locks]) {
      if (held.owner !== transaction) continue;
      this.locks.delete(name);
      for (const wake of held.waiting) wake();
    }
  }

  async run(text: string, params: Params, transaction: Transaction | null) {
    // A statement on the pool is a transaction of its own.
    const own = transaction ?? new Transaction(this);
    try {
      const result = await this.execute(flatten(text), params, own);
      if (transaction === null) own.commit();
      await new Promise((resolve) => setImmediate(resolve));
      await this.afterStatement?.(transaction, text);
      return result;
    } catch (error) {
      if (transaction === null) own.rollback();
      throw error;
    }
  }

  async execute(text: string, params: Params, transaction: Transaction): Promise<{ recordset: Row[]; rowsAffected: number[] }> {
    const select =
      /^SELECT (.+?) FROM dbo\.(\w+)( WITH \(UPDLOCK, ROWLOCK\))?(?: WHERE (.+?))?(?: ORDER BY ([\w ,]+))?;?$/.exec(text);
    if (select) {
      const [, columns, table, locked, where, order] = select;
      const found = async () => this.rows(table, transaction).filter((row) => !where || matches(where, row, params));
      let rows = await found();
      if (locked) {
        for (const row of rows) await this.lock(table, this.keyOf(table, row), transaction);
        rows = await found();
      }
      const count = /^COUNT\(\*\) AS (\w+)$/.exec(columns);
      if (count) return { recordset: [{ [count[1]]: rows.length }], rowsAffected: [1] };
      const by = (order ?? "").split(",").map((part) => part.trim().split(" ")[0]).filter(Boolean);
      rows.sort((a, b) => {
        for (const column of by) {
          const [x, y] = [comparable(a[column]) as string, comparable(b[column]) as string];
          if (x !== y) return x < y ? -1 : 1;
        }
        return 0;
      });
      return { recordset: rows.map((row) => this.project(columns, row)), rowsAffected: [rows.length] };
    }

    const insert = /^INSERT INTO dbo\.(\w+) \(([^)]+)\) VALUES \(([^)]+)\);?$/.exec(text);
    if (insert) {
      const [, table, columns, values] = insert;
      const names = columns.split(",").map((name) => name.trim());
      const given = values.split(",").map((value) => operand(value.trim(), params) as Value);
      const row = this.complete(table, Object.fromEntries(names.map((name, index) => [name, given[index]])));
      await this.lock(table, this.keyOf(table, row), transaction);
      for (const key of tableOf(table).keys) {
        if (this.rows(table, transaction).some((other) => this.keyOf(table, other, key) === this.keyOf(table, row, key))) {
          throw new SqlError(2627, `Violation of a unique key on ${table}.`);
        }
      }
      transaction.change(table, this.keyOf(table, row), row);
      return { recordset: [], rowsAffected: [1] };
    }

    const update =
      /^UPDATE dbo\.(\w+) SET (.+?) WHERE (.+?)(?: AND EXISTS \(SELECT 1 FROM dbo\.Events_Events AS e WHERE e\.Id = dbo\.Events_Registrations\.EventId(?: AND (.+?))?\))?;(?: IF @@ROWCOUNT > 0 SELECT (.+?) FROM dbo\.\1 WHERE (.+?);)?$/.exec(text);
    if (update) {
      const [, table, set, where, parent, columns, again] = update;
      const applies = (row: Row) =>
        matches(where, row, params) &&
        (!text.includes("EXISTS (") ||
          this.rows("Events_Events", transaction).some(
            (event) => comparable(event.Id) === comparable(row.EventId) && (!parent || matches(parent, event, params)),
          ));
      let affected = 0;
      for (const candidate of this.rows(table, transaction).filter(applies)) {
        const key = this.keyOf(table, candidate);
        await this.lock(table, key, transaction);
        const row = this.rows(table, transaction).find((other) => this.keyOf(table, other) === key);
        if (!row || !applies(row)) continue;
        const next = { ...row };
        for (const assignment of set.split(",")) {
          const [column, value] = assignment.split(" = ").map((part) => part.trim());
          if (!(column in next)) throw new Error(`model: Invalid column name '${column}'`);
          next[column] = operand(value, params) as Value;
        }
        this.constrain(table, next);
        transaction.change(table, key, next);
        affected++;
      }
      const after = columns && affected > 0 ? this.rows(table, transaction).filter((row) => matches(again, row, params)) : [];
      return { recordset: after.map((row) => this.project(columns, row)), rowsAffected: [affected] };
    }

    throw new Error(`model: refused, not a statement this application may send: ${text.slice(0, 80)}`);
  }

  /** The columns asked for, ids in upper case and bits as booleans, as the driver returns them. */
  project(columns: string, row: Row): Row {
    return Object.fromEntries(
      columns.split(",").map((name) => name.trim()).map((name) => {
        if (!(name in row)) throw new Error(`model: Invalid column name '${name}'`);
        const value = row[name];
        if (name === "IsActive") return [name, Boolean(value)];
        return [name, typeof value === "string" && /Id$|^DecidedBy$/.test(name) ? value.toUpperCase() : value];
      }),
    );
  }

  request(transaction: Transaction | null) {
    const params: Params = {};
    const request = {
      input: (name: string, _type: unknown, value: unknown) => {
        params[name] = value;
        return request;
      },
      query: (text: string) => this.run(text, params, transaction),
    };
    return request;
  }

  client() {
    return {
      getPool: async () => ({ request: () => this.request(null) }),
      inTransaction: async (_pool: unknown, work: (transaction: Transaction) => Promise<unknown>) => {
        const transaction = new Transaction(this);
        try {
          const result = await work(transaction);
          transaction.commit();
          return result;
        } catch (error) {
          transaction.rollback();
          throw error;
        }
      },
      readPeople: async () => [],
    };
  }
}

class Transaction {
  changes: Record<string, Map<string, Row>> = {};
  blocked = false;
  readonly model: Model;

  constructor(model: Model) {
    this.model = model;
  }

  request() {
    return this.model.request(this);
  }

  change(table: string, key: string, row: Row): void {
    (this.changes[table] ??= new Map()).set(key, row);
  }

  commit(): void {
    for (const [table, rows] of Object.entries(this.changes)) {
      for (const [key, row] of rows) this.model.committed[table].set(key, row);
    }
    this.model.release(this);
  }

  rollback(): void {
    this.model.release(this);
  }
}

/* ------------------------------------------------------- loading the modules */

type Defect = { name: string; file: string; from: string; to: string };

/** Which copy of the source a module graph is: `?defect=N`, or the real one. */
const DEFECT = /[?&]defect=(\d+)/;
const globals = globalThis as unknown as { __softDeleteClient: unknown; __softDeleteUsers: unknown };

type Hooks = {
  resolve: (
    specifier: string,
    context: { parentURL?: string },
    next: (specifier: string, context: unknown) => { url: string },
  ) => { url: string; shortCircuit?: boolean };
  load: (
    url: string,
    context: unknown,
    next: (url: string, context: unknown) => unknown,
  ) => unknown;
};
// Missing from `@types/node` 20, as in `check-auth.mts`.
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: Hooks) => void };

const forwarding = (from: string, names: string[]) =>
  "data:text/javascript," +
  encodeURIComponent(names.map((name) => `export const ${name} = (...a) => globalThis.${from}.${name}(...a);`).join(""));

registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? "";
    if (parent.includes("/node_modules/")) return next(specifier, context);
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (specifier === "./client" && parent.includes("/lib/data/")) {
      return { url: forwarding("__softDeleteClient", ["getPool", "inTransaction", "readPeople"]), shortCircuit: true };
    }
    if (specifier === "./data/users") {
      return {
        url: forwarding("__softDeleteUsers", ["findUserIdByUserName", "getUser", "getUsers", "insertUserMapping", "searchLocalUsers"]),
        shortCircuit: true,
      };
    }
    let target = specifier.startsWith("@/") ? new URL(`../${specifier.slice(2)}`, import.meta.url).href : specifier;
    if (/^(\.\.?\/|file:)/.test(target) && !/\.[cm]?[jt]sx?(\?.*)?$/.test(target)) target += ".ts";
    const resolved = next(target, context);
    const defect = DEFECT.exec(parent);
    return defect && resolved.url.includes("/lib/") && !DEFECT.test(resolved.url)
      ? { ...resolved, url: `${resolved.url}?defect=${defect[1]}` }
      : resolved;
  },
  load(url, context, next) {
    const index = DEFECT.exec(url);
    const defect = index ? DEFECTS[Number(index[1])] : undefined;
    if (!defect || !url.includes(`/${defect.file}?`)) return next(url, context);
    const source = read(defect.file);
    if (!source.includes(defect.from)) throw new Error(`the defect "${defect.name}" no longer fits ${defect.file}`);
    return { format: "module-typescript", source: source.replace(defect.from, () => defect.to), shortCircuit: true };
  },
});

async function loadApp(defect?: number) {
  const suffix = defect === undefined ? "" : `?defect=${defect}`;
  const load = (path: string) => import(new URL(`../${path}${suffix}`, import.meta.url).href);
  return {
    ...((await load("lib/events.ts")) as typeof import("../lib/events.ts")),
    db: ((await load("lib/db.ts")) as typeof import("../lib/db.ts")).db,
    updateRegistrationOn: ((await load("lib/data/registrations.ts")) as typeof import("../lib/data/registrations.ts"))
      .updateRegistrationOn,
  };
}
type App = Awaited<ReturnType<typeof loadApp>>;

/* -------------------------------------------------------------- the fixtures */

const uuid = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, role: User["role"] = "member"): User => ({
  id: uuid(n), name: `Person ${n}`, email: `p${n}@example.test`, title: "", role, initials: "P", accent: "blue",
});

const HOST = person(1, "organizer");
const ADMIN = person(2, "admin");
const INVITED = person(3);
const REVOKED = person(4);
const STRANGER = person(5);
const GOING = person(6);
const PEOPLE = [HOST, ADMIN, INVITED, REVOKED, STRANGER, GOING];

const LIVE = uuid(100);
const DELETED = uuid(101);
const CANCELLED = uuid(102);
const INVITE = uuid(103);
const DRAFT = uuid(104);

const PAST = new Date("2026-01-01T00:00:00.000Z");
const DELETED_AT = new Date("2026-02-02T00:00:00.000Z");
const FUTURE = new Date("2099-01-01T10:00:00.000Z");

const eventRow = (id: string, fields: Row = {}): Row => ({
  Id: id, Title: id, Summary: "", Description: "", StartsAt: FUTURE, EndsAt: new Date(FUTURE.getTime() + 3_600_000),
  LocationKind: "online", Category: "social", Accent: "blue", Capacity: 3, Access: "open", Status: "published",
  OrganizerId: HOST.id, CreatedAt: PAST, UpdatedAt: PAST, ...fields,
});

const registrationId = (event: string, user: User) => uuid(1000 + Number(event.slice(-3)) * 10 + Number(user.id.slice(-1)));

/** A fresh database: what 0006 makes of the rows an installation has today. */
function world(check: string): Model {
  const model = new Model(check);
  model.put("Events_Events", eventRow(LIVE));
  model.put("Events_Events", eventRow(DELETED, { DeletedAt: DELETED_AT, IsActive: 0 }));
  model.put("Events_Events", eventRow(CANCELLED, { Status: "cancelled" }));
  model.put("Events_Events", eventRow(INVITE, { Access: "invite" }));
  model.put("Events_Events", eventRow(DRAFT, { Status: "draft" }));
  model.put("Events_EventInvites", { EventId: INVITE, UserId: INVITED.id });
  model.put("Events_EventInvites", { EventId: INVITE, UserId: GOING.id });
  model.put("Events_EventInvites", { EventId: INVITE, UserId: REVOKED.id, IsActive: 0 });
  for (const [event, user] of [[LIVE, GOING], [DELETED, GOING], [INVITE, GOING]] as const) {
    model.put("Events_Registrations", {
      Id: registrationId(event, user), EventId: event, UserId: user.id, Status: "going", CreatedAt: PAST, UpdatedAt: PAST,
    });
  }
  globals.__softDeleteClient = model.client();
  globals.__softDeleteUsers = {
    getUsers: async (ids: Iterable<string>) =>
      [...new Set(ids)].flatMap((id) => PEOPLE.filter((user) => user.id === id)).map((user) => ({ user, standing: "active", hasEmail: true })),
    getUser: async (id: string) => PEOPLE.filter((user) => user.id === id).map((user) => ({ user, standing: "active", hasEmail: true }))[0] ?? null,
  };
  return model;
}

const eventIn = (model: Model, id: string) => model.committed.Events_Events.get(id)!;
const invitesOf = (model: Model, user: User) =>
  [...model.committed.Events_EventInvites.values()].filter((row) => row.EventId === INVITE && row.UserId === user.id);
const registrationIn = (model: Model, event: string, user: User) =>
  [...model.committed.Events_Registrations.values()].find((row) => row.EventId === event && row.UserId === user.id);
const reasonOf = (result: object): string => {
  const { outcome, availability } = result as { outcome: string; availability?: { reason?: string } };
  return availability?.reason ? `${outcome}:${availability.reason}` : outcome;
};

/* -------------------------------------------------------- 3 and 4. behaviour */

async function checkEvents(app: App, check: string, add: Add): Promise<void> {
  let model = world(check);
  const ids = (events: EventRecord[]) => events.map((event) => event.id).sort();

  add("events: every active event is read, cancelled and draft included, and a deleted one is not",
    ids(await app.db.events.list()).join() === [LIVE, CANCELLED, INVITE, DRAFT].sort().join());
  const board = (await app.getVisibleEventsWithContext(ADMIN)).map(({ event }) => event.id);
  add("events: an admin's board has no deleted event", !board.includes(DELETED) && board.includes(LIVE), board);
  add("events: neither column reaches the domain record",
    !Object.keys((await app.db.events.get(LIVE))!).some((key) => /active|deleted/i.test(key)));

  for (const viewer of [ADMIN, HOST, GOING]) {
    add(`events: a deleted event is not found for ${viewer.role}`, (await app.getEventForViewer(DELETED, viewer)) === null);
  }
  add("events: a deleted event's detail is not found", (await app.getEventDetailForViewer(DELETED, ADMIN)) === null);
  add("events: eventExists answers no for a deleted event", !(await app.eventExists(DELETED)));

  const before = JSON.stringify(eventIn(model, DELETED));
  const registered = JSON.stringify(registrationIn(model, DELETED, GOING));
  add("events: a deleted event cannot be edited", (await app.db.events.update(DELETED, { title: "x" })) === null);
  add("events: a deleted event cannot change status", (await app.db.events.update(DELETED, { status: "cancelled" }, "published")) === null);
  add("events: a deleted event cannot be deleted again", !(await app.db.events.remove(DELETED)));
  add("events: a deleted event takes no registration", reasonOf(await app.db.registrations.claimSeat(DELETED, STRANGER)) === "gone");
  add("events: a deleted event's registration cannot be withdrawn",
    (await app.db.registrations.update(DELETED, registrationId(DELETED, GOING), { status: "cancelled" }, "going")).outcome === "gone");
  add("events: a deleted event's registration cannot be approved or restored",
    (await app.db.registrations.approve(DELETED, registrationId(DELETED, GOING), HOST.id)).outcome === "gone" &&
      (await app.db.registrations.restore(DELETED, registrationId(DELETED, GOING))).outcome === "gone");
  add("events: a deleted event takes no invitation and no revocation",
    reasonOf(await app.db.events.invite(DELETED, STRANGER)) === "gone" &&
      reasonOf(await app.db.events.revokeInvitation(DELETED, INVITED)) === "gone");
  // Without the lock in front of it: the statement's own condition on the parent.
  const { getPool } = model.client();
  for (const expected of ["going", undefined] as const) {
    add(`events: the registration write itself refuses a deleted parent (${expected ? "with" : "without"} an expected status)`,
      (await app.updateRegistrationOn((await getPool()) as never, registrationId(DELETED, GOING), { status: "cancelled" }, FUTURE.toISOString(), expected)) === null);
  }
  add("events: none of that changed the deleted event or its registration, deletion time included",
    JSON.stringify(eventIn(model, DELETED)) === before && JSON.stringify(registrationIn(model, DELETED, GOING)) === registered);

  model = world(check);
  const rows = model.committed.Events_Events.size;
  const removed = await app.db.events.remove(LIVE);
  const row = eventIn(model, LIVE);
  add("events: deleting sets IsActive and DeletedAt together, and UpdatedAt with them",
    removed && row.IsActive === 0 && row.DeletedAt instanceof Date && comparable(row.DeletedAt) === comparable(row.UpdatedAt), row);
  add("events: deleting removes no row and leaves the status and the registrations",
    model.committed.Events_Events.size === rows && row.Status === "published" && registrationIn(model, LIVE, GOING)?.Status === "going");
  add("events: the deleted event is gone from the list and the detail",
    !ids(await app.db.events.list()).includes(LIVE) && (await app.getEventForViewer(LIVE, ADMIN)) === null);

  model = world(check);
  const cancelled = await app.db.events.update(LIVE, { status: "cancelled" }, "published");
  add("events: cancelling is a status only -- the row stays active, with no deletion time, and is still seen",
    cancelled?.status === "cancelled" && eventIn(model, LIVE).IsActive === 1 && eventIn(model, LIVE).DeletedAt === null &&
      (await app.getEventForViewer(LIVE, GOING)) !== null);
  add("events: a cancelled event still refuses registration as cancelled",
    reasonOf(await app.db.registrations.claimSeat(CANCELLED, STRANGER)) === "refused:cancelled");
  add("events: an ordinary edit still works", (await app.db.events.update(INVITE, { title: "new" }))?.title === "new");
  add("events: a new event is active", await app.db.events.create({ ...(await app.db.events.get(INVITE))!, invitedUserIds: [STRANGER.id] })
    .then((event) => eventIn(model, event.id).IsActive === 1 && eventIn(model, event.id).DeletedAt === null));
}

async function checkInvitations(app: App, check: string, add: Add): Promise<void> {
  let model = world(check);
  const sees = async (user: User) => (await app.getEventForViewer(INVITE, user)) !== null;
  const onBoard = async (user: User) => (await app.getVisibleEventsWithContext(user)).some(({ event }) => event.id === INVITE);
  const listed = async () =>
    ((await app.getEventDetailForViewer(INVITE, HOST))?.invitations?.invitees ?? []).map(({ invitee }) => invitee.id);

  add("invitations: a standing one gives access, on the page and on the board", (await sees(INVITED)) && (await onBoard(INVITED)));
  add("invitations: a revoked one gives none, on the page", !(await sees(REVOKED)));
  add("invitations: a revoked one gives none, on the board", !(await onBoard(REVOKED)));
  add("invitations: the host's list shows standing ones only", (await listed()).sort().join() === [INVITED.id, GOING.id].sort().join());
  add("invitations: somebody revoked cannot register",
    reasonOf(await app.db.registrations.claimSeat(INVITE, REVOKED)) === "refused:not_invited" && !registrationIn(model, INVITE, REVOKED));
  add("invitations: inviting somebody already invited is refused as before, and changes nothing",
    reasonOf(await app.db.events.invite(INVITE, INVITED)) === "refused:already_invited" && invitesOf(model, INVITED).length === 1);
  add("invitations: revoking somebody never invited, or already revoked, is refused as before",
    reasonOf(await app.db.events.revokeInvitation(INVITE, STRANGER)) === "refused:not_invited" &&
      reasonOf(await app.db.events.revokeInvitation(INVITE, REVOKED)) === "refused:not_invited" && invitesOf(model, STRANGER).length === 0);

  const total = model.committed.Events_EventInvites.size;
  add("invitations: revoking succeeds", reasonOf(await app.db.events.revokeInvitation(INVITE, INVITED).catch((e: Error) => ({ outcome: e.message }))) === "revoked");
  add("invitations: the revoked row stays, inactive, and nobody else's changed",
    model.committed.Events_EventInvites.size === total && invitesOf(model, INVITED)[0]?.IsActive === 0 && invitesOf(model, GOING)[0]?.IsActive === 1);
  add("invitations: access ends with it", !(await sees(INVITED)) && !(await onBoard(INVITED)) && !(await listed()).includes(INVITED.id));
  add("invitations: revoking twice is refused the second time",
    reasonOf(await app.db.events.revokeInvitation(INVITE, INVITED)) === "refused:not_invited");
  add("invitations: inviting again succeeds", reasonOf(await app.db.events.invite(INVITE, INVITED)) === "invited");
  add("invitations: on the same row, and access is back",
    model.committed.Events_EventInvites.size === total && invitesOf(model, INVITED).length === 1 &&
      invitesOf(model, INVITED)[0].IsActive === 1 && (await sees(INVITED)));
  add("invitations: a first invitation is a new row",
    reasonOf(await app.db.events.invite(INVITE, STRANGER)) === "invited" && invitesOf(model, STRANGER)[0]?.IsActive === 1 &&
      model.committed.Events_EventInvites.size === total + 1);

  model = world(check);
  const going = JSON.stringify(registrationIn(model, INVITE, GOING));
  await app.db.events.revokeInvitation(INVITE, GOING);
  const attendance = (await app.getEventDetailForViewer(INVITE, HOST))?.attendanceCount;
  add("invitations: revoking somebody who is going leaves their registration and the count alone",
    JSON.stringify(registrationIn(model, INVITE, GOING)) === going && attendance === 2, attendance);
  add("capacity: the last place goes to one person and the next is refused as full",
    reasonOf(await app.db.registrations.claimSeat(INVITE, INVITED)) === "claimed" &&
      reasonOf(await app.db.events.invite(INVITE, STRANGER)) === "invited" &&
      reasonOf(await app.db.registrations.claimSeat(INVITE, STRANGER)) === "refused:full");

  model = world(check);
  const id = registrationId(LIVE, GOING);
  const withdrawn = await app.db.registrations.update(LIVE, id, { status: "cancelled" }, "going");
  const again = await app.db.registrations.claimSeat(LIVE, GOING);
  add("registrations: withdrawing and registering again still use the one row",
    withdrawn.outcome === "updated" && again.outcome === "claimed" && registrationIn(model, LIVE, GOING)?.Id === id &&
      registrationIn(model, LIVE, GOING)?.Status === "going");
}

/* ------------------------------------------------------------ 5. concurrency */

/**
 * Runs `first` up to where it has read the event and its invitations, then
 * starts `second` and gives it every chance to overtake before `first` goes on.
 * Returns both answers and which finished first.
 */
async function race(model: Model, first: () => Promise<object>, second: () => Promise<object>) {
  const finished: string[] = [];
  const threw = (error: unknown) => ({ outcome: `threw ${error instanceof Error ? error.message : String(error)}` });
  let other: Promise<object> | undefined;
  model.afterStatement = async (runner, text) => {
    if (runner === null || other !== undefined || !/FROM\s+dbo\.Events_EventInvites/.test(text)) return;
    other = second().catch(threw).then((result) => {
      finished.push("second");
      return result;
    });
    for (let turn = 0; turn < 40; turn++) await new Promise((resolve) => setImmediate(resolve));
  };
  const a = await first().catch(threw);
  finished.push("first");
  if (other === undefined) throw new Error("the first writer never read the invitations");
  const b = await other;
  model.afterStatement = null;
  return { answers: [reasonOf(a), reasonOf(b)], finished: finished.join() };
}

async function checkConcurrency(app: App, check: string, add: Add): Promise<void> {
  const revoke = (user: User) => () => app.db.events.revokeInvitation(INVITE, user);
  const invite = (user: User) => () => app.db.events.invite(INVITE, user);
  const register = (user: User) => () => app.db.registrations.claimSeat(INVITE, user);
  const cases = [
    { name: "two revocations: one succeeds, the other is told there is nothing to revoke",
      first: revoke(INVITED), second: revoke(INVITED), answers: "revoked,refused:not_invited", user: INVITED, active: 0 },
    { name: "two re-invitations: one succeeds, the other is told they are invited",
      first: invite(REVOKED), second: invite(REVOKED), answers: "invited,refused:already_invited", user: REVOKED, active: 1 },
    { name: "re-invitation, then revocation",
      first: invite(REVOKED), second: revoke(REVOKED), answers: "invited,revoked", user: REVOKED, active: 0 },
    { name: "revocation, then re-invitation",
      first: revoke(INVITED), second: invite(INVITED), answers: "revoked,invited", user: INVITED, active: 1 },
    { name: "registration, then revocation: the place was taken while invited, and stays",
      first: register(INVITED), second: revoke(INVITED), answers: "claimed,revoked", user: INVITED, active: 0, status: "going" },
    { name: "revocation, then registration: no place without an invitation",
      first: revoke(INVITED), second: register(INVITED), answers: "revoked,refused:not_invited", user: INVITED, active: 0, status: undefined },
  ];
  for (const { name, first, second, answers, user, active, ...rest } of cases) {
    const model = world(check);
    const result = await race(model, first, second);
    add(`concurrency: ${name}`,
      result.answers.join() === answers && result.finished === "first,second" &&
        invitesOf(model, user).length === 1 && invitesOf(model, user)[0].IsActive === active &&
        (!("status" in rest) || registrationIn(model, INVITE, user)?.Status === rest.status) && model.locks.size === 0,
      result);
  }
}

async function behaviour(app: App, check: string): Promise<Check[]> {
  const { checks, add } = collector();
  for (const [name, section] of Object.entries({ checkEvents, checkInvitations, checkConcurrency })) {
    try {
      await section(app, check, add);
    } catch (error) {
      add(`${name} ran to the end`, false, error instanceof Error ? error.message : String(error));
    }
  }
  return checks;
}

/* ------------------------------------------------------------ 6. the defects */

const EVENTS = "lib/data/events.ts";
const REGISTRATIONS = "lib/data/registrations.ts";

const DEFECTS: Defect[] = [
  { name: "the event list has no filter", file: EVENTS, from: "WHERE  IsActive = 1\nORDER  BY StartsAt", to: "ORDER  BY StartsAt" },
  { name: "the event read has no filter", file: EVENTS, from: "FROM   dbo.Events_Events\nWHERE  Id = @id AND IsActive = 1", to: "FROM   dbo.Events_Events\nWHERE  Id = @id" },
  { name: "the locked event read has no filter", file: EVENTS, from: "OrganizerId, CreatedAt, UpdatedAt\nFROM   dbo.Events_Events WITH (UPDLOCK, ROWLOCK)\nWHERE  Id = @id AND IsActive = 1", to: "OrganizerId, CreatedAt, UpdatedAt\nFROM   dbo.Events_Events WITH (UPDLOCK, ROWLOCK)\nWHERE  Id = @id" },
  { name: "the bare event lock has no filter", file: EVENTS, from: "SELECT Id\nFROM   dbo.Events_Events WITH (UPDLOCK, ROWLOCK)\nWHERE  Id = @id AND IsActive = 1", to: "SELECT Id\nFROM   dbo.Events_Events WITH (UPDLOCK, ROWLOCK)\nWHERE  Id = @id" },
  { name: "the board's invitations have no filter", file: EVENTS, from: "FROM   dbo.Events_EventInvites\nWHERE  IsActive = 1\n", to: "FROM   dbo.Events_EventInvites\n" },
  { name: "one event's invitations have no filter", file: EVENTS, from: "WHERE  EventId = @id AND IsActive = 1", to: "WHERE  EventId = @id" },
  { name: "an edit reaches a deleted event", file: EVENTS, from: "`WHERE Id = @id AND IsActive = 1`", to: "`WHERE Id = @id`" },
  { name: "a status change reaches a deleted event", file: EVENTS, from: "AND Status = @expectedStatus AND IsActive = 1`", to: "AND Status = @expectedStatus`" },
  { name: "deleting leaves DeletedAt empty", file: EVENTS, from: "SET    IsActive = 0, DeletedAt = @now, ", to: "SET    IsActive = 0, " },
  { name: "deleting leaves IsActive set", file: EVENTS, from: "SET    IsActive = 0, DeletedAt = @now, ", to: "SET    DeletedAt = @now, " },
  { name: "revoking deletes the row", file: EVENTS, from: "UPDATE dbo.Events_EventInvites\nSET    IsActive = 0\n", to: "DELETE FROM dbo.Events_EventInvites\n" },
  { name: "revoking reaches everybody invited", file: EVENTS, from: "SET    IsActive = 0\nWHERE  EventId = @eventId AND UserId = @userId", to: "SET    IsActive = 0\nWHERE  EventId = @eventId" },
  { name: "inviting again only ever inserts", file: EVENTS, from: "AND UserId = @userId AND IsActive = 0;", to: "AND UserId = @userId AND IsActive = 0 AND IsActive = 1;" },
  { name: "a first invitation is never written", file: EVENTS, from: "if (reactivated.rowsAffected[0] === 0) {", to: "if (reactivated.rowsAffected[0] < 0) {" },
  { name: "the event is read without its lock", file: EVENTS, from: "OrganizerId, CreatedAt, UpdatedAt\nFROM   dbo.Events_Events WITH (UPDLOCK, ROWLOCK)", to: "OrganizerId, CreatedAt, UpdatedAt\nFROM   dbo.Events_Events" },
  { name: "a registration write ignores a deleted parent", file: REGISTRATIONS, from: " AND e.IsActive = 1)`;\n  if", to: ")`;\n  if" },
  { name: "a conditional registration write ignores a deleted parent", file: REGISTRATIONS, from: " AND e.IsActive = 1)`;\n  }", to: ")`;\n  }" },
];

/* ---------------------------------------------------------------------- run */

const { checks, add } = collector();

/* 1. The migration. */
const batches = batchesOf(MIGRATION);
const added = batches.map((batch) => ADD_COLUMN.exec(batch)).filter((match) => match !== null);
const constraint = batches.map((batch) => ADD_CHECK.exec(batch)?.[1]).find((expression) => expression !== undefined) ?? "";
const backfill = /^UPDATE dbo\.Events_Events SET IsActive = 0 WHERE (.+)$/.exec(batches[2] ?? "")?.[1] ?? "";
add("migration: four batches -- both columns, then the backfill, then the constraint",
  batches.length === 4 && added.length === 2 && ADD_COLUMN.test(batches[0]) && ADD_COLUMN.test(batches[1]) && backfill !== "" && ADD_CHECK.test(batches[3]), batches);
add("migration: exactly the two approved tables, each with a named default",
  added.map((match) => `${match[1]}:${match[2]}`).sort().join() ===
    "Events_EventInvites:DF_Events_EventInvites_IsActive,Events_Events:DF_Events_Events_IsActive");
add("migration: it deletes nothing, drops nothing and skips no validation",
  !/\b(DELETE|TRUNCATE|DROP|MERGE|NOCHECK|INDEX)\b/i.test(batches.join(" ")));
if (constraint !== "" && backfill !== "") {
  const old = { live: eventRow(LIVE), cancelled: eventRow(CANCELLED, { Status: "cancelled" }), deleted: eventRow(DELETED, { DeletedAt: DELETED_AT }), both: eventRow(DRAFT, { Status: "cancelled", DeletedAt: DELETED_AT }) };
  const migrated = Object.entries(old).map(([name, row]) => {
    const full: Row = { DeletedAt: null, ...row, IsActive: 1 };
    return [name, matches(backfill, full) ? { ...full, IsActive: 0 } : full] as const;
  });
  add("migration: live and cancelled events start active, deleted ones inactive",
    migrated.map(([name, row]) => `${name}=${row.IsActive}`).join() === "live=1,cancelled=1,deleted=0,both=0");
  add("migration: every row it leaves satisfies its constraint", migrated.every(([, row]) => satisfiesCheck(constraint, row)));
  const combinations = [[1, null], [0, DELETED_AT], [1, DELETED_AT], [0, null]] as const;
  add("migration: the constraint admits the two valid combinations and refuses the other two",
    combinations.map(([IsActive, DeletedAt]) => satisfiesCheck(constraint, { IsActive, DeletedAt })).join() === "true,true,false,false");
}

/* 2. Every read of the two tables, new ones included. */
const dataDir = new URL("../lib/data/", import.meta.url);
const reads = readdirSync(dataDir).filter((name) => /^[^.]+\.ts$/.test(name)).flatMap((name) =>
  [...readFileSync(new URL(name, dataDir), "utf8").matchAll(/`[^`]*`/g)].map((match) => ({ name, text: flatten(match[0].slice(1, -1)) })))
  .filter(({ text }) => /\bSELECT\b.*\b(?:FROM|JOIN) dbo\.Events_(?:Events|EventInvites)\b/.test(text));
const unfiltered = reads.filter(({ text }) => !/\bWHERE\b.*\bIsActive = 1\b/.test(text));
add("reads: every SELECT from the two tables filters on IsActive = 1", reads.length >= 6 && unfiltered.length === 0, { reads: reads.length, unfiltered });
add("reads: DeletedAt decides nothing in lib/data", readdirSync(dataDir).filter((name) => name.endsWith(".ts"))
  .every((name) => !/DeletedAt IS (NOT )?NULL/.test(readFileSync(new URL(name, dataDir), "utf8"))));

/* 3 to 5. */
checks.push(...(await behaviour(await loadApp(), constraint)));

/* 6. */
for (const [index, defect] of DEFECTS.entries()) {
  const found = (await behaviour(await loadApp(index), constraint)).filter((check) => !check.ok);
  add(`noticed: ${defect.name}`, found.length > 0, found.map((check) => (/ran to the end$/.test(check.name) ? `${check.name}: ${check.detail}` : check.name)));
}

for (const check of checks) {
  if (!check.ok) console.log(`FAIL  ${check.name}${check.detail ? `  (${check.detail})` : ""}`);
  else if (process.argv.includes("--verbose")) console.log(`  ok  ${check.name}${check.name.startsWith("noticed") ? `  <- ${check.detail}` : ""}`);
}
const passed = checks.filter((check) => check.ok).length;
console.log(`check:soft-delete -- ${passed}/${checks.length} checks passed`);
process.exitCode = passed === checks.length ? 0 : 1;
