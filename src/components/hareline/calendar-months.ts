"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadEventsForMonth } from "@/app/hareline/actions";
import type { HarelineEvent } from "./EventCard";

/** The `"YYYY-MM"` months (UTC) touched by the days `first` to `last`, inclusive. */
export function monthsBetween(first: Date, last: Date): string[] {
  const months: string[] = [];
  const cursor = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
  while (cursor <= last) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

/** Join event lists, keeping one copy per id (the later list wins). */
export function mergeEventsById(...lists: ReadonlyArray<ReadonlyArray<HarelineEvent>>): HarelineEvent[] {
  const byId = new Map<string, HarelineEvent>();
  for (const list of lists) {
    for (const event of list) byId.set(event.id, event);
  }
  return [...byId.values()];
}

export type MonthStatus = "loading" | "loaded" | "failed";

/** Month loads by `"<UTC day>|<month>"`. */
export type MonthResults = Readonly<Record<string, HarelineEvent[] | "failed">>;

/** Store one month load and drop the loads of earlier days, which are out of date. */
export function storeMonth(
  results: MonthResults,
  dayPrefix: string,
  month: string,
  result: HarelineEvent[] | "failed",
): MonthResults {
  const sameDay = Object.entries(results).filter(([key]) => key.startsWith(dayPrefix));
  return { ...Object.fromEntries(sameDay), [dayPrefix + month]: result };
}

/** Forget the failed loads, so they are requested again. */
export function dropFailedMonths(results: MonthResults): MonthResults {
  return Object.fromEntries(Object.entries(results).filter(([, result]) => result !== "failed"));
}

/**
 * Loads whole months of events for the calendar view and keeps them, so going
 * back to a month is instant.
 *
 * Results are keyed by UTC day, so a tab left open past midnight reloads, like
 * the list buffers do.
 */
export function useCalendarMonths({ enabled, visibleMonths, nowMs }: {
  enabled: boolean;
  visibleMonths: ReadonlyArray<string>;
  nowMs: number;
}) {
  const [results, setResults] = useState<MonthResults>({});
  const inFlight = useRef(false);
  const dayPrefix = `${new Date(nowMs).toISOString().slice(0, 10)}|`;

  // One request at a time: Next runs server actions in sequence anyway, and
  // picking the next month only when a request ends skips the months a visitor
  // clicked past. Each result changes `results`, which re-runs this effect.
  useEffect(() => {
    if (!enabled || inFlight.current) return;
    const month = visibleMonths.find((m) => results[dayPrefix + m] === undefined);
    if (!month) return;

    const finish = (result: HarelineEvent[] | "failed") => {
      inFlight.current = false;
      setResults((prev) => storeMonth(prev, dayPrefix, month, result));
    };
    inFlight.current = true;
    loadEventsForMonth(month).then(finish, () => finish("failed"));
  }, [enabled, visibleMonths, dayPrefix, results]);

  const events = useMemo(
    () => Object.values(results).flatMap((result) => (result === "failed" ? [] : result)),
    [results],
  );

  function monthStatus(month: string): MonthStatus {
    const result = results[dayPrefix + month];
    if (result === undefined) return "loading";
    return result === "failed" ? "failed" : "loaded";
  }

  return { events, monthStatus, retry: () => setResults(dropFailedMonths) };
}
