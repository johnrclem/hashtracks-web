import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/db";
import {
  getKennelPageCards,
  getKennelPageEventIndex,
  KENNEL_PAGE_EVENTS_PAGE_SIZE,
} from "@/lib/kennel-page-events";
import { getTodayUtcNoon } from "@/lib/date";
import { toSlug } from "@/lib/kennel-utils";
import { formatSchedule, scheduleInSentence, stripMarkdown } from "@/lib/format";
import { SCHEDULE_RULES_SELECT } from "@/lib/schedule-season";
import { getOrCreateUser } from "@/lib/auth";
import { Users } from "lucide-react";
import { SubscribeButton } from "@/components/kennels/SubscribeButton";
import { MismanAccessButton } from "@/components/kennels/MismanAccessButton";
import { MismanManagementSection } from "@/components/kennels/MismanManagementSection";
import { QuickInfoCard } from "@/components/kennels/QuickInfoCard";
import { KennelStats } from "@/components/kennels/KennelStats";
import { kennelOwnPageUrl } from "@/lib/safe-url";
import { HowWeKnow } from "@/components/kennels/HowWeKnow";
import { halfMindListingUrl } from "@/lib/half-mind";
import { getHowWeKnowOrEmpty } from "@/lib/kennel-how-we-know";
import { serializeKennelEvidence } from "@/lib/kennel-status";
import { KennelLogo } from "@/components/kennels/KennelLogo";
import { TrailLocationMapClient } from "@/components/kennels/TrailLocationMapClient";
import { EventTabs } from "@/components/kennels/EventTabs";
import { RegionBadge } from "@/components/hareline/RegionBadge";
import { getRegionColor, regionNameToSlug, regionPath } from "@/lib/region";
import { FadeInSection } from "@/components/home/HeroAnimations";
import { buildKennelJsonLd, buildBreadcrumbJsonLd, safeJsonLd, kennelRobots } from "@/lib/seo";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import { ShareButton } from "@/components/shared/ShareButton";
import { kennelOutreachUrl } from "@/lib/outreach";

/**
 * When an incoming slug doesn't resolve directly, normalize it the same way
 * `toSlug` builds slugs from short names and look the kennel up under that
 * canonical form. Catches legacy/malformed slugs — most importantly ones with a
 * comma or other char outside `[a-z0-9-]` that the route can't otherwise match
 * (#2308 `sl,ut-discovery` → `sl-ut-discovery`). Returns the canonical slug to
 * redirect to, or null when no normalization helps. `toSlug` is idempotent on a
 * clean slug, so this is a no-op for the common path.
 */
async function resolveCanonicalKennelSlug(slug: string): Promise<string | null> {
  const normalized = toSlug(slug);
  if (!normalized || normalized === slug) return null;
  const match = await prisma.kennel.findUnique({
    where: { slug: normalized },
    select: { slug: true, isHidden: true },
  });
  return match && !match.isHidden ? match.slug : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const kennel = await prisma.kennel.findUnique({
    where: { slug },
    select: {
      shortName: true,
      fullName: true,
      isHidden: true,
      description: true,
      foundedYear: true,
      scheduleDayOfWeek: true,
      scheduleTime: true,
      scheduleFrequency: true,
      scheduleRules: SCHEDULE_RULES_SELECT,
      listingOnly: true,
    },
  });
  if (!kennel || kennel.isHidden) return { title: "Kennel · HashTracks" };
  const title = `${kennel.shortName} · Kennels · HashTracks`;

  const parts: string[] = [];
  if (kennel.fullName && kennel.fullName !== kennel.shortName) {
    parts.push(kennel.fullName);
  }
  const schedule = formatSchedule(kennel);
  if (schedule) parts.push(`Runs ${scheduleInSentence(schedule)}`);
  if (kennel.foundedYear) parts.push(`Founded ${kennel.foundedYear}`);
  if (kennel.description) parts.push(stripMarkdown(kennel.description));
  const raw = parts.join(". ") || `${kennel.shortName} on HashTracks`;
  const description = raw.length > 200
    ? raw.slice(0, raw.lastIndexOf(" ", 200)) + "..."
    : raw;

  const baseUrl = getCanonicalSiteUrl();
  const robots = kennelRobots(kennel.listingOnly);
  return {
    title,
    description,
    alternates: { canonical: `${baseUrl}/kennels/${slug}` },
    openGraph: { title, description, url: `${baseUrl}/kennels/${slug}` },
    ...(robots && { robots }),
  };
}

