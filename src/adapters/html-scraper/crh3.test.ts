import { parseCrh3Title, parseCrh3Body, parseCrh3Post, parseStartTime } from "./crh3";

describe("parseCrh3Title", () => {
  it("parses run number and date from title with date", () => {
    const result = parseCrh3Title(
      "CRH3 #218 Saturday 15th February 2025",
      "2025-02-01T00:00:00",
    );
    expect(result.runNumber).toBe(218);
    expect(result.date).toBe("2025-02-15");
  });

  it("parses run number from compact title (no date)", () => {
    const result = parseCrh3Title(
      "CRH3#220",
      "2025-04-01T00:00:00",
    );
    expect(result.runNumber).toBe(220);
    expect(result.date).toBeUndefined();
  });

  it("parses run number from title with event name", () => {
    const result = parseCrh3Title(
      "CRH3#217 HAPPY NEW YEAR RUN",
      "2025-01-01T00:00:00",
    );
    expect(result.runNumber).toBe(217);
  });

  it("infers year from publish date with timezone offset (utcRef regression)", () => {
    const result = parseCrh3Title(
      "CRH3#220 Saturday 26 March",
      "2026-03-22T18:07:00+07:00",
    );
    expect(result.runNumber).toBe(220);
    expect(result.date).toBe("2026-03-26");
  });
});

describe("parseStartTime", () => {
  it("returns the run-start time when both arrival and start are present", () => {
    expect(parseStartTime("3 for 3:30 pm start")).toBe("15:30");
  });

  it("handles dotted time format", () => {
    expect(parseStartTime("3.30 for 4.00 pm")).toBe("16:00");
  });

  it("handles single time", () => {
    expect(parseStartTime("4:00 PM")).toBe("16:00");
  });

  it("handles meridiem before the matched time", () => {
    // "3 PM for 3:30 start" — the PM precedes the run-start time but
    // sits within the ±12-char window, so we still pick afternoon.
    expect(parseStartTime("3 PM for 3:30 start")).toBe("15:30");
  });

  it("returns undefined for unparseable input", () => {
    expect(parseStartTime("ASAP")).toBeUndefined();
    expect(parseStartTime(undefined)).toBeUndefined();
  });

  it("handles am times", () => {
    expect(parseStartTime("11 am")).toBe("11:00");
    expect(parseStartTime("12 am")).toBe("00:00");
  });

  it("returns undefined for ambiguous times (no am/pm, hour < 12)", () => {
    // "Meet 3.30 for 4.00 start" without "pm" is ambiguous — caller
    // should fall back to default rather than store 04:00.
    expect(parseStartTime("Meet 3.30 for 4.00 start")).toBeUndefined();
  });

  it("accepts unambiguous 24h times (hour ≥ 12)", () => {
    expect(parseStartTime("Meet at 16:30")).toBe("16:30");
  });
});

