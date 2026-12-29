/**
 * Event details the weekly scorecard counts when a run's description states them after a label but
 * the field is empty ("Hash Cash: $7" with no Hash Cash). The audits don't file these one kennel at
 * a time (owner, 27 Dec 2026): they were a fifth of a week's defects, and one change to a shared
 * reader fixes many kennels. The audit prompts name these labels and spellings, and the count uses
 * these patterns, so what the audits leave out is what gets counted: change `spellings` and
 * `patterns` together. Pure data: the prompt builders import it.
 *
 * Each pattern wants the label and a value on one line, so a blank template line ("Hares:") or an
 * undecided value ("On-After: TBD") doesn't count. A name or venue may follow a quote or a bracket,
 * and start with a letter of another script. They run in Postgres: see {@link postgresPattern}.
 */
export interface CountedDetail {
  /** The field's label on the event page. */
  label: string;
  /** The spellings the count reads, as the audit prompts name them. */
  spellings: string;
  /** Its `Event` column. */
  column: string;
  /** Any one of them is enough. */
  patterns: readonly RegExp[];
  /** Values that leave the field open, taken out of the text before the patterns are tried. */
  unfilled?: readonly RegExp[];
}

export const COUNTED_DETAILS: readonly CountedDetail[] = [
  {
    label: "Hares",
    spellings: "`Hare:`, `Hares:`",
    column: "haresText",
    patterns: [/\bhares?[ \t]*[:=][^a-z0-9\n]{0,10}[a-z0-9\u00c0-\u1fff\u3040-\ud7ff]/i],
    // "Open" or "You?" alone is an unfilled slot; "Open Sesame" is a hasher.
    unfilled: [
      /[:=][^a-z0-9\n]{0,10}(?:tb[ad]|n\/a|needed|wanted|volunteers?)\b/gi,
      /[:=][^a-z0-9\n]{0,10}(?:none|open|you|available)[^a-z0-9\n]*(?:\n|$)/gi,
      /[:=][^a-z0-9\n]{0,10}need(?: a)?(?: hares?)?[^a-z0-9\n]*(?:\n|$)/gi,
    ],
  },
  {
    label: "Hash Cash",
    spellings: "`Hash Cash:`, `Cost:`, `Fee:` or `Price:` with an amount, `Hash Cash $5`, `Hash Cash: free`",
    column: "cost",
    patterns: [
      /\b(?:hash ?cash|cost|fee|price)[ \t]*[:=][^\n]{0,12}\d/i,
      /\bhash ?cash[ \t]*[:=][ \t]*free\b/i,
      /\bhash ?cash[ \t]*[$£€]\d/i,
    ],
  },
  {
    label: "Trail Type",
    spellings: "`Trail Type:`, and `Type:` or `Trail:` with A to A or A to B",
    column: "trailType",
    patterns: [
      /\btrail type[ \t]*[:=][^a-z0-9\n]{0,10}(?!(?:tb[ad]|n\/a)\b)[a-z0-9]/i,
      /\b(?:type|trail)[ \t]*[:=][ \t]*a(?: to |-to-|-|2)[ab]\b/i,
    ],
  },
  {
    // Not the walk from the station: "Distance: 1042 meters from Earlsfield" (London).
    label: "Trail Length",
    spellings: "`Length:`, `Trail Length:` or `Distance:` with a number",
    column: "trailLengthText",
    patterns: [/\b(?:length|distance)[ \t]*[:=](?![^\n]*met(?:er|re)s from)[^\n]{0,15}\d/i],
  },
  {
    // The field holds a whole 1 to 5, so "0.69", "3.5" and "1-5" are left out on purpose.
    label: "Shiggy Level",
    spellings: "`Shiggy:`, `Shiggy Level:`, `Shiggy Scale:` or `Shiggy Rating:` with a whole number from 1 to 5",
    column: "difficulty",
    patterns: [/\bshiggy(?: level| scale| rating)?[ \t]*[:=][ \t]*[1-5](?:\/5)?(?![\d/]|\.\d| *[-–])/i],
  },
  {
    label: "Dog Friendly",
    spellings: "`Dog Friendly:` with yes or no",
    column: "dogFriendly",
    patterns: [/\bdogs?[ -]?friendly[ \t]*[:=?][ \t]*(?:yes|no|y|n)\b(?!\/)/i],
  },
  {
    label: "Pre-lube",
    spellings: "`Pre-lube:`, `Prelube:`",
    column: "prelube",
    patterns: [/\bpre[ -]?lube[ \t]*[:=][^a-z0-9\n]{0,10}(?!(?:tb[ad]|n\/a|none)\b)[a-z0-9\u00c0-\u1fff\u3040-\ud7ff]/i],
  },
  {
    label: "On-after",
    spellings: "`On-After:`, `On-On:`, `On-Inn:`, with or without the hyphen",
    column: "onAfter",
    patterns: [/\bon[ -]?(?:after|on|inn?)[ \t]*[:=][^a-z0-9\n]{0,10}(?!(?:tb[ad]|n\/a|none)\b)[a-z0-9\u00c0-\u1fff\u3040-\ud7ff]/i],
    // HashNYC's "On-in:" says who pays, not where. A venue on the same line still counts.
    unfilled: [
      /\bon[ -]?inn?[ \t]*[:=][ \t]*pay your own way(?: \(london rules\))?[^a-z0-9\u00c0-\u1fff\u3040-\ud7ff\n]*(?:\n|$)/gi,
      /\bon[ -]?inn?[ \t]*[:=][ \t]*on us[ \t]*:[ \t]*lot'?s of beer!/gi,
    ],
  },
];

/** The patterns as one for Postgres's `~*`: the same syntax, except that a word boundary is `\y`. */
export function postgresPattern(patterns: readonly RegExp[]): string {
  return patterns.map((p) => p.source.replaceAll(String.raw`\b`, String.raw`\y`)).join("|");
}
