import { describe, expect, it } from "vitest";
import copenhagen from "./data/ch3-dk-history.json";
import dallas from "./data/dfw-calendar-history-2012-2024.json";

/** "hare's house", "Nag Nags home", "Hares Place". Not a venue's name, such as "Hickory House" or a Home Improvement shop. */
const HOME = /\b(?:house|home|place|cottage|residence)\b|\bHare['’]?s (?:House|Home|Place)\b/g;
/** "4201 Worth Forest Dr", or the Danish and Swedish order: "Elmevej 7". */
const STREET_NUMBER =
  /\b\d{1,5} (?:[A-Z][a-z]+ ){1,3}(?:St|Street|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Cir|Circle|Ave|Avenue)\b|\p{L}+(?:vej|gade|vang|vænget|gata|vägen|[Aa]ll[eé]) \d+/u;

/** Text that gives a street and number right after somebody's home. */
function homeAddresses(rows: readonly { date: string; location?: string; description?: string }[]): string[] {
  return rows.flatMap((row) =>
    [row.location ?? "", row.description ?? ""].flatMap((text) =>
      [...text.matchAll(HOME)]
        .filter((m) => STREET_NUMBER.test(text.slice(m.index, m.index + 50)))
        .map((m) => `${row.date}: ${m[0]}`),
    ),
  );
}

describe("history loads keep hashers' home addresses out", () => {
  it("spots a home with its street and number, and leaves a town alone", () => {
    const row = (location: string) => [{ date: "2010-01-01", location }];
    expect(homeAddresses(row("Hare's home, Eksempelvej 7, 2660 Town"))).toHaveLength(1);
    expect(homeAddresses(row("On after at my house, 123 Example Hill Dr"))).toHaveLength(1);
    expect(homeAddresses(row("Hare's home, 2660 Town"))).toEqual([]);
  });

  it.each([
    ["Copenhagen", [...copenhagen.create, ...copenhagen.enrich]],
    ["Dallas–Fort Worth", dallas],
  ])("%s", (_name, rows) => {
    expect(homeAddresses(rows)).toEqual([]);
  });
});