describe("parseCrh3Body", () => {
  // Real body from CRH3 #220 (live-verified 2026-04-30)
  const realBody = `🏃‍♂️Next Run  #220🏃‍♀️
Saturday 28th Mar 26 (This coming Saturday)
▶️Hare: Pussy Rainbow
A to A flat trail - no hazards.
📍Starting Location - https://www.google.com/...
🚗🛵 Parking - Plenty at Tawanwa Restaurant.
🕞EARLY TIME - 3 for 3:30 pm start.
💲Price - All attendees 100 Baht.`;

  it("extracts hares, locationUrl, startTime, cost, description from real CRH3 body", () => {
    const result = parseCrh3Body(realBody, "2026-03-22T18:07:00+07:00");
    expect(result.hares).toBe("Pussy Rainbow");
    // Bare URL routes to locationUrl (not location) so the merge
    // pipeline's sanitizeLocation() doesn't drop it as a bare URL.
    expect(result.location).toBeUndefined();
    expect(result.locationUrl).toBe("https://www.google.com/...");
    expect(result.startTime).toBe("15:30");
    expect(result.cost).toBe("All attendees 100 Baht.");
    expect(result.description).toBe("A to A flat trail - no hazards.");
  });

  it("keeps human-readable location strings in the location field", () => {
    const body = "▶️Hare: Test\n📍Location: Tawanwa Restaurant\n💲Price - 100 Baht";
    const result = parseCrh3Body(body, "2025-02-01T00:00:00");
    expect(result.location).toBe("Tawanwa Restaurant");
    expect(result.locationUrl).toBeUndefined();
  });

  it("prefers body's Saturday-cadence date over the title's day-of-month (#1117)", () => {
    // Title says March 26 (Thursday) — body says March 28 (Saturday). Body wins.
    const result = parseCrh3Body(realBody, "2026-03-22T18:07:00+07:00");
    expect(result.date).toBe("2026-03-28");
  });

  // Real body from CRH3 #222 (live-verified 2026-06-14). The "🗓 Date -" line
  // carries a "(next Saturday)" aside; passing the whole body to chrono made it
  // resolve that relative phrase to the publish-week Saturday (Jun 13) instead
  // of the literal Jun 20 — the #2161 bug.
  const body222 = `🏃‍♂️Next Run  #222🏃‍♀️
🗓 Date - Saturday 20 June 26 (next Saturday)
▶️Hare: Get a Grip / Where's the paper
📍Starting Location -Happy City Golf
🕞EARLY TIME - 3 for 3:30 pm start.
💲Price - All attendees 250 Baht.`;

  it("parses the labelled '🗓 Date -' line, ignoring the '(next Saturday)' aside (#2161)", () => {
    // Publish date is Jun 13 (a Saturday). The whole-body parse resolved
    // "next Saturday" to Jun 13; isolating the date line yields the real Jun 20.
    const result = parseCrh3Body(body222, "2026-06-13T18:00:00+07:00");
    expect(result.date).toBe("2026-06-20");
  });

  it("infers the year on a year-less labelled Date line via forwardDate (#2161)", () => {
    const body = `🏃‍♂️Next Run #223🏃‍♀️
🗓 Date - Saturday 20 June (next Saturday)
▶️Hare: Test`;
    const result = parseCrh3Body(body, "2026-06-13T18:00:00+07:00");
    expect(result.date).toBe("2026-06-20");
  });

  it("returns undefined for freeform text without labels", () => {
    const body = "<p>Come join us for a great hash!</p>";
    const result = parseCrh3Body(body, "2025-02-01T00:00:00");
    expect(result.hares).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.startTime).toBeUndefined();
    expect(result.cost).toBeUndefined();
  });

  it("handles plural Hares: with multi-word value", () => {
    const body = "▶️Hares: Defunctive Cuntstable and sons\n📍Starting Location - test";
    const result = parseCrh3Body(body, "2025-02-01T00:00:00");
    expect(result.hares).toBe("Defunctive Cuntstable and sons");
  });
});

