import type { Source } from "@/generated/prisma/client";
import { extractOnOnVenueFromDescription, ICalAdapter } from "./adapter";

const ALT = "<p>When: 12/17/26 @5:45P<br />On On: Mike&rsquo\\;s Tavern <br />Hash Cash $4<br />Hares: Breast &amp\\; Crack</p>";

async function fetchOne(lines: string[], config: Record<string, unknown> = {}) {
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//t//EN", "BEGIN:VEVENT", "UID:1",
    "DTSTART;TZID=America/New_York:20261217T174500", ...lines, "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(ics, { headers: { "content-type": "text/calendar" } }));
  const source = { id: "s", url: "https://example.com/feed.ics", type: "ICAL_FEED", config: { defaultKennelTag: "k", ...config } };
  const { events } = await new ICalAdapter().fetch(source as unknown as Source, { days: 365 });
  return events[0];
}

describe("iCal text settings", () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-10T12:00:00Z"), toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("ends the On On venue at \"Hash Cash $4\" (#3808)", () => {
    expect(extractOnOnVenueFromDescription("On On: Mike’s Tavern Hash Cash $4 Hares: Breast & Crack")).toBe("Mike’s Tavern");
  });

  it("reads hares and venue from X-ALT-DESC when the source asks for it", async () => {
    const lines = [
      "SUMMARY:RH3 #1220: Boilo",
      "DESCRIPTION:When: 12/17/26 @5:45P On On: Mike’s Tavern Hash Cash $4 Hares: Breast & Crack",
      `X-ALT-DESC;FMTTYPE=text/html:${ALT}`,
    ];
    expect((await fetchOne(lines)).hares).toBeUndefined();
    expect(await fetchOne(lines, { htmlDescription: true })).toMatchObject({ hares: "Breast & Crack", location: "Mike’s Tavern" });
  });

  it("falls back to DESCRIPTION when there is no HTML copy", async () => {
    const event = await fetchOne(["SUMMARY:RH3 #1: X", "DESCRIPTION:Hares: Decoy"], { htmlDescription: true });
    expect(event.hares).toBe("Decoy");
  });

  it("clears a TBD venue with its made-up pin, and reads the trail type (#3884)", async () => {
    const event = await fetchOne([
      "SUMMARY:JaxH3 #1431", "LOCATION:TBD @ 123 Somplace Avenue\\, Jacksonville \\, FL", "GEO:30.33;-81.65",
      "DESCRIPTION:LOCATION: TBD\\nEXPECTATIONS: low... A to A (back to start)",
    ], { trailTypePatterns: [String.raw`^EXPECTATIONS:[^\n]*?\b(A to [AB])\b`] });
    expect(event.location).toBeNull();
    expect(event.latitude).toBeUndefined();
    expect(event.trailType).toBe("A to A");
  });

  it("does not store an undecided venue the description repeats", async () => {
    const event = await fetchOne(["SUMMARY:X #1", "LOCATION:TBD (Memphis\\, TN)", "DESCRIPTION:Location: TBD (Memphis\\, TN)"]);
    expect(event.location).toBeNull();
    expect(event.locationUrl).toBeUndefined();
  });

  it("clears a placeholder trail type", async () => {
    const event = await fetchOne(["SUMMARY:X #1", "DESCRIPTION:EXPECTATIONS: TBD"], { trailTypePatterns: ["^EXPECTATIONS: (.+)$"] });
    expect(event.trailType).toBeNull();
  });

  it("falls back to DESCRIPTION when the HTML copy is empty", async () => {
    const lines = ["SUMMARY:X #1", "DESCRIPTION:Hares: Bob Smith", "X-ALT-DESC;FMTTYPE=text/html:<html><body></body></html>"];
    expect((await fetchOne(lines, { htmlDescription: true })).hares).toBe("Bob Smith");
  });
});
