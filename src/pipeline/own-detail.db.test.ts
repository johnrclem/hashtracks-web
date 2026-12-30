/**
 * `ownDetailRowsSql` on literal rows, in a real Postgres. Reads only.
 *
 * Runs only when BACKFILL_E2E_DATABASE_URL points at a LOCAL database, never in CI:
 *
 *   BACKFILL_E2E_DATABASE_URL=postgresql://<you>@localhost:5432/hashtracks_dev npx vitest run src/pipeline/own-detail.db.test.ts
 */
import { describe, it, expect, beforeAll } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { isLocalDatabaseUrl } from "@/lib/tzdata-guard";

const URL_ = process.env.BACKFILL_E2E_DATABASE_URL ?? "";
const LOCAL = isLocalDatabaseUrl(URL_);
if (LOCAL) process.env.DATABASE_URL = URL_;

interface Row {
  id: string;
  date: string;
  location?: string | null;
  title?: string;
  startTime?: string;
  locationUrl?: string;
  recurringSeriesId?: string;
  sourceUrl?: string;
  scrapedAt?: string;
}

const series = (...rows: Array<Partial<Row> & { id: string }>): Row[] =>
  rows.map((r, i) => ({ date: `2027-0${i + 1}-08`, recurringSeriesId: "s1", ...r }));

