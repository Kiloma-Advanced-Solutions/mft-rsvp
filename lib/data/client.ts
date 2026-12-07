/**
 * The SQL Server connection pools. SERVER ONLY.
 *
 * `import "server-only"` on the line below is the database boundary. It is the
 * deepest point in the chain, so it protects everything above it transitively:
 * this is the only module that reads the connection strings or owns the pools'
 * lifecycle, every module that reaches a database comes through it, and a
 * Client Component that reached `lib/db.ts` would trip this import on the way
 * down. That is why the marker lives here and nowhere else.
 *
 * Its siblings under `lib/data/` do import `mssql` themselves, for the type
 * constants a parameter needs -- `sql.UniqueIdentifier` and the rest. That is
 * not a breach of the boundary: a type constant names a column type, carries no
 * connection and opens nothing. What belongs here alone is the configuration
 * and the pools.
 *
 *   Server Component / Route Handler -> lib/db.ts -> lib/data/* -> mssql -> SQL Server
 *
 * TWO POOLS (M14-D1). The Events tables and the organization's People
 * directory are on two different SQL Server instances in the organization, so
 * each has its own connection string and its own pool:
 *
 *   EVENTS_DB_CONNECTION_STRING          `getPool()` -- every Events read and
 *                                        write, and `inTransaction`. Unchanged.
 *   EVENTS_PEOPLE_DB_CONNECTION_STRING   `readPeople()` -- one SELECT at a time
 *                                        against People, read-only, never in a
 *                                        transaction. The pool itself is not
 *                                        exported.
 *
 * Both are required wherever they are used, with no fallback from one to the
 * other (M14-D2): DEV sets the two to the same value. No SQL statement names
 * both People and an `Events_*` table -- the two servers cannot join -- so the
 * reads that need both run one statement on each and combine them by a key the
 * database matched (`./people.ts`, `./users.ts`).
 *
 * The pools are independent: separate caches, separate configuration, created
 * lazily on first use, and a failure of one -- a bad string, an unreachable
 * server, an `error` event -- never touches the other. The database
 * administration CLIs (`migrate.mts`, `seed.mts`) read only the Events string,
 * and only `db:check` reads both.
 *
 * Configuration is one complete connection string per pool, so the server,
 * database, credentials, encryption and the driver's pool and timeout options
 * are described by the environment rather than assembled in code. Nothing
 * security-related is set or overridden here: no `encrypt`, no
 * `trustServerCertificate`, no TDS version. If a deployment needs different
 * settings, it says so in its own connection string.
 *
 * Nothing in this file logs a connection string, and the "not configured"
 * errors name the variable without quoting its value.
 *
 * The database administration CLIs -- `migrate.mts`, `seed.mts` -- do not come
 * through here. They cannot: `server-only` is a specifier that only Next's
 * compiler resolves, and a bare-Node script has no way to import it. They open
 * their own short-lived pool and close it on the way out, which is what a
 * one-shot process wants anyway.
 */

import "server-only";

import sql from "mssql";
import type { ConnectionPool, Request, Transaction } from "mssql";

import { log, setLogRedactor } from "../log";
import { outsideRequestContext } from "../requestContext";
import { PEOPLE_CONNECTION_STRING_VAR, PeopleConfigError } from "./peopleTable.mts";
import { createRedactor } from "./redact.mts";

/**
 * Anything that can hand out an Events request: the Events pool, or a
 * transaction on it.
 *
 * A function that takes one of these can be called from inside a transaction or
 * outside it, which is what lets a read be reused by a locked write path
 * without a second copy of the statement.
 *
 * The two are not interchangeable in one respect: a `Transaction` owns a single
 * dedicated connection, so its requests must be issued one after another.
 * `Promise.all` over a transaction fails with "There is another request in
 * progress"; over the pool it is fine, because every request gets its own
 * connection.
 */
export type Runner = ConnectionPool | Transaction;

/**
 * The Events connection's variable.
 *
 * Exported so the message that complains about it and the documentation in
 * `.env.example` cannot drift from the name actually read.
 */
export const CONNECTION_STRING_VAR = "EVENTS_DB_CONNECTION_STRING";

