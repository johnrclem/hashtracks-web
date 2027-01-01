import { describe, expect, it } from "vitest";
import boston from "./data/boston-hash-calendar-2008-2009.json";
import copenhagen from "./data/ch3-dk-history.json";
import howling from "./data/ch4-dk-runsheet-2002-2025.json";
import dallas from "./data/dfw-calendar-history-2012-2024.json";
import copenhagenHandoff from "../docs/kennel-onboarding/handoffs/2026-12-13-ch3-dk-runlist.data.json";
import dallasHandoff from "../docs/kennel-onboarding/handoffs/2026-12-20-dfw-calendar-history.data.json";
import howlingHandoff from "../docs/kennel-onboarding/handoffs/2026-12-23-ch4-dk-history.data.json";

/** "hare's house", "Nag Nags home", "at the hares (…)", "Someone's House:". Not a venue's name, such as "Hickory House". */
const HOME = /\b(?:house|home|place|cottage|residence|hares)\b|\bHare['’]?s (?:House|Home|Place)\b|['’]s House:/g;
/** "123 Example Hill Dr", or the Danish and Swedish order: "Elmevej 7". */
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
    expect(homeAddresses(row("Lamb at the hares (Eksempelvej 7, Town)"))).toHaveLength(1);
    expect(homeAddresses(row("Hare's home, 2660 Town"))).toEqual([]);
  });

  it.each([
    ["Boston", boston],
    ["Copenhagen", [...copenhagen.create, ...copenhagen.enrich]],
    ["Copenhagen handoff", [...copenhagenHandoff.create, ...copenhagenHandoff.enrich]],
    ["Copenhagen Howling", howling],
    ["Copenhagen Howling handoff", howlingHandoff],
    ["Dallas–Fort Worth", dallas],
    ["Dallas–Fort Worth handoff", dallasHandoff],
  ])("%s", (_name, rows) => {
    expect(homeAddresses(rows)).toEqual([]);
  });

  // The handoff files are public too. A bare home address looks like any venue's, so the pattern above can't spot one;
  // this keeps a row cleaned in the load file clean in its handoff copy.
  it("the Dallas handoff copy gives the same places and texts as the load", () => {
    type Row = { sourceUrl: string; date: string; kennelTags: string[]; location?: string; description?: string };
    const key = (r: Row) => `${r.sourceUrl} ${r.date} ${r.kennelTags.join()}`;
    const loaded = new Map((dallas as Row[]).map((r) => [key(r), r]));
    const differing = (dallasHandoff as Row[]).filter((r) => {
      const row = loaded.get(key(r));
      return row && (row.location !== r.location || row.description !== r.description);
    });
    expect(differing.map((r) => r.date)).toEqual([]);
  });

  it("the Copenhagen handoff copy is the load file", () => {
    expect(copenhagenHandoff).toEqual(copenhagen);
  });
});
