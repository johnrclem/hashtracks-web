/**
 * Shared hare-extraction utilities.
 *
 * Hosts `extractHares` (and its trailing-phone strip) for adapters that parse
 * hare names out of free-form event descriptions. Currently used by
 * `google-calendar/adapter.ts`, `meetup/adapter.ts`, and `html-scraper/phoenixhhh.ts`.
 *
 * Lives outside `utils.ts` because it depends on `PHONE_NUMBER_RE` from
 * `@/pipeline/audit-checks`, which already imports from `utils.ts` — moving
 * the function into `utils.ts` would create an import cycle.
 *
 * The iCal adapter (`ical/adapter.ts`) has a sibling `extractHaresFromDescription`
 * that has diverged in shape; consolidating it here is a candidate follow-up.
 */
import { PHONE_NUMBER_RE } from "@/pipeline/audit-checks";
import {
  EVENT_FIELD_LABEL_RE,
  EVENT_FIELD_LABEL_UPPERCASE_RE,
  HARE_BOILERPLATE_RE,
  BARE_KENNEL_CODE_RE,
  compilePatterns,
} from "./utils";

// End-of-string trailing-phone strip used by hare extraction (#742 "Slug 2406185563")
// and by extractLocationFromDescription in google-calendar/adapter.ts (#743
// "123 Main St 555-123-4567"). Anchored to end-of-string — a global strip
// would eat "800" out of address fragments like "Suite 1 800".
// nosemgrep: detect-non-literal-regexp — source is a hard-coded constant from audit-checks (mirrors utils.ts:151 suppression)
// eslint-disable-next-line -- security/detect-non-literal-regexp + security-node/non-literal-reg-expr (Codacy ESLint plugins not loaded locally); source is a hard-coded constant
export const PHONE_TRAILING_RE = new RegExp(String.raw`\s*(?:${PHONE_NUMBER_RE.source})\s*$`); // NOSONAR nosemgrep

// Natural-language form (#1584 Austin H3 #2278, #1615 mid-sentence follow-up):
// "Hares are Smegma Balls and Dry Hose." Anchored to start-of-line OR after a
// sentence terminator (period/exclam/question + whitespace) so forms like
// "Birthday Hash! Hares are Smegma Balls..." also match. Explicit-uppercase
// guard on the capture (`[A-Z*]`) keeps "The hares are bringing dogs" out;
// `HARES_ARE_PROSE_FIRST_WORD_RE` catches "Hares are Needed/Welcome/...".
// The `[Hh]ares?` literal label avoids /i (which would let `[A-Z*]` also
// match lowercase). The lazy `.+?` plus a sentence-end lookahead bound the
// capture so we stop at the next sentence terminator or newline.
const HARES_ARE_PATTERN =
  /(?:^|\n|(?<=[.!?]\s))[ \t]*[Hh]ares?\s+are\s+([A-Z*].+?)(?=[.!?](?:\s|$)|\n|$)/m; // NOSONAR — bounded non-greedy, anchored to sentence/line end