function readEventsConnectionString(): string {
  const value = process.env[CONNECTION_STRING_VAR];
  if (value === undefined || value.trim() === "") {
    // Names the variable, never its value.
    throw new Error(
      `${CONNECTION_STRING_VAR} is not set. Copy .env.example to .env.local and ` +
        `set it to the SQL Server connection string for your environment.`,
    );
  }
  return value;
}

/**
 * The People connection string, or a `PeopleConfigError` -- never the Events
 * string in its place (M14-D2). Sign-in reports the error as misconfiguration.
 */
function readPeopleConnectionString(): string {
  const value = process.env[PEOPLE_CONNECTION_STRING_VAR];
  if (value === undefined || value.trim() === "") {
    throw new PeopleConfigError("people_connection_missing");
  }
  return value;
}

/**
 * The application log masks both connection strings' credentials and hosts in
 * every line, the way the database CLIs mask their own output -- a driver
 * error can quote the text it was given, and the log is where such errors end
 * up.
 *
 * Installed here, when this module loads and before either pool can exist,
 * because this is the one module that reads the connection strings: the
 * secrets and the code that hides them stay in the same place, and nothing
 * else has to read the variables to protect them. One redactor for both, so
 * the longest-first masking holds across the two (`createRedactor`). A
 * missing value contributes nothing; the pool that needs it reports that on
 * first use, without opening anything.
 */
const connectionStringsForRedaction = [CONNECTION_STRING_VAR, PEOPLE_CONNECTION_STRING_VAR]
  .map((name) => process.env[name])
  .filter((value): value is string => value !== undefined && value.trim() !== "");
if (connectionStringsForRedaction.length > 0) {
  const [first, ...rest] = connectionStringsForRedaction;
  setLogRedactor(createRedactor(first, ...rest));
}

/** Which pool a line or a cache entry is about; the log's `reason`. */
type PoolName = "events" | "people";

/**
 * `next dev` re-evaluates modules on every edit, so a module-scoped pool would
 * leak a fresh one on every save. Hence `globalThis`, which survives that --
 * one key per pool, so the two caches never share an entry.
 *
 * The **promise** is cached rather than the pool, so callers that arrive while
 * the first connection is still opening share that attempt instead of racing to
 * build a second pool.
 */
const globalForPool = globalThis as typeof globalThis & {
  __eventsBoardPool?: Promise<ConnectionPool>;
  __eventsBoardPeoplePool?: Promise<ConnectionPool>;
};

const CACHE_KEY = {
  events: "__eventsBoardPool",
  people: "__eventsBoardPeoplePool",
} as const satisfies Record<PoolName, keyof typeof globalForPool>;

/**
 * The pool `name` names, connected. Safe to call on every request: the first
 * call opens it and every later one gets the same connection. Both pools are
 * built by this one function, so they behave identically and differ only in
 * where their connection string comes from.
 */
function connectedPool(name: PoolName, readConnectionString: () => string): Promise<ConnectionPool> {
  const key = CACHE_KEY[name];
  const existing = globalForPool[key];
  if (existing) return existing;

  // Read, and constructed, before anything is cached: a missing or malformed
  // string throws here, to this caller, and leaves the cache empty -- so the
  // next caller tries again rather than inheriting the failure.
  const pool = new sql.ConnectionPool(readConnectionString());
  const pending = pool.connect();
  globalForPool[key] = pending;

  /**
   * Drop this attempt from the cache, but only if it is still the current one --
   * a later call may already have replaced it.
   */
  const forget = () => {
    if (globalForPool[key] === pending) {
      delete globalForPool[key];
    }
  };

  // A first connection that fails must not be cached forever. Without this the
  // rejected promise is handed to every later caller and the only way back is a
  // server restart -- so a database that was briefly unreachable would look
  // permanently unreachable.
  pending.catch(forget);

  // Same reasoning once the pool is up: a pool that has errored is not worth
  // handing out, so the next caller builds a new one -- and this one is closed
  // rather than merely dropped.
  //
  // Forgetting alone was not enough. By the time `error` fires the pool has
  // connected, so it owns a live connection pool of its own; dropping the last
  // reference without closing leaves those sockets open and their reaper
  // running until they idle out, while the next request builds a second pool
  // beside them. Closing a pool that never connected is a no-op in the driver,
  // and closing one twice is guarded there too, so this is safe on every path.
  //
  // Logged here because nothing else will see it: no request is waiting on an
  // idle connection. Outside any request context, because the socket that
  // failed carries the context of whichever request opened it. The reason
  // names the pool, so a People outage is told apart from an Events one.
  pool.on("error", (error: unknown) => {
    outsideRequestContext(() => log.error("db.pool_error", { component: "db", reason: name, err: error }));
    forget();
    void pool.close().catch(() => undefined);
  });

  // And if anything closes it, the cache must not keep serving a closed pool.
  const close = pool.close.bind(pool);
  pool.close = ((...args: Parameters<typeof close>) => {
    forget();
    return close(...args);
  }) as typeof pool.close;

  return pending;
}

