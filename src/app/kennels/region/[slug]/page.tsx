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
import { groupEventsByDate } from "@/lib/format";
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

/**
 * A region's kennels, running-kennel count and intro sentence. Cached per
 * request so the metadata and the page share one set of queries.
 */
const getRegionKennels = cache(async (regionName: string) => {
  const [kennels, activeCount] = await Promise.all([
    prisma.kennel.findMany({
      where: { region: regionName, isHidden: false },
      orderBy: [{ fullName: "asc" }],
      select: KENNEL_DIRECTORY_SELECT,
    }),
    prisma.kennel.count({ where: { ...runningKennelWhere(), region: regionName } }),
  ]);
  // #1390: include both legacy flat `scheduleDayOfWeek` AND any scheduleRules
  // BYDAY days. A kennel migrated to scheduleRules-only must still contribute
  // to the region intro/metadata day list.
  const days = [...new Set(kennels.flatMap((k) => collectKennelWeekdays(k)))];
  return { kennels, intro: generateRegionIntro(regionName, activeCount, days) };
});

/**
 * A JSON-LD block. safeJsonLd() escapes </script>; the data is a server-built schema object, not user HTML.
 * Codacy runs two Semgrep rules for dangerouslySetInnerHTML: one reports at the `return (` line, the other
 * at the attribute, and a nosemgrep comment covers only its own line, so each line names its rule.
 */
function JsonLdScript({ data }: { readonly data: object }) {
  return ( // nosemgrep: javascript_react_rule-dangerouslysetinnerhtml
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: /* nosemgrep: react-dangerouslysetinnerhtml */ safeJsonLd(data) }}
    />
  );
}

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

  const [{ intro }, indexedRegions] = await Promise.all([getRegionKennels(region.name), getIndexedRegions()]);

  const title = `${pageTitle(region.name)} | HashTracks`;
  const canonicalUrl = `${getCanonicalSiteUrl()}${regionPath(region.slug)}`;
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

  const [{ kennels, intro }, upcomingEvents, runs, indexedRegions] = await Promise.all([
    getRegionKennels(region.name),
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
    getRegionUpcomingRuns(region.name, todayUtc),
    getIndexedRegions(),
  ]);

  // #1023 spec D8: attribute each event to every region-matching kennel
  // on it (primary + co-hosts). See `src/lib/kennel-directory.ts`.
  const nextEventMap = buildNextEventMap(upcomingEvents);
  const kennelsWithNext = kennels.map((k) => serializeKennelWithNext(k, nextEventMap));
  const nearby = pickNearbyRegions(region, indexedRegions);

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
      <JsonLdScript data={jsonLd} />
      <JsonLdScript data={breadcrumbJsonLd} />
      {runsJsonLd && <JsonLdScript data={runsJsonLd} />}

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
          // Date headings, as on the hareline: the medium card shows its date only from `sm` up.
          <div className="space-y-4">
            {groupEventsByDate(runs.map(toRegionRunCard)).map((group) => (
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