describe("parseCrh3Body — #226 out-station post (#2906, #2907)", () => {
  // Trimmed from live CRH3 #226 (2026-11-26): "STARTING POINT:" label, en-dash
  // delimiters, 4-digit EARLY TIME, and an Agoda link whose query string
  // contains "isShowMobileAppPrice=false".
  const body226 = `PHAYAO OUT STATION CRH3 #226
DATE Saturday 14 November
LEAD HARE: Love Canal
STARTING POINT: 300m farther past Phayao Freshwater Fisheries Research. You may avoid the line of Phayao traffic lights by following the overhead sign for 'Phayao Downtown'.
https://maps.app.goo.gl/dBNoBYaEzpy77ppE6
PARKING – On the right.
EARLY TIME – 1430 for 1500 start. 6.5km trail, 90% rural.
PRICE – 100 Baht for down down beer. We will have circle at the end of the run.
ON AFTER – The restaurant will be Saengchan Restaurant on the lakefront.
https://maps.app.goo.gl/iP9itiXTxi4XCz687
HOTELS – There are several near the restaurant site.
Phayao Northern Lake Hotel
https://www.agoda.com/accom/property?propertyId=63120374&countryId=106&finalPriceView=1&isShowMobileAppPrice=false&cid=1919571&numberOfBedrooms=&familyMode=false&adults=2`;

  it("does not take cost from a URL query parameter (#2906)", () => {
    const result = parseCrh3Body(body226, "2026-11-05T12:00:00+07:00");
    expect(result.cost).toBe("100 Baht for down down beer. We will have circle at the end of the run.");
    expect(result.cost).not.toContain("cid=");
  });

  it("leaves cost undefined when only a URL parameter contains 'Price' (#2906)", () => {
    const body = "Hare: Test\nhttps://www.agoda.com/accom?isShowMobileAppPrice=false&cid=1";
    expect(parseCrh3Body(body, "2026-11-05T12:00:00+07:00").cost).toBeUndefined();
  });

  it("reads the STARTING POINT label as location and keeps the following start-site map link (#2907)", () => {
    const result = parseCrh3Body(body226, "2026-11-05T12:00:00+07:00");
    expect(result.location).toBe("300m farther past Phayao Freshwater Fisheries Research.");
    // The first map link after the label is the start site, not the ON AFTER restaurant link.
    expect(result.locationUrl).toBe("https://maps.app.goo.gl/dBNoBYaEzpy77ppE6");
  });

  it("reads a label after prose words on the same line, and ends a value at the next label", () => {
    const r = parseCrh3Body(
      "Bring water. Hares: Bob and Jane Starting Location - Wat Huay\nPrice: 100 Baht ON ON ON: the pub",
      "2026-11-05T12:00:00+07:00",
    );
    expect(r.hares).toBe("Bob and Jane");
    expect(r.location).toBe("Wat Huay");
    expect(r.cost).toBe("100 Baht");
  });

  it("does not read a distance as a 4-digit time when a clock time is present", () => {
    const r = parseCrh3Body("Hare: T\nEARLY TIME - 1000m warm-up walk, 3 for 3:30 pm start", "2026-11-05T12:00:00+07:00");
    expect(r.startTime).toBe("15:30");
    expect(parseStartTime("start 1500m up the hill")).toBeUndefined();
  });

  it("keeps an address whole when the first period follows an abbreviation", () => {
    const loc = "Soi 5 Moo 3, Nang Lae Rd. Mueang district, behind the big temple, Chiang Rai province, Thailand";
    expect(parseCrh3Body(`Hare: T\nLocation: ${loc}`, "2026-11-05T12:00:00+07:00").location).toBe(loc);
  });

  it("parses a 4-digit 24h 'EARLY TIME – 1430 for 1500 start' as 15:00", () => {
    expect(parseCrh3Body(body226, "2026-11-05T12:00:00+07:00").startTime).toBe("15:00");
  });
});

