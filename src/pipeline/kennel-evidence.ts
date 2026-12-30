import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

/**
 * Kennel Status evidence refresh (docs/superpowers/specs/2026-11-10-kennel-status-design.md §1–2).
 *
 * Two set-based SQL refreshes:
 * - `refreshScheduleOnlyFlags` caches `Event.isScheduleOnly`.
 * - `refreshKennelEvidence` caches the four `Kennel` evidence dates that
 *   `src/lib/kennel-status.ts` turns into a state.
 *
 * Run them in that order: kennel evidence reads the cached flag. Both write
 * only rows whose value changes, and return the number of rows written.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** `rawData.hares` with leading and trailing whitespace (spaces, tabs, newlines) removed. */
const RAW_HARES_TRIMMED_SQL = Prisma.sql`regexp_replace(r."rawData"->>'hares', '^[[:space:]]+|[[:space:]]+$', '', 'g')`;

/**
 * The RawEvent names no hares: `hares` is absent, null, blank, or a placeholder.
 * The placeholders are exactly the forms `isPlaceholderText` in
 * src/adapters/utils.ts rejects, case-insensitive after trimming, one pattern
 * each for PLACEHOLDER_TBD_RE, PLACEHOLDER_OTHER_RE and
 * PLACEHOLDER_HARES_NEEDED_RE (`[[:>:]]` is Postgres's end-of-word, JS `\b`).
 * Adapters keep placeholders like "TBD" in `hares` on purpose (hare-extraction.ts).
 */
const RAW_NO_HARES_SQL = Prisma.sql`(
  COALESCE(${RAW_HARES_TRIMMED_SQL}, '') = ''
  OR ${RAW_HARES_TRIMMED_SQL} ~* '^(venue[[:space:]-]+)?(tb[dac]|t[.]b[.][dac][.]?)$'
  OR ${RAW_HARES_TRIMMED_SQL} ~* '^(n/a|none|null|needed|required|registration|sign[[:space:]_-]*up!?|volunteer|vacant|[?]{1,3})$'
  OR ${RAW_HARES_TRIMMED_SQL} ~* '^(hares?[[:space:]]+(needed|required|wanted)|needs?[[:space:]]+(a[[:space:]]+)?hares?)[[:>:]]'
)`;

/**
 * "<event id> <calendar>", decoded from the `eid` of a RawEvent's Google link.
 * Only whole 4-character groups are decoded: that is always valid base64 with no
 * padding, so one bad link can't fail the refresh, and the 1–3 characters dropped
 * belong to the calendar, after the event id.
 */
const GCAL_EVENT_ID_SQL = Prisma.sql`encode(decode(translate(
  substring(r."rawData"->>'sourceUrl' from '[?&]eid=((?:[A-Za-z0-9_-]{4})+)'),
  '-_', '+/'), 'base64'), 'escape')`;

/**
 * A Google Calendar RawEvent stored without the repeating-series marker key
 * (`rawData.recurringSeriesId`), whose Google link names a repeating instance.
 *
 * The marker shipped on 2026-11-13 (PR #2923). RawEvents are immutable and a
 * calendar re-fetches only its scrape window, so instances outside its first
 * window after that (older runs, and runs past the future horizon) keep their
 * unmarked RawEvent for good. Their `sourceUrl` is Google's `htmlLink`, whose
 * `eid` is base64url of "<event id> <calendar>"; an instance's event id ends in
 * `_YYYYMMDD` (all-day) or `_YYYYMMDDTHHMMSSZ`, and a one-off's never does.
 * Rows the adapter writes now always carry the key on an instance-shaped id
 * (`""` on an override of a non-repeating event), so a stored key is the
 * adapter's call and the link is read only when the key is absent.
 */
