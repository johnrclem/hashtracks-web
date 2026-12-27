import type { DeepDiveCandidate } from "./deep-dive-queue";
import {
  MISSING_VALUE_RULE,
  SCHEMA_GAP_FIELDS_MD,
  VISIBLE_EVENT_FIELDS,
  renderAuthorizationPreamble,
  renderFilingInstructions,
  renderSubmitEndpoint,
  suppressionsUrlFor,
  type AuditPromptOptions,
} from "./audit-prompt-shared";

const HASHTRACKS_KENNEL_BASE = "https://www.hashtracks.xyz/kennels";

/** Half-Mind's community-verified kennel directory (rebuilt 2026, with per-listing verification dates). */
const HALF_MIND_DIRECTORY_URL = "https://half-mind.com/regionalwebsite/";

/**
 * Build a self-contained prompt for a kennel deep dive.
 * Pure function — safe to call from a server component or copied to clipboard verbatim.
 */
export function buildDeepDivePrompt(
  kennel: DeepDiveCandidate,
  { transport = "browser" }: AuditPromptOptions = {},
): string {
  const sourceLines = kennel.sources
    .map(s => `- **${s.name}** (${s.type}): ${s.url}`)
    .join("\n");

  // Date may arrive as a Date instance (server) or an ISO string (after props serialization
  // through a server→client component boundary). Normalize before formatting.
  const lastDived =
    kennel.lastDeepDiveAt === null
      ? "never"
      : (kennel.lastDeepDiveAt instanceof Date
          ? kennel.lastDeepDiveAt
          : new Date(kennel.lastDeepDiveAt)
        )
          .toISOString()
          .split("T")[0];

  return `# HashTracks Kennel Deep Dive — ${kennel.shortName}

You are auditing a single kennel end-to-end. Compare what HashTracks has stored against the live source pages and submit verified findings to HashTracks' internal review queue (a trusted server job files the reviewed ones later).

${renderAuthorizationPreamble(transport)}

**Kennel:** ${kennel.shortName} (${kennel.kennelCode})
**Region:** ${kennel.region}
**HashTracks page:** ${HASHTRACKS_KENNEL_BASE}/${kennel.slug}
**Last deep dive:** ${lastDived}
**Active events (last 90d):** ${kennel.eventCount90d}

## Sources to verify

${sourceLines || "_(no enabled sources — flag this as a finding)_"}

## Active suppressions

Before flagging anything, open this list — kennel+rule combos here are accepted behavior, not findings:
**${suppressionsUrlFor(transport)}**

## What to check

0. **Verify current state before flagging.** Load ${HASHTRACKS_KENNEL_BASE}/${kennel.slug} AND spot-check 2-3 of the highest run-numbered events. Confirm the fields you think are missing are actually absent from HashTracks — recent audit rounds filed several false positives against events that were already captured on our side. If the data is already there, it isn't a finding.

1. **Kennel page completeness** — visit ${HASHTRACKS_KENNEL_BASE}/${kennel.slug} and review the kennel profile itself. Is anything missing or out of date that the source pages would tell us? Common gaps to flag:
   - **Founded year** — most kennel websites mention "established 19xx" or "since 20xx"
   - **Social links** — Facebook page/group, Instagram, X/Twitter, Discord, mailing list
   - **Schedule details** — recurring day/time, frequency (weekly/monthly/full-moon)
   - **Hash Cash / payment info** — typical run fee, payment methods, cash-only flag
   - **Contact info** — kennel email, hare-line contact
   - **Logo / branding** — does the source page expose a direct logo URL we can embed? Look for a \`<meta property="og:image">\` tag, the favicon in \`<link rel="icon">\`, or any \`<img>\` in the site header. Paste the **full URL** (not a description of what the logo looks like) so we can set \`Kennel.logoUrl\` without a round-trip. Prefer stable, publicly fetchable URLs. **Avoid Facebook CDN links** (\`fbcdn.net\`) and other URLs that contain expiring session tokens — they'll 404 within hours.
   - **Description / "about us"** — short paragraph capturing the kennel's vibe
2. **Source accuracy** — visit each source URL and compare what it shows to the HashTracks kennel page. Are all visible events also on HashTracks? Are dates/times/locations correct?
3. **Missing event fields** — does the source provide event details that HashTracks isn't capturing? **Important:** a HashTracks event page shows these fields, each only when it has a value: ${VISIBLE_EVENT_FIELDS}. ${MISSING_VALUE_RULE} The fields below do **not** have a column on the Event model, and a **schema gap** finding routes to a PRD decision instead of an adapter PR:
${SCHEMA_GAP_FIELDS_MD}
4. **Historical events** — does the source list past events that aren't in HashTracks? The right path depends on the source type:
   - **For API-backed sources that enumerate a complete window** (\`GOOGLE_CALENDAR\`, \`ICAL_FEED\`, \`MEETUP\`, \`HARRIER_CENTRAL\`, \`HASHREGO\`): note the event count and date range, and an admin can trigger a wide-window scrape via the per-source cron endpoint to pull them through the normal merge pipeline. Don't try to run the cron yourself — it's auth-protected.
   - **For partial-enumeration sources** (\`HTML_SCRAPER\`, \`GOOGLE_SHEETS\`, anywhere the adapter paginates, tops out at a row limit, or only shows an upcoming window): a wider scrape window is **unsafe** because the reconcile step cancels events the adapter didn't return. For those, propose a **one-shot DB insert** that adds the historical rows without touching the adapter. Count the events and summarize which event fields the rows have.
   - File history that was never loaded with ruleSlug \`historical-events-gap\`. A run missing from inside a date range we already scrape is an adapter bug, not a history gap: give it a descriptive slug such as \`source-event-missing\`.
5. **Stale defaults** — does the HashTracks page show default placeholder titles like "${kennel.shortName} Trail" instead of event-specific titles from the source?
6. **Cross-reference** — does this kennel appear on aggregator sites (Harrier Central, Hash Rego, hashruns.org) with extra data we don't have?
7. **Source coverage gap** — are there other source pages for this kennel (e.g. Facebook events, additional calendars, blog) that we don't already track? File each with ruleSlug \`source-coverage-gap\`, the page URL, and what it has that we lack (upcoming runs, history, fields).

Findings filed with \`source-coverage-gap\` or \`historical-events-gap\` go to the kennel-onboarding automation, which adds sources and loads history. Use those two slugs exactly so they get there.
8. **Half-Mind directory cross-check.**
   - **Find the listing:** search the kennel on Half-Mind's directory (${HALF_MIND_DIRECTORY_URL}) by club name and country, or open a country list such as \`${HALF_MIND_DIRECTORY_URL}p_list1.php?country=Ireland\`. The site rejects scripted requests (HTTP 406), so open it in the browser.
   - **Compare** the listing with the HashTracks kennel page: status (Alive, Sleeping or Dead, plus the last-verified date), usual schedule, website, contact, founder, first-run date and parent hash.
   - **File a finding** when they disagree on something HashTracks shows: schedule, website, founded year, or active vs dead. Cite the listing number and its last-verified date.
   - **When sources conflict,** the kennel's own website wins over Half-Mind; say which source you trusted.
   - **Missing data:** if HashTracks lacks a field the listing has (for example founder or first-run date), add it to the profile bundle.
   - **No listing:** note that in your completion summary; it is not a finding.

## Filing findings — bundle by root cause, not by symptom

**Profile bundle rule:** put every kennel-profile fact HashTracks lacks (founded year, logo, social links, hash cash, founder, etc.) in ONE finding titled \`${kennel.shortName} — Profile bundle: <comma-separated fields>\`, with ruleSlug \`profile-bundle\`, even when it is a single field. Don't file one per field. Give each value with the page you read it on: HashTracks adds the finding to one shared list, and a later session fills the values in from it. A profile value that is **wrong** (schedule, website, founded year, active or dead) doesn't go in the bundle: file it by itself with its own slug, such as \`schedule-wrong\` or \`founded-year-wrong\`.

**Root-cause bundle rule:** if the same artifact (trailing-dash title, leaked CTA text, mis-extracted field) shows up across N events, file ONE issue with a sample event link plus a count — not N issues. Examples to mirror: #756 (Moooouston trailing-dash, 1 issue covered all events), #1060 (Space City trailing-colon).

For each distinct root-cause finding:

${renderFilingInstructions({ stream: "chrome-kennel", kennelLabel: kennel.kennelCode, transport })}

## When done

Submit a completion marker to the internal queue — the same non-publishing endpoint you used for findings. You do **not** need to visit \`/admin/audit\` or click anything in the UI. Replace the example \`findingsCount\` (3) and \`summary\` below with the real count you submitted for ${kennel.shortName} and a one-line summary.

${renderSubmitEndpoint(transport)}

\`\`\`json
{
  "kind": "completion",
  "kennelCode": "${kennel.kennelCode}",
  "findingsCount": 3,
  "summary": "Checked sources; 3 findings submitted (2 missing hares, 1 stale title)."
}
\`\`\`

Submit the completion even if you could not finish (for example, a source was unreachable): set \`findingsCount\` to what you actually submitted and start the summary with \`PARTIAL:\` and the reason. Otherwise the rotation stays stuck on this kennel. A full completion later the same day replaces a partial one.

A \`{ "data": { "recorded": true } }\` response means the deep dive is recorded server-side and ${kennel.shortName} advances in the rotation. (A \`"deepDive": "already-recorded"\` response just means it was already credited today — that's fine, don't resubmit.)
`;
}
