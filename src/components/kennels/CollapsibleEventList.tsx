"use client";

import { useState, useTransition } from "react";
import { EventCard, type HarelineEvent } from "@/components/hareline/EventCard";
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

/** Pages loaded after the first one, and the first page they follow. */
interface LoadedPages {
  readonly anchor: string;
  readonly events: HarelineEvent[];
  readonly hasMore: boolean;
}

/**
 * A kennel page tab's cards. It shows `defaultLimit`, then the rest of the
 * first page, then loads further pages from the server, so a kennel with
 * thousands of runs doesn't send them all with the page.
 */
export function CollapsibleEventList({ kennelId, tab, initial, pageSize, defaultLimit }: CollapsibleEventListProps) {
  // The first page always comes from `initial`, so a refresh (Subscribe calls
  // router.refresh()) shows the server's current cards. Loaded pages follow its
  // last card; a refresh that moves that card or the total drops them.
  const anchor = `${initial.total}:${initial.events.at(-1)?.id ?? ""}`;
  const [more, setMore] = useState<LoadedPages | null>(null);
  const loaded = more?.anchor === anchor ? more : null;
  const events = loaded ? [...initial.events, ...loaded.events] : initial.events;
  const serverHasMore = loaded ? loaded.hasMore : initial.hasMore;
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
        const page = await loadKennelPageEvents(kennelId, tab, last.id, last.date);
        // A page resumed after a card that left the tab can repeat cards the list already has.
        const shown = new Set(events.map((e) => e.id));
        const fresh = page.events.filter((e) => !shown.has(e.id));
        setMore({ anchor, events: [...(loaded?.events ?? []), ...fresh], hasMore: page.hasMore });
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