const PRE_MARKER_GCAL_INSTANCE_SQL = Prisma.sql`(
  s.type = 'GOOGLE_CALENDAR'
  AND r."rawData"->'recurringSeriesId' IS NULL
  AND (${GCAL_EVENT_ID_SQL} ~ '^[^ ]+_[0-9]{8}(T[0-9]{6}Z)? ') IS TRUE
)`;

/**
 * "This RawEvent is a posted run", for a RawEvent aliased `r` joined to its
 * Source aliased `s`. A RawEvent is a schedule projection, not a posted run,
 * when it comes from a STATIC_SCHEDULE source, or when it is an instance of a
 * repeating Google Calendar series (`rawData.recurringSeriesId`, or
 * `PRE_MARKER_GCAL_INSTANCE_SQL` for older rows) that carries nothing
 * run-specific: no hares (placeholders count as none) and no run number.
 * A place, title or start time set for that date also makes it a posted run, which
 * takes the rest of the series to tell: see `ownDetailRowsSql`.
 * The cheap checks come first, so the link is read only for detail-less rows.
 */
export const POSTED_RUN_RAW_SQL = Prisma.sql`(
  s.type <> 'STATIC_SCHEDULE'
  AND NOT (
    r."rawData"->>'runNumber' IS NULL
    AND ${RAW_NO_HARES_SQL}
    AND (
      NULLIF(r."rawData"->>'recurringSeriesId', '') IS NOT NULL
      OR ${PRE_MARKER_GCAL_INSTANCE_SQL}
    )
  )
)`;

/**
 * The repeating entry a Google Calendar RawEvent is an instance of: the stored marker, else the
 * link's. "This and following events" edits start a new entry named "<id>_R<date>", which is
 * still the same series.
 */
const SERIES_SQL = Prisma.sql`regexp_replace(CASE
  WHEN r."rawData"->'recurringSeriesId' IS NULL
    THEN substring(${GCAL_EVENT_ID_SQL} from '^([^ ]+)_[0-9]{8}(?:T[0-9]{6}Z)? ')
  ELSE NULLIF(r."rawData"->>'recurringSeriesId', '')
END, '_R[0-9]{8}(T[0-9]{6}Z?)?$', '')`;

/** One calendar instance, whatever date it is on now. Rows with no event link each stand alone. */
const INSTANCE_SQL = Prisma.sql`(CASE
  WHEN r."rawData"->>'sourceUrl' ~ '[?&]eid=' THEN r."rawData"->>'sourceUrl'
  ELSE r.id::text
END)`;

/**
 * Where a RawEvent says the run is, for comparing two of them: the location, else
 * the map link. Empty when it names no place, only a place still to come ("TBD (Memphis, TN)"),
 * or a web page (a link to the kennel's hareline).
 */
const VENUE_SQL = Prisma.sql`regexp_replace(regexp_replace(lower(btrim(regexp_replace(
  COALESCE(NULLIF(btrim(r."rawData"->>'location'), ''), r."rawData"->>'locationUrl', ''),
  '[[:space:]]+', ' ', 'g'))),
  '^((location|venue|details) ?:? ?(is )?)?(tb[adc]|to be (determined|announced|decided))[.!]* ?($|for now|[@(,-]).*$', ''),
  '^https?://(?!([a-z0-9-]+[.])*(goo[.]gl|google[.][a-z.]+|apple[.]com|waze[.]com|what3words[.]com|w3w[.]co|openstreetmap[.]org)/)[^ ]*$', '')`;

/** The title a RawEvent gives, for comparing two of them. */
const TITLE_SQL = Prisma.sql`lower(btrim(regexp_replace(COALESCE(r."rawData"->>'title', ''), '[[:space:]]+', ' ', 'g')))`;

/**
 * A title that says there is no run that day ("Space City H3 - No trail this week"), asks
 * whether there is one ("Happy Hour?"), says only "Hash Event", or still looks for a hare (the forms of
 * CTA_EMBEDDED_PATTERNS in src/adapters/utils.ts). Broader than `isCancellationNotice` in
 * src/adapters/cancelled-run.ts on purpose: that one cancels a run, this one only leaves the
 * entry "usual schedule".
 */
