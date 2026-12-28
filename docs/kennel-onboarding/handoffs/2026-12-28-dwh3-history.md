# Onboarding Handoff — DWH3 history backfill, 5 runs (Oct 2024 – Apr 2025) — 2026-12-28

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `dwh3`. No new kennel, alias, region, source, adapter, config or migration. Put `Closes #3561` in the PR body.
> 1. Branch off a clean `main`: `onboard/dwh3-history-20261228`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-28-dwh3-history.data.json` to `scripts/data/dwh3-2024-2025.json` (a plain array of 5 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-dwh3-2024-history.ts` (below), bound to the source **"Dead Whores H3 Calendar"**.
> 4. Query prod read-only for `dwh3` events on 2024-10-20, 2025-01-19, 2025-02-16, 2025-03-16 and 2025-04-20, **any status** (the public page hides cancelled rows). Drop any row already there and lower `EXPECTED_ROWS`.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 5`, 2024-10-20 → 2025-04-20, 0 skipped. Then apply on a dev DB and confirm `created=5 updated=0 blocked=0`.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** https://www.hashtracks.xyz/kennels/dwh3 should go from 86 past runs (2026-12-28) to 91.

## Summary
- Type: **history backfill** (issue #3561, `historical-events-gap`)
- Adapter: none. Frozen JSON + a short loader. Effort: small (data already curated).
- One-line: fills the gap between 2024-12-15 and 2025-05-18, plus 2024-10-20.
- **Why not a wide-window scrape** (the issue's suggestion): it would keep 2025-01-19 at 1:00 AM, leave hares blank on 2024-10-20, cost blank on four rows and location blank on 2025-02-16 and 2025-03-16, and re-process every other entry on the calendar.
- **The issue's two "before running it" notes are settled:** the current config already drops the 2025-02-16 memorial gathering, and #3557 is closed (the adapter returns `Mouthful`).
- **Not covered by the earlier script:** `scripts/backfill-eph3-dwh3-all-day-history.ts` (PR #3718) loads all-day and old-title entries. These five are timed entries.

## Dedup result
- Kennel live: `dwh3`, page `/kennels/dwh3`. Source "Dead Whores H3 Calendar" already linked.
- Earlier delivery: no `handoffs/*dwh3*`, no `scripts/data/` file, no handoff PR.
- On HashTracks (2026-12-28, browser, Past tab expanded): none of the five dates is listed. 2024-12-15 is followed directly by 2025-05-18. ⚠️ The database was not queried (step 4).
- **Oregon Hashing Calendar** (also feeds `dwh3`), queried for the five dates: no entries on four; 2025-04-20 holds only "Easter beer hunt at Bar Talvo" at 13:30, which does not name this kennel.

## Live source verification ✅
- **Source:** Google Calendar `e435782c…@group.calendar.google.com` (public ICS: HTTP 200, `text/calendar`, 33 entries; API used by the adapter).
- **Adapter run (no DB), current seed config, `days: 9999`:** 0 errors, 36 rows in total. From 2024-10-01 to 2025-05-17 it returns exactly these five. The memorial entry is not among them.
- **Run numbers:** the source has none on these entries. Do not add any.

| Date | Title (as the adapter returns it) | Start | Hares | Location | Cost |
|---|---|---|---|---|---|
| 2024-10-20 | DWH 23nd SILVER Analversary-wankers invited! Hares-mismanagement | 13:00 | mismanagement * | Powell Park, 2500 SE Powell Blvd | $10 * |
| 2025-01-19 | Dead Whores | 13:00 * | Tripod and Shitty Kitty | 1022 SE 37th Ave | $10 * |
| 2025-02-16 | Dead Whores H3 | 13:00 | Jabba the Slut | The Lodge Bar and Grill on SE Powell * | $5 * |
| 2025-03-16 | Dead Whores Hash | 12:30 | Mouthful | Powell Butte trailhead, 16160 SE Powell Blvd * | $10 * |
| 2025-04-20 | Dead Whores hash-Log Jammer and Ditch Bitch | 12:00 | Log Jammer and Ditch Bitch | Campbell Elementary School, Milwaukie | $5 |

`*` = set by hand from the same entry's title or description; everything else is adapter output.

| Field | filled / 5 |
|---|---|
| `title`, `date`, `startTime`, `hares`, `location`, `cost`, `description`, `sourceUrl` | 5 |
| `endTime` | 4 |
| `locationUrl` | 3 |
| `runNumber`, coords | 0 |

## Judgment calls for the owner
- **2025-01-19 time.** The calendar stores 01:00–02:00; the description says "Meet up at 1 pm". Start set to 13:00, end time dropped.
- **Home address.** "1022 SE 37th" (2025-01-19) appears to be a residence. The calendar is public; drop the location and the address in the description if preferred.
- **Descriptions are kept**, since two venues appear only there. On 2024-10-20 a Facebook tag line naming a person was removed. A contact scan found no emails or phone numbers.
- **Typos are verbatim** ("23nd").
- **2024-10-20 title** still ends "Hares-mismanagement" although `hares` is also set. PR #3718 removed leftover hare labels from other titles, so trim it to "DWH 23nd SILVER Analversary-wankers invited!" if preferred.

## Reconcile safety
All rows are dated 2025-04-20 or earlier, outside the source's `scrapeDays: 365` window as of 2026-12-28, so no scrape can cancel them.

## Ready-to-paste loader
⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dwh3-2024-2025.json";

const EXPECTED_ROWS = 5;

runBackfillScript({
  sourceName: "Dead Whores H3 Calendar",
  kennelTimezone: "America/Los_Angeles",
  label: "Loading frozen DWH3 2024-2025 calendar history",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`DWH3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] dedup against the live page and the second calendar
- [x] contact scan of the data file  [x] one row per date  [x] reconcile safety noted
