/**
 * Holds the HTTP surface of `app/api`: which method each route answers, that
 * every POST must declare JSON, and what the three operations that used to be
 * HTTP `DELETE` answer now that they are POST.
 *
 *   npm run check:http
 *
 * It runs the real route files, `lib/apiHandler.ts`, `lib/events.ts` and
 * `lib/permissions.ts`, with three things replaced: the store (`lib/db.ts`),
 * the session (`lib/session.ts`) and the mail service. The replacements count
 * every use of themselves, which is how "refused before anything happened" is
 * checked rather than assumed.
 *
 *   1. the routes on disk and their methods, and what the client calls;
 *   2. the `Content-Type` grammar;
 *   3. every POST route refuses a request that does not declare JSON, before
 *      it reads a session, the store or the mail service;
 *   4. deleting, withdrawing and revoking: every answer, and its audit row;
 *   5. PATCH and GET ask for no content type; what an event in progress still
 *      allows and one that has ended refuses, the dates a PATCH may move, and
 *      who may be sent which event;
 *   6. the checks themselves: each defect in `DEFECTS` is put into a copy of
 *      the source in memory, and sections 2 to 5 must notice it.
 *
 * WHAT THIS DOES NOT PROVE. The store is a stand-in that answers as told: what
 * the writes do to a database is `check:soft-delete` and a real one. Nor does a
 * browser take part, so that a cross-origin page is stopped by the preflight is
 * the browser's behaviour, not something shown here.
 *
 * Node built-ins only; no database, server, network or environment file.
 */

import { readdirSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";

import type { AuditInput } from "../lib/audit.ts";
import type { EventRecord, Registration, ResolvedUser, User } from "../lib/types.ts";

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

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// The address a shared link is built from, as a deployment under a prefix has it.
process.env.EVENTS_APP_BASE_URL = "https://board.example.test";
process.env.NEXT_PUBLIC_EVENTS_BASE_PATH = "/MFT_EventsBoard";

/* --------------------------------------------------------- the expected routes */

/** Every route and the methods it answers. Adding one is a decision: see `CLAUDE.md`, "API routes". */
const ROUTES: Record<string, string[]> = {
  "events": ["POST"],
  "events/[id]": ["PATCH"],
  "events/[id]/cancel": ["POST"],
  "events/[id]/delete": ["POST"],
  "events/[id]/invitations/[userId]": ["POST"],
  "events/[id]/invitations/[userId]/revoke": ["POST"],
  "events/[id]/invitations/by-username": ["POST"],
  "events/[id]/people": ["POST"],
  "events/[id]/publish": ["POST"],
  "events/[id]/registrations": ["POST"],
  "events/[id]/registrations/[registrationId]/approve": ["POST"],
  "events/[id]/registrations/[registrationId]/reject": ["POST"],
  "events/[id]/registrations/[registrationId]/remove": ["POST"],
  "events/[id]/registrations/[registrationId]/restore": ["POST"],
  "events/[id]/registrations/withdraw": ["POST"],
  "events/[id]/share-emails/[userId]": ["POST"],
  "events/[id]/share-emails/by-username": ["POST"],
  "session": ["GET", "POST"],
  "user": ["GET"],
};
const POST_ROUTES = Object.keys(ROUTES).filter((route) => ROUTES[route].includes("POST"));

/* ------------------------------------------------------------- the stand-ins */

const uuid = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, role: User["role"] = "member"): User => ({
  id: uuid(n), name: `Person ${n}`, email: `p${n}@example.test`, title: "", role, initials: "P", accent: "blue",
});
const HOST = person(1, "organizer");
const OTHER_HOST = person(2, "organizer");
const ADMIN = person(3, "admin");
const GOING = person(4);
const PENDING = person(5);
const WITHDRAWN = person(6);
const INVITED = person(7);
const STRANGER = person(8);
const PEOPLE = [HOST, OTHER_HOST, ADMIN, GOING, PENDING, WITHDRAWN, INVITED, STRANGER];

const OPEN = uuid(100);
const INVITE = uuid(101);
const CANCELLED = uuid(102);
const ENDED = uuid(103);
const DRAFT = uuid(104);
const ONGOING = uuid(105);
const ONGOING_FULL = uuid(106);
const ONGOING_INVITE = uuid(107);
const ENDED_INVITE = uuid(108);
const CANCELLED_INVITE = uuid(109);
const LATE_DRAFT = uuid(110);
const MISSING = uuid(199);