const NO_RUN_TITLE_SQL = Prisma.sql`'cancel|postpone|called off|[[:<:]]no ([a-z0-9]*h3 )?(trail|hash|hare|run)[[:>:]]|[[:<:]]no [^ ]+ (today|tonight|this week)[[:>:]]|[[:<:]]moved to[[:>:]]|[[:<:]]hash event$|[?]$|(?<!co-)[[:<:]]hares? (needed|wanted|required|volunteer)|[[:<:]]need(s|ed)? (a )?hares?[[:>:]]|[[:<:]]looking for (a )?hares?[[:>:]]|[[:<:]]claim this trail[[:>:]]'`;

/**
 * The ids of the RawEvents that are an instance of a repeating Google Calendar entry
 * with a place, title or start time of its own on that date.
 *
 * A place of its own is one that neither the entry's date before nor
 * its date after has. A place next to itself belongs to the series ("Running & Riding
 * The Ho'" at the same park every week). Comparing neighbours still holds when the series
 * once met at another regular place. So does a place on more than half of the series'
 * dates that name one (three at least), when the dates around one of them happen to be elsewhere.
 *
 * Owner's decision, 27 Dec 2026 (#3909, #4097, #4141): a place set for one date makes a
 * repeating entry a posted run, the place of the whole series doesn't, and an entry with
 * no place stays "usual schedule" (#3249).
 *
 * A title or start time of its own is one that no other date of the series has, on a series of
 * three dates or more ("Knightvillain H3 Fearless Freaks"), unless the title says there may be
 * no run (`NO_RUN_TITLE_SQL`).
 * Owner's decision, 30 Dec 2026 (#4185).
 *
 * `rows` selects Google Calendar RawEvents (`id`, `sourceId`, `rawData`, `scrapedAt`).
 * It must hold whole series, not only the dates asked about.
 */
