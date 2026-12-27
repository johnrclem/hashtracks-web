/**
 * Event details the weekly scorecard counts when a run's description states them after a label but
 * the field is empty ("Hash Cash: $7" with no Hash Cash). The audits don't file these one kennel at
 * a time (owner, 27 Dec 2026): they were a fifth of a week's defects, and one change to a shared
 * reader fixes many kennels. The audit prompts name these labels and the count uses these patterns,
 * so what the audits leave out is what gets counted. Pure data: the prompt builders import it.
 *
 * Each pattern wants the label and a value on one line, so a blank template line ("Hares:") or an
 * undecided value ("On-After: TBD") doesn't count. They run in Postgres: see {@link postgresPattern}.
 */
export interface CountedDetail {
  /** The field's label on the event page. */
  label: string;
  /** Its `Event` column. */
  column: string;
  pattern: RegExp;
}

export const COUNTED_DETAILS: readonly CountedDetail[] = [
  { label: "Hares", column: "haresText", pattern: /\bhares?[ \t]*[:=][ \t]*(?!tb[ad]|n\/a|none|need|want|open|you|volunteer|available|sign)[a-z0-9]/i },
  { label: "Hash Cash", column: "cost", pattern: /\b(?:hash ?cash|cost|fee|price)[ \t]*[:=][^\n]{0,12}\d/i },
  { label: "Trail Type", column: "trailType", pattern: /\btrail type[ \t]*[:=][ \t]*(?!tb[ad]|n\/a)[a-z0-9]/i },
  // Not the walk from the station: "Distance: 1042 meters from Earlsfield" (London).
  { label: "Trail Length", column: "trailLengthText", pattern: /\b(?:length|distance)[ \t]*[:=](?![^\n]*met(?:er|re)s from)[^\n]{0,15}\d/i },
  // The field holds a whole 1 to 5, so "0.69", "3.5" and "1-5" are left out on purpose.
  { label: "Shiggy Level", column: "difficulty", pattern: /\bshiggy(?: level| scale| rating)?[ \t]*[:=][ \t]*[1-5](?:\/5)?(?![\d./]|[ \t]*[-–])/i },
  { label: "Dog Friendly", column: "dogFriendly", pattern: /\bdogs?[ -]?friendly[ \t]*[:=?][ \t]*(?:yes|no|y|n)\b(?!\/)/i },
  { label: "Pre-lube", column: "prelube", pattern: /\bpre-?lube[ \t]*[:=][ \t]*(?!tb[ad]|n\/a|none)[a-z0-9]/i },
  { label: "On-after", column: "onAfter", pattern: /\bon[ -]?(?:after|inn?)[ \t]*[:=][ \t]*(?!tb[ad]|n\/a|none)[a-z0-9]/i },
];

/** The pattern as Postgres reads it with `~*`: the same syntax, except that a word boundary is `\y`. */
export function postgresPattern(pattern: RegExp): string {
  return pattern.source.replaceAll(String.raw`\b`, String.raw`\y`);
}
