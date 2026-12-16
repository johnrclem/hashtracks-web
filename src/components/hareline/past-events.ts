"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadEventsForTimeMode, loadMorePastEvents } from "@/app/hareline/actions";
import { PAST_EVENTS_LIMIT } from "@/app/hareline/constants";
import { harelineScopeKey, type HarelineScope } from "@/app/hareline/scope";
import { mergeEventsById } from "./calendar-months";
import type { HarelineEvent } from "./EventCard";

/** Past events loaded so far, newest first, and whether the server has older ones. */
export interface PastPage {
  events: HarelineEvent[];
  hasMore: boolean;
}

/** Loaded lists by `"<UTC day>|<scope key>"`. */
export type PastPages = ReadonlyMap<string, PastPage | "failed">;

/** Keep a scope's first page. Lists from an earlier UTC day have moved on, so they go. */
export function storeFirstPage(pages: PastPages, key: string, page: PastPage | "failed"): PastPages {
  const dayPrefix = key.slice(0, key.indexOf("|") + 1);
  const today = [...pages].filter(([k]) => k.startsWith(dayPrefix));
  return new Map([...today, [key, page]]);
}

/**
 * Add an older page to the list it continues. Skipped when that list no longer
 * ends at the cursor (it was dropped or reloaded meanwhile): appending then
 * would leave a gap nothing fills.
 */
export function appendOlderPage(pages: PastPages, key: string, cursorId: string, older: PastPage): PastPages {
  const page = pages.get(key);
  if (!page || page === "failed" || page.events.at(-1)?.id !== cursorId) return pages;
  return new Map(pages).set(key, { events: mergeEventsById(page.events, older.events), hasMore: older.hasMore });
}

/** Forget the failed lists, so they are requested again. */
export function dropFailedPages(pages: PastPages): PastPages {
  return new Map([...pages].filter(([, page]) => page !== "failed"));
}

/** How many pages to look through for a first nearby run before leaving it to the visitor. */
const MAX_PAGES_SEARCHED = 5;

/**
 * Whether to fetch another page when none of the loaded runs is near enough. A
 * page covers a wider area than the visitor asked for (see `HarelineArea`), so
 * with a short distance a busy neighbour can fill the first one.
 */
export function shouldSearchOlder(page: PastPage | undefined): boolean {
  return page !== undefined && page.hasMore && page.events.length < MAX_PAGES_SEARCHED * PAST_EVENTS_LIMIT;
}

/**
 * Loads past events for the list and map views, one list per scope. The server
 * caps each page, so it has to apply the region, kennel, My Kennels and Near me
 * filters itself: filtering a worldwide page in the browser leaves most places
 * empty.
 *
 * Lists are kept, so going back to an earlier selection is instant, and keyed
 * by UTC day, so a tab left open past midnight reloads.
 */
export function usePastEvents({ enabled, scope, nowMs, initial }: {
  enabled: boolean;
  scope: HarelineScope;
  nowMs: number;
  /** First page from the server render, with the scope it was loaded for. */
  initial: (PastPage & { scope: HarelineScope }) | null;
}) {
  const dayPrefix = `${new Date(nowMs).toISOString().slice(0, 10)}|`;
  const key = dayPrefix + harelineScopeKey(scope);

  const [pages, setPages] = useState<PastPages>(() =>
    new Map(
      initial
        ? [[dayPrefix + harelineScopeKey(initial.scope), { events: initial.events, hasMore: initial.hasMore }]]
        : [],
    ),
  );
  const [older, setOlder] = useState<{ key: string; status: "loading" | "failed" } | null>(null);
  const inFlight = useRef(false);
  const current = pages.get(key);

  // One request at a time, as in useCalendarMonths: Next runs server actions in
  // sequence anyway, so a visitor clicking through regions would otherwise wait
  // for every one they passed. Each answer changes `pages`, which re-runs this
  // for the scope selected by then.
  useEffect(() => {
    if (!enabled || inFlight.current || pages.has(key)) return;

    const finish = (page: PastPage | "failed") => {
      inFlight.current = false;
      setPages((prev) => storeFirstPage(prev, key, page));
    };
    inFlight.current = true;
    loadEventsForTimeMode("past", undefined, scope).then(finish, () => {
      finish("failed");
    });
  }, [enabled, pages, key, scope]);

  const page = current === "failed" ? undefined : current;
  const olderStatus = older?.key === key ? older.status : null;

  /** Load the page after the oldest event held, within the same scope. */
  async function loadOlder() {
    if (!page?.hasMore || olderStatus === "loading") return;
    const cursorId = page.events.at(-1)?.id;
    if (!cursorId) return;

    setOlder({ key, status: "loading" });
    let failed = false;
    try {
      const result = await loadMorePastEvents(cursorId, scope);
      setPages((prev) => appendOlderPage(prev, key, cursorId, result));
    } catch {
      failed = true;
    }
    // Another scope's request may have taken over the status meanwhile.
    setOlder((prev) => {
      if (prev?.key !== key) return prev;
      return failed ? { key, status: "failed" } : null;
    });
  }

  /** The list already loaded for another scope, if any. */
  const loadedEvents = useCallback(
    (other: HarelineScope): HarelineEvent[] | null => {
      const loaded = pages.get(dayPrefix + harelineScopeKey(other));
      return loaded && loaded !== "failed" ? loaded.events : null;
    },
    [pages, dayPrefix],
  );

  return {
    /** Null until the scope's first page is in. */
    events: page?.events ?? null,
    hasMore: page?.hasMore ?? false,
    /** Whether looking further back by itself is still worth it. */
    canSearchOlder: shouldSearchOlder(page) && olderStatus !== "failed",
    failed: current === "failed",
    /** Failed lists stay failed until this clears them. */
    retry: () => {
      setPages(dropFailedPages);
    },
    loadOlder,
    olderStatus,
    loadedEvents,
  };
}