const event = (id: string, fields: Partial<EventRecord> = {}): EventRecord => ({
  id, title: `Event ${id.slice(-3)}`, summary: "Summary", description: "Description",
  startsAt: "2099-01-01T10:00:00.000Z", endsAt: "2099-01-01T11:00:00.000Z",
  location: { kind: "online", url: "https://example.test/x", platform: "Zoom" }, category: "social", accent: "blue", capacity: 5, access: "open", status: "published",
  organizerId: HOST.id, coHostIds: [], invitedUserIds: [], createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  ...fields,
} as EventRecord);
const OVER = { startsAt: "2020-01-01T10:00:00.000Z", endsAt: "2020-01-01T11:00:00.000Z" };
const RUNNING = { startsAt: "2020-01-01T10:00:00.000Z", endsAt: "2099-01-01T11:00:00.000Z" };
const EVENTS = [
  event(OPEN),
  event(INVITE, { access: "invite", invitedUserIds: [INVITED.id] }),
  event(CANCELLED, { status: "cancelled" }),
  event(ENDED, { ...OVER, access: "approval" }),
  event(DRAFT, { status: "draft" }),
  event(ONGOING, { ...RUNNING, access: "approval" }),
  event(ONGOING_FULL, { ...RUNNING, capacity: 1 }),
  event(ONGOING_INVITE, { ...RUNNING, access: "invite", invitedUserIds: [INVITED.id] }),
  event(ENDED_INVITE, { ...OVER, access: "invite", invitedUserIds: [INVITED.id] }),
  event(CANCELLED_INVITE, { access: "invite", status: "cancelled", invitedUserIds: [INVITED.id] }),
  event(LATE_DRAFT, { ...RUNNING, status: "draft" }),
];
const place = (n: number, eventId: string, user: User, status: Registration["status"]): Registration => ({
  id: uuid(200 + n), eventId, userId: user.id, status, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
});
const PLACES = [
  place(1, OPEN, GOING, "going"),
  place(2, OPEN, PENDING, "pending"),
  place(3, OPEN, WITHDRAWN, "cancelled"),
  place(4, CANCELLED, GOING, "going"),
  place(5, ENDED, GOING, "going"),
  place(6, ENDED, PENDING, "pending"),
  place(7, ENDED, WITHDRAWN, "removed"),
  place(8, ONGOING, GOING, "going"),
  place(9, ONGOING, PENDING, "pending"),
  place(10, ONGOING, WITHDRAWN, "removed"),
];

/** What one request found and did. `uses` is every touch of a replaced module; `writes` the ones that write. */
type World = { viewer: User | null; answers: Record<string, unknown>; uses: string[]; writes: unknown[]; audit: AuditInput[] };
let world: World;
const resetWorld = (viewer: User | null, answers: Record<string, unknown> = {}) => {
  world = { viewer, answers, uses: [], writes: [], audit: [] };
};

const READS: Record<string, (...args: never[]) => unknown> = {
  "events.get": (id: string) => EVENTS.find((candidate) => candidate.id === id) ?? null,
  "registrations.list": ({ eventId }: { eventId: string }) => PLACES.filter((row) => row.eventId === eventId),
  "registrations.get": (id: string) => PLACES.find((row) => row.id === id) ?? null,
  "users.get": (id: string): ResolvedUser | null => {
    const user = PEOPLE.find((candidate) => candidate.id === id);
    return user ? { user, standing: "active", hasEmail: true } as ResolvedUser : null;
  },
  "users.getMany": (ids: string[]) =>
    PEOPLE.filter((user) => ids.includes(user.id)).map((user) => ({ user, standing: "active", hasEmail: true })),
};

const store = new Proxy({}, {
  get: (_target, group: string) => new Proxy({}, {
    get: (_inner, name: string) => async (...args: never[]) => {
      const key = `${group}.${name}`;
      if (key === "audit.record") return void world.audit.push(args[0]);
      world.uses.push(key);
      if (key in READS) return READS[key](...args);
      world.writes.push([key, ...args]);
      if (!(key in world.answers)) throw new Error(`stand-in store: ${key} was not expected`);
      return world.answers[key];
    },
  }),
});

const globals = globalThis as unknown as { __httpCheck: unknown };
let refuseSession: () => never;
globals.__httpCheck = {
  db: store,
  getCurrentUser: async () => {
    world.uses.push("session.getCurrentUser");
    return world.viewer ?? refuseSession();
  },
  touch: (name: string, ...args: unknown[]) => {
    world.uses.push(name);
    if (name in world.answers) {
      world.writes.push([name, ...args]);
      return world.answers[name];
    }
    throw new Error(`stand-in: ${name} was not expected`);
  },
};

/* ---------------------------------------------------------------- the defects */

type Defect = { name: string; file: string; from: string; to: string };
const HANDLER = "lib/apiHandler.ts";
const DELETE_ROUTE = "app/api/events/[id]/delete/route.ts";
const WITHDRAW_ROUTE = "app/api/events/[id]/registrations/withdraw/route.ts";
const REVOKE_ROUTE = "app/api/events/[id]/invitations/[userId]/revoke/route.ts";

