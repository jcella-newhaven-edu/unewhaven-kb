import "server-only";
import { redirect } from "next/navigation";
import { sessionUnavailable } from "@/lib/admin/action-states";
import { getAdminSession, readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";

// Who may use an admin page or server action: anyone signed in to the admin area, editors and
// administrators (who publish), or administrators only. Pages and their data loaders send anyone
// else to Articles, whatever the navigation shows: a signed-out visitor to sign in there, and a
// role that can't use the page with a notice saying so. Actions return a form error, since a
// session can expire while a form is open.

type AdminAccess = "any" | "publisher" | "admin";

function allowed(session: AdminSession, need: AdminAccess) {
  return need === "any" || (need === "admin" ? session.role === "admin" : canPublish(session.role));
}

/**
 * The signed-in session, for a page's data loader. A signed-out visitor is sent to sign in on
 * Articles; a role that can't load this is sent there with "You don’t have access to that page."
 * (AdminGate has usually refused already, naming the page.)
 */
export async function requireAdminPage(need: AdminAccess = "any"): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) redirect("/admin");
  // deniedHref("page") in app/admin/admin-nav.ts, which Articles reads as its notice.
  if (!allowed(session, need)) redirect("/admin?denied=page");
  return session;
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
