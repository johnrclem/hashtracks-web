import { describe, it, expect, vi, beforeEach } from "vitest";
import { TribeEventsAdapter, isTribeEventsConfig } from "./tribe-events-adapter";
import type { Source } from "@/generated/prisma/client";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

/** Date N days from now, "YYYY-MM-DD" — keeps windowed assertions from aging out. */
function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

/** start_date_details from a YYYY-MM-DD + HH:MM. */
function details(date: string, hour: string, minutes: string) {
  return { year: date.slice(0, 4), month: date.slice(5, 7), day: date.slice(8, 10), hour, minutes };
}

function mkSource(config: unknown): Source {
  return {
    id: "s1", name: "Larrikins Specials", url: "https://sydney.larrikins.org",
    type: "HTML_SCRAPER", config,
  } as unknown as Source;
}

beforeEach(() => mockedSafeFetch.mockReset());

describe("isTribeEventsConfig", () => {
  it("accepts { tribeEvents: true, kennelTag }", () => {
    expect(isTribeEventsConfig({ tribeEvents: true, kennelTag: "larrikins-au" })).toBe(true);
  });
  it("rejects a missing discriminator, empty/absent kennelTag, and non-objects", () => {
    expect(isTribeEventsConfig({ kennelTag: "x" })).toBe(false);
    expect(isTribeEventsConfig({ tribeEvents: true })).toBe(false);
    expect(isTribeEventsConfig({ tribeEvents: true, kennelTag: "" })).toBe(false);
    expect(isTribeEventsConfig(null)).toBe(false);
    expect(isTribeEventsConfig("nope")).toBe(false);
  });
});

