"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  currentNotedSport,
  resetNotedSport,
  sportEventName,
  sportFromLocation,
  tabFromPath,
  visitorId,
} from "@/lib/traffic-client";

const RATE_MS = 20_000;

function isBot() {
  return /bot|crawler|spider|slurp|headlesschrome|phantomjs|selenium/i.test(navigator.userAgent);
}

function sendVisit(payload: { visitorId: string; tab: string | null; sport: string | null; path: string }) {
  const body = JSON.stringify(payload);
  if (navigator.sendBeacon) {
    const sent = navigator.sendBeacon("/api/analytics/visit", new Blob([body], { type: "application/json" }));
    if (sent) return;
  }
  void fetch("/api/analytics/visit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => undefined);
}

export function TrafficPing() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const lastSent = useRef<Record<string, number>>({});

  useEffect(() => {
    if (pathname.startsWith("/admin") || isBot()) return;

    function ping() {
      const tab = tabFromPath(pathname);
      const sport = currentNotedSport() ?? sportFromLocation(pathname, search);
      const key = `${pathname}|${tab ?? ""}|${sport ?? ""}`;
      const now = Date.now();
      if (now - (lastSent.current[key] ?? 0) < RATE_MS) return;
      lastSent.current[key] = now;
      sendVisit({ visitorId: visitorId(), tab, sport, path: pathname });
    }

    resetNotedSport();
    const timer = window.setTimeout(ping, 220);
    const onSport = () => ping();
    window.addEventListener(sportEventName(), onSport);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(sportEventName(), onSport);
    };
  }, [pathname, search]);

  return null;
}
