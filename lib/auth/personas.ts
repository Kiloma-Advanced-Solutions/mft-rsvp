/**
 * Development personas: who may be one, and where (M13 S2, decision M13-D9).
 * SERVER ONLY.
 *
 * A persona is one of the five development fixtures in `lib/seed.ts`, and
 * nobody else -- not an organizational user who happens to have a row in
 * `Events_Users`, which would let a developer act as a real colleague. And
 * personas exist only in personas mode, which only a development server can
 * run (`./mode.ts`, M15): anywhere else the persona route answers 404,
 * exactly as if it did not exist.
 */

import "server-only";

import { ApiError } from "../api.ts";
import { PERSONA_ORDER } from "../seed.ts";
import { personasEnabled } from "./mode.ts";

type Environment = Readonly<Record<string, string | undefined>>;

const PERSONA_IDS: ReadonlySet<string> = new Set(PERSONA_ORDER);

/** True when `id` is one of the development fixtures. */
export function isPersonaId(id: string): boolean {
  return PERSONA_IDS.has(id);
}

/** The fixtures' display order; `-1` for anyone else. */
export function personaRank(id: string): number {
  return PERSONA_ORDER.indexOf(id);
}

/**
 * The first statement of every persona handler: 404 unless personas mode is
 * on. Before the body is read and before anything else is looked up, so a
 * production build, or another mode, reveals nothing about the route.
 */
export function assertPersonaRouteAvailable(env: Environment = process.env): void {
  if (!personasEnabled(env)) throw ApiError.notFound();
}
