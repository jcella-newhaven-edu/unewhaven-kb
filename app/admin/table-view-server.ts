import "server-only";
import { cookies } from "next/headers";
import { parseTableView, type TableViewConfig } from "./table-view-state";

/**
 * A table's column view from its cookie, read while the admin page renders (admin pages render at
 * request time), so the first paint already has the chosen columns and widths. Returns the raw
 * value too: the browser compares it with its own cookie when it hydrates.
 */
export async function readTableView(config: TableViewConfig) {
  const raw = (await cookies()).get(config.cookie)?.value ?? "";
  return { raw, view: parseTableView(config, raw) };
}
