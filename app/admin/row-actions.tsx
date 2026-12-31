"use client";

import { PencilSquareIcon } from "@heroicons/react/20/solid";
import { Link } from "react-aria-components/Link";
import { adminStyles } from "./admin-styles";
import { IconTooltip } from "./icon-tooltip";

/** The pencil link at the end of an admin table row. */
export function AdminEditLink({ href, title }: { href: string; title: string }) {
  return (
    <IconTooltip label="Edit">
      <Link href={href} aria-label={`Edit ${title}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon} ${adminStyles.rowActionLinkFocus}`}>
        <PencilSquareIcon aria-hidden="true" />
      </Link>
    </IconTooltip>
  );
}
