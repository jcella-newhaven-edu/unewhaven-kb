import type { ReactNode } from "react";
import { Alert } from "@heroui/react";
import { articleAlertStatuses, type ArticleAlertStatus } from "@/lib/article-alert";

// The callout's edge, tint and icon come from currentColor: the theme's status colours (globals.css),
// which switch with it.
const statusColors: Record<ArticleAlertStatus, string> = {
  accent: "text-unh-tertiary dark:text-unh-tertiary-light",
  success: "text-kb-success",
  warning: "text-kb-warning-edge",
  danger: "text-kb-danger",
};

export default function ArticleAlert({
  status,
  title,
  children,
}: {
  status: ArticleAlertStatus;
  title?: string | null;
  children: ReactNode;
}) {
  const label = articleAlertStatuses[status];
  const customTitle = title?.trim();

  return (
    <Alert
      status={status}
      role={title === null ? undefined : "note"}
      aria-label={customTitle && customTitle !== label ? label : undefined}
      className={[
        "my-5 min-w-0 gap-2.5 rounded-xl border px-3 py-3 shadow-none sm:gap-3 sm:px-4",
        "[border-color:color-mix(in_srgb,var(--kb-line),currentColor_24%)]",
        "[background-color:color-mix(in_srgb,var(--kb-panel),currentColor_9%)]",
        "dark:[background-color:color-mix(in_srgb,var(--kb-panel),currentColor_12%)]",
        statusColors[status],
      ].join(" ")}
    >
      <Alert.Indicator
        aria-hidden="true"
        className={`shrink-0 p-1 ${status === "warning" ? "text-kb-warning-icon" : "text-inherit"}`}
      />
      <Alert.Content className="min-w-0 flex-1 gap-1.5">
        {title !== null && (
          <Alert.Title className="text-base leading-6 font-bold text-kb-heading wrap-anywhere">
            {customTitle || label}
          </Alert.Title>
        )}
        <div className="w-full min-w-0 text-base leading-relaxed text-foreground wrap-anywhere [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_a]:text-[color:color-mix(in_srgb,var(--link),var(--kb-heading)_30%)]">
          {children}
        </div>
      </Alert.Content>
    </Alert>
  );
}
