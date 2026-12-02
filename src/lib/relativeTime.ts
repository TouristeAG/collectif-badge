import { useEffect, useState } from "react";

/** Below this age a timestamp reads as "just now". */
const JUST_NOW_SECONDS = 45;

/**
 * "il y a 3 min" / "3 min ago" for a past timestamp, or null when it is under 45 seconds old
 * (the caller then says "just now").
 */
export function formatRelativeTime(timestamp: number, now: number, locale: string): string | null {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < JUST_NOW_SECONDS) return null;
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" });
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return formatter.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return formatter.format(-hours, "hour");
  return formatter.format(-Math.round(hours / 24), "day");
}

/** The current time, refreshed every 30 seconds, so relative times stay true while on screen. */
export function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