describe("TribeEventsAdapter.fetch", () => {
  it("errors on a non-Tribe config without hitting the network", async () => {
    const res = await new TribeEventsAdapter().fetch(mkSource({ foo: 1 }));
    expect(res.events).toEqual([]);
    expect(res.errors[0]).toMatch(/tribeEvents/);
    expect(mockedSafeFetch).not.toHaveBeenCalled();
  });

  it("fails closed on a forward-only config missing upcomingOnly (no network call)", async () => {
    // No startDate → forward-only; without upcomingOnly, reconcile would cancel
    // past sole-source events. Must refuse rather than silently succeed.
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au" }), { days: 400 },
    );
    expect(res.events).toEqual([]);
    expect(res.errors[0]).toMatch(/upcomingOnly/);
    expect(mockedSafeFetch).not.toHaveBeenCalled();
  });

  it("allows a config with an explicit startDate even without upcomingOnly (backfill exemption)", async () => {
    const d = isoDate(-30);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{ id: 9, title: "Past Special", start_date: `${d} 12:00:00` }],
      total: 1, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", startDate: "2026-01-01" }), { days: 9999 },
    );
    expect(mockedSafeFetch).toHaveBeenCalled();
    expect(res.errors).toEqual([]);
    expect(res.events).toHaveLength(1);
  });

  it("pushes a truncation error when the maxEvents cap is hit (blocks reconcile)", async () => {
    const d = isoDate(4);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [
        { id: 10, title: "One", start_date: `${d} 10:00:00` },
        { id: 11, title: "Two", start_date: `${d} 11:00:00` },
      ],
      total: 2, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true, maxEvents: 1 }), { days: 400 },
    );
    expect(res.events).toHaveLength(1);
    expect(res.errors.some((e) => /truncated at maxEvents=1/.test(e))).toBe(true);
  });

  it("maps events to RawEventData (kennelTag, date, time, decoded title, cleaned location)", async () => {
    const d = isoDate(10);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{
        id: 1, title: "Larrikin Long Lunch",
        url: "https://sydney.larrikins.org/event/lll/",
        start_date: `${d} 13:30:00`, start_date_details: details(d, "13", "30"),
        venue: { venue: "Sydney Fish Markets", address: "1 Bridge Rd,", city: "Glebe" },
        all_day: false,
      }],
      total: 1, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }), { days: 400 },
    );
    expect(res.errors).toEqual([]);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({
      date: d, startTime: "13:30", kennelTags: ["larrikins-au"],
      title: "Larrikin Long Lunch", location: "1 Bridge Rd, Glebe",
      sourceUrl: "https://sydney.larrikins.org/event/lll/",
    });
  });

  it("maps organizers → sorted hares and the title's first #N → runNumber when opted in (Dayton H3)", async () => {
    const d = isoDate(7);
    const d2 = isoDate(14);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [
        {
          id: 21, title: "Dayton H3 #1670/ SCH4 #1456- OLD FARTS HASH",
          start_date: `${d} 16:00:00`, start_date_details: details(d, "16", "00"),
          organizer: [{ organizer: "Lil John" }, { organizer: "Dirty Flamingo" }, { organizer: "Lil John" }],
        },
        {
          id: 22, title: "Dayton H3 #1684 &#8211; Halloween Photo Trail",
          start_date: `${d2} 17:00:00`, start_date_details: details(d2, "17", "00"),
          organizer: [{ organizer: "Slamming Grandma&#8217;s Salmon" }],
        },
      ],
      total: 2, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({
        tribeEvents: true, kennelTag: "dh3-oh", upcomingOnly: true,
        haresFromOrganizers: true, runNumberFromTitle: true,
      }),
      { days: 180 },
    );
    expect(res.errors).toEqual([]);
    expect(res.events[0]).toMatchObject({ runNumber: 1670, hares: "Dirty Flamingo, Lil John" });
    expect(res.events[1]).toMatchObject({
      runNumber: 1684, hares: "Slamming Grandma\u2019s Salmon", title: "Dayton H3 #1684 \u2013 Halloween Photo Trail",
    });
  });

  it("leaves hares and runNumber undefined when not opted in (or no organizers)", async () => {
    const d = isoDate(7);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{
        id: 23, title: "Special #2500",
        start_date: `${d} 16:00:00`, start_date_details: details(d, "16", "00"),
        organizer: [{ organizer: "Someone" }],
      }],
      total: 1, total_pages: 1,
    }));
    const off = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }), { days: 180 },
    );
    expect(off.events[0].hares).toBeUndefined();
    expect(off.events[0].runNumber).toBeUndefined();

    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{ id: 24, title: "No hares yet", start_date: `${d} 16:00:00`, organizer: [] }],
      total: 1, total_pages: 1,
    }));
    const on = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "dh3-oh", upcomingOnly: true, haresFromOrganizers: true }), { days: 180 },
    );
    expect(on.events[0].hares).toBeUndefined();
  });

  it("reads hares from the description and drops a title segment that only repeats them (#3036 Music City)", async () => {
    const d = isoDate(7);
    const d2 = isoDate(21);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [
        {
          id: 31, title: "MCH3 #1054 &#8211; Hashmas &#8211; Whore with no Name and Semen Commander",
          description: "<p>We are getting our plans in order. Your hares will be Whore with No Name and Semen Commander that promise an A to A trail.</p>",
          start_date: `${d} 14:00:00`, start_date_details: details(d, "14", "00"),
        },
        {
          id: 32, title: "MCH3 #1055 &#8211; New Years Trail &#8211; Clitterbug",
          description: "<p>Ring in the new year.</p>",
          start_date: `${d2} 14:00:00`, start_date_details: details(d2, "14", "00"),
        },
      ],
      total: 2, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "mch3-tn", upcomingOnly: true }), { days: 180 },
    );
    expect(res.events[0]).toMatchObject({
      title: "MCH3 #1054 \u2013 Hashmas", hares: "Whore with No Name and Semen Commander",
    });
    // No hares named, so a title segment that may be a hare or a theme stays.
    expect(res.events[1].title).toBe("MCH3 #1055 \u2013 New Years Trail \u2013 Clitterbug");
    expect(res.events[1].hares).toBeUndefined();
  });

  it("prefers organizer hares over the description when opted in", async () => {
    const d = isoDate(7);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{
        id: 33, title: "Dayton H3 #1690", description: "Hares: Somebody Else",
        start_date: `${d} 16:00:00`, start_date_details: details(d, "16", "00"),
        organizer: [{ organizer: "Lil John" }],
      }],
      total: 1, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "dh3-oh", upcomingOnly: true, haresFromOrganizers: true }), { days: 180 },
    );
    expect(res.events[0].hares).toBe("Lil John");
  });

  describe("a description Hares line that names more people than the organizers (#3431 Worthy)", () => {
    async function hares(description: string | undefined, organizers: string[]) {
      mockedSafeFetch.mockResolvedValue(jsonResponse({
        events: [{
          id: 34, title: "Run 2166 &#8211; New Year Day Red Dress Run", description,
          start_date: `${isoDate(7)} 11:00:00`, start_date_details: details(isoDate(7), "11", "00"),
          organizer: organizers.map((organizer) => ({ organizer })),
        }],
        total: 1, total_pages: 1,
      }));
      const res = await new TribeEventsAdapter().fetch(
        mkSource({ tribeEvents: true, kennelTag: "worthy-h3", upcomingOnly: true, haresFromOrganizers: true }), { days: 180 },
      );
      return res.events[0].hares;
    }

    it("takes the description's hares when they name more people (run 2166, live 18 Dec 2026)", async () => {
      expect(await hares("<p>Hares: TK and Hoi Sin</p>", ["TimeKeeper"])).toBe("TK and Hoi Sin");
    });

    it("drops a trailing '(possibly)' qualifier (run 2164)", async () => {
      expect(await hares("<p>Hares: Piggy Front &amp; Herr Flick (possibly)</p>", ["Piggy Front"]))
        .toBe("Piggy Front & Herr Flick");
    });

    it("keeps the organizers when the description names no more people", async () => {
      // One organizer entry can hold two people (run 2169, "Hoi Sin & Noodle").
      expect(await hares("<p>Hares: Noodle</p>", ["Hoi Sin & Noodle"])).toBe("Hoi Sin & Noodle");
      expect(await hares("<p>Meet at the pub.</p>", ["The MOGs"])).toBe("The MOGs");
    });

    it("keeps the organizers when the description's extra names are placeholders", async () => {
      expect(await hares("<p>Hares: Piggy Front &amp; TBC</p>", ["Piggy Front"])).toBe("Piggy Front");
      expect(await hares("<p>Hares: TBD &amp; TBD</p>", ["Piggy Front"])).toBe("Piggy Front");
    });

    it("leaves a hare-needed line out (runs 2167 and 2168)", async () => {
      expect(await hares("<p>Hares Needed \u2013 speak to TK</p>", [])).toBeUndefined();
    });
  });

  it("carries a multi-day span through as RawEventData.endDate", async () => {
    const d = isoDate(20);
    const end = isoDate(22);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{
        id: 7, title: "Campout Weekend",
        start_date: `${d} 17:00:00`, start_date_details: details(d, "17", "00"),
        end_date: `${end} 12:00:00`,
        end_date_details: { year: end.slice(0, 4), month: end.slice(5, 7), day: end.slice(8, 10) },
      }],
      total: 1, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }), { days: 400 },
    );
    expect(res.events[0]).toMatchObject({ date: d, endDate: end });
  });

  it("filters out events beyond the date window", async () => {
    const far = isoDate(9000);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{ id: 2, title: "Way Future", start_date: `${far} 10:00:00` }],
      total: 1, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }), { days: 30 },
    );
    expect(res.events).toEqual([]);
  });

  it("drops the meaningless all-day 00:00 time, or uses defaultStartTime when set", async () => {
    const d = isoDate(5);
    const body = {
      events: [{ id: 3, title: "Campout", start_date_details: details(d, "00", "00"), all_day: true }],
      total: 1, total_pages: 1,
    };
    mockedSafeFetch.mockResolvedValue(jsonResponse(body));
    const noDefault = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }), { days: 400 },
    );
    expect(noDefault.events[0].startTime).toBeUndefined();

    mockedSafeFetch.mockResolvedValue(jsonResponse(body));
    const withDefault = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true, defaultStartTime: "18:30" }), { days: 400 },
    );
    expect(withDefault.events[0].startTime).toBe("18:30");
  });

  it("surfaces skippedCount as a soft error (schema-drift signal)", async () => {
    const d = isoDate(3);
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [
        { id: 4, title: "Good", start_date: `${d} 12:00:00` },
        { id: 5, start_date: `${d} 12:00:00` }, // no title → skipped by normalizeTribeEvent
      ],
      total: 2, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }), { days: 400 },
    );
    expect(res.events).toHaveLength(1);
    expect(res.errors.some((e) => /Skipped 1\/2/.test(e))).toBe(true);
  });

  it("propagates a fetch HTTP error into errorDetails", async () => {
    mockedSafeFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as unknown as Response);
    const res = await new TribeEventsAdapter().fetch(
      mkSource({ tribeEvents: true, kennelTag: "larrikins-au", upcomingOnly: true }),
    );
    expect(res.events).toEqual([]);
    expect(res.errorDetails?.fetch?.[0].status).toBe(500);
  });
});