const DEFECTS: Defect[] = [
  { name: "no POST is asked for JSON", file: HANDLER, from: "    requireJsonPost(request);\n", to: "" },
  { name: "JSON is asked for only after the handler ran", file: HANDLER, from: "    requireJsonPost(request);\n    return { response: await handler(...args), threw: false };", to: "    const response = await handler(...args);\n    requireJsonPost(request);\n    return { response, threw: false };" },
  { name: "a missing content type is let through", file: HANDLER, from: "value !== null && JSON_CONTENT_TYPE", to: "value === null || JSON_CONTENT_TYPE" },
  { name: "a value that only mentions JSON is let through", file: HANDLER, from: "JSON_CONTENT_TYPE.test(value)", to: 'value.toLowerCase().includes("application/json")' },
  { name: "a value that only starts with JSON is let through", file: HANDLER, from: "JSON_CONTENT_TYPE.test(value)", to: 'value.toLowerCase().startsWith("application/json")' },
  { name: "the casing of the content type matters", file: HANDLER, from: '  "i",\n', to: '  "",\n' },
  { name: "parameters are refused", file: HANDLER, from: "JSON_CONTENT_TYPE.test(value)", to: 'value.toLowerCase() === "application/json"' },
  { name: "a POST with no body is not asked", file: HANDLER, from: 'request?.method === "POST" &&', to: 'request?.method === "POST" && request.body !== null &&' },
  { name: "a PATCH is asked too", file: HANDLER, from: 'request?.method === "POST" &&', to: 'request !== undefined && request.method !== "GET" &&' },
  { name: "a GET is asked too", file: HANDLER, from: 'request?.method === "POST" &&', to: 'request !== undefined && request.method !== "PATCH" &&' },
  ...[DELETE_ROUTE, WITHDRAW_ROUTE, REVOKE_ROUTE].map((file) => ({
    name: `${file} answers its old method again`, file, from: "export const POST =", to: "export const DELETE =",
  })),
  { name: "deleting does not ask who manages the event", file: DELETE_ROUTE, from: "!canManageEvent(detail.event, viewer)", to: "false" },
  { name: "deleting an event that is gone succeeds", file: DELETE_ROUTE, from: "if (!deleted)", to: "if (false)" },
  { name: "deleting is audited as something else", file: DELETE_ROUTE, from: '"event.delete"', to: '"event.cancel"' },
  { name: "withdrawing ignores the rules", file: WITHDRAW_ROUTE, from: 'availability.state !== "registered" || !existing', to: "!existing" },
  { name: "withdrawing is audited as something else", file: WITHDRAW_ROUTE, from: '"registration.withdraw"', to: '"registration.register"' },
  { name: "revoking ignores the rules", file: REVOKE_ROUTE, from: 'if (availability.state === "closed")', to: "if (false)" },
  { name: "revoking is audited as something else", file: REVOKE_ROUTE, from: '"invitation.revoke"', to: '"invitation.add"' },
  { name: "revoking does not ask who manages the event", file: "app/api/events/[id]/invitations/[userId]/target.ts", from: "!canManageEvent(detail.event, viewer)", to: "false" },
  { name: "an event is over once it starts", file: "lib/permissions.ts", from: 'if (hasEnded(event.endsAt, now)) return { startsAt: "ended", endsAt: "ended" };', to: 'if (hasEnded(event.startsAt, now)) return { startsAt: "ended", endsAt: "ended" };' },
  { name: "an event in progress may be ended in the past", file: "lib/permissions.ts", from: "locks.startsAt && hasEnded(next.endsAt, now)", to: "false" },
  { name: "inviting first is suggested whether or not it is possible", file: "lib/shareEmail.ts", from: "      invitable\n", to: "      true\n" },
];

/* ----------------------------------------------------------- loading the routes */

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
const touching = (names: string[]) =>
  names.map((name) => `export const ${name} = async (...args) => globalThis.__httpCheck.touch(${JSON.stringify(name)}, ...args);`).join("");

registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? "";
    if (parent.includes("/node_modules/")) return next(specifier, context);
    if (specifier === "server-only") return inline("");
    if (/^(@\/lib|\.)\/db(\.ts)?$/.test(specifier)) return inline("export const db = globalThis.__httpCheck.db;");
    if (specifier === "@/lib/session") {
      return inline(`export const getCurrentUser = () => globalThis.__httpCheck.getCurrentUser();${touching(["issueSession", "listPersonas", "signIn"])}`);
    }
    if (specifier === "./services/emails/sendEventShareEmail") return inline(touching(["sendEventShareEmail"]));
    if (specifier === "./client") return inline(touching(["getPool", "inTransaction", "readPeople"]));
    let target = specifier.startsWith("@/") ? new URL(`../${specifier.slice(2)}`, import.meta.url).href : specifier;
    if (/^(\.\.?\/|file:)/.test(target) && !/\.[cm]?[jt]sx?(\?.*)?$/.test(target)) target += ".ts";
    const resolved = next(target, context);
    const defect = DEFECT.exec(parent);
    return defect && /\/(lib|app)\//.test(resolved.url) && !DEFECT.test(resolved.url)
      ? { ...resolved, url: `${resolved.url}?defect=${defect[1]}` }
      : resolved;
  },
  load(url, context, next) {
    const index = DEFECT.exec(url);
    const defect = index ? DEFECTS[Number(index[1])] : undefined;
    if (!defect || !decodeURIComponent(url).includes(`/${defect.file}?`)) return next(url, context);
    const source = read(defect.file);
    if (source.split(defect.from).length !== 2) throw new Error(`the defect "${defect.name}" no longer fits ${defect.file}`);
    return { format: "module-typescript", source: source.replace(defect.from, () => defect.to), shortCircuit: true };
  },
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type App = { routes: Record<string, Record<string, Handler | undefined>>; isJsonContentType: (value: string | null) => boolean };

async function loadApp(defect?: number): Promise<App> {
  const suffix = defect === undefined ? "" : `?defect=${defect}`;
  const load = (path: string) => import(new URL(`../${path}${suffix}`, import.meta.url).href);
  const { ApiError } = (await load("lib/api.ts")) as typeof import("../lib/api.ts");
  refuseSession = () => {
    throw ApiError.unauthorized("session_expired", "missing");
  };
  const { isJsonContentType } = (await load(HANDLER)) as typeof import("../lib/apiHandler.ts");
  const routes: App["routes"] = {};
  for (const route of Object.keys(ROUTES)) routes[route] = await load(`app/api/${route}/route.ts`);
  return { routes, isJsonContentType };
}

