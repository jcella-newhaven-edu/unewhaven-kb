import { ExclamationCircleIcon, ExclamationTriangleIcon, InformationCircleIcon } from "@heroicons/react/20/solid";
import { ALERT_DEFAULT_LINK_TEXT, ALERT_MAX_SHOWN, severityLabel, type AlertSeverity, type BannerAlert } from "@/lib/site-alerts";

const styles: Record<AlertSeverity, { box: string; icon: string; Icon: typeof InformationCircleIcon }> = {
  outage: {
    box: "border-red-700 bg-red-50 dark:border-red-400 dark:bg-red-950/60",
    icon: "text-red-700 dark:text-red-300",
    Icon: ExclamationCircleIcon,
  },
  warning: {
    box: "border-amber-600 bg-amber-50 dark:border-amber-400 dark:bg-amber-950/50",
    icon: "text-amber-700 dark:text-amber-300",
    Icon: ExclamationTriangleIcon,
  },
  info: {
    box: "border-unh-tertiary bg-kb-highlight dark:border-unh-tertiary-light",
    icon: "text-unh-tertiary dark:text-unh-tertiary-light",
    Icon: InformationCircleIcon,
  },
};

/**
 * Service alerts at the top of the page, in the order given: pass bannerAlerts(), which picks the
 * active ones, most severe first, at most three. Messages and link text are plain text; React
 * escapes them. An outage uses role="alert" so screen readers announce it when it streams in or
 * appears after a refresh; warnings and notices use role="status", which waits for a pause instead
 * of interrupting.
 */
export default function SiteAlertBanner({ alerts }: { alerts: BannerAlert[] }) {
  const shown = alerts.slice(0, ALERT_MAX_SHOWN);
  if (shown.length === 0) return null;

  return (
    <section aria-label="Service alerts" className="kb-shell mt-3 grid gap-2 print:hidden">
      {shown.map((alert) => {
        const { box, icon, Icon } = styles[alert.severity];
        return (
          <div
            key={alert.id}
            role={alert.severity === "outage" ? "alert" : "status"}
            data-severity={alert.severity}
            className={`flex items-start gap-2.5 rounded-[0.625rem] border border-s-4 px-3.5 py-2.5 text-sm leading-[1.5] text-kb-heading ${box}`}
          >
            <Icon aria-hidden="true" className={`mt-0.5 size-4.5 flex-none ${icon}`} />
            <p className="min-w-0 wrap-anywhere">
              <strong className="font-[720]">{severityLabel(alert.severity)}:</strong> {alert.message}
              {alert.linkUrl && (
                <>
                  {" "}
                  <a
                    href={alert.linkUrl}
                    className="rounded-sm font-[650] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    {alert.linkText || ALERT_DEFAULT_LINK_TEXT}
                  </a>
                </>
              )}
            </p>
          </div>
        );
      })}
    </section>
  );
}
