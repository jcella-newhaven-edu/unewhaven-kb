import type { ReactNode } from "react";
import { Breadcrumbs } from "@heroui/react";

/** The breadcrumb landmark's name on every page, including ArticleBreadcrumb's. Matches HeroUI's own label for the list. */
export const BREADCRUMBS_LABEL = "Breadcrumbs";

/** HeroUI's breadcrumbs in a navigation landmark, as ArticleBreadcrumb is. Children are Breadcrumbs.Item elements. */
export default function PageBreadcrumbs({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <nav aria-label={BREADCRUMBS_LABEL}>
      <Breadcrumbs className={className}>{children}</Breadcrumbs>
    </nav>
  );
}
