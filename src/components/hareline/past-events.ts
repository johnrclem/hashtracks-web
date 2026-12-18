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

/** How many runs to look through for a nearby one before leaving it to the visitor: five pages. */
const MAX_EVENTS_SEARCHED = 5 * PAST_EVENTS_LIMIT;

/** Whether to fetch another page when no loaded run is near enough (see `HarelineArea`). */
export function shouldSearchOlder(page: PastPage | undefined): boolean {
  return page !== undefined && page.hasMore && page.events.length < MAX_EVENTS_SEARCHED;
}

/**
 * Lists that can stand in for the selected one in the region chips, which need
 * runs from every region, best first: the same selection without regions, then
 * that from My Kennels (picking a region leaves it), then without Near me
 * (turning it on with a region picked).
 */
export function chipFallbackScopes(scope: Required<HarelineScope>, subscribedKennelIds: ReadonlyArray<string>): HarelineScope[] {
  const withoutRegions = { ...scope, regions: [] };
  return [withoutRegions, { ...withoutRegions, myKennelIds: subscribedKennelIds }, { ...withoutRegions, near: null }];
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
  // Per list, so a request still out for one isn't sent again on coming back to it.
  const [older, setOlder] = useState<ReadonlyMap<string, "loading" | "failed">>(() => new Map());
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
  const olderStatus = older.get(key) ?? null;

  /** Load the page after the oldest event held, within the same scope. */
  const loadOlder = useCallback(async () => {
    if (!page?.hasMore || olderStatus === "loading") return;
    const cursorId = page.events.at(-1)?.id;
    if (!cursorId) return;

    const setStatus = (status: "loading" | "failed" | null) => {
      setOlder((prev) => {
        const next = new Map(prev);
        if (status) next.set(key, status);
        else next.delete(key);
        return next;
      });
    };
    setStatus("loading");
    try {
      const result = await loadMorePastEvents(cursorId, scope);
      setPages((prev) => appendOlderPage(prev, key, cursorId, result));
      setStatus(null);
    } catch {
      setStatus("failed");
    }
  }, [page, olderStatus, key, scope]);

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
