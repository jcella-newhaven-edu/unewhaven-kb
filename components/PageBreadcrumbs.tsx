import type { ReactNode } from "react";
import { Breadcrumbs } from "@heroui/react";

/** The breadcrumb landmark's name on every page, including ArticleBreadcrumb's. Matches HeroUI's own label for the list. */
export const BREADCRUMBS_LABEL = "Breadcrumbs";

// On phones and touch screens the links are 44px tall, like the site's other links there. The
// negative margins keep a single row where it was; a wrapped row moves down to make room.
const touchTargets = [
  "max-[49.375rem]:-my-3 max-[49.375rem]:[&_a]:inline-flex max-[49.375rem]:[&_a]:min-h-11 max-[49.375rem]:[&_a]:items-center",
  "pointer-coarse:-my-3 pointer-coarse:[&_a]:inline-flex pointer-coarse:[&_a]:min-h-11 pointer-coarse:[&_a]:items-center",
].join(" ");

/** HeroUI's breadcrumbs in a navigation landmark, as ArticleBreadcrumb is. Children are Breadcrumbs.Item elements. */
export default function PageBreadcrumbs({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <nav aria-label={BREADCRUMBS_LABEL}>
      <Breadcrumbs className={`${touchTargets} ${className ?? ""}`}>{children}</Breadcrumbs>
    </nav>
  );
}