/* ------------------------------------------------------------------- requests */

type Params = Record<string, string>;
const JSON_HEADERS = { "Content-Type": "application/json" };
type Answer = { status: number; body: { error?: { code?: string; message?: string } } & Record<string, unknown>; uses: string[]; writes: unknown[]; audit: AuditInput[] };

const PARAMS: Params = { id: OPEN, userId: INVITED.id, registrationId: PLACES[1].id };

async function send(
  app: App, method: string, route: string, viewer: User | null,
  { params = PARAMS, headers = JSON_HEADERS, body, answers }: {
    params?: Params; headers?: Record<string, string>; body?: BodyInit; answers?: Record<string, unknown>;
  } = {},
): Promise<Answer> {
  resetWorld(viewer, answers);
  const handler = app.routes[route][method];
  if (!handler) return { status: 405, body: {}, uses: [], writes: [], audit: [] };
  const path = route.replace(/\[(\w+)\]/g, (_, name: string) => params[name]);
  // As bytes, so that no `Content-Type` is made up for a text body.
  const request = new Request(`http://localhost/api/${path}`, {
    method, headers, body: typeof body === "string" ? new TextEncoder().encode(body) : body,
  });
  const response = await handler(request, { params: Promise.resolve(params) });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as Answer["body"], uses: world.uses, writes: world.writes, audit: world.audit };
}

/** Everything a caller or the audit log can tell about one answer, on one line. */
function told(answer: Answer): string {
  const row = answer.audit[0];
  const wrote = answer.writes.map((write) => (write as unknown[])[0]).join("+") || "-";
  return [
    answer.status, answer.body.error?.code ?? "-", wrote,
    answer.audit.length === 1 ? `${row.operation} ${row.outcome} ${row.reasonCode ?? "-"}` : `${answer.audit.length} rows`,
  ].join(" | ");
}

/* ---------------------------------------------------------------- the grammar */

const ACCEPTED = [
  "application/json", "Application/JSON", "APPLICATION/JSON;CHARSET=UTF-8", "application/json; charset=utf-8", "application/json;charset=utf-8",
  "application/json ; charset=utf-8", 'application/json; charset="utf-8"', 'application/json; profile="a;b,\\"c"', "application/json; a=1; b=2", "application/json;",
];
const REFUSED: (string | null)[] = [
  null, "", " ", "application/x-www-form-urlencoded", "application/x-www-form-urlencoded; charset=UTF-8", "multipart/form-data", "multipart/form-data; boundary=x",
  "text/plain", "text/plain;charset=UTF-8", "text/json", "application/jsonp", "application/json5", "application/json-patch+json", "application/problem+json",
  "xapplication/json", "text/plain; application/json", "text/plain; x=application/json", "text/plain, application/json", "application/json, text/plain",
  "application/json text/plain", "application/json; charset", "application/json; =utf-8", 'application/json; charset="utf-8', "application/json charset=utf-8",
  "application / json", "application/", "json", "*/*",
];

/* ---------------------------------------------------------- sections 2 to 5 */

