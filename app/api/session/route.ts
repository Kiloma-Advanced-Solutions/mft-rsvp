/**
 * Session — development persona switching, and the worked example of this
 * project's API conventions.
 *
 * Read it before writing a new route. It shows the house style end to end:
 * `withErrorHandling` around every export, `readJson` for the body, `ApiError`
 * for anything the caller did wrong, and a plain object for success.
 *
 *   GET  /api/session   -> { currentUser, users }
 *   POST /api/session   -> { currentUser }        body: { userId: string }
 *
 * Personas mode only (M13-D9; M15): a development server configured with
 * `EVENTS_AUTH_MODE=personas`. There, POST issues a signed session for one of
 * the five development fixtures -- nobody else -- and GET lists them. In any
 * other mode or build both answer 404 before reading anything.
 * Not audited (M12 D13).
 */

import { ApiError, jsonOk, readJson } from "@/lib/api";
import { withErrorHandling } from "@/lib/apiHandler";
import { assertPersonaRouteAvailable, isPersonaId } from "@/lib/auth/personas";
import { db } from "@/lib/db";
import { API_ERRORS, noSuchPersonaLabel } from "@/lib/labels";
import { getCurrentUser, issueSession, listPersonas } from "@/lib/session";

export const GET = withErrorHandling(async () => {
  assertPersonaRouteAvailable();

  const [currentUser, users] = await Promise.all([
    getCurrentUser(),
    listPersonas(),
  ]);

  return jsonOk({ currentUser, users });
});

export const POST = withErrorHandling(async (request: Request) => {
  assertPersonaRouteAvailable();

  const body = await readJson<{ userId?: unknown }>(request);

  if (typeof body.userId !== "string" || body.userId.length === 0) {
    throw ApiError.badRequest(API_ERRORS.missingUserId);
  }

  // Only a fixture may be a persona; nobody else is looked up.
  const resolved = isPersonaId(body.userId) ? await db.users.get(body.userId) : null;
  if (!resolved || resolved.standing !== "fixture") {
    throw ApiError.notFound(noSuchPersonaLabel(body.userId));
  }
  const user = resolved.user;

  await issueSession({ kind: "development", uid: user.id, name: user.name, role: user.role });

  return jsonOk({ currentUser: user });
});
