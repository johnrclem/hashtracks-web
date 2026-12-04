import { EventCard, type HarelineEvent } from "@/components/hareline/EventCard";
import { groupEventsByDate } from "@/lib/format";

/**
 * Medium event cards under one heading per date, as on the hareline. The
 * medium card shows its own date only from `sm` up, so a plain list of them
 * has no visible dates on a phone. `events` must be in date order (either
 * direction): a heading starts wherever the date changes.
 */
export function EventCardsByDate({ events }: { readonly events: readonly HarelineEvent[] }) {
  return (
    <div className="space-y-4">
      {groupEventsByDate(events).map((group) => (
        <div key={group.dateKey}>
          <h3 className="mb-2 text-sm font-semibold">{group.dateLabel}</h3>
          <div className="space-y-3">
            {group.events.map((event) => (
              <EventCard key={event.id} event={event} density="medium" hideDate />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