/** Default hare extraction patterns for Google Calendar descriptions. */
/* eslint-disable -- security/detect-unsafe-regex (Codacy ESLint plugin not loaded locally); patterns operate on trusted GCal description fields with bounded line slicing in extractHares */
const DEFAULT_HARE_PATTERNS = [
  /(?:^|\n)[ \t]*H{1,3}are(?:\s*&\s*Co-Hares?)?\(?s?\)?[ \t]*[:;][ \t]*(.*)/im,  // Hare:, Hares:, "Hare :" (space before colon, #1884 MH3-Mpls), HHHares: (Asheville's "HHH" = Hash House Harriers convention), "Hares;" (semicolon typo, #2799 Basel)
  // "WHO ARE THE HARES:" template variant — must match before the generic
  // "Who:" pattern so the full label prefix is consumed. Non-greedy capture
  // with a section-label lookahead terminator handles concatenated descriptions
  // (no newlines between WHO/WHAT/WHEN sections, e.g. EPH3 #2719) — without it,
  // `(.*)` swallows the entire post-label remainder. See #1082.
  /(?:^|\n)[ \t]*WHO\s+ARE\s+THE\s+HARES?\s*:[ \t]*(.+?)(?=(?:WHO|WHAT|WHEN|WHERE|HOW)\s+\w+|\n|$)/im, // NOSONAR — non-greedy, bounded by literal lookahead alternation; description is trusted GCal field
  /(?:^|\n)[ \t]*Who\s*\(?(?:hares?)?\)?:[ \t]*(.*)/im,  // Who:, WHO (hares):, Who(hare):
  // "Hare C*ck Swap" (no colon, name starts uppercase/special). No /i flag: it would
  // let [A-Z*] match lowercase, and "Hare says it is the easiest trail" (#3036) is prose.
  // "Hare Raiser: …" is a committee post (AGM nominations), not this run's hare.
  /(?:^|\n)[ \t]*(?:[Hh]are|HARE)[ \t]+(?!(?:Raiser|RAISER)\b)([A-Z*].+)/m,
  HARES_ARE_PATTERN,
  // Role-header template family (#1981 Brasilia, 6th cross-kennel instance).
  // Each REQUIRES a colon so prose ("the hare set a cracking trail") can never
  // match; the leading [^\nA-Za-z]{0,4} tolerates an emoji/symbol banner prefix
  // (e.g. "🐾 The Hares:"). Header-only forms (name on the next line) flow
  // through collectContinuationLines exactly like the bare "Hares:" pattern.
  /(?:^|\n)[^\nA-Za-z]{0,4}The\s+Hares?\b[ \t]*:[ \t]*(.*)/im,  // NOSONAR — "The Hare:" / "The Hares:" label variant
  /(?:^|\n)[^\nA-Za-z]{0,4}Perpetrators?(?:\(s\))?[ \t]*:[ \t]*(.*)/im,  // NOSONAR — "Perpetrator(s):" hash-slang synonym for hare
  /(?:^|\n)[^\nA-Za-z]{0,4}This\s+week['’]s\s+(?:perpetrator|hare)s?[ \t]*:[ \t]*(.*)/im,  // NOSONAR — "This week's perpetrator:" (straight + curly apostrophe)
];

/** Hares named in a sentence rather than after a label. Exported for adapters
 *  whose own label parser misses them (Y2H3). */
export const PROSE_HARE_PATTERNS: readonly RegExp[] = [
  // #3340 SacH3: "What to expect: Shitmare is your hare." The name opens the
  // sentence (or follows a colon) and starts with a capital; "This Tuesday Mr
  // Frodo will be your hare", "Hello this is your hares …", a pronoun or question
  // ("He is your hare", "Who is your hare?") and "your hare's birthday" don't match.
  /(?:^|[.!?:][ \t]|\n)[ \t]*(?!(?:This|That|Next|Today|Tonight|Tomorrow|He|She|It|They|We|Who|What|Which)\b)(?![^\n.!?:]*\bthis\s+(?:is|are)\b)([A-Z][^\n.!?:]{0,40}?)\s+(?:is|are|will\s+be)\s+your\s+hares?\b(?!['’])/,  // NOSONAR — bounded lazy class, literal tail
  // #3110 Y2H3: "join your hare, Tiny Two Stroke at Yokohama Station", or a list,
  // "join your hares, Cock, Anal, and Shart."
  // A ", for the …" or ", on …" clause ends the list.
  /\byour\s+hares?,\s+([A-Z][^\n.!?]{0,80}?)(?=,\s+and,|,\s+(?!and\b)[a-z]|\s+at\b|[.!?]|\n|$)/,  // NOSONAR — bounded lazy class, literal lookahead
  // #3036 Music City: "… plans in order. Your hares will be Whore with No Name and
  // Semen Commander that promise …". Only at a sentence start or after a comma or
  // "and" ("both of your hares are Boston natives" is prose). The names end at a relative clause, ", lowercase",
  // a phone number, ", On-After …", " and,", " - ", "to celebrate" / "for this", or
  // a bracket.
  /(?:^|[.!?:,][ \t]|\n|\band[ \t])[ \t]*[Yy]our\s+hares?\s+(?:will\s+be|are|is)\s+([A-Z][^\n.!?(]{0,80}?)(?=\s+(?:that|who|which|and\s+they)\b|,\s+(?:[a-z]|\(?\d|On[- ]?(?:Afters?|On)\b)|\s+and,|\s+[-–—](?:\s|$)|\s+(?:to\s+celebrate|for\s+(?:this|these|that|tonight|today|our))\b|\s*\(|[.!?]|\n|$)/,  // NOSONAR — bounded lazy class, literal lookahead
  // #3036 Music City: "Join your hares (Fee Fi Fo Fuck, Diddy Kong M.D. & Just Jeff)".
  /\byour\s+hares?\s+\(([A-Z][^()\n]{0,80})\)/,  // NOSONAR — bounded class, literal brackets
  // #3110 Y2H3: "LIVE HARES, Gerbil Stuffer and Just Jo (let's name this guy)."
  /\b(?:LIVE|Live|live)\s+(?:HARES?|Hares?|hares?),\s+([A-Z][^\n.!?(]{0,60}?)(?=\s*\(|[.!?]|\n|$)/,  // NOSONAR — bounded lazy class, literal lookahead
];
// Tried after DEFAULT_HARE_PATTERNS, so they only fill a hare those missed, and a
// capture that reads as a sentence is refused (isProseClause).
const LATE_HARE_PATTERNS = [
  // #3288 Cherry City: the "Hare:" label behind an emoji, bullet or markdown bold
  // ("🐇 HARES: Blowhard & Circle Twerk", "• Hares: …", "**HARES:** …"). The
  // label still needs its colon, so "🐇 Hares off: 1:00 PM" never matches.
  /(?:^|\n)[^\nA-Za-z0-9]{1,8}H{1,3}are(?:\s*&\s*Co-Hares?)?\(?s?\)?[ \t]*[:;]\**[ \t]*(.*)/im,  // NOSONAR — bounded prefix class, single quantifiers
  // #3336 BVDH3: "Hares Happy Meal/Little Fin", no colon. Case-sensitive, and only
  // a short line holding nothing but names: "Hares Away: 3:15 PM" (a colon) and
  // "Hares … have gone to great lengths …" (a sentence) don't match.
  /(?:^|\n)[ \t]*Hares[ \t]+([A-Z*][^\n:]{0,60}?)[ \t,.]*(?=\n|$)/,  // NOSONAR — bounded lazy class, anchored to line end
  // #3339 Houston: "Laid by Forrest Green and CockTails! Woo-oo! 30 lbs of flour …".
  // The names end at a sentence break followed by a non-capital, a ", lowercase"
  // clause, "hosted by" or the line end. A "!" between names ("CockTails! Woo-oo")
  // is kept because a capital follows it.
  /(?:^|\n)[ \t]*Laid\s+by(?:\s*:)?\s*([A-Z*].{0,199}?)(?=[.!?]\s+(?![A-Z*])|,\s+[a-z]|\s+(?:and\s+)?hosted\s+by\b|[.!?]?[ \t]*(?:\n|$))/,  // NOSONAR — bounded lazy capture, literal lookahead alternation
  ...PROSE_HARE_PATTERNS,
];
/* eslint-enable */
const DEFAULT_AND_LATE_HARE_PATTERNS = [...DEFAULT_HARE_PATTERNS, ...LATE_HARE_PATTERNS];
// "Dr. Strange", "Mr. Happy": the period of an honorific before a capitalised name.
const HONORIFIC_PERIOD_RE = /\b(Dr|Mrs?|Ms|St)\.(?=[ \t]+[A-Z])/g;
// Without "St.": after "Hares are", "Just Bob at Main St. Bring dogs" is a street.
const TITLE_PERIOD_RE = /\b(Dr|Mrs?|Ms)\.(?=[ \t]+[A-Z])/g;
const HONORIFIC_PERIOD_MASK = "\u2024"; // ONE DOT LEADER: not "." to the patterns

const MAX_CONTINUATION_LINES = 6;
const MAX_LINE_LEN = 80;
const MAX_HARES_LEN = 200;
// An audience answer ("Who: All the hashers", "Everyone!", "Your lame ass"), not a
// hare. "All" counts only before an audience word or alone: "All Shaft, no Head"
// and "All Balls" are hash names.
// #3708 jHavelina: "IT COULD BE YOU" is the open-slot template text.
// #3874 Eugene: "Who: Hounds, Hares and Half Minds of all persuasions".
const GENERIC_WHO_ANSWER_RE = /^(?:that be you|hounds, hares\b|(?:it )?could be you\b|everyone|your(?:s|self|selves)?\b|all(?:\s+(?:are|the|you|of|us|hashers?|partners|invited|welcome|star)\b|[\s!.]*$))/i; // NOSONAR — anchored literal alternation
// #3288 "Hares: Your dynamic duo — Blowhard & Fluffer", "Your favorite hare, Dick in
// a Box", "Your Hare will be Red Rim Jim Job": a short "Your …" intro, then the
// names after a dash, colon, comma, "!" or "is / are / will be". Case-sensitive so
// the names must start with a capital; without one the generic rule rejects it.
const YOUR_INTRO_RE = /^[Yy]ours?\b[^\n]{0,40}?(?:\s*(?:[—–:,!]|--)\s*|\s+-\s+|\s+(?:is|are|will\s+be)\s+)(?=[A-Z*])/; // NOSONAR — bounded lazy prefix, literal separators
// A sentence, not a name list: "All Shaft no Head invites you to his yearly impromptu
// Formal Affair." Hash names keep most words capitalised; lowercase words in them
// are mostly the connectors below ("Dick in a Box", "Pussy of the Caribbean").
const NAME_CONNECTORS = new Set([
  "and", "or", "of", "the", "a", "an", "in", "on", "at", "to", "for", "with", "n",
  "de", "la", "le", "du", "von", "van", "da", "del", "y", "e",
]);
const MAX_LOWERCASE_NAME_WORDS = 3;
// Every value opening "All…"/"Your…" was rejected before #3288; the ones now let
// through must not read as a sentence.
const YOUR_OR_ALL_OPENING_RE = /^(?:all|your)/i;
// "A$$hole and Maple Valley rules will apply": a lowercase modal verb makes it a clause.
const MODAL_CLAUSE_RE = /\b(?:will|shall|must|would|should)\s+[a-z]/;
function isProseClause(value: string): boolean {
  if (MODAL_CLAUSE_RE.test(value)) return true;
  let lowercaseWords = 0;
  for (const word of value.split(/\s+/)) {
    if (/^[a-z]/.test(word) && !NAME_CONNECTORS.has(word.replaceAll(/[^a-z]/g, ""))) lowercaseWords++;
  }
  return lowercaseWords > MAX_LOWERCASE_NAME_WORDS;
}
const PROSE_PREFIX_RE = /^(?:away|at|from|drop|is|was|has|had|can|will|would|should|could|for|and|or|off)\b/i;
// First-word prose denylist — captured "hares" text whose first token is one
// of these common kennel-prose words is grammatical filler, not a name list.
// Catches false positives from the natural-language "Hares are X" pattern
// (#1584) — e.g. "Hares are Needed for July volunteers", "Hares are Welcome
// at the pool party". Strictly capitalized first letter so legit names like
// "Banana", "Cookie", "Crusty" pass through (lowercase / verb forms wouldn't
// have reached this branch — the pattern's `[A-Z*]` anchor already rejects
// lowercase prose). Listed in NOSONAR to satisfy S5852 complexity budget.
// Placeholder tokens (TBD/TBA/TBC) are intentionally NOT in this list —
// extractHares returning the placeholder preserves the existing contract for
// the WHO ARE THE HARES: TBD case (#1082), and downstream filters
// (isPlaceholderText in utils.ts, merge.ts placeholder check) demote them
// without populating Event.haresText. Plural forms (Volunteers?, Needs?)
// matter — `Volunteer\b` does not match "Volunteers" because `s` is a word
// char (Gemini PR #1612 review). Case-insensitive via `/i` to reject the
// all-caps "Hares are NEEDED for July" form (Codex P2 review).
const HARES_ARE_PROSE_FIRST_WORD_RE = /^(?:Needed|Needs?|Wanted|Required|Welcome|Available|Looking|Volunteers?|Still|Always|Currently|Hiding|Setting|Going|Coming|Ready|Now|Out|Off)\b/i; // NOSONAR — anchored literal alternation
// #2995 HCH3 "Hares: Looking for Ass": a hash name can start with "Looking".
// It is a call for hares only when the next word asks for one.
const LOOKING_FOR_WORD_RE = /^Looking\s+for\s+([A-Z][\w'’-]*)/;
const LOOKING_FOR_CTA_WORDS = new Set([
  "a", "an", "the", "our", "some", "more", "new", "any", "you", "someone", "somebody", "anyone", "help",
]);
const ASKS_FOR_HARES_RE = /\b(?:co-?)?hares?\b|\bvolunteers?\b/i;
function isLookingForName(hares: string): boolean {
  const word = LOOKING_FOR_WORD_RE.exec(hares)?.[1];
  // "Looking for Two hares" still asks for hares.
  return !!word && !LOOKING_FOR_CTA_WORDS.has(word.toLowerCase()) && !ASKS_FOR_HARES_RE.test(hares);
}
const URL_PREFIX_RE = /^https?:\/\//i;
const SENTENCE_PUNCT_RE = /[:.!?]\s/;
const SENTENCE_END_RE = /[.!?]$/;
const PHONE_LABEL_TRAILING_RE = /[,:;\s-]*(?:phone|tel|mobile|cell)\b\s*:?\s*$/i; // NOSONAR — bounded char class + literal alternation + `$` anchor
// Includes the opening bracket/paren a phone number was wrapped in: GCal's rich-text
// export renders "Hare: Whiff (412-…)" as a markdown tel: link, and truncating at the
// number left "Whiff [" behind (#2790 PGH H3).
const PUNCT_TRAILING_RE = /[,:;\s(\[-]+$/; // NOSONAR — single char class + `$` anchor
const ASTERISK_TAIL_RE = /\s*\*{2,}\s*.*$/; // NOSONAR — bounded `.*$` on first-line slice (no nesting); input ≤200 chars
const COHARE_COMMENTARY_RE = /\s*(?:could|need)\s+.*?co-?hares?\b.*$/i; // NOSONAR — non-greedy `.*?` anchored to literal `co-?hares?\b`
// Strip trailing " - lowercase commentary" annotations like
// "Just Ayaka - it's her first time haring!" (#1212 GLH3). Anchored to
// end-of-string; `[a-z]` rules out names whose 2nd token starts uppercase
// (e.g. "Alice - Bob" — second hare survives the existing comma split).
const TRAILING_LOWERCASE_COMMENTARY_RE = /\s+[-–—]\s+[a-z][^A-Z]*$/; // NOSONAR — anchored, single char class
/** "COMING OR GOING? — WE NEED YOU! 🚨" (#4004): a call for help after the names. */
const TRAILING_NEED_YOU_RE = /\s[-–—]\s*we need you\b.*$/i;
// Date-range shape rejection (#1547 ABQ): multi-day campouts embed lines like
// "Friday 5/22-Monday 5/25" as the first description line. The pre-existing
// hare extractor captured the whole string as `hares`. Real hare names don't
// contain `<digits>/<digits>` slash-separated date tokens.
const DATE_RANGE_RE = /\b\d{1,2}\s*\/\s*\d{1,2}\b/;
// #1999 — defensive leading-label strip. extractHares's DEFAULT_HARE_PATTERNS
// already consume the label, but a custom config pattern (or a future caller)
// can capture the label along with the value. Strip a residual
// "Hares:/Hare:/Who:/Sweep:/Hare Raiser:" prefix so it never surfaces.
const LEADING_HARE_LABEL_RE = /^(?:hares?|who|sweep|hare\s*raiser)\s*:\s*/i; // NOSONAR — anchored, bounded literal alternation
/** Drop a leading "Hares:/Hare:/Who:/Sweep:/Hare Raiser:" label from a captured value. */
export function stripLeadingHareLabel(value: string): string {
  return value.replace(LEADING_HARE_LABEL_RE, "");
}
// #2368 StumpH3 — descriptions wrap the hashers in hash ROLE labels with a dash
// OR colon: "Hare-Deaf Dick. Jedi-Premature Evacuation", "Hares- A and B, Jedi-
// C", plus the combined "Hare and Jedi:" / "Hare/Jedi double doody:" forms. The
// labels are roles, not names. Strip the combined + leading labels, and turn a
// mid-string role label into a comma so the two co-hares read as one list:
// "Hare-Deaf Dick. Jedi-Premature Evacuation" → "Deaf Dick, Premature Evacuation".
// Gate: does the value carry any hash role label at all? Non-global (no lastIndex
// state) so the fast-path test is stable. When it misses, stripHareRoleLabels is
// a byte-identical no-op — preserving fingerprint stability for the ~all hares
// that have no role label (no separator/punctuation normalization → no churn).
const HAS_ROLE_LABEL_RE = /\b(?:hares?\s*[-–—:]|jedi\s*[-:]|hared\s+by|hare\s*(?:and|\/)\s*jedi)/i; // NOSONAR S5852 — single quantifiers, char class
const COMBINED_HARE_JEDI_LABEL_RE = /\bhare\s*(?:and|\/)\s*jedi\b[^:]{0,30}:\s*/gi; // NOSONAR S5852 — bounded {0,30}, single quantifiers
const LEADING_ROLE_LABEL_RE = /^\s*(?:hares?\s*[-–—:]|hared\s+by)\s*/i; // NOSONAR S5852 — anchored, single quantifiers
const JEDI_ROLE_LABEL_RE = /[\s.,/]*\bjedi\s*[-:]\s*/gi; // NOSONAR S5852 — single quantifiers, char class not alternation
const MID_HARE_ROLE_LABEL_RE = /[\s.,/]+hares?\s*[-:]\s*/gi; // NOSONAR S5852 — leading separator required, single quantifiers
function stripHareRoleLabels(value: string): string {
  if (!HAS_ROLE_LABEL_RE.test(value)) return value;
  return value
    .replace(COMBINED_HARE_JEDI_LABEL_RE, "")
    .replace(LEADING_ROLE_LABEL_RE, "")
    .replace(JEDI_ROLE_LABEL_RE, ", ")
    .replace(MID_HARE_ROLE_LABEL_RE, ", ")
    .replace(/^[\s,]+/, "")
    .replace(/[\s,.]+$/, "")
    .trim();
}
// #2615 Boston — a trailing support-role clause after the hare list is not a hare:
// "Who: Finger In My and Frosty, Bag car No Man on the Moon" → the bag-car driver.
// Cut at the first ',' / ';' followed by a role word. Procedural (indexOf + startsWith)
// rather than a regex alternation to stay clear of Sonar S5852; a value without such
// a clause is returned unchanged, so other hares' fingerprints don't churn.
const TRAILING_ROLE_WORDS = ["bag car", "bagcar", "bike sweep", "sweep", "beer car"];
export function stripTrailingRoleClause(value: string): string {
  const lower = value.toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    if (lower[i] !== "," && lower[i] !== ";") continue;
    const rest = lower.slice(i + 1).trimStart();
    const hit = TRAILING_ROLE_WORDS.some(
      (w) => rest.startsWith(w) && !/[a-z0-9]/.test(rest.charAt(w.length)),
    );
    if (hit) return value.slice(0, i).trimEnd();
  }
  return value;
}
// #2008 PGH H3 — a bare kennel code ("Who: PGHH3") is the kennel name, never a
// hash name. Rejected via the shared BARE_KENNEL_CODE_RE (imported from utils).
// #2008 PGH H3 row 4 — a conversational "…and you, of course" tail is not part
// of the hare list. Anchored to end-of-string; bounded literal alternation.
const HARE_CONVERSATIONAL_TAIL_RE = /,?\s+and you,?\s+of course\.?$/i; // NOSONAR — anchored, literal tokens
// Description-sentence leak (#1551 Wasatch): kennel uses "hare: NAME. event
// description..." on one line. The greedy `(.*)` capture pulls the entire
// remainder. Truncate at the first sentence-boundary `. ` when the tail is
// sentence-shaped — 3+ tokens AND at least one token starts with a lowercase
// letter. Hash names use Title Case; sentence tails contain lowercase
// function words like "crossover", "is", "and".
//
// Periods after common honorifics ("Dr.", "Mr.", "St.", "Ms.", "Mrs.") are
// skipped via per-position scan in `findHareSentenceBoundary` so
// "Dr. Strange. A crossover event…" truncates at "A crossover" — not at
// "Strange" — and "Dr. Strange. Captain Hook" stays intact when the tail
// is all Title Case. (Claude bot / Gemini review on #1577.)
const HARE_SENTENCE_BOUNDARY_RE = /\.\s+/g;
const LOWERCASE_TOKEN_RE = /(?:^|\s)[a-z]/;
const HONORIFICS = new Set(["dr", "mr", "ms", "mrs", "st"]);

function findHareSentenceBoundary(text: string): number {
  // Reset lastIndex on a fresh scan — the regex literal is `g`-flagged.
  HARE_SENTENCE_BOUNDARY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = HARE_SENTENCE_BOUNDARY_RE.exec(text)) !== null) {
    const preceding = text.slice(0, m.index).split(/\s+/).pop()?.toLowerCase() ?? "";
    if (!HONORIFICS.has(preceding)) return m.index;
  }
  return -1;
}
// Sibling Co-Hare label scan (#1212): when the primary `Hare:` capture
// succeeded, also look for separate `Co-Hare:` / `Co-Hares:` lines in the
// same description. Both forms exposed: single-match (used internally as a
// substring gate) and global-match (used by `mergeCoHareIfPresent` to
// iterate every line via `matchAll`). Declared as literals so Codacy's
// non-literal-RegExp rule (security/detect-non-literal-regexp) doesn't
// flag the construction.
const COHARE_LABEL_RE = /(?:^|\n)[ \t]*Co-?Hares?:[ \t]*([^\n]+)/im; // NOSONAR — anchored, capture is `[^\n]+` (no nesting)
const COHARE_LABEL_GLOBAL_RE = /(?:^|\n)[ \t]*Co-?Hares?:[ \t]*([^\n]+)/gim; // NOSONAR — same shape, global flag for matchAll
// Pre-normalize: rejoin lines where HTML stripping split a label from its colon
// e.g., "<b>WHO (hares)</b>: Name" → after stripHtmlTags → "WHO (hares)\n: Name"
const LABEL_COLON_REJOIN_RE = /(\b(?:Who|Hares?)\s*\(?[^)]*\)?)\s*\n\s*:/gim; // NOSONAR — bounded by literal `\n` and char classes; capture is `[^)]*` (no nesting)

function selectPatterns(customPatterns?: readonly string[] | readonly RegExp[]): readonly RegExp[] {
  if (!customPatterns || customPatterns.length === 0) return DEFAULT_AND_LATE_HARE_PATTERNS;
  return typeof customPatterns[0] === "string"
    ? compilePatterns([...(customPatterns as readonly string[])])
    : (customPatterns as readonly RegExp[]);
}

/** Returns true if the line should terminate continuation collection. */
function isContinuationTerminator(line: string): boolean {
  if (!line) return true;
  if (EVENT_FIELD_LABEL_RE.test(line)) return true;
  if (EVENT_FIELD_LABEL_UPPERCASE_RE.test(line)) return true;
  if (HARE_BOILERPLATE_RE.test(line)) return true;
  if (URL_PREFIX_RE.test(line)) return true;
  if (line.length > MAX_LINE_LEN) return true;
  if (SENTENCE_PUNCT_RE.test(line) || SENTENCE_END_RE.test(line)) return true;
  if (line.includes(":")) return true;
  return false;
}

/**
 * Multi-line continuation: when the label line has NO inline content
 * (e.g., "Hares:\nAlice\nBob"), walk forward and concatenate names until a
 * blank line, next field label, URL, or boilerplate marker. Restricted to
 * label-only headers — text after an inline hare is almost always free-form
 * description, not a co-hare. Caps line count and per-line length, and
 * rejects sentence-shaped lines.
 *
 * Only a SINGLE leading blank line is skipped (the `\n` immediately after the
 * label). Sources that double-space the role-header from the name must collapse
 * those blanks before calling extractHares — keeping the skip at one preserves
 * the blank-line terminator for every other consumer (a label followed by two
 * blanks then prose must NOT bleed that prose into hares).
 */
function collectContinuationLines(normalized: string, match: RegExpExecArray): string {
  // eslint-disable-next-line -- @typescript-eslint/no-unnecessary-condition: defensive against engines where match.index can be undefined
  const matchEnd = (match.index ?? 0) + match[0].length;
  const continuation = normalized.slice(matchEnd).split("\n");
  const startIdx = continuation[0] === "" ? 1 : 0;
  let collected = "";
  let added = 0;
  for (let i = startIdx; i < continuation.length && added < MAX_CONTINUATION_LINES; i++) {
    // eslint-disable-next-line -- security/detect-object-injection (Codacy ESLint plugin not loaded locally); `i` is a numeric loop index, not user input
    const line = continuation[i].trim();
    if (isContinuationTerminator(line)) break;
    collected = collected ? `${collected}, ${line}` : line;
    added++;
  }
  return collected;
}

/** What the hares will do, after their names: "Homeo and Nut Mechanic will have some refreshing…" (#4361). */
const WILL_CLAUSE_RE = / will (?:be [a-z]|(?:bring|give|have|lay|lead|provide|set|take) )/;
/** Words before "will" that name nobody: "so there will be", "nobody knows who will set". */
const NOT_A_HARE_RE = /\b(?:who|there|hares?|it|they|we|that|you)$/i;

function stripWillClause(text: string): string {
  const at = text.search(WILL_CLAUSE_RE);
  const names = text.slice(0, Math.max(at, 0));
  return names && !NOT_A_HARE_RE.test(names) ? names : text;
}

/**
 * Apply trimming, punctuation/asterisk truncation, boilerplate/phone/label
 * regexes, and the final prepositional/generic filters. Tri-state return:
 * - `string` — a usable hare candidate.
 * - `null` — the candidate is a bare kennel code (the one high-confidence
 *   non-hare: the hare field holds the kennel's own code). Signals the merge
 *   pipeline to CLEAR a stale canonical `haresText` (self-healing, #2032).
 * - `undefined` — no usable candidate, OR a low-confidence/ambiguous reject
 *   (generic "everyone", prose leak, date range, over-long text). "No signal"
 *   — the merge pipeline preserves any existing hare.
 *
 * Exported so adapters with a bespoke capture (e.g. the Google Calendar
 * mid-line `Hare:` fallback, #2122) reuse this robust cleaner instead of
 * re-implementing a weaker subset of its passes.
 */
export function cleanAndFilterHares(raw: string): string | null | undefined {
  let hares = stripTrailingRoleClause(stripHareRoleLabels(raw))
    .replace(LEADING_HARE_LABEL_RE, "")
    .trim()
    .replace(ASTERISK_TAIL_RE, "")
    .trim()
    .replace(COHARE_COMMENTARY_RE, "")
    .trim()
    .replace(HARE_BOILERPLATE_RE, "")
    .trim()
    .replace(EVENT_FIELD_LABEL_RE, "")
    .replace(EVENT_FIELD_LABEL_UPPERCASE_RE, "")
    .trim()
    .replace(PHONE_TRAILING_RE, "")
    .trim();

  // Truncate at mid-string phone numbers with trailing commentary (e.g.,
  // "Name, 2406185563 CALL for same day service" — #809). Real names don't
  // contain 10-digit runs.
  const phoneIdx = hares.search(PHONE_NUMBER_RE);
  if (phoneIdx >= 0) {
    hares = hares
      .slice(0, phoneIdx)
      .replace(PHONE_LABEL_TRAILING_RE, "")
      .replace(PUNCT_TRAILING_RE, "")
      .trim();
  }

  // Trailing " - lowercase commentary" annotation strip (#1212 GLH3).
  // Runs after punctuation/phone trimming so the dash is reliably present.
  // Cheap substring gate skips the regex for the vast majority of inputs.
  if (/\s[-–—]\s/.test(hares)) {
    hares = hares.replace(TRAILING_NEED_YOU_RE, "").replace(TRAILING_LOWERCASE_COMMENTARY_RE, "").trim();
  }

  // Conversational "…and you, of course" tail strip (#2008 PGH H3). Runs as a
  // dedicated pass because the trailing period has no following whitespace, so
  // the sentence-boundary scan below never fires on it.
  hares = hares.replace(HARE_CONVERSATIONAL_TAIL_RE, "").trim();

  // Description-sentence trailer strip (#1551 Wasatch). Truncate at first
  // non-honorific sentence boundary when the tail is sentence-shaped (3+
  // tokens, at least one starting with a lowercase letter). Preserves
  // honorific-prefixed names like "Dr. Strange. A crossover event…"
  // (truncates at "A crossover", keeping "Dr. Strange").
  const periodIdx = findHareSentenceBoundary(hares);
  if (periodIdx >= 0) {
    const tail = hares.slice(periodIdx + 1).trimStart();
    const tailTokens = tail.split(/\s+/).filter(Boolean);
    if (tailTokens.length >= 3 && LOWERCASE_TOKEN_RE.test(tail)) {
      hares = hares.slice(0, periodIdx).trim();
    }
  }
  // After the sentence cut, which has to see the whole of "Alice. Trail will be fun today".
  hares = stripWillClause(hares);

  // Low-confidence rejects return `undefined` (no signal — merge PRESERVES any
  // existing hare). These are ambiguous/mis-capture cases, NOT proof the event
  // has no hare: a generic "Who: everyone" is an audience answer, a
  // prepositional "Hare: at the corner" is a location leak, a "Hares are
  // Welcome/Going" line can imply hares exist, and a date-range is a mis-field.
  // Promoting any of these to an explicit clear could wipe a real haresText set
  // by another field/source on a same-trust rescrape (Codex PR #2038 review).
  const hadYourOrAllOpening = YOUR_OR_ALL_OPENING_RE.test(hares);
  hares = hares.replace(YOUR_INTRO_RE, "");
  if (GENERIC_WHO_ANSWER_RE.test(hares)) return undefined;
  if (PROSE_PREFIX_RE.test(hares)) return undefined;
  if (HARES_ARE_PROSE_FIRST_WORD_RE.test(hares) && !isLookingForName(hares)) return undefined;
  if (hadYourOrAllOpening && isProseClause(hares)) return undefined;
  // Bare kennel-code reject (#2008 PGH H3 "Who: PGHH3") returns `null` — an
  // EXPLICIT clear. This is the one high-confidence non-hare: the hare field
  // literally holds the kennel's own code, never a hash name. Emitting null
  // self-heals the stale residue scrubbed by hand after #2032 instead of
  // requiring a manual cleanup.
  if (BARE_KENNEL_CODE_RE.test(hares)) return null;
  // Date-range rejection (#1547 ABQ): "Friday 5/22-Monday 5/25" is a campout
  // date range, not a hare name. Low-confidence mis-field → preserve, don't clear.
  if (DATE_RANGE_RE.test(hares)) return undefined;
  // No usable candidate (empty after cleaning) or an over-long description leak.
  if (hares.length === 0 || hares.length >= MAX_HARES_LEN) return undefined;
  return hares;
}

/** The first line of a pattern's capture, or the lines after an empty label. */
function captureText(match: RegExpExecArray, text: string): string {
  // eslint-disable-next-line -- @typescript-eslint/no-unnecessary-condition: defensive — capture group can be undefined for some custom patterns
  const raw = (match[1] ?? "").trim().split("\n")[0].trim();
  return raw || collectContinuationLines(text, match);
}

/**
 * Extract hare names from the event description.
 * Accepts pre-compiled RegExp[] or raw string[] (compiled on the fly for one-off use).
 * The adapter fetch() pre-compiles once per scrape for efficiency.
 */
export function extractHares(description: string, customPatterns?: readonly string[] | readonly RegExp[]): string | null | undefined {
  const normalized = description.replaceAll(LABEL_COLON_REJOIN_RE, "$1:");
  // The late patterns and "Hares are X." end a name at a period, so an honorific's
  // period is masked for them ("Hares are Dr. Strange Glove" gave "Dr", #3801). Same length, so match
  // indices still line up with `normalized`.
  const honorificsMasked = normalized.replaceAll(HONORIFIC_PERIOD_RE, `$1${HONORIFIC_PERIOD_MASK}`);
  const titlesMasked = normalized.replaceAll(TITLE_PERIOD_RE, `$1${HONORIFIC_PERIOD_MASK}`);
  const patterns = selectPatterns(customPatterns);

  // Tri-state: a real hare string wins immediately. A recognized non-hare
  // candidate sets `sawRejection`, so we emit an explicit `null` (clear) only
  // when no later pattern yields a real name; absent any candidate we return
  // `undefined` (no signal — merge preserves existing). See RawEventData.hares.
  let sawRejection = false;
  for (const pattern of patterns) {
    const isLate = LATE_HARE_PATTERNS.includes(pattern);
    const plain = pattern === HARES_ARE_PATTERN ? titlesMasked : normalized;
    const text = isLate ? honorificsMasked : plain;
    const match = pattern.exec(text);
    if (!match) continue;

    const cleaned = cleanAndFilterHares(captureText(match, text).replaceAll(HONORIFIC_PERIOD_MASK, "."));
    if (typeof cleaned === "string" && !(isLate && isProseClause(cleaned))) {
      return mergeCoHareIfPresent(cleaned, normalized);
    }
    if (cleaned === null) sawRejection = true;
  }

  return sawRejection ? null : undefined;
}

/** Token-set containment: every word in `b` already appears (case-insensitive)
 *  as a whole word in `a`. Avoids substring false-positives where "Ali" would
 *  match inside "Alice and Bob" and silently suppress a real co-hare. Splits
 *  on whitespace + commas so the primary's joined form ("Alice, Bob") still
 *  matches a co-hare candidate of "Bob". */
function tokensFullyContained(a: string, b: string): boolean {
  const aTokens = new Set(a.toLowerCase().split(/[\s,]+/).filter(Boolean));
  return b.toLowerCase().split(/[\s,]+/).filter(Boolean).every((t) => aTokens.has(t));
}

/** Append every sibling `Co-Hare:` / `Co-Hares:` capture to the primary hare
 *  string. Gated on a cheap substring check so consumers without Co-Hare
 *  labels (Meetup, Phoenix, most GCal) skip the regex iteration altogether.
 *  Each candidate is filtered through `cleanAndFilterHares` and added only
 *  if it's not already token-contained in the running result. Order is
 *  text-derived (deterministic) — no sort required for fingerprint
 *  stability. */
function mergeCoHareIfPresent(primary: string, normalized: string): string {
  if (!/co-?hare/i.test(normalized)) return primary;
  let result = primary;
  for (const match of normalized.matchAll(COHARE_LABEL_GLOBAL_RE)) {
    const coRaw = match[1]?.trim().split("\n")[0].trim();
    if (!coRaw) continue;
    const coCleaned = cleanAndFilterHares(coRaw);
    if (coCleaned && !tokensFullyContained(result, coCleaned)) {
      result = `${result}, ${coCleaned}`;
    }
  }
  return result;
}