async function behaviour(app: App): Promise<Check[]> {
  const { checks, add } = collector();

  /* 2. The grammar. */
  const missed = ACCEPTED.filter((value) => !app.isJsonContentType(value));
  add("content type: application/json, any casing, any well-formed parameters", missed.length === 0, missed);
  const let_in = REFUSED.filter((value) => app.isJsonContentType(value));
  add("content type: nothing else, however much it looks like it", let_in.length === 0, let_in);
  const started = performance.now();
  app.isJsonContentType(`application/json${";  ".repeat(20_000)}!`);
  app.isJsonContentType(`application/json; a="${"\\a".repeat(20_000)}`);
  add("content type: a long hostile value is answered at once", performance.now() - started < 500);

  /* 3. Every POST. */
  const form = () => {
    const data = new FormData();
    data.set("userId", GOING.id);
    return data;
  };
  const wrong: [string, { headers: Record<string, string>; body?: BodyInit }][] = [
    ["no header, no body", { headers: {} }],
    ["no header, a JSON body", { headers: {}, body: "{}" }],
    ["urlencoded", { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "userId=x" }],
    ["multipart", { headers: {}, body: form() }],
    ["text/plain carrying JSON", { headers: { "Content-Type": "text/plain" }, body: "{}" }],
    ["text/plain naming JSON", { headers: { "Content-Type": "text/plain; x=application/json" }, body: "{}" }],
    ["two values", { headers: { "Content-Type": "application/json, text/plain" }, body: "{}" }],
  ];
  for (const route of POST_ROUTES) {
    const problems: string[] = [];
    for (const viewer of [HOST, null]) {
      for (const [name, init] of wrong) {
        const answer = await send(app, "POST", route, viewer, init);
        const row = answer.audit[0];
        const audited = answer.audit.length === 0
          ? route === "session" || route.endsWith("/people")
          : answer.audit.length === 1 && row.outcome === "invalid" && row.httpStatus === 415 && row.reasonCode === "unsupported_media_type" && row.actor === null;
        if (answer.status !== 415 || answer.body.error?.code !== "unsupported_media_type" || !answer.body.error.message || answer.uses.length > 0 || !audited) {
          problems.push(`${name}: ${told(answer)} [${answer.uses.join()}]`);
        }
      }
    }
    add(`POST ${route}: anything but JSON is a 415, before the session, the store and the mail service`, problems.length === 0, problems);
    // Declared JSON, with no body: it reaches the route, whatever that answers.
    const reached = await send(app, "POST", route, null, { headers: { "Content-Type": "Application/JSON; charset=utf-8" } });
    add(`POST ${route}: declared JSON reaches the route, a body or not`,
      route === "session" ? reached.status !== 415 : reached.status === 401 && reached.body.error?.code === "session_expired", told(reached));
  }
  const badBody = await send(app, "POST", "events", HOST, { body: "{" });
  add("a body that is not JSON is still a 400, by the route's own reading",
    badBody.status === 400 && badBody.audit[0]?.reasonCode === "invalid_json" && badBody.writes.length === 0, told(badBody));

  /* 4. The three operations. */
  const expect = async (name: string, route: string, viewer: User | null, init: Parameters<typeof send>[4], expected: string, body?: unknown) => {
    const answer = await send(app, "POST", route, viewer, init);
    const row = answer.audit[0];
    add(name, told(answer) === expected && (body === undefined || JSON.stringify(answer.body) === JSON.stringify(body)) &&
      row?.httpMethod === "POST" && row.route === `/api/${route.replace(/\[(\w+)\]/g, ":$1")}`, [told(answer), answer.body, row?.route]);
  };
  const REMOVE = "events/[id]/delete";
  const at = (id: string, userId = INVITED.id) => ({ params: { id, userId } });
  await expect("delete: a host deletes the event", REMOVE, HOST, { ...at(OPEN), answers: { "events.remove": true } },
    "200 | - | events.remove | event.delete success -", { deleted: true });
  await expect("delete: an admin does too", REMOVE, ADMIN, { ...at(DRAFT), answers: { "events.remove": true } }, "200 | - | events.remove | event.delete success -");
  await expect("delete: an event already deleted, or that never was, is a 404", REMOVE, HOST, at(MISSING), "404 | not_found | - | event.delete not_found not_found");
  await expect("delete: one the caller may not see is the same 404", REMOVE, STRANGER, at(DRAFT), "404 | not_found | - | event.delete not_found not_found");
  await expect("delete: one they may see but not manage is a 403", REMOVE, OTHER_HOST, at(OPEN), "403 | forbidden | - | event.delete denied forbidden");
  await expect("delete: one deleted meanwhile is a 404", REMOVE, HOST, { ...at(OPEN), answers: { "events.remove": false } }, "404 | not_found | events.remove | event.delete not_found gone");
  await expect("delete: no session is a 401", REMOVE, null, at(OPEN), "401 | session_expired | - | event.delete denied missing");

  const WITHDRAW = "events/[id]/registrations/withdraw";
  const registration = { ...PLACES[0], status: "cancelled" as const };
  const updated = { "registrations.update": { outcome: "updated", registration } };
  await expect("withdraw: a confirmed place is given up", WITHDRAW, GOING, { ...at(OPEN), answers: updated },
    "200 | - | registrations.update | registration.withdraw success -", { registration });
  add("withdraw: it is the caller's own row, set to cancelled, on the status that was read",
    JSON.stringify(world.writes[0]) === JSON.stringify(["registrations.update", OPEN, PLACES[0].id, { status: "cancelled" }, "going"]), world.writes);
  await expect("withdraw: so is a pending request", WITHDRAW, PENDING, { ...at(OPEN), answers: updated }, "200 | - | registrations.update | registration.withdraw success -");
  await expect("withdraw: twice is a 409", WITHDRAW, WITHDRAWN, at(OPEN), "409 | conflict | - | registration.withdraw rejected nothing_to_withdraw");
  await expect("withdraw: with no place at all is the same 409", WITHDRAW, STRANGER, at(OPEN), "409 | conflict | - | registration.withdraw rejected nothing_to_withdraw");
  await expect("withdraw: a host has no place to give up", WITHDRAW, HOST, at(OPEN), "409 | conflict | - | registration.withdraw rejected closed:host");
  await expect("withdraw: closed once the event is cancelled", WITHDRAW, GOING, at(CANCELLED), "409 | conflict | - | registration.withdraw rejected closed:cancelled");
  await expect("withdraw: closed once the event has ended", WITHDRAW, GOING, at(ENDED), "409 | conflict | - | registration.withdraw rejected closed:ended");
  await expect("withdraw: an event the caller may not see is a 404", WITHDRAW, STRANGER, at(INVITE), "404 | not_found | - | registration.withdraw not_found not_found");
  await expect("withdraw: a row that moved first is a 409", WITHDRAW, GOING, { ...at(OPEN), answers: { "registrations.update": { outcome: "stale" } } },
    "409 | conflict | registrations.update | registration.withdraw rejected stale");
  await expect("withdraw: an event deleted first is a 404", WITHDRAW, GOING, { ...at(OPEN), answers: { "registrations.update": { outcome: "gone" } } },
    "404 | not_found | registrations.update | registration.withdraw not_found gone");
  await expect("withdraw: no session is a 401", WITHDRAW, null, at(OPEN), "401 | session_expired | - | registration.withdraw denied missing");

  const REVOKE = "events/[id]/invitations/[userId]/revoke";
  await expect("revoke: a host takes an invitation back", REVOKE, HOST, { ...at(INVITE), answers: { "events.revokeInvitation": { outcome: "revoked" } } },
    "200 | - | events.revokeInvitation | invitation.revoke success -", { revoked: true });
  add("revoke: the audit row names the person it was about", world.audit[0]?.subject?.id === INVITED.id && world.audit[0].subject.type === "user", world.audit[0]);
  await expect("revoke: twice is a 409", REVOKE, HOST, at(INVITE, STRANGER.id), "409 | conflict | - | invitation.revoke rejected not_invited");
  await expect("revoke: an event that is not by invitation is a 409", REVOKE, HOST, at(OPEN), "409 | conflict | - | invitation.revoke rejected closed:not_invite_access");
  await expect("revoke: nobody by that id is a 404", REVOKE, HOST, at(INVITE, uuid(999)), "404 | not_found | - | invitation.revoke not_found not_found");
  await expect("revoke: the invited person may not", REVOKE, INVITED, at(INVITE), "403 | forbidden | - | invitation.revoke denied forbidden");
  await expect("revoke: an event the caller may not see is a 404", REVOKE, STRANGER, at(INVITE), "404 | not_found | - | invitation.revoke not_found not_found");
  await expect("revoke: an event deleted first is a 404", REVOKE, HOST, { ...at(INVITE), answers: { "events.revokeInvitation": { outcome: "gone" } } },
    "404 | not_found | events.revokeInvitation | invitation.revoke not_found gone");
  await expect("revoke: refused under the lock is a 409", REVOKE, HOST, {
    ...at(INVITE), answers: { "events.revokeInvitation": { outcome: "refused", availability: { state: "closed", reason: "not_invited" } } },
  }, "409 | conflict | events.revokeInvitation | invitation.revoke rejected not_invited");
  await expect("revoke: no session is a 401", REVOKE, null, at(INVITE), "401 | session_expired | - | invitation.revoke denied missing");

  /* 5. PATCH and GET. */
  for (const headers of [JSON_HEADERS, { "Content-Type": "text/plain" }, {}]) {
    const answer = await send(app, "PATCH", "events/[id]", HOST, { headers, body: JSON.stringify({ title: "New title" }), answers: { "events.update": EVENTS[0] } });
    add(`PATCH events/[id]: edits as before, declared ${JSON.stringify(headers)}`,
      told(answer) === "200 | - | events.update | event.update success -" && answer.audit[0].httpMethod === "PATCH", told(answer));
  }
  /* An event in progress is active; one that has ended is not. */
  const rowOf = (eventId: string, user: User) => PLACES.find((row) => row.eventId === eventId && row.userId === user.id)?.id ?? "";
  const REGISTRATION = "events/[id]/registrations";
  const row = PLACES[0];
  const ACTIONS: [string, string, User, User | null, Record<string, unknown>, string][] = [
    ["request a place", REGISTRATION, STRANGER, null, { "registrations.claimSeat": { outcome: "claimed", registration: row } }, "registration.register"],
    ["withdraw", WITHDRAW, GOING, null, updated, "registration.withdraw"],
    ["approve", `${REGISTRATION}/[registrationId]/approve`, HOST, PENDING, { "registrations.approve": { outcome: "approved", registration: row } }, "request.approve"],
    ["reject", `${REGISTRATION}/[registrationId]/reject`, HOST, PENDING, updated, "request.reject"],
    ["remove", `${REGISTRATION}/[registrationId]/remove`, HOST, GOING, updated, "attendee.remove"],
    ["restore", `${REGISTRATION}/[registrationId]/restore`, HOST, WITHDRAWN, { "registrations.restore": { outcome: "restored", registration: row } }, "attendee.restore"],
    ["cancel", "events/[id]/cancel", HOST, null, { "events.update": EVENTS[0] }, "event.cancel"],
  ];
  for (const [name, route, viewer, about, answers, operation] of ACTIONS) {
    const on = (id: string) => ({ params: { id, registrationId: about ? rowOf(id, about) : "" }, answers });
    const key = Object.keys(answers)[0];
    await expect(`in progress: ${name}`, route, viewer, on(ONGOING), `200 | - | ${key} | ${operation} success -`);
    await expect(`ended: ${name} is refused`, route, viewer, on(ENDED), `409 | conflict | - | ${operation} rejected closed:ended`);
    if (viewer === HOST) await expect(`in progress: ${name} is still only a host's`, route, OTHER_HOST, on(ONGOING), `403 | forbidden | - | ${operation} denied forbidden`);
  }
  const ADD = "events/[id]/invitations/[userId]";
  const invited = { "events.invite": { outcome: "invited" } };
  await expect("in progress: invite", ADD, HOST, { ...at(ONGOING_INVITE, STRANGER.id), answers: invited }, "201 | - | events.invite | invitation.add success -");
  await expect("ended: invite is refused", ADD, HOST, at(ENDED_INVITE, STRANGER.id), "409 | conflict | - | invitation.add rejected closed:ended");
  await expect("ended: an invitation can still be taken back", REVOKE, HOST, { ...at(ENDED_INVITE), answers: { "events.revokeInvitation": { outcome: "revoked" } } },
    "200 | - | events.revokeInvitation | invitation.revoke success -");
  await expect("ended: the event can still be deleted", REMOVE, HOST, { ...at(ENDED), answers: { "events.remove": true } }, "200 | - | events.remove | event.delete success -");
  await expect("in progress: a full event takes nobody", REGISTRATION, STRANGER, at(ONGOING_FULL), "409 | conflict | - | registration.register rejected full");
  await expect("in progress: an invite-only event is a 404 to anybody else", REGISTRATION, STRANGER, at(ONGOING_INVITE), "404 | not_found | - | registration.register not_found not_found");
  await expect("publish: a draft whose start has passed is refused, though its end has not", "events/[id]/publish", HOST, at(LATE_DRAFT),
    "409 | conflict | - | event.publish rejected past_start");

  /* What a PATCH may do to the dates. */
  const patch = async (name: string, id: string, change: Record<string, string>, expected: string, dates?: Record<string, string>) => {
    const answer = await send(app, "PATCH", "events/[id]", HOST, { params: { id }, body: JSON.stringify(change), answers: { "events.update": EVENTS[0] } });
    const wrote = (answer.writes[0] as [string, string, EventRecord] | undefined)?.[2];
    const kept = wrote === undefined || dates === undefined ? {} : { startsAt: wrote.startsAt, endsAt: wrote.endsAt };
    add(`edit: ${name}`, told(answer) === expected && JSON.stringify(kept) === JSON.stringify(dates ?? {}), [told(answer), kept, answer.body.error]);
  };
  const SAVED = "200 | - | events.update | event.update success -";
  const LOCKED = "400 | bad_request | - | event.update invalid schedule_locked";
  const later = { startsAt: RUNNING.startsAt, endsAt: "2098-01-01T11:00:00.000Z" };
  await patch("the end of an event in progress moves, and its start stays", ONGOING, { endsAt: later.endsAt }, SAVED, later);
  await patch("an event in progress cannot be given an end in the past", ONGOING, { endsAt: "2021-01-01T11:00:00.000Z" }, "400 | bad_request | - | event.update invalid validation");
  await patch("an event in progress keeps its start", ONGOING, { startsAt: "2098-01-01T10:00:00.000Z" }, LOCKED);
  await patch("an event that has ended is not reopened", ENDED, { endsAt: later.endsAt }, LOCKED);
  await patch("an event that has ended can still have its title fixed", ENDED, { title: "New" }, SAVED, OVER);

  /* Who may be sent which event. */
  const SHARE = "events/[id]/share-emails/[userId]";
  const sent = { sendEventShareEmail: { ok: true, redirected: false } };
  for (const [name, id] of [["upcoming", OPEN], ["in progress", ONGOING], ["ended", ENDED], ["cancelled", CANCELLED]] as const) {
    await expect(`share: an event that is ${name}`, SHARE, HOST, { ...at(id, STRANGER.id), answers: sent },
      "200 | - | sendEventShareEmail | share.email success -", { sent: true });
    const message = (world.writes[0] as [string, { recipientEmail: string; eventUrl: string; event: EventRecord }] | undefined)?.[1];
    add(`share: ${name}: to that person, the event's own link, its current status, and nothing else is written`,
      message?.recipientEmail === STRANGER.email && message.eventUrl === `https://board.example.test/MFT_EventsBoard/events/${id}` &&
      message.event.status === (id === CANCELLED ? "cancelled" : "published") && world.writes.length === 1, world.writes);
    const people = await send(app, "POST", "events/[id]/people", HOST, {
      params: { id }, body: JSON.stringify({ q: "p", purpose: "share" }), answers: { "directory.search": [], "users.searchLocal": [] },
    });
    add(`share: ${name}: the search for people is open`, people.status === 200, told(people));
  }
  await expect("share: a draft is refused", SHARE, HOST, at(DRAFT, STRANGER.id), "409 | conflict | - | share.email rejected closed:draft");
  await expect("share: a deleted event is a 404", SHARE, HOST, at(MISSING, STRANGER.id), "404 | not_found | - | share.email not_found not_found");
  await expect("share: an attendee of an ended event may not", SHARE, GOING, at(ENDED, STRANGER.id), "403 | forbidden | - | share.email denied forbidden");
  await expect("share: somebody invited to an ended invite-only event", SHARE, HOST, { ...at(ENDED_INVITE), answers: sent },
    "200 | - | sendEventShareEmail | share.email success -");
  // A revoked invitation is one that is not on the list.
  for (const [name, id, suggests] of [["upcoming", INVITE, true], ["in progress", ONGOING_INVITE, true], ["ended", ENDED_INVITE, false], ["cancelled", CANCELLED_INVITE, false]] as const) {
    const answer = await send(app, "POST", SHARE, HOST, at(id, STRANGER.id));
    const message = answer.body.error?.message ?? "";
    add(`share: ${name}, to somebody not invited, is refused; inviting first is suggested only if possible`,
      told(answer) === "409 | conflict | - | share.email rejected recipient_cannot_view" &&
      message.startsWith("האדם הזה לא יכול לראות את האירוע, ולכן אי אפשר לשלוח אליו את הקישור.") && message.includes("צריך להזמין אותו קודם") === suggests, [told(answer), message]);
  }

  const personas = await send(app, "GET", "session", null, { headers: {} });
  const signIn = await send(app, "GET", "user", null, { headers: {} });
  add("GET: neither route asks for a content type", personas.status !== 415 && signIn.status !== 415, [personas.status, signIn.status]);
  return checks;
}

