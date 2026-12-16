/**
 * One-shot wide-window historical backfill for GOOGLE_CALENDAR sources whose
 * recurring `scrapeDays` is intentionally bounded (#2009 PGH H3, #1989 Pedal
 * Files).
 *
 * WHY OUT-OF-BAND (and not just a big recurring scrapeDays)
 * ---------------------------------------------------------
 * `scrapeSource` feeds the SAME `days` into both the adapter fetch AND
 * `reconcileStaleEvents` (reconcile.ts:147 → `timeMax = now + days`). The Google
 * Calendar adapter caps its future fetch at 365 days (`futureHorizonDays`), so a
 * permanently-large `scrapeDays` would let reconcile cancel sole-source events in
 * the unfetched `[now+365d, now+9999d]` gap, and would re-fetch + reconcile the
 * entire ~900-event archive every 6h. So recurring `scrapeDays` stays at 365 and
 * the deep archive is pulled here in a SINGLE pass.
 *
 * A single wide pass is safe: the adapter returns a SUPERSET of every narrower
 * fetch, so every CONFIRMED candidate in reconcile's window (including the
 * historical events the same run just merged in) is matched — nothing orphaned,
 * nothing cancelled. We call `scrapeSource` WITHOUT `force` so (a) the RawEvent
 * audit trail is preserved (force deletes it) and (b) reconcile actually runs
 * (it's gated on `!force`), letting us assert `cancelled === 0` as a real
 * regression check rather than a vacuous one.
 *
 * Targets:
 *   - "Pedal Files Bash Google Calendar"  (2018-03 → present, ~56→130 events) — default
 *   - "Portland Humpin' Hash Calendar"    (2024-10 → 2026-09, ~101 events, single-kennel ph4, #2088) — default
 *   - "Aloha H3 Google Calendar"          (2011-12 → present, ~2,187 events, MULTI-kennel, #2093)    — default
 *   - "Pittsburgh Hash Calendar"          (2008-12 → present, ~900 events)    — GATED
 *   - "Burlington H3 Google Calendar"       (2025-06 → present, 24 events in 2025, #3229)        — default
 * PGH is gated OUT of the default run: pass it explicitly via --source, and only
 * AFTER WS1's PGH run-number parser fix is on main (#2009 caveat) — otherwise the
 * `Hash NNNN:` variants re-import malformed. PH4 + Aloha are NOT gated: WS1's PH4
 * run-number (#2089) and PHH "&"-truncation (#2091) fixes are already on main
 * (PR #2126), so the historical rows parse correctly the first time.
 *
 * MULTI-KENNEL CAVEAT (Aloha H3 Google Calendar): this one source feeds THREE
 * kennels — ah3-hi / h5-hi / phh-hi — via `config.kennelPatterns`. A wide pass
 * re-fetches + re-routes ALL ~2,187 events and backfills all three kennels'
 * history (you cannot fetch only PHH from a GCal); that is expected and benign.
 * Per the PR #2055 caveat, a deep-history multi-kennel pass CAN cancel sibling
 * events when the merge RE-ROUTES an event to a different kennel (the old slot
 * orphans) or when GCal's far-past RRULE expansion is not reproducible run-to-
 * run — the `cancelled > 0` warning below is the fail-loud guard. It is NOT
 * automatically a regression: for #2093 the phh-hi pattern was widened to match
 * "Pau Hana Hui", so a corrective re-scrape intentionally cancels the ~467 stale
 * ah3-hi rows those events used to mis-route to. INVESTIGATE every cancellation
 * before trusting OR restoring: confirm each cancelled row is a genuine re-route
 * (a CONFIRMED counterpart now exists under the correct kennel) rather than a
 * real orphan. Restore only true orphans (durable: deep-history rows predate the
 * recurring now-365d reconcile floor, so the daily cron won't re-cancel them).
 *
 * Usage:
 *   eval "$(fnm env)" && fnm use 20
 *   set -a && source .env && set +a   # GOOGLE_CALENDAR_API_KEY + prod DATABASE_URL
 *   npx tsx scripts/backfill-gcal-history.ts                                  # dry-run (non-gated targets)
 *   npx tsx scripts/backfill-gcal-history.ts --execute                        # backfill non-gated targets
 *   npx tsx scripts/backfill-gcal-history.ts --execute --source "Pittsburgh Hash Calendar"  # gated, post-WS1
 *
 * IMPORTANT: .env must point at Railway prod for the backfill to land there.
 */

