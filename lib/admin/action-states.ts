import "server-only";
import { revalidatePath } from "next/cache";

// What the admin's server actions share. A "use server" file may export only async functions, so
// its constants live here.

/** The session lookup failed, for example because the database is busy: not a reason to sign in again. */
export const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };

/** Refreshes the admin pages that list articles or count them: the Articles list, Topics and Users. */
export function refreshAdminPages() {
  revalidatePath("/admin");
  revalidatePath("/admin/topics");
  revalidatePath("/admin/users");
}
