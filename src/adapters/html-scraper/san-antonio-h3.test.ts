import type { Source } from "@/generated/prisma/client";
import { SanAntonioH3Adapter, parseDescriptionFields, parseSanAntonioEvent } from "./san-antonio-h3";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const API_URL = "https://mc8qc7mip3.execute-api.us-east-1.amazonaws.com/events";

/** A feed row, shaped like the live ones (13 Dec 2026). */
function row(overrides: Record<string, unknown> = {}) {
  return {
    eventId: "690add12-86ae-4d3d-a68d-f32c1b0cf081",
    createdAt: "2026-10-26T20:31:31.701361+00:00",
    date: "2026-10-30",
    time: "6:30",
    title: "Trail# 2058",
    theme: "Hashoween",
    hare: "Calm",
    location: "King William Park, San Antonio, TX 78204",
    mapUrl: "",
    description: "131 King William st, San Antonio, TX 78204\nHashCash: $5.69",
    ...overrides,
  };
}

describe("parseSanAntonioEvent", () => {
  it("maps a numbered trail, with the theme as its title and a bare 6:30 as evening", () => {
    expect(parseSanAntonioEvent(row())).toEqual({
      date: "2026-10-30",
      kennelTags: ["sah3"],
      runNumber: 2058,
      title: "Hashoween",
      startTime: "18:30",
      hares: "Calm",
      location: "King William Park, San Antonio, TX 78204",
      locationUrl: undefined,
      cost: "$5.69",
      description: "131 King William st, San Antonio, TX 78204\nHashCash: $5.69",
      sourceUrl: "https://sanantonioh3.com/",
    });
  });

  it("leaves the title empty when the feed gives only the trail number", () => {
    expect(parseSanAntonioEvent(row({ theme: "" }))).toMatchObject({ runNumber: 2058, title: undefined });
  });

  it.each([
    ["Trail #2059: Turkey Trot", 2059, "Turkey Trot"],
    ["Turkey Trot", undefined, "Turkey Trot"],
    // The fourth of a series, not trail number 4.
    ["Black Out Friday Mission #4: Shaft is back", undefined, "Black Out Friday Mission #4: Shaft is back"],
  ])("reads %j", (title, runNumber, expected) => {
    const event = parseSanAntonioEvent(row({ title, theme: "" }));
    expect(event?.runNumber).toBe(runNumber);
    expect(event?.title).toBe(expected);
  });

  it("puts the theme in the description when the run has its own title", () => {
    const event = parseSanAntonioEvent(row({ title: "Turkey Trot", theme: "Pilgrims", description: "Bring a light" }));
    expect(event).toMatchObject({ title: "Turkey Trot", description: "Theme: Pilgrims\nBring a light" });
  });

  it.each([["6:30PM", "18:30"], ["2:15PM", "14:15"], ["11:00 AM", "11:00"], ["TBD", null], ["", null]])(
    "reads the time %j as %j",
    (time, expected) => {
      expect(parseSanAntonioEvent(row({ time }))?.startTime).toBe(expected);
    },
  );

  it("drops a pasted e-mail header, sender name included, and keeps the rest", () => {
    const description = [
      "HashCash: $5.69",
      "",
      "Pat Example <pat.example@example.com>",
      "12:43\u202FPM (0 minutes ago)", // Gmail's narrow no-break space
      "to me",
      "",
      "Cum enjoy a trot. Questions: 210-555-0134",
    ].join("\n");
    const event = parseSanAntonioEvent(row({ description }));
    expect(event?.description).toBe("HashCash: $5.69\n\nCum enjoy a trot. Questions: [redacted]");
    expect(event?.cost).toBe("$5.69");
  });

  it("clears a field the kennel has emptied, instead of leaving the old value up", () => {
    expect(parseSanAntonioEvent(row({ time: "", hare: "TBD", location: "", description: "", theme: "" }))).toMatchObject({
      startTime: null,
      hares: null,
      location: null,
      cost: null,
      description: null,
    });
  });

  it("keeps the map link only when it is one", () => {
    expect(parseSanAntonioEvent(row({ mapUrl: "https://maps.app.goo.gl/abc" }))?.locationUrl).toBe("https://maps.app.goo.gl/abc");
    expect(parseSanAntonioEvent(row({ mapUrl: "ask the hare" }))?.locationUrl).toBeUndefined();
  });

  it("returns null for a row without a real date", () => {
    expect(parseSanAntonioEvent(row({ date: "2026-02-31" }))).toBeNull();
    expect(parseSanAntonioEvent(row({ date: undefined }))).toBeNull();
  });
});

