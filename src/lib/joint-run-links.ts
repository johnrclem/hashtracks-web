import type { Prisma } from "@/generated/prisma/client";
import { DISPLAY_EVENT_WHERE } from "@/lib/event-filters";

/** The same run as another kennel lists it (`JointRun`). */
export interface JointRunLink {
  eventId: string;
  kennelName: string;
  runNumber: number | null;
  /** The other listing's start, "HH:MM" local, only when it differs from this one's. */
  startTime: string | null;
}

/** Selects the other listings of an event that have a public card of their own. */
export const JOINT_RUNS_SELECT = {
  where: { dismissedAt: null, jointEvent: DISPLAY_EVENT_WHERE },
  select: {
    jointEvent: { select: { id: true, date: true, runNumber: true, startTime: true, kennel: { select: { shortName: true } } } },
  },
  orderBy: { jointEvent: { kennel: { shortName: "asc" } } },
} as const satisfies Prisma.Event$jointRunsArgs;

interface EventWithJointRuns {
  date: Date;
  startTime: string | null;
  jointRuns: Prisma.JointRunGetPayload<Pick<typeof JOINT_RUNS_SELECT, "select">>[];
}

/**
 * The card's `jointRuns`, or undefined when there are none: the hareline payload
 * is cached and capped near 2 MB. A listing moved to another day is left out until
 * the hourly refresh drops its link.
 */
export function toJointRunLinks({ date, startTime, jointRuns }: EventWithJointRuns): JointRunLink[] | undefined {
  const links = jointRuns
    .filter(({ jointEvent }) => jointEvent.date.getTime() === date.getTime())
    .map(({ jointEvent }) => ({
      eventId: jointEvent.id,
      kennelName: jointEvent.kennel.shortName,
      runNumber: jointEvent.runNumber,
      startTime: jointEvent.startTime === startTime ? null : jointEvent.startTime,
    }));
  return links.length > 0 ? links : undefined;
}
