/**
 * Event details the weekly scorecard counts when a run's description states them after a label but
 * the field is empty ("Hash Cash: $7" with no Hash Cash). The audits don't file these one kennel at
 * a time (owner, 27 Dec 2026): they were a fifth of a week's defects, and one change to a shared
 * reader fixes many kennels. The audit prompts name these labels and spellings, and the count uses
 * these patterns, so what the audits leave out is what gets counted: change `spellings` and
 * `pattern` together. Pure data: the prompt builders import it.
 *
 * Each pattern wants the label and a value on one line, so a blank template line ("Hares:") or an
 * undecided value ("On-After: TBD") doesn't count. They run in Postgres: see {@link postgresPattern}.
 */
export interface CountedDetail {
  /** The field's label on the event page. */
  label: string;
  /** The spellings the count reads, as the audit prompts name them. */
  spellings: string;
  /** Its `Event` column. */
  column: string;
  pattern: RegExp;
}

export const COUNTED_DETAILS: readonly CountedDetail[] = [
  {
    label: "Hares",
    spellings: "`Hare:`, `Hares:`",
    column: "haresText",
    // "Open" or "You?" alone is an unfilled slot; "Open Sesame" is a hasher.
    pattern: /\bhares?[ \t]*[:=][ \t]*(?!(?:tb[ad]|n\/a|needed|wanted|volunteers?)\b|(?:none|open|you|available|need(?: a)?(?: hares?)?)[ \t!?.]*(?:\n|$))[a-z0-9]/i,
  },
  {
    label: "Hash Cash",
    spellings: "`Hash Cash:`, `Cost:`, `Fee:` or `Price:` with an amount, `Hash Cash $5`, `Hash Cash: free`",
    column: "cost",
    pattern: /\b(?:(?:hash ?cash|cost|fee|price)[ \t]*[:=][^\n]{0,12}\d|hash ?cash[ \t]*(?:[:=][ \t]*free\b|[$£€]\d))/i,
  },
  {
    label: "Trail Type",
    spellings: "`Trail Type:`, and `Type:` or `Trail:` with A to A or A to B",
    column: "trailType",
    pattern: /\b(?:trail type[ \t]*[:=][ \t]*(?!(?:tb[ad]|n\/a)\b)[a-z0-9]|(?:type|trail)[ \t]*[:=][ \t]*a(?: to |-to-|-|2)[ab]\b)/i,
  },
  {
    // Not the walk from the station: "Distance: 1042 meters from Earlsfield" (London).
    label: "Trail Length",
    spellings: "`Length:`, `Trail Length:` or `Distance:` with a number",
    column: "trailLengthText",
    pattern: /\b(?:length|distance)[ \t]*[:=](?![^\n]*met(?:er|re)s from)[^\n]{0,15}\d/i,
  },
  {
    // The field holds a whole 1 to 5, so "0.69", "3.5" and "1-5" are left out on purpose.
    label: "Shiggy Level",
    spellings: "`Shiggy:`, `Shiggy Level:`, `Shiggy Scale:` or `Shiggy Rating:` with a whole number from 1 to 5",
    column: "difficulty",
    pattern: /\bshiggy(?: level| scale| rating)?[ \t]*[:=][ \t]*[1-5](?:\/5)?(?!\d|\.\d|\/|[ \t]*[-–])/i,
  },
  {
    label: "Dog Friendly",
    spellings: "`Dog Friendly:` with yes or no",
    column: "dogFriendly",
    pattern: /\bdogs?[ -]?friendly[ \t]*[:=?][ \t]*(?:yes|no|y|n)\b(?!\/)/i,
  },
  {
    label: "Pre-lube",
    spellings: "`Pre-lube:`, `Prelube:`",
    column: "prelube",
    pattern: /\bpre[ -]?lube[ \t]*[:=][ \t]*(?!(?:tb[ad]|n\/a|none)\b)[a-z0-9]/i,
  },
  {
    label: "On-after",
    spellings: "`On-After:`, `On-On:`, `On-Inn:`, with or without the hyphen",
    column: "onAfter",
    pattern: /\bon[ -]?(?:after|on|inn?)[ \t]*[:=][ \t]*(?!(?:tb[ad]|n\/a|none)\b)[a-z0-9]/i,
  },
];

/** The pattern as Postgres reads it with `~*`: the same syntax, except that a word boundary is `\y`. */
export function postgresPattern(pattern: RegExp): string {
  return pattern.source.replaceAll(String.raw`\b`, String.raw`\y`);
}
