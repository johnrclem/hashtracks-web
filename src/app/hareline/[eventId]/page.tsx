import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowUpLeft, Tent } from "lucide-react";
import { prisma } from "@/lib/db";
import { getOrCreateUser, getAdminUser, getMismanUserForEvent } from "@/lib/auth";
import { getStravaConnection } from "@/app/strava/actions";
import { Badge } from "@/components/ui/badge";
import { ScheduleOnlyTag } from "@/components/hareline/ScheduleOnlyTag";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { CheckInButton } from "@/components/logbook/CheckInButton";
import { PastEventRoster } from "@/components/hareline/PastEventRoster";
import { assemblePastEventRoster } from "@/lib/roster";
import { CalendarExportButton } from "@/components/hareline/CalendarExportButton";
import { ShareButton } from "@/components/shared/ShareButton";
import { EventLocationMap } from "@/components/hareline/EventLocationMap";
import { EventWeatherCard } from "@/components/hareline/EventWeatherCard";
import { ShiggyLevelFlames, TrailLengthLine, formatTrailLength } from "@/components/hareline/TrailDifficulty";
import { getRegionColor } from "@/lib/region";
import { EventTimeDisplay } from "@/components/hareline/EventTimeDisplay";
import { SourcesDropdown } from "@/components/hareline/SourcesDropdown";
import { getEventDayWeather } from "@/lib/weather";
import { JointRunLine } from "@/components/hareline/JointRunLine";
import { JOINT_RUNS_SELECT, toJointRunLinks } from "@/lib/joint-run-links";
import { isSeriesUmbrella } from "./series-umbrella";
import { REGION_CENTROIDS } from "@/lib/geo";
import { InfoPopover } from "@/components/ui/info-popover";
import { RestoreEventButton } from "@/components/admin/RestoreEventButton";
import { stripMarkdown, stripUrlsFromText, formatRelativeTime, formatDateRange } from "@/lib/format";
import { SeriesChildTimeline } from "@/components/hareline/SeriesChildTimeline";
import type { HarelineSeriesChild } from "@/components/hareline/EventCard";
import { getFullLocationDisplay, SCHEDULE_ONLY_TITLE } from "@/lib/event-display";
import { buildEventJsonLd, buildBreadcrumbJsonLd, safeJsonLd } from "@/lib/seo";
import { getCanonicalSiteUrl } from "@/lib/site-url";
// #1560 PR E.6 — `childEvents` rendered on the umbrella page mirror the
// hareline list visibility filters (status / isManualEntry / isCanonical /
// kennel.isHidden) but DROP the `parentEventId: null` predicate (children
// always have parentEventId set). Shared with the per-event OG image route so
// the detail-page query can't drift from the public-visibility contract.
import { DISPLAYABLE_EVENT_NO_PARENT_WHERE as CHILD_EVENT_WHERE } from "@/lib/event-filters";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ eventId: string }>;
}): Promise<Metadata> {
  const { eventId } = await params;
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      kennel: { select: { shortName: true, fullName: true } },
      hares: { select: { hareName: true }, take: 5 },
    },
  });
  if (!event) return { title: "Event · HashTracks" };
  const dateStr = event.date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const title = `${dateStr} · ${event.kennel.shortName} · HashTracks`;

  const parts: string[] = [`${event.kennel.fullName ?? event.kennel.shortName} — ${dateStr}`];
  if (event.runNumber) parts[0] += ` · Run #${event.runNumber}`;
  if (event.title) parts.push(event.title);
  if (event.locationName) parts.push(event.locationName);
  if (event.hares.length > 0) {
    const names = event.hares.map((h) => h.hareName).join(", ");
    parts.push(`Hares: ${names}`);
  } else if (event.haresText) {
    parts.push(`Hares: ${event.haresText}`);
  }
  const raw = parts.join(". ");
  const description = raw.length > 200
    ? raw.slice(0, raw.lastIndexOf(" ", 200)) + "..."
    : raw;

  const baseUrl = getCanonicalSiteUrl();
  return {
    title,
    description,
    alternates: { canonical: `${baseUrl}/hareline/${eventId}` },
    openGraph: { title, description, url: `${baseUrl}/hareline/${eventId}` },
    // A schedule-only run is a projection, not evidence a run is posted:
    // keep it out of the index (it is also left out of the sitemap).
    ...(event.isScheduleOnly && { robots: { index: false, follow: true } }),
  };
}