describe.skipIf(!LOCAL)("ownDetailRowsSql (local database)", () => {
  let prisma: typeof import("@/lib/db").prisma;
  let ownDetailRowsSql: typeof import("./kennel-evidence").ownDetailRowsSql;

  beforeAll(async () => {
    ({ prisma } = await import("@/lib/db"));
    ({ ownDetailRowsSql } = await import("./kennel-evidence"));
  });

  async function ownDetail(rows: Row[]): Promise<string[]> {
    const input = Prisma.sql`
      SELECT x->>'id' AS id, 'src' AS "sourceId", x AS "rawData",
        COALESCE(x->>'scrapedAt', '2026-12-01')::timestamp AS "scrapedAt"
      FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) AS x`;
    const found = await prisma.$queryRaw<Array<{ id: string }>>(ownDetailRowsSql(input));
    return found.map((r) => r.id).sort((a, b) => a.localeCompare(b));
  }

  it("finds the dates with a place of their own", async () => {
    // #4141 First Crack H3: a pub each month, then blank dates.
    const rows = series(
      { id: "a", location: "Hawkeye's Bar" },
      { id: "b", location: "Rebel & Rye" },
      { id: "c", location: "Gladstone Lounge" },
      { id: "d" },
      { id: "e", location: null },
    );
    expect(await ownDetail(rows)).toEqual(["a", "b", "c"]);
  });

  it("leaves out the place of the whole series, but not a date that moved away from it", async () => {
    const park = "Memorial Park";
    const rows = series(
      { id: "a", location: park }, { id: "b", location: ` memorial  PARK ` }, { id: "c", location: "Porch Swing Pub" },
      { id: "d", location: park }, { id: "e", location: park },
    );
    expect(await ownDetail(rows)).toEqual(["c"]);
  });

  it("reads a map link when there is no location, and no place from 'TBD'", async () => {
    const rows = series(
      { id: "a", locationUrl: "https://maps.app.goo.gl/one" },
      { id: "b", location: "TBD (Memphis, TN)" },
      { id: "c", location: "Location: TBA" },
      { id: "d", location: "To be determined" },
      { id: "e", location: "TBA Tavern" },
      { id: "f", location: "Location is TBD for now!" },
      { id: "g", location: "TBD, Memphis" },
      { id: "h", location: "https://www.plymptonh3.org/sundaydiary.html" },
      { id: "i", location: "https://maps.app.goo.gl/two" },
    );
    expect(await ownDetail(rows)).toEqual(["a", "e", "i"]);
  });

  it("leaves out the usual place on a date whose neighbours are elsewhere", async () => {
    const statue = "Selena statue";
    const rows = series(
      { id: "a", location: statue }, { id: "b", location: statue }, { id: "c", location: "Bar" },
      { id: "d", location: statue }, { id: "e", location: "Park" }, { id: "f", location: statue },
    );
    expect(await ownDetail(rows)).toEqual(["c", "e"]);
  });

  it("compares within one series, and takes an older row's series from its link", async () => {
    const link = (id: string) => `https://www.google.com/calendar/event?eid=${Buffer.from(`${id} cal@group.calendar.google.com`).toString("base64url")}`;
    const rows: Row[] = [
      { id: "a", date: "2025-01-08", location: "The Park", sourceUrl: link("abc_20250108T010000Z") },
      { id: "b", date: "2025-02-08", location: "The Park", sourceUrl: link("abc_20250208T010000Z") },
      { id: "c", date: "2025-02-08", location: "The Park", recurringSeriesId: "other" },
      { id: "oneOff", date: "2025-02-08", location: "Pub", sourceUrl: link("oneoff") },
      { id: "override", date: "2025-02-08", location: "Pub", recurringSeriesId: "", sourceUrl: link("x_20250208") },
    ];
    expect(await ownDetail(rows)).toEqual(["c"]);
  });

  it("keeps a series together across a 'this and following events' edit", async () => {
    const rows = series(
      { id: "a", location: "Pub" },
      { id: "b", location: "Pub", recurringSeriesId: "s1_R20270208T083000" },
      { id: "c", location: "Bar", recurringSeriesId: "s1_R20270308" },
    );
    expect(await ownDetail(rows)).toEqual(["c"]);
  });

  it("doesn't compare a moved run with its own old copy", async () => {
    const sourceUrl = "https://www.google.com/calendar/event?eid=abc";
    const rows = series(
      { id: "old", location: "Cherryhurst Park", sourceUrl, scrapedAt: "2026-11-01" },
      { id: "moved", location: "Cherryhurst Park", sourceUrl },
    );
    expect(await ownDetail(rows)).toEqual(["moved"]);
  });

  it("compares the newest row of each date", async () => {
    const rows = series({ id: "a", location: "Pub" }, { id: "b", location: "Pub", scrapedAt: "2026-11-01" });
    expect(await ownDetail(rows)).toEqual([]);
    expect(await ownDetail([...rows, { ...rows[1], id: "b2", location: "Bar", scrapedAt: "2026-12-02" }])).toEqual(["a", "b2"]);
  });

  it("finds the dates with a title of their own (#4185)", async () => {
    const rows = series(
      { id: "a", title: "Knightvillian H3" }, { id: "b", title: "Knightvillain H3 Fearless Freaks" },
      { id: "c", title: " knightvillian  H3 " }, { id: "d" },
    );
    expect(await ownDetail(rows)).toEqual(["b"]);
  });

  it("doesn't take a title for a run when it says there is none, or only asks for a hare", async () => {
    const rows = series(
      { id: "a", title: "Space City H3" }, { id: "b", title: "Space City H3 - No trail this week" },
      { id: "c", title: "Space City H3 - *Postponed*" }, { id: "d", title: "CANCELED due to Holiday" },
      { id: "e", title: "Space City H3 - Hare needed" }, { id: "f", title: "Space City H3 - Nola Trail" },
      { id: "g", title: "Space City H3 Happy Hour?" }, { id: "h", title: "Claim This Trail" },
      { id: "i", title: "Space City H3 - Co-Hare Needed" },
    );
    expect(await ownDetail(rows)).toEqual(["a", "f", "i"]);
  });

  it("needs three dates before a title can stand out", async () => {
    expect(await ownDetail(series({ id: "a", title: "One" }, { id: "b", title: "Two" }))).toEqual([]);
  });

  it("finds the date with a start time of its own, unless its title says there is no run", async () => {
    const at = (id: string, startTime: string, title = "Key West H3 Trail") => ({ id, startTime, title });
    expect(await ownDetail(series(at("a", "15:00"), at("b", "09:00"), at("c", "15:00"), at("d", "10:00", "No Trail"), { id: "e" }))).toEqual(["b"]);
  });

  it("leaves out the other ways calendars say there is no run", async () => {
    const titles = ["No KWH3 Trail today", "!!!NO DST this week due to weather", "Bash - moved to Oct. 29", "DH4 #1xxx Hash Event", "No Name Hash: Red Dress"];
    expect(await ownDetail(series(...titles.map((title, i) => ({ id: `t${i}`, title }))))).toEqual(["t4"]);
  });
});
