import Link from "next/link";
import { formatDateShort, formatSchedule, type ScheduleSlot } from "@/lib/format";
import { SCHEDULE_ONLY_LABEL, SCHEDULE_ONLY_TITLE } from "@/lib/event-display";
import { kennelCardView, type NextEvent } from "@/lib/kennel-directory";
import { formatStatusLine, getStatusLine, type KennelEvidence } from "@/lib/kennel-status";

export interface RegionScheduleKennel extends KennelEvidence {
  id: string;
  slug: string;
  shortName: string;
  fullName: string;
  scheduleDayOfWeek: string | null;
  scheduleTime: string | null;
  scheduleFrequency: string | null;
  scheduleRules: ScheduleSlot[];
  scheduleNotes: string | null;
  listingOnly: boolean;
}

interface RegionKennelScheduleProps {
  readonly regionName: string;
  readonly kennels: readonly RegionScheduleKennel[];
  readonly nextEvents: ReadonlyMap<string, NextEvent>;
}

/**
 * Server-rendered table of a region's kennels: when each runs and its next
 * run. It's the page's crawlable kennel list (the directory below it defaults
 * to a client-only map). A kennel that isn't running says so, with the same
 * dated line its card shows.
 */
export function RegionKennelSchedule({ regionName, kennels, nextEvents }: RegionKennelScheduleProps) {
  const now = new Date();
  const rows = [...kennels].sort((a, b) => a.shortName.localeCompare(b.shortName));
  return (
    <section aria-labelledby="region-kennels-heading">
      <h2 id="region-kennels-heading" className="mb-3 text-lg font-semibold">
        Kennels in {regionName} and when they run
      </h2>
      <div className="overflow-x-auto rounded-xl border border-border/60">
        <table className="w-full text-left text-sm">
          <thead className="bg-foreground/[0.03] text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Kennel</th>
              <th scope="col" className="px-3 py-2 font-medium">Runs</th>
              <th scope="col" className="px-3 py-2 font-medium">Next run</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((kennel) => {
              const next = nextEvents.get(kennel.id);
              const { scheduleText } = kennelCardView({
                listingOnly: kennel.listingOnly,
                scheduleNotes: kennel.scheduleNotes,
                schedule: formatSchedule(kennel),
                hasNextEvent: !!next,
              });
              const status = getStatusLine(kennel, now, { listingOnly: kennel.listingOnly });
              return (
                <tr key={kennel.id} className="align-top">
                  <td className="px-3 py-2">
                    <Link href={`/kennels/${kennel.slug}`} className="font-medium hover:underline">
                      {kennel.shortName}
                    </Link>
                    {kennel.fullName !== kennel.shortName && (
                      <div className="text-xs text-muted-foreground">{kennel.fullName}</div>
                    )}
                    {status && <div className="text-xs text-muted-foreground">{formatStatusLine(status, now)}</div>}
                  </td>
                  <td className="px-3 py-2">{scheduleText ?? <span className="text-muted-foreground">Not listed</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {next ? (
                      <>
                        {formatDateShort(next.date.toISOString())}
                        {next.isScheduleOnly && (
                          <span className="block text-xs text-muted-foreground" title={SCHEDULE_ONLY_TITLE}>
                            {SCHEDULE_ONLY_LABEL}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">None listed</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
