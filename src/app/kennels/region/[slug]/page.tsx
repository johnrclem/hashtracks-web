import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import { prisma } from "@/lib/db";
import { regionFromParam, regionPath } from "@/lib/region";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import { getTodayUtcNoon } from "@/lib/date";
import { buildNextEventMap, KENNEL_DIRECTORY_SELECT, serializeKennelWithNext, upcomingConfirmedEventWhere } from "@/lib/kennel-directory";
import { runningKennelWhere } from "@/lib/kennel-status";
import { listIndexedRegions } from "@/lib/sitemap";
import { getRegionUpcomingRuns, pickNearbyRegions, toRegionRunCard } from "@/lib/region-page";
import {
  generateRegionIntro,
  buildRegionItemListJsonLd,
  buildBreadcrumbJsonLd,
  buildEventItemListJsonLd,
  regionRobots,
  safeJsonLd,
} from "@/lib/seo";
import { collectKennelWeekdays } from "@/lib/schedule-season";
import { KennelDirectory } from "@/components/kennels/KennelDirectory";
import { RegionKennelSchedule } from "@/components/kennels/RegionKennelSchedule";
import { NearbyRegions } from "@/components/kennels/NearbyRegions";
import { EventCard } from "@/components/hareline/EventCard";
import { PageHeader } from "@/components/layout/PageHeader";
import { FadeInSection } from "@/components/home/HeroAnimations";

// ISR: revalidate region pages every hour for fast crawl responses
export const revalidate = 3600;

/** The sitemap's region list, read once per request by the metadata and the page. */
const getIndexedRegions = cache(listIndexedRegions);