describe("SanAntonioH3Adapter.fetch", () => {
  const source = { id: "s1", url: API_URL, type: "HTML_SCRAPER", config: null, scrapeDays: 365 } as unknown as Source;
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const respond = (body: unknown, status = 200) =>
    mockedSafeFetch.mockResolvedValue({ ok: status < 400, status, json: async () => body } as Response);
  const run = () => new SanAntonioH3Adapter().fetch(source, { days: 90 });

  beforeEach(() => mockedSafeFetch.mockReset());

  it("returns the runs inside the window", async () => {
    respond({ events: [row({ date: day(5) }), row({ date: day(-400) })] });
    const result = await run();
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.date)).toEqual([day(5)]);
    expect(mockedSafeFetch.mock.calls[0][0]).toBe(API_URL);
  });

  it("reports a cancelled run as cancelled, not as an event or an error", async () => {
    respond({ events: [row({ date: day(-5) }), row({ date: day(12), title: "CANCELLED - Trail #77", time: "14:00" })] });
    const result = await run();
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.date)).toEqual([day(-5)]);
    expect(result.cancelledRuns).toEqual([
      expect.objectContaining({ date: day(12), kennelTags: result.events[0].kennelTags, runNumber: 77, startTime: "14:00" }),
    ]);
    // Every run links to the same page, so it can't tell them apart.
    expect(result.cancelledRuns![0]).not.toHaveProperty("sourceUrl");
  });

  it("reports a row with an unreadable date by its id only", async () => {
    respond({ events: [row({ date: day(5) }), row({ eventId: "bad-1", date: "next Friday", hare: "Secret Name" })] });
    const result = await run();
    expect(result.events).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("bad-1");
    expect(JSON.stringify(result.errors) + JSON.stringify(result.errorDetails)).not.toContain("Secret Name");
  });

  it("reports an entry that is not an event and keeps the rest", async () => {
    respond({ events: [null, row({ date: day(5) })] });
    const result = await run();
    expect(result.events).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
  });

  it.each([
    ["a server error", {}, 500],
    ["a payload without an events list", { message: "Internal server error" }, 200],
    ["an empty feed, which normally keeps its past runs", { events: [] }, 200],
  ])("fails loud on %s", async (_label, body, status) => {
    respond(body, status);
    const result = await run();
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });
});

describe("parseDescriptionFields (#3761, #3765)", () => {
  it("reads the on-after and an unlabelled length line (live Nov 13 Turkey Trot)", () => {
    const text = "Cum enjoy a trot.\n\n$5\n3.69 -6.93 miles\nA->B\nbring a flash light\non after: Rewind Music Lounge";
    expect(parseDescriptionFields(text)).toEqual({
      onAfter: "Rewind Music Lounge",
      trailLengthText: "3.69 -6.93 miles",
      trailLengthMinMiles: 3.69,
      trailLengthMaxMiles: 6.93,
    });
  });

  it("reads the shiggy level and a multi-line HARES block; an unreadable length clears (live Dec 12)", () => {
    const text = [
      "HARES: Better-brown-than-down",
      "Speedy Stud Bumper",
      "Pearlz of Jizzdom",
      "THE TRAIL:",
      "• Length: Approx. Dont worry about it",
      "• Shiggy Level: 1 mostly pavement pounding",
    ].join("\n");
    expect(parseDescriptionFields(text)).toEqual({
      hareNames: ["Better-brown-than-down", "Speedy Stud Bumper", "Pearlz of Jizzdom"],
      trailLengthText: null,
      trailLengthMinMiles: null,
      trailLengthMaxMiles: null,
      difficulty: 1,
    });
  });

  it("prefers the HARES block over the feed's hare when it names more people", () => {
    const event = parseSanAntonioEvent({
      date: "2026-12-12",
      title: "12 Down-Downs",
      hare: "Better Brown",
      description: "HARES: Better-brown-than-down\nJust Jackie\nTHE TRAIL:",
    });
    expect(event?.hares).toBe("Better-brown-than-down, Just Jackie");
  });

  it("keeps the feed's hare when the description has no HARES block", () => {
    expect(parseSanAntonioEvent({ date: "2026-11-13", title: "Turkey Trot", hare: "House", description: "on after: Rewind" })).toMatchObject({
      hares: "House",
      onAfter: "Rewind",
    });
  });
});

describe("parseDescriptionFields HARES block (review)", () => {
  it("stops at a sentence after the names", () => {
    expect(parseDescriptionFields("Hares: Foo\nBar Baz\nBring a flashlight and your hash cash.").hareNames).toEqual(["Foo", "Bar Baz"]);
  });
});
