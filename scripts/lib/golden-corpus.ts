/**
 * The golden corpus: about 2,000 stored source rows, scrubbed, and what the database-free part of
 * the pipeline makes of them (docs/ops/system.md#golden-corpus). `scripts/golden-corpus.ts` builds
 * and updates it; `scripts/golden-corpus.test.ts` checks it in CI.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RawEventData } from "@/adapters/types";
import { scrubForGitHub } from "@/lib/audit-redact";
import { prepareRowForMerge, sanitizeHares, sanitizeLocation, sanitizeTitle } from "@/pipeline/merge";
import { diffSnapshots, filledFields, formatReport, type Snapshot, type SnapshotEvent } from "./replay-diff";

export interface CorpusRow {
  id: string;
  type: string;
  source: string;
  row: RawEventData;
}

/** The fields the pipeline changed, `null` for one it emptied, and the start of the row's fingerprint. */
export interface CorpusResult {
  id: string;
  fingerprint: string;
  changed: Record<string, unknown>;
}

const CORPUS_FILE = path.join(__dirname, "../data/golden-corpus.jsonl");
const RESULT_FILE = path.join(__dirname, "../data/golden-corpus.snapshot.jsonl");

/** Ids of rows somebody read and took out: a rebuild must not bring them back. */
const EXCLUDED_FILE = path.join(__dirname, "../data/golden-corpus.excluded.json");

const readLines = <T>(file: string): T[] =>
  readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as T);
const writeLines = (file: string, items: unknown[]): void =>
  writeFileSync(file, items.map((item) => `${JSON.stringify(item)}\n`).join(""));

export const readCorpus = (): CorpusRow[] => readLines<CorpusRow>(CORPUS_FILE);
export const readResults = (): CorpusResult[] => readLines<CorpusResult>(RESULT_FILE);
export const readExcluded = (): Set<string> => new Set(JSON.parse(readFileSync(EXCLUDED_FILE, "utf8")) as string[]);
export const writeExcluded = (ids: Iterable<string>): void =>
  writeFileSync(EXCLUDED_FILE, `${JSON.stringify([...ids].sort((a, b) => a.localeCompare(b)), null, 1)}\n`);
export const writeCorpus = (rows: CorpusRow[]): void => writeLines(CORPUS_FILE, rows);
export const writeResults = (results: CorpusResult[]): void => writeLines(RESULT_FILE, results);

// ── What the pipeline does with a row ──

/**
 * The part of merge that needs no database. When the clean-up moves into one step
 * (`normalizeRawEvent`), call that here instead; the stored results must not change with it.
 */
export function processRow({ id, row }: CorpusRow): CorpusResult {
  const { event, fingerprint } = prepareRowForMerge(row);
  const output: Record<string, unknown> = {
    ...event,
    title: sanitizeTitle(event.title),
    hares: sanitizeHares(event.hares),
    location: sanitizeLocation(event.location),
  };
  const input: Record<string, unknown> = { ...row };
  const changed: Record<string, unknown> = {};
  for (const name of new Set([...Object.keys(input), ...Object.keys(output)])) {
    const value = output[name] ?? null;
    if (JSON.stringify(value) !== JSON.stringify(input[name] ?? null)) changed[name] = value;
  }
  return { id, fingerprint: fingerprint.slice(0, 12), changed };
}

/** The results as a snapshot `diffSnapshots` can compare: each row stands for one event. */
function asSnapshot(label: string, corpus: CorpusRow[], results: CorpusResult[]): Snapshot {
  const byId = new Map(results.map((r) => [r.id, r]));
  const events = corpus.flatMap(({ id, type, source, row }): SnapshotEvent[] => {
    const result = byId.get(id);
    if (!result) return [];
    const fields = filledFields({ ...row, ...result.changed, fingerprint: result.fingerprint, kennel: row.kennelTags[0] });
    return [{ rows: [id], type, sources: [source], fields }];
  });
  return { meta: { commit: label, input: "corpus", scope: "golden corpus", asOf: "its last build", totals: {} }, events };
}