function pageTitle(regionName: string): string {
  return `Hash House Harriers in ${regionName}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const region = regionFromParam(slug);
  if (!region) return { title: "Region · HashTracks" };

  const baseUrl = getCanonicalSiteUrl();

  // Count running kennels for description
  const [kennels, activeCount, indexedRegions] = await Promise.all([
    prisma.kennel.findMany({
      where: { region: region.name, isHidden: false },
      select: {
        scheduleDayOfWeek: true,
        scheduleRules: {
          where: { isActive: true },
          select: { rrule: true },
        },
      },
    }),
    prisma.kennel.count({ where: { ...runningKennelWhere(), region: region.name } }),
    getIndexedRegions(),
  ]);
  // #1390: include both legacy flat `scheduleDayOfWeek` AND any scheduleRules
  // BYDAY days. A kennel migrated to scheduleRules-only must still contribute
  // to the region intro/metadata day list.
  const days = [...new Set(kennels.flatMap((k) => collectKennelWeekdays(k)))];
  const intro = generateRegionIntro(region.name, activeCount, days);

  const title = `${pageTitle(region.name)} | HashTracks`;
  const canonicalUrl = `${baseUrl}${regionPath(region.slug)}`;
  // Same rule as the sitemap: fewer than 2 indexable kennels → noindex.
  const robots = regionRobots(indexedRegions.some((r) => r.slug === region.slug));

  return {
    title,
    description: intro,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description: intro,
      url: canonicalUrl,
    },
    ...(robots && { robots }),
  };
}

export default async function RegionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const region = regionFromParam(slug);
  if (!region) notFound();

  const baseUrl = getCanonicalSiteUrl();
  const todayUtc = new Date(getTodayUtcNoon());

  const [kennels, upcomingEvents, activeCount, runs, indexedRegions] = await Promise.all([
    prisma.kennel.findMany({
      where: { region: region.name, isHidden: false },
      orderBy: [{ fullName: "asc" }],
      select: KENNEL_DIRECTORY_SELECT,
    }),
    // #1023 spec D8: include co-hosted events. The nested `eventKennels`
    // selector pushes the visible-in-region filter into SQL so we only
    // return the kennel-link rows the directory actually attributes to.
    prisma.event.findMany({
      where: {
        ...upcomingConfirmedEventWhere(todayUtc),
        eventKennels: { some: { kennel: { region: region.name, isHidden: false } } },
      },
      orderBy: { date: "asc" },
      select: {
        date: true,
        title: true,
        isScheduleOnly: true,
        eventKennels: {
          where: { kennel: { region: region.name, isHidden: false } },
          select: { kennelId: true },
        },
      },
    }),
    prisma.kennel.count({ where: { ...runningKennelWhere(), region: region.name } }),
    getRegionUpcomingRuns(region.name, todayUtc),
    getIndexedRegions(),
  ]);

  // #1023 spec D8: attribute each event to every region-matching kennel
  // on it (primary + co-hosts). See `src/lib/kennel-directory.ts`.
  const nextEventMap = buildNextEventMap(upcomingEvents);
  const kennelsWithNext = kennels.map((k) => serializeKennelWithNext(k, nextEventMap));
  const nearby = pickNearbyRegions(region, indexedRegions);

  // Compute intro
  // #1390: same union semantics as the metadata-side `days` derivation above.
  const days = [...new Set(kennels.flatMap((k) => collectKennelWeekdays(k)))];
  const intro = generateRegionIntro(region.name, activeCount, days);

  // JSON-LD
  const regionUrl = `${baseUrl}${regionPath(region.slug)}`;
  const jsonLd = buildRegionItemListJsonLd(
    region.name,
    kennels.map((k) => ({ slug: k.slug })),
    baseUrl,
  );
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Kennels", url: `${baseUrl}/kennels` },
    { name: region.name, url: regionUrl },
  ]);
  // Posted runs only: schedule-only runs are projections (their pages are noindex).
  const postedRuns = runs.filter((r) => !r.isScheduleOnly);
  const runsJsonLd = postedRuns.length > 0
    ? buildEventItemListJsonLd(
        `Upcoming hash runs in ${region.name}`,
        postedRuns.map((run) => ({ event: { ...run, description: null }, kennel: run.kennel })),
        baseUrl,
      )
    : null;

  return (
    <div className="space-y-10">
      {/* safeJsonLd() escapes </script>; inputs are server-built schema objects, not user HTML */}
      {Object.entries({ kennels: jsonLd, breadcrumbs: breadcrumbJsonLd, runs: runsJsonLd }).map(([key, ld]) =>
        ld ? (
          <script
            key={key}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: /* nosemgrep: react-dangerouslysetinnerhtml */ safeJsonLd(ld) }}
          />
        ) : null,
      )}

      <FadeInSection>
        <PageHeader
          breadcrumb={[{ label: "Kennels", href: "/kennels" }, { label: region.name }]}
          title={pageTitle(region.name)}
          description={intro}
        />
      </FadeInSection>

      <section aria-labelledby="region-runs-heading">
        <h2 id="region-runs-heading" className="mb-3 text-lg font-semibold">
          Upcoming runs in {region.name}
        </h2>
        {runs.length > 0 ? (
          <div className="space-y-3">
            {runs.map((run) => (
              <EventCard key={run.id} event={toRegionRunCard(run)} density="medium" />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No upcoming runs listed yet.</p>
        )}
        <p className="mt-3 text-sm">
          <Link
            href={`/hareline?regions=${encodeURIComponent(region.name)}`}
            className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            All upcoming runs in {region.name} on the hareline
          </Link>
        </p>
      </section>

      <RegionKennelSchedule regionName={region.name} kennels={kennels} nextEvents={nextEventMap} />

      <NearbyRegions regions={nearby} />

      <section aria-labelledby="region-map-heading">
        <h2 id="region-map-heading" className="mb-3 text-lg font-semibold">
          Map and filters
        </h2>
        <Suspense>
          <KennelDirectory kennels={kennelsWithNext} syncDocumentTitle={false} />
        </Suspense>
      </section>
    </div>
  );
}
