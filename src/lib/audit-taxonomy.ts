/**
 * The fixed list of fault names an audit agent may file under (plan of 28 Dec 2026, decision F4).
 *
 * Agents used to invent a name per finding: 376 names for 711 defects in two months, so the same
 * fault never grouped. A name here says which detail is wrong and how, and nothing about the kennel,
 * so "hares left in the description" is one name on every calendar and website.
 *
 * `src/lib/admin/audit-prompt-shared.ts` prints the list into the audit prompts, the submit endpoint
 * rejects any other name, and `src/pipeline/audit-pattern-list.ts` groups findings by it.
 */
import { DECISION_RULE_SLUGS, PROFILE_FACT_RULE_SLUGS, SOURCE_GAP_RULE_SLUGS } from "@/lib/audit-labels";

/** A detail of a run, as the event page shows it. */
export const FAULT_FIELDS = {
  hares: "hares",
  venue: "venue name or address",
  town: "town or region shown for the run",
  pin: "map pin",
  time: "start or end time",
  date: "date",
  "run-number": "run number",
  title: "title",
  cost: "Hash Cash",
  "on-after": "on-after or pre-lube",
  "trail-details": "trail type, length, shiggy or dog-friendly",
  description: "description",
  link: "source link or map link",
} as const;
export type FaultField = keyof typeof FAULT_FIELDS;

/** How a detail is wrong. */
export const FAULT_MODES = {
  "not-read": "the source states it, and HashTracks shows it nowhere or only inside the description",
  junk: "the field holds text that isn't one: a label, a placeholder, another field's value, a cut-off value",
  wrong: "the field holds a real value that differs from the source's",
  stale: "the source changed, or newer runs are right, and this run still shows the old value",
} as const;
export type FaultMode = keyof typeof FAULT_MODES;

/** Faults of a whole run, not of one detail. */
export const RUN_FAULTS = {
  "run-missing": "the source lists a run inside the dates HashTracks already reads, and HashTracks lacks it",
  "run-phantom": "HashTracks lists a run the source doesn't have, or an entry that is not a run",
  "run-duplicate": "one run has two cards",
  "run-wrong-kennel": "the run is filed under the wrong kennel, or lacks a co-host",
  "run-cancel-state": "a cancelled run is shown as on, or a run that is on is shown as cancelled",
  "run-series": "days of one event aren't linked, or separate runs are linked as one event",
} as const;

/** Faults that belong to one kennel, so they are never grouped across kennels. */
export const KENNEL_FAULTS = {
  "profile-wrong": "a kennel-profile value is wrong (a missing one goes in the profile bundle)",
  "schedule-wrong": "the kennel's stated schedule or its projected runs are wrong",
  other: "none of the names fits; say why in the first line of the body",
} as const;

/** Rule names the daily automated audit files under (`src/pipeline/audit-checks.ts`). */
export const AUTOMATED_RULE_SLUGS: readonly string[] = [
  "description-dropped",
  "event-improbable-time",
  "hare-boilerplate-leak",
  "hare-cta-text",
  "hare-description-leak",
  "hare-phone-number",
  "hare-single-char",
  "hare-url",
  "location-duplicate-segments",
  "location-email-cta",
  "location-phone-number",
  "location-url",
  "title-cta-text",
  "title-html-entities",
  "title-raw-kennel-code",
  "title-schedule-description",
  "title-time-only",
];

const words = (name: string): string => name.replaceAll("-", " ");

/** `hares-not-read` → "hares: not read", for every detail and every way it can be wrong. */
const FIELD_FAULTS = new Map<string, string>(
  Object.keys(FAULT_FIELDS).flatMap((field) =>
    Object.keys(FAULT_MODES).map((mode) => [`${field}-${mode}`, `${words(field)}: ${words(mode)}`] as const),
  ),
);
const FIELD_FAULT_SLUGS: readonly string[] = [...FIELD_FAULTS.keys()];

/**
 * Run faults that always keep an issue of their own. A missing run has no event for the server to
 * date, and a run wrongly shown as cancelled may be this week's: neither can wait on a shared issue.
 */
const UNGROUPED_RUN_FAULTS: readonly (keyof typeof RUN_FAULTS)[] = ["run-missing", "run-cancel-state"];

/** Names whose findings are grouped across kennels: one issue per name and source type. */
export const PATTERN_SLUGS: readonly string[] = [
  ...FIELD_FAULT_SLUGS,
  ...(Object.keys(RUN_FAULTS) as (keyof typeof RUN_FAULTS)[]).filter((slug) => !UNGROUPED_RUN_FAULTS.includes(slug)),
];

/** Every name an audit agent may submit. */
export const AGENT_RULE_SLUGS: readonly string[] = [
  ...FIELD_FAULT_SLUGS,
  ...Object.keys(RUN_FAULTS),
  ...Object.keys(KENNEL_FAULTS),
  ...PROFILE_FACT_RULE_SLUGS,
  ...SOURCE_GAP_RULE_SLUGS,
  ...DECISION_RULE_SLUGS,
  ...AUTOMATED_RULE_SLUGS,
];

/** True when `ruleSlug` is a name an audit agent may submit. */
export function isAgentRuleSlug(ruleSlug: string): boolean {
  return AGENT_RULE_SLUGS.includes(ruleSlug);
}

/** True when findings under `ruleSlug` are grouped across kennels. */
export function isPatternSlug(ruleSlug: string): boolean {
  return PATTERN_SLUGS.includes(ruleSlug);
}

/** "hares-not-read" → "hares not read"; "run-missing" → "run missing". For issue titles. */
export function describePattern(ruleSlug: string): string {
  return FIELD_FAULTS.get(ruleSlug) ?? words(ruleSlug);
}

const bullets = (entries: Record<string, string>): string =>
  Object.entries(entries)
    .map(([name, meaning]) => `- \`${name}\`: ${meaning}`)
    .join("\n");

/** The list as the audit prompts print it. */
export const RULE_SLUG_VOCABULARY_MD = `**\`ruleSlug\` must be a name from this list; any other is rejected (400).** The name says which detail is wrong and how, never which kennel.

A wrong detail of a run is \`<detail>-<how>\`, for example \`hares-not-read\` or \`venue-junk\`.

Details:
${bullets(FAULT_FIELDS)}

How:
${bullets(FAULT_MODES)}

A whole run:
${bullets(RUN_FAULTS)}

One kennel:
${bullets(KENNEL_FAULTS)}

The names this prompt gives elsewhere stay as they are: \`${[PROFILE_FACT_RULE_SLUGS[0], ...SOURCE_GAP_RULE_SLUGS.slice(0, 2), ...DECISION_RULE_SLUGS].join("`, `")}\`.

One finding has one name. When a run has two different faults, file two findings. Always list the runs you checked in \`eventIds\`: the server reads from them which source the run came from and whether it is still to come.`;