/** The stored results against what the code makes of the corpus now. */
export function compareWithStored(): { identical: boolean; report: string } {
  const corpus = readCorpus();
  const stored = readResults();
  const ids = new Set(corpus.map((row) => row.id));
  const strays = stored.filter(({ id }) => !ids.has(id)).map(({ id }) => id);
  if (strays.length > 0) throw new Error(`Stored results without a corpus row: ${strays.join(", ")}`);
  const before = asSnapshot("stored results", corpus, stored);
  const after = asSnapshot("this code", corpus, corpus.map(processRow));
  const diff = diffSnapshots(before, after);
  return { identical: diff.identical, report: formatReport(before, after, diff, 3) };
}

// ── What may go into a public file ──

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`()[\]]*[^\s<>"'`()[\].,;:!?]/gi;
const SHORT_MAP_LINK_RE = /^(?:https?:\/\/)?(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i;
const MAP_LINK_RE = /^(?:https?:\/\/)?(?:www\.)?(?:maps\.google\.|google\.[a-z.]+\/maps)/i;
const SHORT_MAP_LINK = "https://maps.app.goo.gl/example";
const MAP_LINK = "https://www.google.com/maps/search/?api=1&query=40.8,-74";
const PAGE_LINK = "https://example.org/link";

const STREET_WORDS = new Set(
  ("St Street Str Ave Av Avenue Rd Road Dr Drive Ln Lane Ct Court Blvd Boulevard Way Pl Place Pkwy Parkway Hwy Highway Cir Circle " +
    "Ter Terrace Close Crescent Cres Loop Sq Square Pike Canyon Grove Gardens Alley Wy Trl Plaza Row Mews").split(" "),
);
/** "Musterstraße 12-14": the number comes last. */
const STREET_THEN_NUMBER_RE = /(\p{L}(?:stra(?:ß|ss)e|str\.|allee|weg|platz|laan|straat|gade|plein) )\d{1,4}(?:[-/]\d{1,4})?[a-z]?(?![\p{L}\d])/giu;
const DIRECTIONS = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW", "North", "South", "East", "West"]);
/** What makes the number beside it a time, a distance or a date, and no address. */
const UNITS = new Set("am pm k km kms mi mile miles kilometer kilometers kilometre kilometres min mins minute minutes h hr hrs hour hours".split(" "));
const MONTHS = new Set(
  ("jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august " +
    "september october november december").split(" "),
);
const plain = (word: string): string => word.replaceAll(".", "").toLowerCase();
const isUnitOrMonth = (word: string): boolean => UNITS.has(plain(word)) || MONTHS.has(plain(word));

const NUMBER_RE = /(?<![\p{L}\d#$€£.:-])\d{1,5}(?:-\d{1,5})?[A-JL-Z]?(?=,? {1,3}[\p{L}\d])/gu;
const NEXT_WORDS_RE = /^,? {1,3}([\p{L}\d.'’-]+(?: {1,3}[\p{L}\d.'’-]+){0,4})/u;
const FIRST_WORD_RE = /^(?:\p{Lu}|\d{1,3}(?:st|nd|rd|th)\b)/u;

/** "13 example st": the street type comes right after one word, or "7 down the road" would be one too. */
const LOWERCASE_STREET_RE = /^\p{L}+ (?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|ct|pl)\b/iu;

/** "13 Example St" and "1234 SE 15th" get 100 for a number; "5 Mile Loop" and "December 5 North Park" keep theirs. */
function withoutHouseNumber(number: string, offset: number, text: string): string {
  const next = NEXT_WORDS_RE.exec(text.slice(offset + number.length))?.[1] ?? "";
  const previous = text.slice(0, offset).trimEnd().split(/\s/).at(-1) ?? "";
  const words = next.split(/ +/).map((word) => word.replace(/\.$/, ""));
  if (words.length < 2 || isUnitOrMonth(words[0])) return number;
  if (MONTHS.has(plain(previous)) || /[$€£]$/.test(previous)) return number;
  if (!FIRST_WORD_RE.test(next)) return LOWERCASE_STREET_RE.test(next) ? "100" : number;
  return DIRECTIONS.has(words[0]) || words.slice(1).some((word) => STREET_WORDS.has(word)) ? "100" : number;
}

/** In a venue or address field, any number before a word or "21st St", or last after a word, counts as one. */
const VENUE_NUMBER_RE = /(?<![\p{L}\d#.:-])\d{1,5}(?:-\d{1,5})?[A-Z]?(?=,? {1,3}(\p{L}+|\d{1,3}(?:st|nd|rd|th)\b))/gu;
const VENUE_LAST_NUMBER_RE = /(\p{L}{3,}[.)]?) {1,3}\d{1,4}(?:[-/]\d{1,4})?[a-zA-Z]?(?=$|[,;\n(])/gu;
/** "NY 14223", "Singapore 409051", "10405 Berlin", "K1A 0B1", "3511 AB Utrecht". */
const US_ZIP_RE = /\b([A-Z]{2}\.?,? {1,3})\d{5}(?:-\d{4})?\b/g;
const ZIP_BEFORE_TOWN_RE = /(?<![\d#$€£.:-])\d{5}(?= {1,3}\p{Lu}\p{Ll})/gu;
const SINGAPORE_RE = /\b(S(?:ingapore)? ?\(?)\d{6}\b/gi;
const CANADA_RE = /\b([A-Z]\d[A-Z]) ?\d[A-Z]\d\b/g;
const DUTCH_RE = /\b\d{4} ?(?!AM|PM)[A-Z]{2}(?=,? \p{Lu}\p{Ll})/gu;
/** The letters the second half never has keep "MH3 7PM" and "OH3 5KM" out. */
const UK_POSTCODE_RE = /\b([A-Z]{1,2}\d[A-Z\d]?) ?\d[ABD-HJLNP-UW-Z]{2}\b/g;
/** Pins written as text: "40.7812345,-73.9612345", 40°46'52.4"N. A trail of 3.1069 miles is none. */
const DECIMAL_RE = /(?<![\d.])-?\d{1,3}\.\d{4,}/g;
const DISTANCE_RE = /^ ?(?:mi|km|k\b)/;
/** "37 12 01 N", with spaces only. */
const SPACED_DEGREES_RE = /\b\d{1,3} \d{1,2} \d{1,2}(?:\.\d+)? ?(?=[NSEW]\b)/g;
const DEGREES_RE = /(?<![\d.])\d{1,3}° ?\d[\d'’′".”″ ]*/g;
/** Stands for a link while the text around it is cleaned; no source uses this private character. */
const MARK = "\uE000";

function standIn(link: string): string {
  if (link.startsWith("https://example.org/")) return link;
  if (SHORT_MAP_LINK_RE.test(link)) return SHORT_MAP_LINK;
  return MAP_LINK_RE.test(link) ? MAP_LINK : PAGE_LINK;
}

/**
 * Text without what leads to somebody's door or page: links, house numbers, exact postcodes
 * and coordinates become stand-ins of the same shape. Cleaning it twice changes nothing.
 */
function cleanText(text: string, isVenue: boolean): string {
  const links: string[] = [];
  const withoutPlaces = text
    .replaceAll(URL_RE, (link) => `${MARK}${links.push(standIn(link)) - 1}${MARK}`)
    .replaceAll(DEGREES_RE, "40°")
    .replaceAll(DECIMAL_RE, (pin, offset: number, all: string) => (DISTANCE_RE.test(all.slice(offset + pin.length)) ? pin : "40.8"))
    .replaceAll(SPACED_DEGREES_RE, "40 40 40 ")
    .replaceAll(UK_POSTCODE_RE, "$1 1AA")
    .replaceAll(CANADA_RE, "$1 1A1")
    .replaceAll(DUTCH_RE, "1000 AA")
    .replaceAll(SINGAPORE_RE, (_, place: string) => `${place}100001`)
    .replaceAll(US_ZIP_RE, (_, state: string) => `${state}10001`)
    .replaceAll(ZIP_BEFORE_TOWN_RE, "10001");
  const withoutStreets = withoutPlaces.replaceAll(STREET_THEN_NUMBER_RE, (_, street: string) => `${street}100`);
  const cleaned = isVenue
    ? withoutStreets
        .replaceAll(VENUE_NUMBER_RE, (number, next: string) => (number === "10001" || isUnitOrMonth(next) ? number : "100"))
        .replaceAll(VENUE_LAST_NUMBER_RE, (all, word: string) => (isUnitOrMonth(word) ? all : `${word} 100`))
    : withoutStreets.replaceAll(NUMBER_RE, withoutHouseNumber);
  return cleaned.replaceAll(/\uE000(\d+)\uE000/g, (_, index: string) => links[Number(index)]);
}

const DATE_RE = /\b(?:\d{4}([-./])\d{1,2}\1\d{1,2}|\d{1,2}([-./])\d{1,2}\2\d{4})\b/g;
const VENUE_FIELDS = new Set(["location", "locationStreet"]);

function cleanValue(name: string, value: unknown): unknown {
  if (name === "date" || name === "endDate" || name === "startTime" || name === "endTime") return value;
  if (name === "latitude" || name === "longitude") return typeof value === "number" ? Math.round(value) : value;
  return typeof value === "string" ? cleanText(value, VENUE_FIELDS.has(name)) : value;
}

/** Children's hashes: their hares are children. */
const CHILDRENS_KENNELS = new Set(["hhhorrors", "kljhhh"]);

/**
 * Hash names are public, people's own names needn't be: some clubs list hares as "John Smith". No
 * pattern can tell every one from a hash name, so `build` also lists the names it kept, to read.
 */
const FIRST_NAMES = new Set(
  ("Adam Al Alan Alex Allan Amanda Amy Andrew Andy Angela Angie Ann Anna Anne Anthony Ariane Barbara Barry Ben " +
    "Bill Bob Brad Brian Bruce Carl Carol Caroline Catherine Charles Charlie Chris Christine Chuah Claire Colin " +
    "Craig Curtis Dan Daniel Dave David Dawn Debbie Deborah Dennis Derek Diana Diane Don Donald Doug Ed Edward " +
    "Elizabeth Emily Emma Eric Evie Ewa Frank Fred Gareth Gary Geoff George Gill Graham Greg Hannah Harry Heather " +
    "Helen Henry Howard Hugh Ian Ilona Jack James Jamie Jan Jane Janet Jason Jean Jeff Jen Jennifer Jenny Jeremy " +
    "Jill Jim Jimmy Jo Joan Joanne Joe John Jon Jonathan Joseph Joyce Judy Julia Julie Karen Kate Kathy Keith Ken " +
    "Kevin Kim Larry Laura Lee Len Linda Lisa Louise Lynn Malcolm Margaret Maria Mark Martin Mary Matt Matthew " +
    "Michael Michelle Miho Mike Miki Nancy Neil Nick Nicola Nigel Nurul Omar Oscar Pam Pat Patricia Patrick Paul " +
    "Pauline Peter Phil Philip Rachel Ray Rebecca Richard Rick Rob Robert Robin Rod Roger Rolf Ron Ronny Ross Roy " +
    "Russell Ruth Ryan Sally Sam Sandra Sara Sarah Scott Sean Sharon Simon Steph Stephen Steve Steven Stuart Sue " +
    "Susan Terry Thomas Tim Tina Toby Tom Tony Tracy Trevor Trish Valerie Vic Wendy William").split(" "),
);
const TWO_NAMES_RE = /(?<!\p{L})(\p{Lu}\p{Ll}+)(?=\s+\p{Lu}\p{L}{2,})/gu;
const hasFullName = (text: string): boolean =>
  [...text.matchAll(TWO_NAMES_RE)].some(([name]) => FIRST_NAMES.has(name));

/** The reasons that mean "somebody's own name": a source that lists hares by them does so often. */
export const NAME_REASONS = new Set([
  "full name", "name around a nickname", "surname after a nickname", "Chinese surname", "name in Chinese",
]);

/** Reasons to leave a row out altogether. There are rows to spare, so these err on the wide side. */
const UNSAFE: readonly [reason: string, pattern: RegExp][] = [
  ["placeholder", /\[(?:phone|email|secret)\]/],
  ["handle or address", /@[\w.]|\bat\b.{1,40}\bdot\b/i],
  ["encoded text", /%[0-9a-f]{2}/i],
  ["long number", /\d(?:[\p{Pd}\p{Z}().]{0,5}\d){6}/u],
  ["payment", /\b(?:venmo|pay ?pal|cash ?app|zelle|revolut|bizum|iban|monzo|sort code|account n)/i],
  ["access code", /\b(?:pass ?code|password|(?:gate|door|access|entry) code|buzzer)\b/i],
  ["contact person", /\b(?:contact|whats ?app|(?:call|text|ring|phone|message|e-?mail|dm)\b)/i],
  ["someone's home", /['’]s \(\d|['’]s? (?:house|home|place|flat|crib|pad|hole)\b/i],
  ["someone's home", /\b(?:my|our|his|her|their) (?:house|home|place|flat)\b/i],
  ["someone's home", /\b(?:residence|apartment|apt|home of|house of|chez|casa de|haus|abode|cabin)\b/i],
  ["someone's home", /\b(?:back ?yard|crash ?space|hot tub|potluck)\b/i],
  ["name around a nickname", /\p{Lu}\p{Ll}+ (?:\(|['‘"“] ?)[^'’"”()\n]{2,30}['’"”)] \p{Lu}\p{Ll}+/u],
  ["surname after a nickname", /["“][^"”\n]{2,30}["”] \p{Lu}\p{Ll}+/u],
  ["Chinese surname", /\p{Lu}\p{Ll}+ (?:Chan|Cheah|Choon|Chong|Fong|Goh|Kio|Koh|Lau|Lim|Loh|Ng|Ong|Tan|Teh|Teo|Wong|Yap|Yeoh)\b/u],
  ["name in Chinese", /(?<!\p{Script=Han})\p{Script=Han}{2,4} ?\(?[A-Z]/u],
  ["family name", /\bfamil(?:y|ies)\b/i],
  ["private entry", /\b(?:private|personal|confidential|booking|reservation|reminder|appointment|dentist|doctor|flight|vacation|holiday home|do not share|members only)\b/i],
  ["health or family", /\b(?:funeral|memorial|wake|passed away|r\.?i\.?p|obituary|celebration of life)\b/i],
  ["health or family", /\b(?:hospital|surgery|cancer|wedding|divorce|baby shower|kids?|children|daughter|son)\b/i],
];

/** Why a row must not be published, or null. Also run over the committed corpus in CI. */
export function unsafeReason(row: RawEventData): string | null {
  // The stored result is public too, and the pipeline decodes text on the way ("Flounder&#39;s house").
  const { changed } = processRow({ id: "", type: "", source: "", row });
  return reasonFor(row) ?? reasonFor({ ...row, ...changed });
}

function reasonFor(row: RawEventData): string | null {
  if (row.kennelTags.some((tag) => CHILDRENS_KENNELS.has(tag))) return "children's hash";
  for (const [name, value] of Object.entries(row)) {
    if (cleanValue(name, value) !== value) return "not cleaned";
    if (typeof value !== "string") continue;
    if (scrubForGitHub(value).redactions > 0) return "scrub removed something";
    const words = value.replaceAll(URL_RE, " ").replaceAll(DATE_RE, " ");
    if (hasFullName(words)) return "full name";
    const hit = UNSAFE.find(([, pattern]) => pattern.test(words));
    if (hit) return hit[0];
  }
  return null;
}

const CORPUS_FIELDS = [
  "date", "kennelTags", "runNumber", "title", "description", "eventLabel", "hares", "location", "locationStreet",
  "locationUrl", "latitude", "longitude", "startTime", "endTime", "cost", "trailLengthText", "trailLengthMinMiles",
  "trailLengthMaxMiles", "difficulty", "trailType", "dogFriendly", "prelube", "onAfter", "endDate", "seriesParent",
  "countryOverride", "dropCachedCoords", "calledOff", "pickupIsNotVenue",
] as const satisfies readonly (keyof RawEventData)[];

/**
 * The row as it may be published: known fields only, cleaned. Page links and series ids are
 * stand-ins too: a Google Calendar link carries the calendar owner's address in its `eid`.
 */
export function publicRow(row: RawEventData, id: string): RawEventData {
  const kept = CORPUS_FIELDS.filter((name) => row[name] !== undefined).map((name) => [name, cleanValue(name, row[name])]);
  return {
    ...(Object.fromEntries(kept) as unknown as RawEventData),
    ...(row.sourceUrl ? { sourceUrl: `https://example.org/run/${id}` } : {}),
    ...(row.recurringSeriesId ? { recurringSeriesId: `series-${id}` } : {}),
    ...(row.seriesId ? { seriesId: `series-${id}` } : {}),
  };
}
