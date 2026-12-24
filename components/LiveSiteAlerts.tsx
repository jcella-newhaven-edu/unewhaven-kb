"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { parseBannerAlerts, type BannerAlert } from "@/lib/site-alerts";
import SiteAlertBanner from "./SiteAlertBanner";

/** Alerts are checked again at most this often. */
export const ALERT_REFRESH_INTERVAL_MS = 30_000;

function sameAlerts(left: BannerAlert[], right: BannerAlert[]) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Keeps the banner current. The root layout renders once and stays put during client-side
 * navigation, so the alerts the server rendered would otherwise stay until a full page load. This
 * starts from them and asks GET /api/site-alerts again after a navigation or when the tab becomes
 * visible again, at most once every 30 seconds. A failed check keeps the alerts already shown.
 */
export default function LiveSiteAlerts({ initialAlerts }: { initialAlerts: BannerAlert[] }) {
  const pathname = usePathname();
  const [alerts, setAlerts] = useState(initialAlerts);
  const [renderedAlerts, setRenderedAlerts] = useState(initialAlerts);
  const lastCheck = useRef<number | null>(null);
  const latestRequest = useRef(0);

  // A server render of the layout, such as after an administrator saves an alert, is newer than
  // anything fetched before it.
  if (initialAlerts !== renderedAlerts) {
    setRenderedAlerts(initialAlerts);
    setAlerts(initialAlerts);
  }

  const refresh = useCallback(async () => {
    const now = Date.now();
    if (lastCheck.current !== null && now - lastCheck.current < ALERT_REFRESH_INTERVAL_MS) return;
    lastCheck.current = now;
    const request = ++latestRequest.current;
    try {
      const response = await fetch("/api/site-alerts", { cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const next = parseBannerAlerts(await response.json());
      // Only the newest answer counts, and an unchanged list leaves the banner alone, so screen
      // readers don't announce an outage again.
      if (next && request === latestRequest.current) setAlerts((current) => sameAlerts(current, next) ? current : next);
    } catch {
      // Offline or a server error: keep showing what we have.
    }
  }, []);

  useEffect(() => {
    // The server rendered the alerts with the first page, so only later navigations check.
    if (lastCheck.current === null) {
      lastCheck.current = Date.now();
      return;
    }
    void refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", checkWhenVisible);
    return () => document.removeEventListener("visibilitychange", checkWhenVisible);
  }, [refresh]);

  return <SiteAlertBanner alerts={alerts} />;
}