export default async function EventDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ from?: string; slug?: string }>;
}) {
  const { eventId } = await params;
  const { from, slug: fromSlug } = await searchParams;

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      kennel: {
        select: { shortName: true, fullName: true, slug: true, region: true, stoppedAt: true },
      },
      hares: {
        select: {
          id: true,
          hareName: true,
          userId: true,
          role: true,
          sourceType: true,
          user: {
            select: {
              hashName: true,
              avatarUrl: true,
              clerkImageUrl: true,
              hideClerkImage: true,
            },
          },
        },
        orderBy: { hareName: "asc" },
      },
      eventLinks: {
        select: { id: true, url: true, label: true },
        orderBy: { createdAt: "asc" },
      },
      // #1560 PR E.6 — series-parent surface needs child events (rendered as
      // the "Weekend at a glance" rail timeline below the umbrella name) and
      // the parent's own back-link target for children. The child `where`
      // mirrors the hareline list visibility predicates from `actions.ts`
      // (DISPLAY_EVENT_WHERE) — without this, cancelled / manual / hidden-
      // kennel / non-canonical children would leak into the timeline and
      // inflate the `+ N TRAILS` badge on the umbrella's public page
      // (Codex PR E.6 review).
      parentEvent: { select: { id: true, title: true } },
      jointRuns: JOINT_RUNS_SELECT,
      childEvents: {
        where: CHILD_EVENT_WHERE,
        orderBy: { date: "asc" },
        select: {
          id: true,
          date: true,
          dateUtc: true,
          timezone: true,
          title: true,
          haresText: true,
          startTime: true,
          status: true,
          locationName: true,
          runNumber: true,
        },
      },
    },
  });

  if (!event) notFound();
  // A stopped kennel's generated runs are hidden on every display surface
  // (HIDE_STOPPED_SCHEDULE_RUNS); restarting the kennel brings them back.
  if (event.isScheduleOnly && event.kennel.stoppedAt) notFound();

  // Query current user + their attendance for this event
  const user = await getOrCreateUser();
  let attendance: { id: string; participationLevel: string; status: string; stravaUrl: string | null; notes: string | null } | null = null;

  if (user) {
    const record = await prisma.attendance.findUnique({
      where: { userId_eventId: { userId: user.id, eventId } },
      select: { id: true, participationLevel: true, status: true, stravaUrl: true, notes: true },
    });
    if (record) {
      attendance = { ...record, participationLevel: record.participationLevel as string, status: record.status as string };
    }
  }

  const [confirmedCount, goingCount, stravaResult, mismanResult, adminUser, allChildDays] = await Promise.all([
    prisma.attendance.count({ where: { eventId, status: "CONFIRMED" } }),
    prisma.attendance.count({ where: { eventId, status: "INTENDING" } }),
    user ? getStravaConnection() : Promise.resolve(null),
    // #1023 step 5: scan all kennels on the event so secondary co-host
    // mismans get the misman UI, not just the primary kennel's misman.
    // The resolved kennel slug also drives the "Take Attendance" link
    // below so it routes to a kennel the user actually manages, not
    // necessarily the event's primary kennel.
    user ? getMismanUserForEvent(event.id) : Promise.resolve(null),
    event.status === "CANCELLED" ? getAdminUser() : Promise.resolve(null),
    // Every day of the series, hidden or cancelled ones too: an umbrella whose own-date day is
    // cancelled is still an umbrella, not a run.
    event.isSeriesParent
      ? prisma.event.findMany({ where: { parentEventId: event.id }, select: { date: true } })
      : Promise.resolve([]),
  ]);

  const stravaConnected = stravaResult?.success ? stravaResult.connected : false;
  const isMisman = !!mismanResult;
  const mismanKennelSlug = mismanResult?.kennelSlug ?? null;
  const isAdmin = !!adminUser;

  // #110 — public attendee roster on PAST events only. "Past" = the event date
  // is before today's UTC noon (matches the date-storage convention, App. F.4).
  const nowForRoster = new Date();
  const todayNoonMs = Date.UTC(
    nowForRoster.getUTCFullYear(),
    nowForRoster.getUTCMonth(),
    nowForRoster.getUTCDate(),
    12,
    0,
    0,
  );
  // A series parent that is the first day of its series is a run of its own; only an umbrella
  // (a parent with another day on its date) has no roster, check-in, details or map.
  const isUmbrella = isSeriesUmbrella(event, allChildDays);
  const showRoster = event.date.getTime() < todayNoonMs && !isUmbrella;

  // Only opted-in (PUBLIC) hashers are listed; hares are always shown.
  // Two attribution sources, both gated on the user's own PUBLIC visibility:
  //   - self check-ins (Attendance — always tied to a User)
  //   - misman-recorded (KennelAttendance), but ONLY when the roster entry is
  //     linked to a registered User via a CONFIRMED link. An unlinked roster
  //     name has no account and never had a way to opt in, so it's never shown.
  // Both queries are independent — run them in parallel (one round-trip).
  const [rosterAttendees, mismanAttendees] = showRoster
    ? await Promise.all([
        prisma.attendance.findMany({
          where: { eventId, status: "CONFIRMED", user: { attendanceVisibility: "PUBLIC" } },
          select: {
            userId: true,
            user: {
              select: { hashName: true, avatarUrl: true, clerkImageUrl: true, hideClerkImage: true },
            },
          },
        }),
        prisma.kennelAttendance.findMany({
          where: {
            eventId,
            kennelHasher: {
              userLink: {
                status: "CONFIRMED",
                user: {
                  attendanceVisibility: "PUBLIC",
                  // Exclude anyone who explicitly declined this misman record
                  // ("I wasn't there") — declineMismanAttendance writes a
                  // DECLINED Attendance, which must suppress the public listing.
                  attendances: { none: { eventId, status: "DECLINED" } },
                },
              },
            },
          },
          select: {
            kennelHasher: {
              select: {
                userLink: {
                  select: {
                    user: {
                      select: {
                        id: true,
                        hashName: true,
                        avatarUrl: true,
                        clerkImageUrl: true,
                        hideClerkImage: true,
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      ])
    : [[], []];

  const rosterEntries = showRoster
    ? assemblePastEventRoster({
        attendees: [
          ...rosterAttendees.map((a) => ({
            userId: a.userId,
            hashName: a.user.hashName,
            avatarUrl: a.user.avatarUrl,
            clerkImageUrl: a.user.clerkImageUrl,
            hideClerkImage: a.user.hideClerkImage,
          })),
          ...mismanAttendees
            .map((ka) => ka.kennelHasher.userLink?.user)
            .filter((u): u is NonNullable<typeof u> => u != null)
            .map((u) => ({
              userId: u.id,
              hashName: u.hashName,
              avatarUrl: u.avatarUrl,
              clerkImageUrl: u.clerkImageUrl,
              hideClerkImage: u.hideClerkImage,
            })),
        ],
        hares: event.hares.map((h) => ({
          userId: h.userId,
          hareName: h.hareName,
          hashName: h.user?.hashName ?? null,
          avatarUrl: h.user?.avatarUrl ?? null,
          clerkImageUrl: h.user?.clerkImageUrl ?? null,
          hideClerkImage: h.user?.hideClerkImage ?? null,
          role: h.role,
        })),
      })
    : [];

  // Fetch weather forecast for upcoming events (0–10 days out).
  // Compare at the calendar-day level (midnight UTC) to avoid off-by-one from UTC noon storage.
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const eventDay = new Date(event.date);
  eventDay.setUTCHours(0, 0, 0, 0);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const daysUntil = Math.round((eventDay.getTime() - today.getTime()) / MS_PER_DAY);
  const weatherLat = event.latitude ?? REGION_CENTROIDS[event.kennel.region]?.lat ?? null;
  const weatherLng = event.longitude ?? REGION_CENTROIDS[event.kennel.region]?.lng ?? null;
  // Fetched in <EventWeather> under Suspense: it calls an outside API, and the
  // rest of the page (and its 404 check) must not wait on it.
  const weatherQuery =
    daysUntil >= 0 && daysUntil <= 10 && weatherLat != null && weatherLng != null
      ? { lat: weatherLat, lng: weatherLng, date: event.date }
      : null;

  const dateFormatted = event.date.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  const breadcrumbDate = event.date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  const hasLocation =
    (event.latitude != null && event.longitude != null) || !!event.locationName;

  // #890 — hoist once for reuse in the trail-length + Shiggy-level rows.
  const regionColor = getRegionColor(event.kennel.region);
  const trailLengthDisplay = formatTrailLength(event);

  // #1560 PR E.6 — series-parent rendering. The umbrella detail page
  // surfaces a date-range header (in place of the single-day `dateFormatted`),
  // a `+ N TRAILS` badge with Tent glyph, the umbrella name as a secondary
  // `<h2>`, and the shared `SeriesChildTimeline` rail BEFORE the description
  // blob. Single-day events render unchanged (all the new branches gate on
  // `isSeriesParent === true`). Children carry a parameterized back-link to
  // their parent at the top of the page.
  const isSeriesParent = event.isSeriesParent === true;
  const childEvents: HarelineSeriesChild[] = isSeriesParent
    ? event.childEvents.map((c) => ({
        id: c.id,
        date: c.date.toISOString(),
        dateUtc: c.dateUtc ?? null,
        timezone: c.timezone,
        title: c.title,
        haresText: c.haresText,
        startTime: c.startTime,
        status: c.status,
        locationName: c.locationName,
        runNumber: c.runNumber,
      }))
    : [];
  const childCount = childEvents.length;
  const headerDateStr = isSeriesParent
    ? formatDateRange(event.date.toISOString(), event.endDate?.toISOString() ?? null)
    : dateFormatted;
  const isChildOfSeries = !!event.parentEventId;

  function getAttendancePrompt(eventDate: Date, status: string | null): string {
    // Compare at UTC noon to match date storage convention (Appendix F.4)
    const now = new Date();
    const todayNoon = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0);
    const isPast = eventDate.getTime() < todayNoon;
    if (isPast) {
      if (status === "CONFIRMED") return "You attended this run.";
      if (status === "INTENDING") return "Confirm your attendance after the run.";
      return "Log that you were at this run.";
    }
    if (status === "INTENDING") return "You\u2019ve RSVP\u2019d for this run.";
    return "Let others know you plan to attend.";
  }

  const baseUrl = getCanonicalSiteUrl();
  const eventJsonLd = buildEventJsonLd(
    {
      id: event.id,
      date: event.date,
      startTime: event.startTime,
      timezone: event.timezone,
      title: event.title,
      description: event.description,
      locationName: event.locationName,
      locationStreet: event.locationStreet,
      latitude: event.latitude,
      longitude: event.longitude,
      status: event.status,
    },
    {
      shortName: event.kennel.shortName,
      fullName: event.kennel.fullName ?? event.kennel.shortName,
      slug: event.kennel.slug,
      region: event.kennel.region,
    },
    baseUrl,
  );

  const breadcrumbDateStr = event.date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Hareline", url: `${baseUrl}/hareline` },
    { name: event.kennel.shortName, url: `${baseUrl}/kennels/${event.kennel.slug}` },
    { name: breadcrumbDateStr, url: `${baseUrl}/hareline/${event.id}` },
  ]);

  return (
    <div className="space-y-6">
      {/* JSON-LD for Google Event rich result. safeJsonLd() escapes </script>
          sequences to prevent XSS from DB-sourced strings — see src/lib/seo.ts. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(eventJsonLd) }}
      />
      {/* safeJsonLd() escapes </script>; input is a server-built schema object, not user HTML */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: /* nosemgrep: react-dangerouslysetinnerhtml */ safeJsonLd(breadcrumbJsonLd) }}
      />
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-muted-foreground">
        {from === "logbook" ? (
          <Link href="/logbook" className="hover:text-foreground">My Logbook</Link>
        ) : from === "kennel" && fromSlug ? (
          <Link href={`/kennels/${fromSlug}`} className="hover:text-foreground">{event.kennel.shortName}</Link>
        ) : (
          <Link href="/hareline" className="hover:text-foreground">Hareline</Link>
        )}
        <span>/</span>
        <span className="text-foreground">{event.kennel.shortName} — {breadcrumbDate}</span>
      </nav>

      {/* #1560 PR E.5/E.6 — child back-link to the parent series. Mirrors
          `EventDetailPanel.tsx` and uses the parameterized parent title
          when available so the user knows which weekend the child belongs to. */}
      {isChildOfSeries && event.parentEventId && (
        <Link
          href={`/hareline/${event.parentEventId}`}
          className="flex w-fit items-center gap-2 px-2 py-1.5 -mx-1 border-l-[3px] text-xs text-muted-foreground hover:text-foreground transition-colors"
          style={{ borderColor: regionColor }}
        >
          <ArrowUpLeft className="size-3" aria-hidden="true" />
          <span>Part of {event.parentEvent?.title ?? "a multi-day series"}</span>
        </Link>
      )}

      {/* Header */}
      <div className="space-y-2">
        <h1 className="text-2xl font-bold flex items-center gap-2 flex-wrap">
          {isSeriesParent && (
            <Tent
              className="size-6 shrink-0"
              style={{ color: regionColor }}
              aria-hidden="true"
            />
          )}
          {/* Spaces as text nodes so the heading reads "NYCH3 · date", not "NYCH3·date". */}
          <span>{event.kennel.shortName}</span>{" "}
          <span aria-hidden="true">·</span>{" "}
          <span suppressHydrationWarning>{headerDateStr}</span>
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/kennels/${event.kennel.slug}`}
            className="text-lg font-medium text-primary hover:underline"
          >
            {event.kennel.fullName}
          </Link>
          <InfoPopover title="Data source">
            Event details are pulled from public sources. Always confirm with your kennel.
          </InfoPopover>
          <Badge>{event.kennel.region}</Badge>
          {event.status === "CANCELLED" && (
            <Badge variant="destructive">Cancelled</Badge>
          )}
          {event.status === "TENTATIVE" && (
            <Badge variant="outline">Tentative</Badge>
          )}
          <ScheduleOnlyTag isScheduleOnly={event.isScheduleOnly} variant="page" />
          {/* #1560 PR E.6 — `+ N TRAILS` pill mirrors EventDetailPanel's
              series-parent badge styling. */}
          {isSeriesParent && childCount > 0 && (
            <Badge
              className="text-[10px] px-1.5 py-0 font-mono uppercase tracking-wider border-0"
              style={{ backgroundColor: `${regionColor}1a`, color: regionColor }}
            >
              + {childCount} trails
            </Badge>
          )}
          {(event.status === "CANCELLED" || event.status === "TENTATIVE") && (
            <span className="text-xs text-muted-foreground">·</span>
          )}
          <span className={`text-xs ${Date.now() - event.updatedAt.getTime() >= 7 * 86_400_000 ? "text-amber-500" : "text-muted-foreground"}`}>
            Updated {formatRelativeTime(event.updatedAt)}
          </span>
        </div>
      </div>

      {event.isScheduleOnly && (
        <p className="text-sm text-muted-foreground">{SCHEDULE_ONLY_TITLE}</p>
      )}

      {/* Event title */}
      {event.title && (
        <h2 className="text-xl font-semibold">{event.title}</h2>
      )}

      <JointRunLine
        event={{ date: event.date.toISOString(), timezone: event.timezone, jointRuns: toJointRunLinks(event) }}
        className="text-sm"
      />

      {/* #1560 PR E.6 — Weekend-at-a-glance timeline. Placed HERE, BEFORE
          the check-in card and the detail blob, because the umbrella's
          three days are the lede on a series-parent page; the description
          (registration, lodging, theme) is supporting context below. */}
      {isSeriesParent && childCount > 0 && (
        <SeriesChildTimeline
          childEvents={childEvents}
          parentRegionColor={regionColor}
        />
      )}

      {/* Check-in. #1560 PR E.6 — suppressed on umbrellas (Codex review). An
          umbrella event isn't a real trail; users who want to RSVP / check in
          pick a specific child from the timeline above. A series parent that
          is the series' first day is that day's run, so it keeps check-in. */}
      {!isUmbrella && (
        <div>
          <div className="flex items-center gap-3">
            <CheckInButton
              eventId={event.id}
              eventDate={event.date.toISOString()}
              isAuthenticated={!!user}
              attendance={attendance}
              stravaConnected={stravaConnected}
              eventContext={{
                kennelShortName: event.kennel.shortName,
                runNumber: event.runNumber,
                date: event.date.toISOString(),
              }}
            />
            {(confirmedCount > 0 || goingCount > 0) && (
              <div className="flex items-center gap-1.5">
                {confirmedCount > 0 && (
                  <Badge variant="secondary" className="text-xs font-normal">
                    {confirmedCount} checked in
                  </Badge>
                )}
                {goingCount > 0 && (
                  <Badge variant="secondary" className="text-xs font-normal">
                    {goingCount} going
                  </Badge>
                )}
              </div>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {getAttendancePrompt(event.date, attendance?.status ?? null)}
          </p>
        </div>
      )}

      {showRoster && <PastEventRoster entries={rosterEntries} />}

      {/* Side-by-side: detail fields + description (left) | map (right).
          #1560 PR E.6 — on an umbrella page we drop the entire <dl>
          (run number / start time / hares / trail length / Shiggy / hash
          cash / trail type / dog-friendly / pre-lube / location), the
          weather card, AND the right-column map — none of those fields
          apply to an umbrella event (children carry them per-day). A series
          parent that is the series' first day shows them for that day. The
          description blob below still renders because that's where the
          umbrella's registration / lodging / theme prose lives. */}
      <div className={`grid grid-cols-1 gap-0 ${!isUmbrella && hasLocation ? "md:grid-cols-[3fr_2fr] rounded-xl border overflow-hidden" : ""}`}>
            {/* Left column: detail fields + description */}
            <div className={`space-y-4 ${!isUmbrella && hasLocation ? "p-5 md:p-6" : ""}`}>
              {!isUmbrella && (
              <dl className="grid gap-4 sm:grid-cols-2">
                {event.runNumber && (
                  <DetailItem label="Run Number" value={`#${event.runNumber}`} />
                )}
                {event.startTime && (
                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">
                      {event.endTime ? "Time" : "Start Time"}
                    </dt>
                    <dd className="mt-0.5">
                      <EventTimeDisplay
                        startTime={event.startTime}
                        endTime={event.endTime}
                        date={event.date.toISOString()}
                        endDate={event.endDate?.toISOString()}
                        timezone={event.timezone}
                      />
                    </dd>
                  </div>
                )}
                {event.hares.length > 0 ? (
                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Hares</dt>
                    <dd className="mt-0.5 flex flex-wrap gap-1">
                      {event.hares.map((hare) => (
                        <span key={hare.id} className="inline-flex items-center">
                          {hare.userId ? (
                            <Link
                              href={`/hashers/${hare.userId}`}
                              className="text-primary hover:underline"
                            >
                              {hare.hareName}
                            </Link>
                          ) : (
                            <span>{hare.hareName}</span>
                          )}
                          {hare.role !== "HARE" && (
                            <span className="ml-0.5 text-xs text-muted-foreground">
                              ({hare.role === "CO_HARE" ? "Co-Hare" : "Live"})
                            </span>
                          )}
                        </span>
                      ))}
                    </dd>
                  </div>
                ) : event.haresText ? (
                  <DetailItem label="Hares" value={event.haresText} />
                ) : null}
                {/* #890 — first-class trail length + Shiggy Level. Same
                    Route/Flame iconography + kennel region tint as the
                    card and detail panel so the visual language is
                    consistent across surfaces. */}
                {trailLengthDisplay && (
                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Trail Length</dt>
                    <dd className="mt-0.5">
                      <TrailLengthLine
                        text={trailLengthDisplay}
                        color={regionColor}
                        size="md"
                      />
                    </dd>
                  </div>
                )}
                {event.difficulty != null && event.difficulty >= 1 && event.difficulty <= 5 && (
                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Shiggy Level</dt>
                    <dd className="mt-0.5 flex items-center gap-2">
                      <ShiggyLevelFlames
                        level={event.difficulty}
                        color={regionColor}
                        size="md"
                      />
                      <span className="tabular-nums text-muted-foreground/70">
                        {event.difficulty}/5
                      </span>
                    </dd>
                  </div>
                )}
                {/* #1316 — first-class cost / trailType / dogFriendly / prelube */}
                {event.cost && <DetailItem label="Hash Cash" value={event.cost} />}
                {event.trailType && <DetailItem label="Trail Type" value={event.trailType} />}
                {event.dogFriendly != null && (
                  <DetailItem
                    label="Dog Friendly"
                    value={event.dogFriendly ? "Yes 🐕" : "No"}
                  />
                )}
                {event.prelube && <DetailItem label="Pre-lube" value={event.prelube} />}
                {event.onAfter && <DetailItem label="On-after" value={event.onAfter} />}
                {event.locationName && (
                  <div>
                    <dt className="text-sm font-medium text-muted-foreground">Location</dt>
                    <dd className="mt-0.5">
                      <a
                        href={
                          event.locationAddress && /^https?:\/\//.test(event.locationAddress)
                            ? event.locationAddress
                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.locationName)}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline"
                      >
                        {getFullLocationDisplay(event) ?? stripUrlsFromText(event.locationName)}
                      </a>
                    </dd>
                  </div>
                )}
                {weatherQuery && (
                  <Suspense fallback={null}>
                    <EventWeather {...weatherQuery} />
                  </Suspense>
                )}
              </dl>
              )}
              {event.description && (
                <div>
                  <h2 className="mb-1 text-sm font-medium text-muted-foreground">
                    Description
                  </h2>
                  <p className="whitespace-pre-wrap">{stripMarkdown(event.description)}</p>
                </div>
              )}
            </div>

            {/* Right column: map. #1560 PR E.6 — suppressed on umbrellas
                (an umbrella has no specific venue). */}
            {!isUmbrella && hasLocation && (
              <EventLocationMap
                lat={event.latitude ?? undefined}
                lng={event.longitude ?? undefined}
                locationName={event.locationName ?? undefined}
                locationAddress={event.locationAddress ?? undefined}
                regionHint={event.kennel.region}
                imgClassName="h-64 md:h-full md:min-h-64 md:rounded-none"
              />
            )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        {isMisman && mismanKennelSlug && (
          <Button variant="outline" size="sm" asChild>
            {/* #1023 step 5: link must point at the kennel the user manages —
                a secondary co-host's misman would 404 on the primary's slug. */}
            <Link href={`/misman/${mismanKennelSlug}/attendance/${event.id}`}>
              Take Attendance
            </Link>
          </Button>
        )}
        <CalendarExportButton event={{ ...event, date: event.date.toISOString(), kennel: event.kennel }} />
        <ShareButton
          url={`${baseUrl}/hareline/${event.id}`}
          title={`${event.kennel.shortName} — ${headerDateStr}`}
        />
        <SourcesDropdown sourceUrl={event.sourceUrl} eventLinks={event.eventLinks} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/kennels/${event.kennel.slug}`}>
                View {event.kennel.shortName}
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{event.kennel.fullName}</TooltipContent>
        </Tooltip>
        {isAdmin && event.status === "CANCELLED" && (
          <RestoreEventButton eventId={event.id} />
        )}
      </div>
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}

/** The forecast row; streams in after the rest of the page. */
async function EventWeather({ lat, lng, date }: Readonly<{ lat: number; lng: number; date: Date }>) {
  const weather = await getEventDayWeather(lat, lng, date).catch(() => null);
  if (!weather) return null;
  return (
    <div className="sm:col-span-2">
      <EventWeatherCard weather={weather} />
    </div>
  );
}
