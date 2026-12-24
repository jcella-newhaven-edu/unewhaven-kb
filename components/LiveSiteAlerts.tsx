"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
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
 * starts from them and asks GET /api/site-alerts again after a navigation, including one that only
 * changes the query string, or when the tab becomes visible again, at most once every 30 seconds.
 * A check asked for sooner is postponed, not dropped: one check runs when the 30 seconds are up.
 * A failed check keeps the alerts already shown.
 */
export default function LiveSiteAlerts({ initialAlerts }: { initialAlerts: BannerAlert[] }) {
  const pathname = usePathname();
  // This renders inside the layout's <Suspense> after connection(), at request time, so reading
  // the query string here doesn't affect what is prerendered.
  const query = useSearchParams().toString();
  const [alerts, setAlerts] = useState(initialAlerts);
  const [renderedAlerts, setRenderedAlerts] = useState(initialAlerts);
  const lastCheck = useRef<number | null>(null);
  const latestRequest = useRef(0);
  // The postponed check, if one is waiting.
  const trailingCheck = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A server render of the layout, such as after an administrator saves an alert, is newer than
  // anything fetched before it.
  if (initialAlerts !== renderedAlerts) {
    setRenderedAlerts(initialAlerts);
    setAlerts(initialAlerts);
  }

  const refresh = useCallback(() => {
    const check = async (postponed: boolean) => {
      const now = Date.now();
      if (!postponed && lastCheck.current !== null && now - lastCheck.current < ALERT_REFRESH_INTERVAL_MS) {
        // Too soon after the last check: run one when the interval is up, so an alert that ended
        // in the meantime doesn't stay up until the next navigation.
        trailingCheck.current ??= setTimeout(() => {
          trailingCheck.current = null;
          void check(true);
        }, lastCheck.current + ALERT_REFRESH_INTERVAL_MS - now);
        return;
      }
      if (trailingCheck.current !== null) {
        clearTimeout(trailingCheck.current);
        trailingCheck.current = null;
      }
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
    };
    return check(false);
  }, []);

  const location = `${pathname}?${query}`;
  const checkedLocation = useRef<string | null>(null);
  useEffect(() => {
    // Only a change of page or query checks; an effect that runs again for the same one doesn't.
    if (checkedLocation.current === location) return;
    const first = checkedLocation.current === null;
    checkedLocation.current = location;
    // The server rendered the alerts with the first page, so only later navigations check.
    if (first) {
      lastCheck.current = Date.now();
      return;
    }
    void refresh();
  }, [location, refresh]);

  useEffect(() => {
    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", checkWhenVisible);
    return () => document.removeEventListener("visibilitychange", checkWhenVisible);
  }, [refresh]);

  // A postponed check doesn't outlive the banner.
  useEffect(() => () => {
    if (trailingCheck.current !== null) clearTimeout(trailingCheck.current);
    trailingCheck.current = null;
  }, []);

  return <SiteAlertBanner alerts={alerts} />;
}
