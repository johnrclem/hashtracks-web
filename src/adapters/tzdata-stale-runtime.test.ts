/**
 * Adapters on a runtime whose tzdata predates 2026c (#3084), emulated through
 * Intl so the test means the same on CI's current Node: Alberta stays on -06
 * and British Columbia on -07 from 2026-11-01, and the adapters must say so.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { composeUtcStart, localDateTimeInZone } from "@/lib/timezone";
import { emulateStaleTzdata } from "@/test/stale-tzdata";
import { buildRawEventFromGCalItem } from "./google-calendar/adapter";
import { ICalAdapter } from "./ical/adapter";
import { parseSquarespaceEvent } from "./html-scraper/squarespace-events";

let restoreIntl: () => void;
beforeAll(() => {
  restoreIntl = emulateStaleTzdata();
});
afterAll(() => restoreIntl());

/** The hour Intl reports, i.e. what code reading the runtime directly would see. */
const intlHour = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso));

describe("on a runtime with tzdata older than 2026c", () => {
  it("Intl itself still has the old winter offsets (the emulation works)", () => {
    // 2026-12-03T01:30Z is 19:30 in Alberta (-06) and 17:30 in B.C. (-07).
    expect(intlHour("2026-12-03T01:30:00Z", "America/Edmonton")).toBe("18");
    expect(intlHour("2026-12-03T01:30:00Z", "America/Vancouver")).toBe("17");
    expect(intlHour("2026-12-03T01:30:00Z", "America/New_York")).toBe("20");
  });

  it("localDateTimeInZone and composeUtcStart use the new rules and stay inverses", () => {
    expect(localDateTimeInZone(new Date("2026-12-03T01:30:00Z"), "America/Edmonton")).toEqual({
      date: "2026-12-02",
      time: "19:30",
    });
    expect(localDateTimeInZone(new Date("2026-12-03T01:30:00Z"), "America/Vancouver")).toEqual({
      date: "2026-12-02",
      time: "18:30",
    });
    const start = composeUtcStart(new Date("2026-12-02T12:00:00Z"), "19:30", "America/Edmonton")!;
    expect(start.toISOString()).toBe("2026-12-03T01:30:00.000Z");
    expect(localDateTimeInZone(start, "America/Edmonton")?.time).toBe("19:30");
  });

  it("applies the patches to the zones' other names too", () => {
    const instant = new Date("2026-12-03T01:30:00Z");
    expect(intlHour(instant.toISOString(), "Canada/Mountain")).toBe("18");
    expect(localDateTimeInZone(instant, "Canada/Mountain")?.time).toBe("19:30");
    expect(localDateTimeInZone(instant, "Canada/Pacific")?.time).toBe("18:30");
  });

  it("GCal reads a UTC dateTime as Alberta and B.C. local time", () => {
    const read = (timezone: string) =>
      buildRawEventFromGCalItem(
        {
          summary: "Trail",
          start: { dateTime: "2026-12-03T01:30:00Z" },
          end: { dateTime: "2026-12-03T03:00:00Z" },
          status: "confirmed",
        },
        { defaultKennelTag: "test", timezone },
      );
    expect(read("America/Edmonton")).toMatchObject({ date: "2026-12-02", startTime: "19:30", endTime: "21:00" });
    expect(read("America/Vancouver")).toMatchObject({ date: "2026-12-02", startTime: "18:30", endTime: "20:00" });
    // A zone with no patch reads as before.
    expect(read("America/New_York")).toMatchObject({ date: "2026-12-02", startTime: "20:30" });
  });

  it("iCal reads a UTC DTSTART in the source's zone and keeps a TZID DTSTART's own time", async () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
BEGIN:VEVENT
UID:utc@test
DTSTAMP:20261125T000000Z
DTSTART:20261203T013000Z
DTEND:20261203T030000Z
SUMMARY:Utc Trail #101
END:VEVENT
BEGIN:VEVENT
UID:tzid@test
DTSTAMP:20261125T000000Z
DTSTART;TZID=America/Vancouver:20261205T143000
DTEND;TZID=America/Vancouver:20261205T163000
SUMMARY:Tzid Trail #102
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
    const source = {
      id: "ical-src",
      name: "Test iCal",
      url: "https://www.sfh3.com/calendar.ics?kennels=all",
      type: "ICAL_FEED",
      scrapeDays: 365,
      config: { defaultKennelTag: "test", timezone: "America/Edmonton" },
    } as unknown as Source;
    const result = await new ICalAdapter().fetch(source, { days: 9999 });
    expect(result.errors).toHaveLength(0);
    const byRun = (n: number) => result.events.find((e) => e.runNumber === n);
    // A real instant: 01:30Z is 19:30 the evening before in Alberta.
    expect(byRun(101)).toMatchObject({ date: "2026-12-02", startTime: "19:30", endTime: "21:00" });
    // node-ical turned 14:30 into an instant with the old -08; reading it back
    // with the same data gives the feed's 14:30, not the patched 15:30.
    expect(byRun(102)).toMatchObject({ date: "2026-12-05", startTime: "14:30", endTime: "16:30" });
  });

  it("Squarespace reads the event's epoch in the site's zone", () => {
    const event = parseSquarespaceEvent(
      {
        id: "sq",
        title: "Winter Trail",
        fullUrl: "/events/winter",
        startDate: Date.UTC(2026, 11, 3, 1, 30),
        endDate: Date.UTC(2026, 11, 3, 3, 0),
        location: { addressTitle: "", addressLine1: "", addressLine2: "" },
        body: "",
      },
      { kennelTag: "test" },
      "https://example.com",
      "America/Vancouver",
    );
    expect(event).toMatchObject({ date: "2026-12-02", startTime: "18:30", endTime: "20:00" });
  });
});
