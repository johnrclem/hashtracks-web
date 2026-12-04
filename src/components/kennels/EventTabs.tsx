"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CollapsibleEventList } from "@/components/kennels/CollapsibleEventList";
import type { KennelPageTab } from "@/lib/kennel-page-events";
import { Calendar, History } from "lucide-react";

interface EventTabsProps {
  readonly kennelId: string;
  /** Each tab's first page of cards, its total and whether the server has more. */
  readonly upcoming: KennelPageTab;
  readonly past: KennelPageTab;
  /** Cards the server sends per request (`KENNEL_PAGE_EVENTS_PAGE_SIZE`). */
  readonly pageSize: number;
}

export function EventTabs({ kennelId, upcoming, past, pageSize }: EventTabsProps) {
  if (upcoming.total === 0 && past.total === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/60 px-6 py-10 text-center">
        <Calendar className="mx-auto h-8 w-8 text-muted-foreground/40" />
        <p className="mt-3 text-sm text-muted-foreground">
          No events yet. Check back soon.
        </p>
      </div>
    );
  }

  const tabs = [
    { tab: "upcoming", label: "Upcoming", Icon: Calendar, page: upcoming, defaultLimit: 4, empty: "No upcoming events scheduled." },
    { tab: "past", label: "Past", Icon: History, page: past, defaultLimit: 10, empty: "No past events recorded." },
  ] as const;

  return (
    <Tabs defaultValue={upcoming.total > 0 ? "upcoming" : "past"}>
      {/* Parent heading for the cards' date headings (h3). */}
      <h2 className="sr-only">Runs</h2>
      <TabsList variant="line" className="w-full justify-start border-b border-border/40 pb-0">
        {tabs.map(({ tab, label, Icon, page }) => (
          <TabsTrigger key={tab} value={tab} className="gap-1.5">
            <Icon className="h-3.5 w-3.5" />
            {label}
            {page.total > 0 && (
              <span className="ml-0.5 rounded-full bg-foreground/[0.07] px-1.5 py-px text-[11px] font-medium tabular-nums">
                {page.total}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>

      {tabs.map(({ tab, page, defaultLimit, empty }) => (
        <TabsContent key={tab} value={tab} className="pt-4">
          {page.total === 0 ? (
            <div className="rounded-xl border border-dashed border-border/60 px-6 py-8 text-center">
              <p className="text-sm text-muted-foreground">{empty}</p>
            </div>
          ) : (
            <CollapsibleEventList
              kennelId={kennelId}
              tab={tab}
              initial={page}
              pageSize={pageSize}
              defaultLimit={defaultLimit}
            />
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}
