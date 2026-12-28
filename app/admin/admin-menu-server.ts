import "server-only";
import { cookies } from "next/headers";
import { ADMIN_MENU_COOKIE, parseAdminMenuCookie } from "./admin-menu-state";

/**
 * Whether this browser chose the collapsed admin menu, read while the admin page renders (admin
 * pages render at request time), so the first paint already has the menu as it was left.
 */
export async function readAdminMenuCollapsed() {
  return parseAdminMenuCookie((await cookies()).get(ADMIN_MENU_COOKIE)?.value);
}
