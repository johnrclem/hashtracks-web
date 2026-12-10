/**
 * Live verification for the ABQ H3 description template (#3126, Refs #2711): Type, Length,
 * Friendliness and On After into trailType, the trail length, difficulty, dogFriendly and onAfter.
 *
 * Run: `npx tsx scripts/live-verify-abq-template-fields.ts`
 *
 * Runs the real Google Calendar adapter against ABQ H3's calendar with the seeded config,
 * passing `days: source.scrapeDays` explicitly. Needs GOOGLE_CALENDAR_API_KEY (read from
 * `.env`). Read-only: no database access. Exits non-zero on an adapter error, no events, or a value
 * that breaks the rules the fields promise (see `problems`).
 */
import "dotenv/config";
import { GoogleCalendarAdapter } from "@/adapters/google-calendar/adapter";
import type { RawEventData } from "@/adapters/types";
import type { Source } from "@/generated/prisma/client";
import { SOURCES } from "../prisma/seed-data/sources";
import { compareText, isSuspiciousVenue, newestFirst, tally } from "./lib/live-verify-helpers";

const SOURCE_NAME = "ABQ H3 Google Calendar";
const asText = (v: string | number | boolean | null | undefined) => (v === undefined || v === null ? v : String(v));

/** Rules the mapping promises; every event that breaks one is listed. */
function problems(e: RawEventData): string[] {
  const found: string[] = [];
  const { trailLengthText: text, trailLengthMinMiles: min, trailLengthMaxMiles: max, difficulty } = e;
  if (isSuspiciousVenue(e.onAfter) || /https?:\/\//i.test(e.onAfter ?? "")) found.push(`onAfter is a link or a paragraph: ${e.onAfter}`);
  if (typeof e.trailType === "string" && e.trailType.length > 80) found.push("trailType is a paragraph");
  if (text === null && (min !== null || max !== null)) found.push("length bounds without text");
  if ((min == null) !== (max == null)) found.push(`length bounds ${min}..${max} are not both set`);
  if (typeof min === "number" && typeof max === "number" && min > max) found.push(`length bounds ${min} > ${max}`);
  if (difficulty != null && !(Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= 5)) found.push(`difficulty ${difficulty} is not 1-5`);
  // A template line the description has but the event did not read: a label the reader missed.
  const labelled = (label: RegExp) => (e.description ?? "").split("\n").some((line) => label.test(line.trim()));
  if (labelled(/^(?:trail )?type\s*:/i) && e.trailType === undefined) found.push("Type line present, trailType not read");
  if (labelled(/^on[- ]after\s*:/i) && e.onAfter === undefined) found.push("On After line present, onAfter not read");
  return found;
}

function describeEvent(e: RawEventData): string {
  const fields = {
    type: e.trailType,
    length: e.trailLengthText,
    miles: [e.trailLengthMinMiles, e.trailLengthMaxMiles],
    shiggy: e.difficulty,
    dog: e.dogFriendly,
    onAfter: e.onAfter,
  };
  return `  ${e.date} ${JSON.stringify(e.title)} ${JSON.stringify(fields)}`;
}

async function main() {
  const seed = SOURCES.find((s) => s.name === SOURCE_NAME);
  if (!seed) throw new Error(`seed source not found: ${SOURCE_NAME}`);
  const source = { id: "verify", ...seed } as unknown as Source;
  const result = await new GoogleCalendarAdapter().fetch(source, { days: source.scrapeDays });
  const events = result.events;

  console.log(`=== ${SOURCE_NAME}: ${events.length} events, ${result.errors.length} errors`);
  for (const err of result.errors.slice(0, 5)) console.log(`  error: ${err}`);
  const dates = events.map((e) => e.date).sort(compareText);
  console.log(`  dates ${dates[0]} .. ${dates.at(-1)}`);

  console.log("  trailType", tally(events, (e) => e.trailType));
  console.log("  trailLengthText", tally(events, (e) => e.trailLengthText));
  console.log("  trailLengthMinMiles", tally(events, (e) => asText(e.trailLengthMinMiles)));
  console.log("  difficulty", tally(events, (e) => asText(e.difficulty)));
  console.log("  dogFriendly", tally(events, (e) => asText(e.dogFriendly)));
  console.log("  onAfter", tally(events, (e) => e.onAfter));

  const broken = events.map((e) => ({ e, found: problems(e) })).filter((x) => x.found.length > 0);
  console.log(`  events that break a rule: ${broken.length}`);
  for (const { e, found } of broken.slice(0, 10)) console.log(`    ${e.date} ${JSON.stringify(e.title)}: ${found.join("; ")}`);

  const read = events.filter((e) => e.trailType !== undefined || e.onAfter !== undefined).sort(newestFirst);
  console.log(`  events with template fields: ${read.length}; newest first:`);
  for (const e of read.slice(0, 8)) console.log(describeEvent(e));

  process.exitCode = events.length === 0 || result.errors.length > 0 || broken.length > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
