/** Finds hashers' home addresses in run texts, so history loads can keep them out. */

/** "hare's house", "Nag Nags home", "at the hares (…)", "Someone's House:". Not a venue's name, such as "Hickory House". */
const HOME = /(?<![Pp]ublic )\b(?:house|home|place|cottage|residence|hares)\b|\bHare['’]?s (?:House|Home|Place)\b|['’]s House:/g;
/** "123 Example Hill Dr", or the Danish and Swedish order: "Elmevej 7". */
const STREET_NUMBER =
  /\b\d{1,5} (?:[A-Z][a-z]+ ){1,3}(?:St|Street|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Cir|Circle|Ave|Avenue)\b|\p{L}+(?:vej|gade|vang|vænget|gata|vägen|[Aa]ll[eé]) \d+/u;

/** The words for a home in `text` that a street and number follow. */
export function homeAddressMentions(text: string): string[] {
  return [...text.matchAll(HOME)]
    .filter((m) => STREET_NUMBER.test(text.slice(m.index, m.index + 50)))
    .map((m) => m[0]);
}
