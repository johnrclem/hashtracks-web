/** Finds hashers' home addresses, phone numbers and emails in run texts, so history loads can keep them out. */
import type { RawEventData } from "@/adapters/types";
import { scanArchiveForPii } from "@/lib/backfill/pii";

/** "hare's house", "Nag Nags home", "at the hares (…)", "Someone's House:". Not a venue's name, such as "Hickory House". */
const HOME = /(?<![Pp]ublic )\b(?:house|home|place|cottage|residence|hares)\b|\bHare['’]?s (?:House|Home|Place)\b|['’]s House:/g;
/** "123 Example Hill Dr", or the Danish and Swedish order: "Elmevej 7". */
const STREET_NUMBERS = [
  /\b\d{1,5} (?:[A-Z][a-z]+ ){1,3}(?:St|Street|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Cir|Circle|Ave|Avenue)\b/,
  /\p{L}(?:vej|gade|vang|vænget|gata|vägen|[Aa]ll[eé]) \d/u,
];
/** `search`, because `test` on a global pattern starts where its last match ended. */
const anyMatch = (patterns: readonly RegExp[], text: string): boolean => patterns.some((pattern) => text.search(pattern) >= 0);

/** The words for a home in `text` that a street and number follow. */
export function homeAddressMentions(text: string): string[] {
  return [...text.matchAll(HOME)]
    .filter((m) => anyMatch(STREET_NUMBERS, text.slice(m.index, m.index + 50)))
    .map((m) => m[0]);
}