describe("Worthy Winchester H3 flags (runNumberFromRunTitle + titleVenueSegment)", () => {
  const worthyConfig = {
    tribeEvents: true, kennelTag: "worthy-h3", upcomingOnly: true, haresFromOrganizers: true,
    runNumberFromRunTitle: true, titleVenueSegment: true,
  };

  /** Titles copied from the live worthyh3.com feed (entities as the API sends them). */
  async function run(
    title: string,
    extra: Record<string, unknown> = {},
    config: Record<string, unknown> = worthyConfig,
  ) {
    mockedSafeFetch.mockResolvedValue(jsonResponse({
      events: [{ id: 1, title, start_date: `${isoDate(5)} 18:30:00`, ...extra }],
      total: 1, total_pages: 1,
    }));
    const res = await new TribeEventsAdapter().fetch(mkSource(config), { days: 60 });
    return res.events[0];
  }

  it("postcode segment, no venue: location = segment, no title, run number parsed", async () => {
    const ev = await run("Run 2159 &#8211; The Golden Lion, Alresford Road, Winchester SO23 0JZ");
    expect(ev.runNumber).toBe(2159);
    expect(ev.title).toBeUndefined();
    expect(ev.location).toBe("The Golden Lion, Alresford Road, Winchester SO23 0JZ");
  });

  it("bare postcode segment (car park)", async () => {
    const ev = await run("Run 2160 &#8211; Worthy Lane Car Park, SO23 7AB");
    expect(ev.title).toBeUndefined();
    expect(ev.location).toBe("Worthy Lane Car Park, SO23 7AB");
  });

  it("postcode segment with a Tribe venue still uses the segment as the location", async () => {
    const ev = await run("Run 2161 &#8211; The Hunter&#8217;s Inn, Romsey SO51 7NW", {
      venue: { venue: "Hunter&#8217;s Inn" },
    });
    expect(ev.runNumber).toBe(2161);
    expect(ev.title).toBeUndefined();
    expect(ev.location).toBe("The Hunter’s Inn, Romsey SO51 7NW");
  });

  it("no venue and no postcode: segment becomes the location", async () => {
    const ev = await run("Run 2163 &#8211; The Brigadier Gerard, Horton Heath");
    expect(ev.title).toBeUndefined();
    expect(ev.location).toBe("The Brigadier Gerard, Horton Heath");
  });

  it("TBC segment: no title and no location", async () => {
    const ev = await run("Run 2167 – TBC");
    expect(ev.runNumber).toBe(2167);
    expect(ev.title).toBeUndefined();
    expect(ev.location).toBeUndefined();
  });

  it("venue present, no postcode: keeps the segment as a theme title", async () => {
    const ev = await run("Run 2166 &#8211; New Year&#8217;s Day, Red Dress run", {
      venue: { venue: "King Alfred Statue", city: "Winchester", address: "The Broadway" },
    });
    expect(ev.runNumber).toBe(2166);
    expect(ev.title).toBe("New Year’s Day, Red Dress run");
    expect(ev.location).toBe("The Broadway, Winchester");
  });

  it("hyphen and em dash separators parse the same", async () => {
    expect((await run("Run 2170 - Some Pub, Alton GU34 1AA")).runNumber).toBe(2170);
    expect((await run("Run 2171 — Some Pub, Alton GU34 1AA")).location).toBe("Some Pub, Alton GU34 1AA");
  });

  it("a title that is not 'Run N – …' passes through untouched", async () => {
    const ev = await run("Christmas Party");
    expect(ev.title).toBe("Christmas Party");
    expect(ev.runNumber).toBeUndefined();
  });

  it("cleans the schedule-block noise out of the description", async () => {
    const ev = await run("Run 2165 – Winchester Tennis Club, Bereweeke Road, Winchester SO22 6AN", {
      description:
        "<p>@</p>\n\n<p>On On is at 6:45pm &#8211; ish</p>\n\n<p>The MOGs</p>\n\n<p>Add to calendar</p>\n<p>Google Calendar</p>\n<p>iCalendar</p>",
      organizer: [{ organizer: "The MOGs" }],
    });
    expect(ev.description).toBe("On On is at 6:45pm \u2013 ish");
    expect(ev.hares).toBe("The MOGs");
  });

  it("leaves the description undefined when only noise and the organizer echo remain", async () => {
    const ev = await run("Run 2164 – The Steam Town Brewery, Eastleigh", {
      description: "<p>@</p>\n<p>Piggy Front</p>\n<p>Add to calendar</p>\n<p>Outlook Live</p>",
      organizer: [{ organizer: "Piggy Front" }],
    });
    expect(ev.description).toBeUndefined();
  });

  it("is inert without the flags: existing sources keep title, location and #NNN run numbers", async () => {
    const plain = { tribeEvents: true, kennelTag: "dh3", upcomingOnly: true, runNumberFromTitle: true };
    const ev = await run("Run 2159 &#8211; The Golden Lion SO23 0JZ", { venue: { venue: "The Golden Lion" } }, plain);
    expect(ev.title).toBe("Run 2159 – The Golden Lion SO23 0JZ");
    expect(ev.location).toBe("The Golden Lion");
    expect(ev.runNumber).toBeUndefined();
    expect((await run("Dayton H3 #1670/ SCH4 #1456", {}, plain)).runNumber).toBe(1670);
  });
});
