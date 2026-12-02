"use client";

import { useState, useTransition } from "react";
import { EventCard } from "@/components/hareline/EventCard";
import { Button } from "@/components/ui/button";
import { loadKennelPageEvents } from "@/app/kennels/actions";
import type { KennelPageTab } from "@/lib/kennel-page-events";

interface CollapsibleEventListProps {
  readonly kennelId: string;
  readonly tab: "upcoming" | "past";
  /** The first page of cards, rendered by the server. */
  readonly initial: KennelPageTab;
  /** Cards the server sends per request. */
  readonly pageSize: number;
  /** Cards shown before "Show more". */
  readonly defaultLimit: number;
}

const LINK_BUTTON = "text-sm text-muted-foreground hover:text-foreground";

/**
 * A kennel page tab's cards. It shows `defaultLimit`, then the rest of the
 * first page, then loads further pages from the server, so a kennel with
 * thousands of runs doesn't send them all with the page.
 */
export function CollapsibleEventList({ kennelId, tab, initial, pageSize, defaultLimit }: CollapsibleEventListProps) {
  const [events, setEvents] = useState(initial.events);
  const [serverHasMore, setServerHasMore] = useState(initial.hasMore);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, startLoading] = useTransition();

  // Loaded but collapsed cards are shown first; only then does "Show more" fetch.
  const hiddenLoaded = expanded ? 0 : Math.max(0, events.length - defaultLimit);
  const nextCount =
    hiddenLoaded || (serverHasMore ? Math.min(pageSize, Math.max(1, initial.total - events.length)) : 0);

  function showMore() {
    const last = events.at(-1);
    if (hiddenLoaded > 0 || !last) {
      setExpanded(true);
      return;
    }
    setFailed(false);
    startLoading(async () => {
      try {
        const page = await loadKennelPageEvents(kennelId, tab, last.id);
        setEvents([...events, ...page.events]);
        setServerHasMore(page.hasMore);
        setExpanded(true);
      } catch {
        setFailed(true);
      }
    });
  }

  const visible = expanded ? events : events.slice(0, defaultLimit);

  return (
    <div className="space-y-3">
      {visible.map((event) => (
        <EventCard key={event.id} event={event} density="medium" />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {nextCount > 0 && (
          <Button variant="ghost" size="sm" className={LINK_BUTTON} onClick={showMore} disabled={loading}>
            {loading ? "Loading…" : `Show ${nextCount} more ${tab} events`}
          </Button>
        )}
        {expanded && events.length > defaultLimit && (
          <Button variant="ghost" size="sm" className={LINK_BUTTON} onClick={() => setExpanded(false)}>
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