/* ------------------------------------------------------------------------ run */

const { checks, add } = collector();

/* 1. The routes and the client, as written. */
const listing = readdirSync(new URL("../app/api", import.meta.url), { recursive: true }) as string[];
const onDisk = Object.fromEntries(listing.map((file) => file.replace(/\\/g, "/")).filter((file) => file.endsWith("/route.ts")).sort().map((file) => [
  file.replace(/\/route\.ts$/, ""),
  [...read(`app/api/${file}`).matchAll(/^export const (GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b/gm)].map((match) => match[1]).sort(),
]));
add("routes: exactly these, answering exactly these methods -- no DELETE", JSON.stringify(onDisk) === JSON.stringify(
  Object.fromEntries(Object.entries(ROUTES).sort(([a], [b]) => (`${a}/route.ts` < `${b}/route.ts` ? -1 : 1)))), onDisk);

const sources = ["app", "components", "lib"].flatMap((dir) =>
  (readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true }) as string[])
    .filter((file) => /\.m?tsx?$/.test(file)).map((file) => ({ file: `${dir}/${file.replace(/\\/g, "/")}`, source: read(`${dir}/${file}`) })));
const matching = (pattern: RegExp) => sources.filter(({ source }) => pattern.test(source)).map(({ file }) => file).sort().join();
const method = (name: string) => new RegExp(`method:[^\\n,}]*["']${name}["']`, "i");
add("client: nothing sends a DELETE or a PUT", matching(method("DELETE")) === "" && matching(method("PUT")) === "", matching(method("DELETE")));
add("client: only the event form sends a PATCH", matching(method("PATCH")) === "components/events/EventForm.tsx", matching(method("PATCH")));
add("client: the three operations call their new addresses, through fetchJson",
  read("components/events/HostEventActions.tsx").includes('fetchJson(`/api/events/${eventId}/delete`, { method: "POST" })') &&
  read("components/events/RegistrationActions.tsx").includes('fetchJson(withdrawing ? `${path}/withdraw` : path, { method: "POST" })') &&
  /fetchJson\(`\/api\/events\/\$\{eventId\}\/invitations\/\$\{userId\}\/revoke`, \{\s*method: "POST",\s*\}\)/.test(read("components/events/InvitationActions.tsx")));
