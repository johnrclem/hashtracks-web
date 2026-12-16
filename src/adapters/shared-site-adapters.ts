/**
 * Files in `src/adapters/html-scraper/` that more than one website depends on: imported by another
 * module, or routed seeded sources on several hosts. A change to one can break kennels its PR never
 * mentions, so the write gate (`scripts/ci/write-gate.ts`) asks for the owner's label on it instead
 * of letting the audit fixer merge it as a small fix.
 *
 * `shared-site-adapters.test.ts` works the list out from the code and the seeded sources. When it
 * fails, add or remove the names it prints. No imports here: the gate runs without a generated
 * Prisma client.
 */
export const SHARED_SITE_ADAPTERS: ReadonlySet<string> = new Set([
  "atlanta-hash-board",
  "berlin-h3-detail-enrichment",
  "bucharest-hash",
  "chicago-shared",
  "examples",
  "generic",
  "generic-types",
  "gohash",
  "hashnyc",
  "legacy-frontpage-utils",
  "malvern-h3-run-numbers",
  "sfh3-detail-enrichment",
  "sh3-pii",
  "sporty-co-nz",
  "squarespace-events",
  "tribe-events-adapter",
  "wix-table-master",
]);
