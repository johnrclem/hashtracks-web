/**
 * One-shot historical backfill for cHARLOTtesville H3 (cvilleh3),
 * 2009-12-22 → 2024-03-09. 265 frozen rows (issue #3425).
 *
 * The live adapter reads only the newest 100 posts on cvillehash.com, so nothing
 * before April 2024 reached HashTracks. These rows were read from the older trail
 * announcements on the same site. Sources, hand-set dates and held-out posts:
 * docs/kennel-onboarding/handoffs/2026-12-19-cvilleh3-history.md.
 *
 * Differences from the handoff's data file:
 * - The 2023-08-12 row is dropped. #3418 (open) says the Meetup row already on that
 *   date belongs to a Fredericksburg-area kennel, and the merge would fold the two.
 * - 15 venue strings gain ", Charlottesville, VA": a test geocode put them in another town
 *   or nowhere without it.
 * - Start times, venues and hares that the posts state but the data file left empty are
 *   filled in (a time with no am/pm on a weekend or afternoon trail is read as PM; a hash-time
 *   joke only where the real time is beside it). Newly added venues leave out those the file
 *   already identifies as someone's home.
 * - Eleven location strings lose a cut-off sentence, a note to hashers, a time, a map link
 *   remnant or a trailing comma.
 * - Two sourceUrls use the short `?p=<post id>` form: the date in the long slug reads as
 *   a phone number to the archive PII scanner, which has no allowlist.
 *
 * Binds to "cHARLOTtesville H3 Website". That source is `upcomingOnly`, so no scrape
 * can cancel these rows.
 *
 *   Dry run:  npx tsx scripts/backfill-cvilleh3-website-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-cvilleh3-website-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/cvilleh3-website-2009-2024.json";

const EXPECTED_ROWS = 265;

runBackfillScript({
  sourceName: "cHARLOTtesville H3 Website",
  kennelTimezone: "America/New_York",
  label: "Loading frozen cHARLOTtesville H3 (cvilleh3) 2009-2024 website archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`cvilleh3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