/** Words that put a run at someone's home; "Home Depot", "stay home" and "Hash House Harriers" don't. */
const AT_HOME = [
  /(?:\b(?:my|our|his|her|their)|['’]s|\b\w+s) (?:\w+ ){0,2}(?:house|home|casa|pad|crib|apartment|garage)\b/gi,
  /(?:\b(?:my|our|his|her|their)|['’]s) (?:\w+ )?place\b/gi,
  /\bcasa del?\b|\bchez\b|\bhash house\b(?! harr)|\bhouse (?:party|@|at)|\bwhore house\b|\(house\b/gi,
  /\(home of\b|\bhome of the\b(?! best)|\b(?:residence|back ?yard|driveway|carport|condo|crash space)\b(?! bistro)/gi,
];
const SUFFIX = "(?:St|Street|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Cir|Circle|Ave|Avenue|Way|Blvd|Boulevard|Pl|Place|Ter|Terrace|Trl|Trail|Pkwy|Parkway|Hwy)";
/** "1234 N Example Hill Dr" and "1234 5th St". The words between are names, so "at 6:30 meet on the way" is none. */
const STREET = new RegExp( // nosemgrep: detect-non-literal-regexp -- built from constants in this file
  String.raw`(?<![\d:.$#])\b\d{1,5}(?:-\d+)?(?: 1/2)? (?:(?:[NSEW]\.?|\p{Lu}[\p{L}'’.]*|\d+(?:st|nd|rd|th)) ){1,4}(?:${SUFFIX}|${SUFFIX.toLowerCase()})\b\.?`,
  "gu",
);
/** A number and a name, with or without "Street", in any case. Only for texts about a home: "#1994 Halloween" looks the same. */
const LOOSE_NUMBER = String.raw`(?<![\d:.$])\b\d{2,5}(?:-\d+)?(?: 1/2)? `;
const LOOSE_STREETS = [
  new RegExp(String.raw`${LOOSE_NUMBER}(?:\p{Lu}[\p{L}'.]|\d+(?:st|nd|rd|th)\b)`, "u"), // nosemgrep: detect-non-literal-regexp -- built from constants in this file
  new RegExp(String.raw`${LOOSE_NUMBER}(?:[NSEWnsew]\.?|north|south|east|west) [\p{L}\d]`, "u"), // nosemgrep: detect-non-literal-regexp -- built from constants in this file
  new RegExp(String.raw`(?<![\d:.$])\b\d{2,5} (?:[\p{L}'.]+ ){1,3}${SUFFIX}\b`, "iu"), // nosemgrep: detect-non-literal-regexp -- built from constants in this file
];
/** A map link or coordinates, which lead to a home as well as its street address does. */
const MAP_POSITIONS = [/maps\.|goo\.gl|\/maps/i, /\d\.\d{3,20}\s{0,3},\s{0,3}-?\d{1,3}\.\d{3}/, /\d°\d/];
const PAYMENT = /\b(?:venmo|paypal|cash ?app|zelle)\b/i;
const CONTACTS = [
  // An email cut off before the ending: "someone@examp…".
  /[\w.+-]{2}@[\w-]{2}/,
  // Payment and social handles, which are often a legal name.
  /\b(?:venmo|paypal|cash ?app|zelle)\b.{0,20}[@$][a-z]/i,
  /\bpaypal\.me\b/i,
  /(?:^|\s)\$[a-z]\w{3}/i,
  /(?:^|\s)@[A-Z][\w-]{5}/,
  /facebook\.com\/profile/i,
];

/** The text without lines on how to pay, and without the next line when one ends in "to" or a colon: that is the payee. */
function withoutPayment(text: string): string {
  let payeeFollows = false;
  return text.split("\n").flatMap((line) => {
    if (payeeFollows) {
      payeeFollows = line.trim() === "";
      return [];
    }
    if (!PAYMENT.test(line)) return [line];
    payeeFollows = /(?:[:@]|\bto)$/i.test(line.trimEnd());
    return [""];
  }).join("\n");
}

/** True for a phone number, email or handle. The scanner misses a number that ends a sentence, so full stops go first. */
export const hasContact = (text: string): boolean =>
  anyMatch(CONTACTS, text) || scanArchiveForPii([text, text.replace(/(\d)\.(?!\d)/g, "$1 ")]).length > 0;
const saysHome = (text: string): boolean => homeAddressMentions(text).length > 0 || anyMatch(AT_HOME, text);
const allText = (row: RawEventData): string => [row.title, row.location, row.locationStreet, row.onAfter, row.description].filter(Boolean).join("\n");
const DIRECTION = String.raw`(?:[NSEW]\.? |(?:North|South|East|West) )?`;
const ADDRESS_KEY = new RegExp(String.raw`\b(\d{1,5}) ${DIRECTION}(\p{L}{3,}|\d+(?:st|nd|rd|th))`, "giu"); // nosemgrep: detect-non-literal-regexp -- built from constants in this file
/** "1234 N Example" as "1234 example", so "1234 Example Ct" elsewhere is the same place. */
const addressKeys = (text: string): string[] => [...text.matchAll(ADDRESS_KEY)].map((m) => `${m[1]} ${m[2].toLowerCase()}`);
/** "Shipe Park, 4400 Avenue G" isn't a home because the text mentions one: it names the public place it is. */
const isHomeVenue = (location: string): boolean => /^\s*[-\d]/.test(location) || saysHome(location);

/** Streets that a description gives within a few words of "house", "driveway" and the like. */
function homesInText(text: string): string[] {
  return AT_HOME.flatMap((words) => [...text.matchAll(words)])
    .flatMap((m) => [...text.slice(Math.max(0, m.index - 80), m.index + 100).matchAll(STREET)])
    .flatMap(([street]) => addressKeys(street));
}

/** The addresses that any of the rows calls someone's home; other dates give them without saying so. */
export function homesIn(rows: readonly RawEventData[]): Set<string> {
  return new Set(rows.flatMap((row) => {
    const location = row.location ?? "";
    const publicVenue = isHomeVenue(location) ? [] : addressKeys(location);
    const homes = homesInText(row.description ?? "").filter((key) => !publicVenue.includes(key));
    return saysHome(allText(row)) && isHomeVenue(location) ? [...homes, ...addressKeys(location)] : homes;
  }));
}

/** The row without phone numbers, emails and hashers' home addresses. `hidden` drops the venue and text of a run that people, not patterns, found to give a home or contact. */
export function withoutPrivateDetails(row: RawEventData, homes: ReadonlySet<string> = new Set(), hidden = false): RawEventData {
  const clean = { ...row, title: row.title?.replace(/\s+/g, " ").trim() || undefined };
  const isKnownHome = (text: string): boolean => addressKeys(text).some((key) => homes.has(key));
  // Which address in the text is the home can't be told, so all of them go.
  const isHome = hidden || saysHome(allText(row)) || isKnownHome(allText(row));
  const isPrivate = (text: string): boolean => hasContact(text) || (isHome && (anyMatch([...LOOSE_STREETS, ...MAP_POSITIONS], text)));

  const location = row.location ?? "";
  if (hidden || (isHome && (!location || isHomeVenue(location))) || isKnownHome(location) || hasContact(location) || /^https?:/.test(location)) {
    delete clean.location;
    delete clean.locationStreet;
    delete clean.locationUrl;
    delete clean.latitude;
    delete clean.longitude;
  }
  // Any other street could be a home that the text doesn't call one; the venue's own stays.
  const venue = addressKeys(clean.location ?? "");
  const withoutStreets = (text: string): string => text.replace(STREET, (street) => (addressKeys(street).some((key) => venue.includes(key)) ? street : ""));
  const description = withoutStreets(withoutPayment(hidden ? "" : (row.description ?? "")).split("\n").filter((line) => !isPrivate(line)).join("\n")).trim();
  if (description) clean.description = description;
  else delete clean.description;
  for (const field of ["hares", "cost", "onAfter", "trailLengthText", "locationUrl"] as const) {
    if (isPrivate(clean[field] ?? "")) delete clean[field];
  }
  if (hasContact(clean.title ?? "") || (isHome && (clean.title ?? "").search(STREET) >= 0)) delete clean.title;
  return clean;
}