export default async function KennelDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const kennel = await prisma.kennel.findUnique({
    where: { slug },
    include: {
      _count: { select: { members: true } },
      scheduleRules: SCHEDULE_RULES_SELECT,
    },
  });

  if (!kennel) {
    // Legacy / malformed slug (e.g. a comma-containing slug, #2308) — redirect
    // to the canonical normalized slug if one resolves, else 404.
    const canonical = await resolveCanonicalKennelSlug(slug);
    if (canonical) redirect(`/kennels/${canonical}`);
    notFound();
  }
  if (kennel.isHidden) notFound();

  const baseUrl = getCanonicalSiteUrl();
  const kennelJsonLd = buildKennelJsonLd({
    fullName: kennel.fullName,
    shortName: kennel.shortName,
    slug: kennel.slug,
    region: kennel.region,
    foundedYear: kennel.foundedYear,
    description: kennel.description,
    website: kennel.website,
  }, baseUrl);

  const regionSlug = regionNameToSlug(kennel.region);
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Kennels", url: `${baseUrl}/kennels` },
    ...(regionSlug
      ? [{ name: kennel.region, url: `${baseUrl}${regionPath(regionSlug)}` }]
      : []),
    { name: kennel.shortName, url: `${baseUrl}/kennels/${kennel.slug}` },
  ]);

  const todayUtc = getTodayUtcNoon();
  const [user, eventIndex, parentKennel, howWeKnow] = await Promise.all([
    getOrCreateUser(),
    // One light row per event (NYCH3 has ~2,000); card data comes below, for the first page of each tab only.
    getKennelPageEventIndex(kennel.id, todayUtc),
    // Hidden parents too: the card shows their name without a link (#3152).
    kennel.parentKennelCode
      ? prisma.kennel.findUnique({
          where: { kennelCode: kennel.parentKennelCode },
          select: { slug: true, shortName: true, isHidden: true },
        })
      : Promise.resolve(null),
    // Evidence already came with the kennel; a failure renders the section empty.
    getHowWeKnowOrEmpty(kennel.id, kennel, { halfMindListingId: kennel.halfMindListingId, listingOnly: kennel.listingOnly }),
  ]);

  let isSubscribed = false;
  let userRole: string | null = null;
  let hasPendingMismanRequest = false;
  if (user) {
    const [subscription, pendingRequest] = await Promise.all([
      prisma.userKennel.findUnique({
        where: { userId_kennelId: { userId: user.id, kennelId: kennel.id } },
      }),
      prisma.mismanRequest.findFirst({
        where: { userId: user.id, kennelId: kennel.id, status: "PENDING" },
      }),
    ]);
    isSubscribed = !!subscription;
    userRole = subscription?.role ?? null;
    hasPendingMismanRequest = !!pendingRequest;
  }

  // Cards for the first page of each tab; the rest load on "Show more" (loadKennelPageEvents).
  const firstUpcoming = eventIndex.upcoming.slice(0, KENNEL_PAGE_EVENTS_PAGE_SIZE);
  const firstPast = eventIndex.past.slice(0, KENNEL_PAGE_EVENTS_PAGE_SIZE);
  const cards = await getKennelPageCards([...firstUpcoming, ...firstPast].map((e) => e.id));
  const upcomingIds = new Set(firstUpcoming.map((e) => e.id));
  const upcomingCards = cards.filter((c) => upcomingIds.has(c.id));
  const pastCards = cards.filter((c) => !upcomingIds.has(c.id));

  // "Latest Run" = highest run number among the most recent COMPLETED runs
  // (date < today). Past-only on purpose (#2385): kennels like T3H3 pre-populate
  // weekly placeholders far into the future (e.g. "#500 - Hare TBD" in 2027), so
  // including `upcoming` made Math.max report a run that hasn't happened. Taking
  // the max over a recent-past window still preserves the #2184 intent — a
  // low-numbered side-series ("Sloppy Trail #46") can't override the main
  // sequence ("Trail 802") just by being the most recent date. CANCELLED events
  // are already excluded by the events query above.
  const RECENT_PAST_FOR_RUN = 12;
  const recentRunNumbers = eventIndex.past.slice(0, RECENT_PAST_FOR_RUN)
    .map((e) => e.runNumber)
    .filter((n): n is number => n != null);
  const currentRunNumber = recentRunNumbers.length ? Math.max(...recentRunNumbers) : null;
  const oldestEventDate = eventIndex.oldestEventDate?.toISOString() ?? null;
  const nextRun = eventIndex.upcoming[0] ?? null;

  // Region color for theming
  const regionColor = kennel.region ? getRegionColor(kennel.region) : "#6b7280";

  // Initials for logo fallback. Unicode-aware (\p{L}\p{N} + u flag) so accented
  // / non-Latin kennel names (München, Montréal) keep correct initials instead
  // of being stripped to ASCII. Mirrored in KennelCard's directory-card avatar.
  const initials = kennel.shortName
    .replace(/[^\p{L}\p{N}]/gu, "")
    .slice(0, 3)
    .toUpperCase();

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(kennelJsonLd) }}
      />
      {/* safeJsonLd() escapes </script>; input is a server-built schema object, not user HTML */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: /* nosemgrep: react-dangerouslysetinnerhtml */ safeJsonLd(breadcrumbJsonLd) }}
      />
      {/* ── Breadcrumb ── */}
      <FadeInSection>
        <nav className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link href="/kennels" className="hover:text-foreground transition-colors">Kennels</Link>
          <span>/</span>
          {regionSlug && (
            <>
              <Link href={regionPath(regionSlug)} className="hover:text-foreground transition-colors">{kennel.region}</Link>
              <span>/</span>
            </>
          )}
          <span className="text-foreground">{kennel.shortName}</span>
        </nav>
      </FadeInSection>

      {/* ── Hero ── */}
      <div
        className="-mx-4 -mt-4 px-4 pb-6 pt-8 sm:-mx-6 sm:px-6 sm:pt-10 rounded-b-2xl"
        style={{
          background: `linear-gradient(to bottom, ${regionColor}12, transparent)`,
        }}
      >
        <div className="flex items-start gap-4 sm:gap-5">
          {/* Logo (next/image, #1301) or initials fallback (#1300) */}
          <KennelLogo
            logoUrl={kennel.logoUrl}
            alt={`${kennel.shortName} logo`}
            width={96}
            height={96}
            loading="eager"
            className="h-20 w-20 rounded-xl object-contain bg-white dark:bg-background ring-2 ring-white dark:ring-white/20 shadow-md sm:h-24 sm:w-24"
            fallback={
              <div
                className="flex h-20 w-20 items-center justify-center rounded-xl text-xl font-bold text-white shadow-md ring-2 ring-white/80 dark:ring-white/20 sm:h-24 sm:w-24 sm:text-2xl"
                style={{ backgroundColor: regionColor }}
              >
                {initials}
              </div>
            }
          />

          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {kennel.fullName}
            </h1>
            <p className="mt-0.5 text-base text-muted-foreground">
              {kennel.shortName}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {kennel.region && <RegionBadge region={kennel.region} />}
              {kennel.country && (
                <span className="inline-flex items-center rounded-full border border-border/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  {kennel.country}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                <Users className="h-3 w-3" />
                {kennel._count.members}
              </span>
            </div>

            {/* Action buttons */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <SubscribeButton
                kennelId={kennel.id}
                isSubscribed={isSubscribed}
                isAuthenticated={!!user}
              />
              <MismanAccessButton
                kennelId={kennel.id}
                kennelShortName={kennel.shortName}
                kennelSlug={kennel.slug}
                userRole={userRole}
                hasPendingRequest={hasPendingMismanRequest}
                isAuthenticated={!!user}
              />
              <ShareButton
                url={kennelOutreachUrl(kennel.slug, "share", baseUrl)}
                title={`${kennel.shortName} · HashTracks`}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── About Card (schedule, info, social, description) ── */}
      <FadeInSection delay={100}>
        <QuickInfoCard kennel={kennel} parentKennel={parentKennel} regionColor={regionColor} />
      </FadeInSection>

      {/* ── Stats Achievement Cards ── */}
      <FadeInSection delay={200}>
      <KennelStats
        currentRunNumber={currentRunNumber}
        totalEvents={eventIndex.totalEvents}
        oldestEventDate={oldestEventDate}
        nextRun={nextRun ? { date: nextRun.date.toISOString(), isScheduleOnly: nextRun.isScheduleOnly } : null}
        lastRunSeenAt={kennel.lastRunSeenAt ? kennel.lastRunSeenAt.toISOString() : null}
        foundedYear={kennel.foundedYear}
        region={kennel.region ?? undefined}
      />
      </FadeInSection>

      {/* ── How we know (dated evidence + feed coverage) ── */}
      <FadeInSection delay={250}>
        <HowWeKnow
          evidence={serializeKennelEvidence(kennel)}
          coverage={howWeKnow.coverage}
          items={howWeKnow.items.map((i) => ({ ...i, date: i.date.toISOString() }))}
          ownPageUrl={kennelOwnPageUrl(kennel.website, kennel.facebookUrl)}
          kennelSlug={kennel.slug}
          listingUrl={halfMindListingUrl(kennel.halfMindListingId)}
          listingOnly={kennel.listingOnly}
        />
      </FadeInSection>

      {/* ── Event Tabs (Upcoming / Past) ── */}
      <FadeInSection delay={300}>
        <EventTabs
          kennelId={kennel.id}
          upcoming={{ events: upcomingCards, total: eventIndex.upcoming.length }}
          past={{ events: pastCards, total: eventIndex.past.length }}
          pageSize={KENNEL_PAGE_EVENTS_PAGE_SIZE}
        />
      </FadeInSection>

      {/* ── Trail Location Map ── */}
      {kennel.region && (
        <TrailLocationMapClient locations={eventIndex.trailLocations} region={kennel.region} />
      )}

      {/* ── Misman Management (role-gated) ── */}
      {(userRole === "MISMAN" || userRole === "ADMIN") && (
        <MismanManagementSection
          kennelId={kennel.id}
          kennelShortName={kennel.shortName}
        />
      )}
    </div>
  );
}
