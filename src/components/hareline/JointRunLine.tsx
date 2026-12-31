"use client";

import Link from "next/link";
import { Link2 } from "lucide-react";
import { useTimePreference } from "@/components/providers/time-preference-provider";
import type { JointRunLink } from "@/lib/joint-run-links";
import { formatLocalTimeForDisplay, getBrowserTimezone } from "@/lib/timezone";
import { cn } from "@/lib/utils";

interface JointRunLineProps {
  readonly event: {
    /** ISO string. */
    readonly date: string;
    readonly timezone: string | null;
    readonly jointRuns?: readonly JointRunLink[];
  };
  readonly className?: string;
}

/** "Also listed by Ithaca H3 as #1145 for 1:00 PM": links to the same run as other kennels list it. */
export function JointRunLine({ event, className }: JointRunLineProps) {
  const { preference } = useTimePreference();
  if (!event.jointRuns?.length) return null;
  const displayTz = preference === "USER_LOCAL" ? getBrowserTimezone() : (event.timezone ?? "America/New_York");

  return (
    <p className={cn("flex items-start gap-1 text-xs text-muted-foreground", className)}>
      <Link2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span>
        Also listed by{" "}
        {event.jointRuns.map((run, i) => (
          // The start is in the visitor's own zone when they chose that, which the server can't know.
          <span key={run.eventId} suppressHydrationWarning>
            {i > 0 && ", "}
            <Link
              href={`/hareline/${run.eventId}`}
              className="font-medium underline decoration-muted-foreground/40 underline-offset-2 hover:text-foreground"
              onClick={(e) => e.stopPropagation()}
            >
              {run.kennelName}
              {run.runNumber ? ` as #${run.runNumber}` : ""}
            </Link>
            {run.startTime && ` for ${formatLocalTimeForDisplay(event.date, run.startTime, event.timezone, displayTz)}`}
          </span>
        ))}
      </span>
    </p>
  );
}
