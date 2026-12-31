import "server-only";
import { sessionUnavailable } from "@/lib/admin/action-states";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";

// Who may use an admin server action: anyone signed in to the admin area, editors and
// administrators (who publish), or administrators only. Actions return a form error to anyone
// else, since a session can expire while a form is open.

type AdminAccess = "any" | "publisher" | "admin";

function allowed(session: AdminSession, need: AdminAccess) {
  return need === "any" || (need === "admin" ? session.role === "admin" : canPublish(session.role));
}

/** What a server action returns when it can't go on, assignable to every admin action's state. */
type AccessFailure = { error: string; signInRequired?: true };

/**
 * The signed-in session, for a server action, or the state to return instead: the sign-in check
 * failed (try again), there is no session (sign in again, `signIn` says with which account), or
 * the role isn't allowed (`forbidden`).
 */
export async function actionSession(
  access: { need: "any"; signIn: string } | { need: "publisher" | "admin"; signIn: string; forbidden: string },
): Promise<{ session: AdminSession } | { failure: AccessFailure }> {
  const session = await readAdminSession();
  if (session === undefined) return { failure: sessionUnavailable };
  if (session === null) return { failure: { error: access.signIn, signInRequired: true } };
  if (access.need !== "any" && !allowed(session, access.need)) return { failure: { error: access.forbidden } };
  return { session };
}