import "dotenv/config";
import { prisma } from "@/lib/db";
import { scrapeSource } from "@/pipeline/scrape";

const EXECUTE = process.argv.includes("--execute");
const sourceFlagIdx = process.argv.indexOf("--source");
// Guard a value-less `--source` (last arg, or followed by another flag): without
// this it falls through to SOURCE_FILTER=undefined → "run every default target",
// the opposite of the operator's intent.
if (sourceFlagIdx >= 0) {
  const next = process.argv[sourceFlagIdx + 1];
  if (!next || next.startsWith("-")) {
    throw new Error("The --source flag requires a source name argument.");
  }
}
const SOURCE_FILTER = sourceFlagIdx >= 0 ? process.argv[sourceFlagIdx + 1] : undefined;

const BACKFILL_DAYS = 9999;

// `gated: true` targets are EXCLUDED from the default (no --source) run and only
// execute when named explicitly via `--source`. PGH H3 is gated until WS1's
// run-number parser fix lands — otherwise the default `--execute` path would
// re-import the malformed `Hash NNNN:` variants the #2009 caveat warns about.
const TARGETS: { name: string; gated: boolean }[] = [
  { name: "Pedal Files Bash Google Calendar", gated: false },
  { name: "Portland Humpin' Hash Calendar", gated: false },
  { name: "Aloha H3 Google Calendar", gated: false },
  { name: "Burlington H3 Google Calendar", gated: false },
  { name: "Pittsburgh Hash Calendar", gated: true },
];

/** Backfill one source. Returns true on any error (caller tracks exit code). */
async function backfillOne(name: string): Promise<boolean> {
  const source = await prisma.source.findFirst({ where: { name } });
  if (!source) {
    console.error(`✗ Source "${name}" not found — skipping.`);
    return true;
  }
  if (source.type !== "GOOGLE_CALENDAR") {
    console.error(`✗ Source "${name}" is ${source.type}, not GOOGLE_CALENDAR — skipping.`);
    return true;
  }
  if (!EXECUTE) {
    console.log(`  • would backfill "${name}" (id=${source.id}) with days=${BACKFILL_DAYS}`);
    return false;
  }

  console.log(`\n→ Backfilling "${name}" (id=${source.id})…`);
  const result = await scrapeSource(source.id, { days: BACKFILL_DAYS });
  console.log(
    `  success=${result.success} eventsFound=${result.eventsFound} ` +
      `created=${result.created} updated=${result.updated} ` +
      `skipped=${result.skipped} cancelled=${result.cancelled}`,
  );
  if (result.errors.length > 0) {
    console.error(`  errors: ${result.errors.join("; ")}`);
  }
  // A wide pass must never cancel: the fetch is a superset of any narrower one,
  // so an existing CONFIRMED canonical going orphaned means a real fetch/merge
  // regression — fail loud rather than let the archive get silently CANCELLED.
  if (result.cancelled > 0) {
    console.error(
      `  ⚠ ${result.cancelled} event(s) CANCELLED during a wide backfill pass — ` +
        `this should be 0. Investigate before trusting the run.`,
    );
  }
  return result.errors.length > 0 || result.cancelled > 0;
}

async function main() {
  if (!process.env.GOOGLE_CALENDAR_API_KEY) {
    throw new Error("GOOGLE_CALENDAR_API_KEY not set — `set -a && source .env` first.");
  }
  console.log(`\n=== backfill-gcal-history ===`);
  console.log(`Mode: ${EXECUTE ? "EXECUTE (will scrape + merge into the DB)" : "DRY-RUN"}`);
  console.log(`Window: days=${BACKFILL_DAYS} (future side still capped at 365 by the adapter)\n`);

  // Explicit --source runs exactly that source (including a gated one, e.g. PGH
  // after the parser fix). The default run covers only non-gated targets.
  const names = SOURCE_FILTER ? [SOURCE_FILTER] : TARGETS.filter((t) => !t.gated).map((t) => t.name);

  let hadError = false;
  for (const name of names) {
    if (await backfillOne(name)) hadError = true;
  }

  if (!EXECUTE) {
    console.log(`\nDry-run complete. Re-run with --execute to backfill.`);
  }
  if (hadError) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