add("client: only publishing asks whether a start has passed; the board, the card and the panel ask about the end, as the rules do",
  matching(/\bisPast\(/) === "app/api/events/[id]/publish/route.ts,lib/date.ts" &&
  matching(/\bhasEnded\(/) === "app/(board)/events/page.tsx,components/events/EventCard.tsx,components/events/EventMeta.tsx,components/events/RegistrationPanel.tsx,lib/date.ts,lib/permissions.ts",
  [matching(/\bisPast\(/), matching(/\bhasEnded\(/)]);
add("client: fetchJson is the only way to the API, and no caller changes its content type",
  matching(/(?<![\w.])fetch\(/) === "lib/api.ts,lib/services/emailService.ts" && matching(/sendBeacon|XMLHttpRequest|^\s*["']use server["']/m) === "" &&
  read("lib/api.ts").includes('"Content-Type": "application/json",') &&
  sources.filter(({ file, source }) => file.startsWith("components/") && /\bheaders\s*:/.test(source)).length === 0,
  [matching(/(?<![\w.])fetch\(/), matching(/sendBeacon|XMLHttpRequest|^\s*["']use server["']/m)]);
add("cross-origin: no permission is ever granted -- no Access-Control header, no OPTIONS handler",
  matching(/access-control-/i) === "" && !/access-control-/i.test(read("proxy.ts") + read("next.config.ts")), matching(/access-control-/i));

/* 2 to 5. */
const stdout = process.stdout.write.bind(process.stdout);
const stderr = process.stderr.write.bind(process.stderr);
const quietly = async <T,>(work: () => Promise<T>): Promise<T> => {
  // The application's log lines; what they say is `check:logging`'s subject.
  process.stdout.write = (() => true) as typeof process.stdout.write;
  process.stderr.write = (() => true) as typeof process.stderr.write;
  try {
    return await work();
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
  }
};
checks.push(...(await quietly(async () => behaviour(await loadApp()))));

/* 6. */
for (const [index, defect] of DEFECTS.entries()) {
  const found = (await quietly(async () => behaviour(await loadApp(index)))).filter((check) => !check.ok);
  add(`noticed: ${defect.name}`, found.length > 0, found.map((check) => check.name));
}

for (const check of checks) {
  if (!check.ok) console.log(`FAIL  ${check.name}${check.detail ? `  (${check.detail})` : ""}`);
  else if (process.argv.includes("--verbose")) console.log(`  ok  ${check.name}${check.name.startsWith("noticed") ? `  <- ${check.detail}` : ""}`);
}
const passed = checks.filter((check) => check.ok).length;
console.log(`check:http -- ${passed}/${checks.length} checks passed`);
process.exitCode = passed === checks.length ? 0 : 1;