export function ownDetailRowsSql(rows: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    WITH instance AS MATERIALIZED (
      SELECT r.id, r."sourceId", r."scrapedAt", ${INSTANCE_SQL} AS instance,
        ${SERIES_SQL} AS series, r."rawData"->>'date' AS date, ${VENUE_SQL} AS venue, ${TITLE_SQL} AS title,
        COALESCE(r."rawData"->>'startTime', '') AS time
      FROM (${rows}) r
    ),
    -- A run moved to another date leaves its old copy behind: only the newest one counts.
    unmoved AS (
      SELECT DISTINCT ON ("sourceId", instance) *
      FROM instance
      WHERE series IS NOT NULL
      ORDER BY "sourceId", instance, "scrapedAt" DESC
    ),
    newest AS (
      SELECT DISTINCT ON ("sourceId", series, date) "sourceId", series, date, venue, title, time
      FROM unmoved
      ORDER BY "sourceId", series, date, "scrapedAt" DESC
    ),
    neighbours AS (
      SELECT *, lag(venue) OVER per_series AS "venueBefore", lead(venue) OVER per_series AS "venueAfter",
        count(NULLIF(venue, '')) OVER (PARTITION BY "sourceId", series) AS "datesPlaced",
        count(*) OVER (PARTITION BY "sourceId", series, venue) AS "datesHere",
        count(*) OVER (PARTITION BY "sourceId", series) AS dates,
        count(*) OVER (PARTITION BY "sourceId", series, title) AS "datesTitled",
        count(*) OVER (PARTITION BY "sourceId", series, time) AS "datesAtTime"
      FROM newest
      WINDOW per_series AS (PARTITION BY "sourceId", series ORDER BY date)
    )
    SELECT i.id
    FROM instance i
    JOIN neighbours n USING ("sourceId", series, date, venue, title, time)
    WHERE (
      n.venue <> ''
      AND n.venue IS DISTINCT FROM n."venueBefore"
      AND n.venue IS DISTINCT FROM n."venueAfter"
      AND NOT (n."datesHere" >= 3 AND n."datesHere" * 2 > n."datesPlaced")
    ) OR (
      n.dates >= 3
      AND ((n.title <> '' AND n."datesTitled" = 1) OR (n.time <> '' AND n."datesAtTime" = 1))
      AND n.title !~ ${NO_RUN_TITLE_SQL}
    )`;
}

/**
 * The RawEvent aliased `r` is its source's current copy of that instance: no
 * RawEvent from the same source, with the same `rawData.sourceUrl`, linked to
 * the same event was scraped after it. RawEvents are immutable and merge never
 * unlinks an older one, so an older copy from the same source is superseded
 * and must not count. `sourceUrl` keeps same-day double-headers apart (a
 * Google Calendar `htmlLink` is unique per instance); a missing URL groups
 * with other missing URLs. Copies scraped at the same instant both count.
 */
export const CURRENT_RAW_SQL = Prisma.sql`NOT EXISTS (
  SELECT 1
  FROM "RawEvent" newer
  WHERE newer."eventId" = r."eventId"
    AND newer."sourceId" = r."sourceId"
    AND (newer."rawData"->>'sourceUrl') IS NOT DISTINCT FROM (r."rawData"->>'sourceUrl')
    AND newer."scrapedAt" > r."scrapedAt"
)`;

export type ScheduleOnlyScope = "all" | { sourceId: string; since: Date };

/**
 * Recompute `Event.isScheduleOnly`: the event has ≥1 RawEvent and none of its
 * current RawEvents (the newest per source and `sourceUrl`, see
 * `CURRENT_RAW_SQL`) is a posted run, by `POSTED_RUN_RAW_SQL` or by a place,
 * title or start time set for that date (`ownDetailRowsSql`). An event with no RawEvent is never
 * schedule-only.
 *
 * `"all"` covers every event. A source scope covers the events linked to that
 * source's RawEvents scraped at or after `since` (the scrape's start time).
 *
 * `updatedAt` is left alone: the flag is a derived classification, and a full
 * refresh would otherwise churn the sitemap `lastmod` of thousands of events.
 *
 * Returns the number of events whose flag changed.
 */
export async function refreshScheduleOnlyFlags(scope: ScheduleOnlyScope): Promise<number> {
  const inScope =
    scope === "all"
      ? Prisma.sql`SELECT ev.id FROM "Event" ev`
      : Prisma.sql`
        SELECT DISTINCT r."eventId" AS id
        FROM "RawEvent" r
        WHERE r."sourceId" = ${scope.sourceId}
          AND r."scrapedAt" >= ${scope.since}
          AND r."eventId" IS NOT NULL`;

  return prisma.$executeRaw(Prisma.sql`
    WITH in_scope AS MATERIALIZED (${inScope}),
    own_detail AS MATERIALIZED (${ownDetailRowsSql(Prisma.sql`
      SELECT c.id, c."sourceId", c."rawData", c."scrapedAt"
      FROM "RawEvent" c
      WHERE c."sourceId" IN (
        SELECT cs.id
        FROM "Source" cs
        WHERE cs.type = 'GOOGLE_CALENDAR'
          AND cs.id IN (SELECT l."sourceId" FROM "RawEvent" l JOIN in_scope i ON i.id = l."eventId")
      )`)}),
    own_detail_event AS MATERIALIZED (
      SELECT DISTINCT r."eventId" AS id
      FROM "RawEvent" r
      JOIN own_detail v ON v.id = r.id
      WHERE ${CURRENT_RAW_SQL}
    )
    UPDATE "Event" e
    SET "isScheduleOnly" = sub."isScheduleOnly"
    FROM (
      SELECT
        ev.id,
        o.id IS NULL
        AND EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = ev.id)
        AND NOT EXISTS (
          SELECT 1
          FROM "RawEvent" r
          JOIN "Source" s ON s.id = r."sourceId"
          WHERE r."eventId" = ev.id AND ${POSTED_RUN_RAW_SQL} AND ${CURRENT_RAW_SQL}
        ) AS "isScheduleOnly"
      FROM in_scope ev
      LEFT JOIN own_detail_event o ON o.id = ev.id
    ) sub
    WHERE e.id = sub.id
      AND e."isScheduleOnly" IS DISTINCT FROM sub."isScheduleOnly"
  `);
}

/**
 * Recompute each kennel's cached evidence dates:
 *
 * - `lastRunSeenAt`: the later of the newest real run dated today or earlier
 *   and the newest attended event dated today or earlier. Attendance is a
 *   CONFIRMED logbook check-in or any misman `KennelAttendance`, and counts
 *   even when the event is schedule-only.
 * - `nextRunPostedAt`: the earliest real run dated today or later that has
 *   ≥1 RawEvent. Any RawEvent will do: an event with one always has a current
 *   one, and whether it is a posted run is already in the cached flag.
 * - `lastConfirmedAt`: the newest un-reverted RUNNING confirmation.
 * - `lastConfirmedVia`: the `via` (ADMIN or HALF_MIND) of that newest RUNNING confirmation.
 * - `listingOnly`: stays true only while the kennel has no real past run and no
 *   posted upcoming run. Attendance never clears it: a manual logbook entry is
 *   not a real source. Nothing here ever sets it.
 * - `stoppedAt`: the newest un-reverted STOPPED confirmation, kept only while
 *   no evidence date above is later than it; otherwise null, because kennels
 *   restart. A stop dated the same day as the evidence stands, matching the
 *   stop action, which refuses only when evidence is later than the stop.
 *
 * A real run is a canonical, non-cancelled, non-schedule-only event that is not
 * a manual entry. Runs and attendance count for every kennel attached to the
 * event: the primary `Event.kennelId` and co-host `EventKennel` rows, the same
 * union as `backfill-last-event.ts`.
 *
 * Reads the cached `Event.isScheduleOnly`, so run `refreshScheduleOnlyFlags`
 * first. "Today" is the UTC calendar day of `now`; event dates sit at UTC noon.
 *
 * With no ids it refreshes every kennel; an empty list is a no-op. Returns the
 * number of kennels whose evidence changed.
 */
export async function refreshKennelEvidence(
  kennelIds?: string[],
  now: Date = new Date(),
): Promise<number> {
  if (kennelIds?.length === 0) return 0;

  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const tomorrowStart = new Date(todayStart.getTime() + DAY_MS);
  const kennelFilter = kennelIds
    ? Prisma.sql`WHERE k.id IN (${Prisma.join(kennelIds)})`
    : Prisma.empty;

  return prisma.$executeRaw(Prisma.sql`
    WITH target AS (
      SELECT k.id FROM "Kennel" k ${kennelFilter}
    ),
    attached AS (
      SELECT e."kennelId", e.id, e.date, e."isScheduleOnly", e."isManualEntry"
      FROM "Event" e
      JOIN target t ON t.id = e."kennelId"
      WHERE e."isCanonical" = true AND e.status <> 'CANCELLED'
      UNION ALL
      SELECT ek."kennelId", e.id, e.date, e."isScheduleOnly", e."isManualEntry"
      FROM "EventKennel" ek
      JOIN target t ON t.id = ek."kennelId"
      JOIN "Event" e ON e.id = ek."eventId"
      WHERE e."isCanonical" = true AND e.status <> 'CANCELLED'
    ),
    past_runs AS (
      SELECT a."kennelId", MAX(a.date) AS "maxDate"
      FROM attached a
      WHERE a."isScheduleOnly" = false
        AND a."isManualEntry" = false
        AND a.date < ${tomorrowStart}
      GROUP BY a."kennelId"
    ),
    next_runs AS (
      SELECT a."kennelId", MIN(a.date) AS "minDate"
      FROM attached a
      WHERE a."isScheduleOnly" = false
        AND a."isManualEntry" = false
        AND a.date >= ${todayStart}
        AND EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = a.id)
      GROUP BY a."kennelId"
    ),
    attended AS (
      SELECT a."kennelId", MAX(a.date) AS "maxDate"
      FROM attached a
      JOIN (
        SELECT ua."eventId" FROM "Attendance" ua WHERE ua.status = 'CONFIRMED'
        UNION
        SELECT ka."eventId" FROM "KennelAttendance" ka
      ) seen ON seen."eventId" = a.id
      WHERE a.date < ${tomorrowStart}
      GROUP BY a."kennelId"
    ),
    confirmations AS (
      SELECT
        c."kennelId",
        MAX(c."observedAt") FILTER (WHERE c.kind = 'RUNNING') AS "lastConfirmed",
        (array_agg(c.via ORDER BY c."observedAt" DESC, c."createdAt" DESC) FILTER (WHERE c.kind = 'RUNNING'))[1] AS "lastConfirmedVia",
        MAX(c."observedAt") FILTER (WHERE c.kind = 'STOPPED') AS "lastStopped"
      FROM "KennelConfirmation" c
      JOIN target t ON t.id = c."kennelId"
      WHERE c."revertedAt" IS NULL
      GROUP BY c."kennelId"
    ),
    evidence AS (
      SELECT
        t.id,
        GREATEST(pr."maxDate", ad."maxDate") AS "lastRunSeenAt",
        pr."maxDate" AS "lastRealRunAt",
        nr."minDate" AS "nextRunPostedAt",
        cf."lastConfirmed" AS "lastConfirmedAt",
        cf."lastConfirmedVia",
        cf."lastStopped"
      FROM target t
      LEFT JOIN past_runs pr ON pr."kennelId" = t.id
      LEFT JOIN attended ad ON ad."kennelId" = t.id
      LEFT JOIN next_runs nr ON nr."kennelId" = t.id
      LEFT JOIN confirmations cf ON cf."kennelId" = t.id
    ),
    computed AS (
      SELECT
        ev.id,
        ev."lastRunSeenAt",
        ev."nextRunPostedAt",
        ev."lastConfirmedAt",
        ev."lastConfirmedVia",
        k."listingOnly" AND ev."lastRealRunAt" IS NULL AND ev."nextRunPostedAt" IS NULL AS "listingOnly",
        CASE WHEN ev."lastStopped" >= COALESCE(GREATEST(ev."lastRunSeenAt", ev."lastConfirmedAt", ev."nextRunPostedAt"), ev."lastStopped") THEN ev."lastStopped" END AS "stoppedAt"
      FROM evidence ev
      JOIN "Kennel" k ON k.id = ev.id
    )
    UPDATE "Kennel" k
    SET
      "lastRunSeenAt" = c."lastRunSeenAt",
      "nextRunPostedAt" = c."nextRunPostedAt",
      "lastConfirmedAt" = c."lastConfirmedAt",
      "lastConfirmedVia" = c."lastConfirmedVia",
      "listingOnly" = c."listingOnly",
      "stoppedAt" = c."stoppedAt",
      "updatedAt" = NOW() AT TIME ZONE 'UTC'
    FROM computed c
    WHERE k.id = c.id
      AND (
        k."lastRunSeenAt" IS DISTINCT FROM c."lastRunSeenAt"
        OR k."nextRunPostedAt" IS DISTINCT FROM c."nextRunPostedAt"
        OR k."lastConfirmedAt" IS DISTINCT FROM c."lastConfirmedAt"
        OR k."lastConfirmedVia" IS DISTINCT FROM c."lastConfirmedVia"
        OR k."listingOnly" IS DISTINCT FROM c."listingOnly"
        OR k."stoppedAt" IS DISTINCT FROM c."stoppedAt"
      )
  `);
}