describe("parseCrh3Post", () => {
  it("uses the post title verbatim as Event.title (#1119)", () => {
    const result = parseCrh3Post({
      title: "CRH3 #218 Saturday 15th February 2025",
      content: "<p>Hare: Iron Chef</p><p>Location: Mae Fah Luang</p>",
      url: "https://chiangraihhh.blogspot.com/2025/02/crh3-218.html",
      published: "2025-02-01T00:00:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.title).toBe("CRH3 #218 Saturday 15th February 2025");
      expect(result.event.runNumber).toBe(218);
    }
  });

  it("populates description, cost, startTime from emoji-bulleted body (#1118)", () => {
    const result = parseCrh3Post({
      title: "CRH3#220 Saturday 26 March",
      content: `🏃‍♂️Next Run #220🏃‍♀️
Saturday 28th Mar 26
▶️Hare: Pussy Rainbow
A to A flat trail - no hazards.
🕞EARLY TIME - 3 for 3:30 pm start.
💲Price - All attendees 100 Baht.`,
      url: "https://chiangraihhh.blogspot.com/2026/03/crh3220-saturday-26-march.html",
      published: "2026-03-22T18:07:00+07:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.title).toBe("CRH3#220 Saturday 26 March");
      expect(result.event.description).toBe("A to A flat trail - no hazards.");
      expect(result.event.startTime).toBe("15:30");
      expect(result.event.cost).toBe("All attendees 100 Baht.");
      expect(result.event.hares).toBe("Pussy Rainbow");
    }
  });

  it("resolves title-vs-body day conflict in favor of body (#1117)", () => {
    // Title: "Saturday 26 March" but March 26, 2026 is a Thursday.
    // Body: "Saturday 28th Mar 26" — actually a Saturday. Body wins.
    const result = parseCrh3Post({
      title: "CRH3#220 Saturday 26 March",
      content: `🏃‍♂️Next Run #220🏃‍♀️
Saturday 28th Mar 26 (This coming Saturday)
▶️Hare: Pussy Rainbow`,
      url: "https://chiangraihhh.blogspot.com/2026/03/crh3220-saturday-26-march.html",
      published: "2026-03-22T18:07:00+07:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.date).toBe("2026-03-28");
    }
  });

  it("uses the body's '🗓 Date -' line as the event date, not the publish date (#2161)", () => {
    // Stored Jun 13 (publish-week Saturday) before the fix; body says Jun 20.
    const result = parseCrh3Post({
      title: "CRH3 #222 Saturday 20 June",
      content: `🏃‍♂️Next Run  #222🏃‍♀️
🗓 Date - Saturday 20 June 26 (next Saturday)
▶️Hare: Get a Grip / Where's the paper
📍Starting Location -Happy City Golf
🕞EARLY TIME - 3 for 3:30 pm start.
💲Price - All attendees 250 Baht.`,
      url: "https://chiangraihhh.blogspot.com/2026/06/crh3-222-saturday-20-june.html",
      published: "2026-06-13T18:00:00+07:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.date).toBe("2026-06-20");
      expect(result.event.runNumber).toBe(222);
      expect(result.event.startTime).toBe("15:30");
    }
  });

  it("falls back to default startTime when body has no time line", () => {
    const result = parseCrh3Post({
      title: "CRH3 #218 Saturday 15th February 2025",
      content: "<p>Hare: Iron Chef</p>",
      url: "https://chiangraihhh.blogspot.com/2025/02/crh3-218.html",
      published: "2025-02-01T00:00:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.startTime).toBe("15:00");
    }
  });

  it("filters non-run posts", () => {
    const result = parseCrh3Post({
      title: "Happy Birthday to our GM!",
      content: "<p>Cheers!</p>",
      url: "https://chiangraihhh.blogspot.com/2025/01/happy.html",
      published: "2025-01-01T00:00:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not-run-post");
  });

  it("filters run-report posts that share an announcement's run number", () => {
    // "Memories of CRH3 #186" matches RUN_TITLE_RE but is a recap, not an
    // announcement. Skipping these prevents per-scrape parse errors when
    // the announcement is already in seenRuns.
    const result = parseCrh3Post({
      title: "Memories of CRH3 #186 Hared by Karl and attended by 20",
      content: "<p>What a great trail!</p>",
      url: "https://chiangraihhh.blogspot.com/2022/08/memories.html",
      published: "2022-08-26T00:00:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not-run-post");
  });

  it("does NOT filter announcements that happen to contain words like 'Photo' or 'Memory'", () => {
    // The recap filter is anchored to the start of the title and
    // requires a recap phrase like "Photos of" / "Memories of" — so
    // "CRH3 #230 Photo Run" is a real announcement, not a recap.
    const result = parseCrh3Post({
      title: "CRH3 #230 Photo Run Saturday 18 July 2026",
      content: "<p>Saturday 18th July 2026</p><p>Hare: Test</p>",
      url: "https://chiangraihhh.blogspot.com/2026/07/photo-run.html",
      published: "2026-07-10T00:00:00+07:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.runNumber).toBe(230);
      expect(result.event.title).toBe("CRH3 #230 Photo Run Saturday 18 July 2026");
    }
  });

  it("returns no-date when no date can be parsed", () => {
    const result = parseCrh3Post({
      title: "CRH3#220",
      content: "<p>Details to follow...</p>",
      url: "https://chiangraihhh.blogspot.com/2025/04/crh3-220.html",
      published: "2025-04-01T00:00:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("no-date");
  });
});
