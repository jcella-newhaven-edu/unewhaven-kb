"use client";

import type { ReactNode } from "react";
import { Tooltip } from "@heroui/react";
import { PencilSquareIcon } from "@heroicons/react/24/outline";
import { Link } from "react-aria-components/Link";
import { adminStyles } from "./admin-styles";

/**
 * Shows an icon-only row action's name on hover and keyboard focus. The trigger keeps its own
 * accessible name, which can say more (for example which article it acts on).
 */
export function RowActionTooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip delay={300}>
      {children}
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

/** The pencil link at the end of an admin table row. */
export function AdminEditLink({ href, title }: { href: string; title: string }) {
  return (
    <RowActionTooltip label="Edit">
      <Link href={href} aria-label={`Edit ${title}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon} ${adminStyles.rowActionLinkFocus}`}>
        <PencilSquareIcon aria-hidden="true" />
      </Link>
    </RowActionTooltip>
  );
}
