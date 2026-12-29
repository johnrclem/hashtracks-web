/**
 * `ownVenueRowsSql` on literal rows, in a real Postgres. Reads only.
 *
 * Runs only when BACKFILL_E2E_DATABASE_URL points at a LOCAL database, never in CI:
 *
 *   BACKFILL_E2E_DATABASE_URL=postgresql://<you>@localhost:5432/hashtracks_dev npx vitest run src/pipeline/own-venue.db.test.ts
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
  locationUrl?: string;
  recurringSeriesId?: string;
  sourceUrl?: string;
  scrapedAt?: string;
}

const series = (...rows: Array<Partial<Row> & { id: string }>): Row[] =>
  rows.map((r, i) => ({ date: `2027-0${i + 1}-08`, recurringSeriesId: "s1", ...r }));

describe.skipIf(!LOCAL)("ownVenueRowsSql (local database)", () => {
  let prisma: typeof import("@/lib/db").prisma;
  let ownVenueRowsSql: typeof import("./kennel-evidence").ownVenueRowsSql;

  beforeAll(async () => {
    ({ prisma } = await import("@/lib/db"));
    ({ ownVenueRowsSql } = await import("./kennel-evidence"));
  });

  async function ownVenue(rows: Row[]): Promise<string[]> {
    const input = Prisma.sql`
      SELECT x->>'id' AS id, 'src' AS "sourceId", x AS "rawData",
        COALESCE(x->>'scrapedAt', '2026-12-01')::timestamp AS "scrapedAt"
      FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) AS x`;
    const found = await prisma.$queryRaw<Array<{ id: string }>>(ownVenueRowsSql(input));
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
    expect(await ownVenue(rows)).toEqual(["a", "b", "c"]);
  });

  it("leaves out the place of the whole series, but not a date that moved away from it", async () => {
    const park = "Memorial Park";
    const rows = series(
      { id: "a", location: park }, { id: "b", location: ` memorial  PARK ` }, { id: "c", location: "Porch Swing Pub" },
      { id: "d", location: park }, { id: "e", location: park },
    );
    expect(await ownVenue(rows)).toEqual(["c"]);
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
    expect(await ownVenue(rows)).toEqual(["a", "e", "i"]);
  });

  it("leaves out the usual place on a date whose neighbours are elsewhere", async () => {
    const statue = "Selena statue";
    const rows = series(
      { id: "a", location: statue }, { id: "b", location: statue }, { id: "c", location: "Bar" },
      { id: "d", location: statue }, { id: "e", location: "Park" }, { id: "f", location: statue },
    );
    expect(await ownVenue(rows)).toEqual(["c", "e"]);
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
    expect(await ownVenue(rows)).toEqual(["c"]);
  });

  it("keeps a series together across a 'this and following events' edit", async () => {
    const rows = series(
      { id: "a", location: "Pub" },
      { id: "b", location: "Pub", recurringSeriesId: "s1_R20270208T083000" },
      { id: "c", location: "Bar", recurringSeriesId: "s1_R20270308" },
    );
    expect(await ownVenue(rows)).toEqual(["c"]);
  });

  it("doesn't compare a moved run with its own old copy", async () => {
    const sourceUrl = "https://www.google.com/calendar/event?eid=abc";
    const rows = series(
      { id: "old", location: "Cherryhurst Park", sourceUrl, scrapedAt: "2026-11-01" },
      { id: "moved", location: "Cherryhurst Park", sourceUrl },
    );
    expect(await ownVenue(rows)).toEqual(["moved"]);
  });

  it("compares the newest row of each date", async () => {
    const rows = series({ id: "a", location: "Pub" }, { id: "b", location: "Pub", scrapedAt: "2026-11-01" });
    expect(await ownVenue(rows)).toEqual([]);
    expect(await ownVenue([...rows, { ...rows[1], id: "b2", location: "Bar", scrapedAt: "2026-12-02" }])).toEqual(["a", "b2"]);
  });
});