/**
 * The Events pool, connected. Every Events read and write, and
 * `inTransaction`, use it; nothing about People does.
 */
export function getPool(): Promise<ConnectionPool> {
  return connectedPool("events", readEventsConnectionString);
}

/**
 * Runs one read-only statement against People and returns its rows.
 *
 * The only way into the People pool, and deliberately narrow: one request,
 * bound by `bind`, on a pooled connection -- never a transaction, so no People
 * read can sit inside an Events transaction or hold anything open between
 * statements. The statement is a SELECT built by `./people.ts` or `./users.ts`
 * from the validated table name; `check:tsql` refuses a write to anything not
 * named `Events_*`, and the login is SELECT-only (M14-D5).
 *
 * A missing People connection string is a `PeopleConfigError`; an unreachable
 * server or a failing statement is the driver's error. Either way it throws --
 * a People read that could not run is never an empty answer.
 */
export async function readPeople<Row>(statement: string, bind: (request: Request) => void): Promise<Row[]> {
  const pool = await connectedPool("people", readPeopleConnectionString);
  const request = pool.request();
  bind(request);
  const result = await request.query<Row>(statement);
  return result.recordset;
}

/**
 * Runs `work` in a transaction on the Events pool, all of it or none. There is
 * no People transaction: People is only ever read, one statement at a time.
 *
 * Lives here rather than beside any one table because more than one module now
 * needs it: events are written across three tables, and a seat claim has to
 * hold a lock across a read, a decision and a write.
 *
 * Same defensive shape as `migrate.mts` and `seed.mts`: the server can abort a
 * transaction on its own -- a deadlock victim is exactly that -- after which
 * rolling back again throws, and the `rollback` event is how we know it
 * happened.
 */
export async function inTransaction<T>(
  pool: ConnectionPool,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  const transaction = new sql.Transaction(pool);

  let abortedByServer = false;
  transaction.on("rollback", () => {
    abortedByServer = true;
  });

  await transaction.begin();

  try {
    const result = await work(transaction);
    await transaction.commit();
    return result;
  } catch (error) {
    // A rollback that fails is logged and otherwise ignored: the error worth
    // propagating is the one that made us roll back, and the caller's boundary
    // reports that one.
    if (!abortedByServer) {
      await transaction.rollback().catch((rollbackError: unknown) => {
        log.error("db.rollback_failed", { component: "db", err: rollbackError });
      });
    }
    throw error;
  }
}

/**
 * Close both pools, whichever are open.
 *
 * For scripts and one-shot processes that need the event loop to drain. The
 * application never calls this: its pools are meant to live as long as the
 * server, and closing them would only add reconnection cost to the next
 * request. A pool that was never asked for is not opened in order to be
 * closed: only cached attempts are looked at.
 */
export async function closePool(): Promise<void> {
  await Promise.all(
    (Object.values(CACHE_KEY) as Array<(typeof CACHE_KEY)[PoolName]>).map(async (key) => {
      const existing = globalForPool[key];
      if (!existing) return;

      delete globalForPool[key];

      // A pool that never connected has nothing to close, and its rejection has
      // already been reported to whoever asked for it.
      const pool = await existing.catch(() => null);
      await pool?.close();
    }),
  );
}
