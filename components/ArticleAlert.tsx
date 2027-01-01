import type { ReactNode } from "react";
import { Alert } from "@heroui/react";
import { articleAlertStatuses, type ArticleAlertStatus } from "@/lib/article-alert";

// Each status's colour, --kb-alert-tone: the theme's link blue or a status colour (globals.css),
// which switch with it. The callout's text colour is the tone, so its edge and icon, which use
// currentColor, are too.
const statusTones: Record<ArticleAlertStatus, string> = {
  accent: "[--kb-alert-tone:var(--link)]",
  success: "[--kb-alert-tone:var(--kb-success-text)]",
  warning: "[--kb-alert-tone:var(--kb-warning-edge)]",
  danger: "[--kb-alert-tone:var(--kb-danger-text)]",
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
        statusTones[status],
        "text-(--kb-alert-tone) [border-color:color-mix(in_srgb,var(--kb-line),currentColor_24%)]",
        // The tint is --kb-surface, which a table's sticky first column in the callout is painted
        // with (ArticleBody), so the column matches it. It's mixed from --kb-alert-tone, not
        // currentColor, which a custom property would take from the element that uses it.
        "[--kb-surface:color-mix(in_srgb,var(--kb-panel),var(--kb-alert-tone)_9%)]",
        "dark:[--kb-surface:color-mix(in_srgb,var(--kb-panel),var(--kb-alert-tone)_12%)]",
        "[background-color:var(--kb-surface)]",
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
