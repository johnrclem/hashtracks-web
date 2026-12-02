"use client";

import { useState, useTransition } from "react";
import { EventCard, type HarelineEvent } from "@/components/hareline/EventCard";
import { Button } from "@/components/ui/button";
import { loadKennelPageEvents } from "@/app/kennels/actions";

interface CollapsibleEventListProps {
  readonly kennelId: string;
  readonly tab: "upcoming" | "past";
  /** The first page of cards, rendered by the server. */
  readonly initialEvents: HarelineEvent[];
  /** How many events the tab has in all. */
  readonly total: number;
  /** Cards the server sends per request. */
  readonly pageSize: number;
  /** Cards shown before "Show more". */
  readonly defaultLimit: number;
}

/**
 * A kennel page tab's cards. It shows `defaultLimit`, then the rest of the
 * first page, then loads further pages from the server, so a kennel with
 * thousands of runs doesn't send them all with the page.
 */
export function CollapsibleEventList({
  kennelId,
  tab,
  initialEvents,
  total,
  pageSize,
  defaultLimit,
}: CollapsibleEventListProps) {
  const [events, setEvents] = useState(initialEvents);
  const [visibleCount, setVisibleCount] = useState(defaultLimit);
  const [exhausted, setExhausted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, startLoading] = useTransition();

  const canLoad = !exhausted && events.length < total;
  const nextCount =
    visibleCount < events.length
      ? events.length - visibleCount
      : Math.min(pageSize, total - events.length);

  function showMore() {
    if (visibleCount < events.length) {
      setVisibleCount(events.length);
      return;
    }
    setFailed(false);
    startLoading(async () => {
      try {
        const page = await loadKennelPageEvents(kennelId, tab, events.length);
        // Runs can be added between page load and this click; don't repeat a card.
        const seen = new Set(events.map((e) => e.id));
        const added = page.events.filter((e) => !seen.has(e.id));
        const next = [...events, ...added];
        setEvents(next);
        setVisibleCount(next.length);
        if (!page.hasMore || added.length === 0) setExhausted(true);
      } catch {
        setFailed(true);
      }
    });
  }

  const visible = events.slice(0, visibleCount);
  const hasMore = visibleCount < events.length || canLoad;

  return (
    <div className="space-y-3">
      {visible.map((event) => (
        <EventCard key={event.id} event={event} density="medium" />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {hasMore && nextCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="text-sm text-muted-foreground hover:text-foreground"
            onClick={showMore}
            disabled={loading}
          >
            {loading ? "Loading…" : `Show ${nextCount} more ${tab} events`}
          </Button>
        )}
        {visibleCount > defaultLimit && (
          <Button
            variant="ghost"
            size="sm"
            className="text-sm text-muted-foreground hover:text-foreground"
            onClick={() => setVisibleCount(defaultLimit)}
          >
            Show less
          </Button>
        )}
        {failed && (
          <span role="alert" className="text-sm text-muted-foreground">
            Couldn&apos;t load more events. Try again.
          </span>
        )}
      </div>
    </div>
  );
}
