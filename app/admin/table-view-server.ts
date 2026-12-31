import "server-only";
import { cookies } from "next/headers";
import type { TableViewConfig } from "./table-view-state";

/**
 * A table's column view cookie, read while the admin page renders (admin pages render at request
 * time), so the first paint already has the chosen columns and widths. TableView parses it, and
 * the browser compares it with its own cookie when it hydrates.
 */
export async function readTableViewCookie(config: TableViewConfig) {
  return (await cookies()).get(config.cookie)?.value ?? "";
}
