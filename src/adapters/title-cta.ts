import { CTA_EMBEDDED_PATTERNS } from "./utils";

// One trailing-CTA regex, precompiled at module load: any `CTA_EMBEDDED_PATTERNS`
// entry with connector punctuation around it, anchored to `$` so only an
// end-of-string CTA strips ("Hares Needed Hash" stays intact).
const TRAILING_CTA_RE = new RegExp( // nosemgrep // NOSONAR — source patterns are hard-coded literals in utils.ts; anchored to `$`
  String.raw`[\s.,!?:;\-–—]*(?:${CTA_EMBEDDED_PATTERNS.map((re) => re.source).join("|")})[\s.,!?:;\-–—]*$`,
  "i",
);

/**
 * Strip hare-recruitment CTAs ("Hares needed!", "NEED HARES", "CLAIM THIS
 * TRAIL") from the end of a title, then the connector punctuation left behind
 * ("LBH #773 - Hares needed!" -> "LBH #773"). Mid-title CTA words are kept:
 * they are likely a theme ("Hares Needed Hash"). Trailing connectors and
 * spaces are trimmed either way, as merge does. Returns "" when the whole title was a CTA; callers
 * decide what an empty title means.
 *
 * Merge drops any title matching its admin-title patterns ("hares needed",
 * "need hares"), so without this the source title gives way to a default
 * "<Kennel> Trail".
 */
export function stripTrailingCtas(title: string): string {
  // Stacked CTAs ("Trail 300 - Hares Needed - Claim This Trail!") peel one per
  // pass. The cap (10) guards against a future zero-width pattern looping.
  let t = title;
  for (let pass = 0; pass < 10; pass++) {
    const next = t.replace(TRAILING_CTA_RE, "");
    if (next === t) break;
    t = next;
  }
  // Sweep leftover connectors (colon, hyphen, comma). Excludes `!` and `?`
  // so genuine "Saturday Trail!" / "Why?" titles keep their terminator.
  return t.replace(/[\s,:\-–—]+$/, "").trim(); // NOSONAR S5852 — single char class + `+` anchored to `$`, linear in input length
}
