import { cleanKljTitle, parseKljBody, parseKljTitleDate, parseKljPost } from "./klj-h3";

describe("cleanKljTitle", () => {
  it("strips Run # + date prefix", () => {
    expect(cleanKljTitle("Run # 532, 6th December 2026 – Christmas Party")).toBe(
      "Christmas Party",
    );
  });
  it("strips trailing '@ TBD' placeholder venue (#1442 Shape B)", () => {
    // Source: "Run # 531, 1st November – Halloween @ TBD"
    // Without the strip, the venue placeholder leaks into the title.
    expect(cleanKljTitle("Run # 531, 1st November &#8211; Halloween @ TBD")).toBe(
      "Halloween",
    );
  });
  it.each(["TBD", "TBA", "TBC", "tbd"])(
    "strips trailing '@ %s' regardless of case",
    (placeholder) => {
      expect(
        cleanKljTitle(`Run # 531, 1st November – Halloween @ ${placeholder}`),
      ).toBe("Halloween");
    },
  );
  it("strips inline font tags", () => {
    expect(
      cleanKljTitle('<font color="red">Run # 532, 6th December 2026 – Christmas Party</font>'),
    ).toBe("Christmas Party");
  });
  it("leaves titles without a run prefix alone", () => {
    expect(cleanKljTitle("Welcome to KLJ H3")).toBe("Welcome to KLJ H3");
  });
  it("returns undefined when trailer is just '@ <venue>' (#1442 Shape A)", () => {
    // The merge pipeline treats "Run #N" as a stale-default placeholder, so
    // returning it just makes the kennel page show "KLJ H3 — Run #N". Return
    // undefined instead — merge synthesizes a friendly default with location.
    expect(cleanKljTitle("Run # 526, 7th June @ Nambee estate, near Rasa")).toBeUndefined();
  });
  it("returns undefined when trailer is '@ TBD' (Shape A with placeholder venue)", () => {
    expect(cleanKljTitle("Run # 527, 5th July @ TBD")).toBeUndefined();
  });
  it("returns undefined when trailer is just a venue (no @ separator)", () => {
    expect(cleanKljTitle("Run # 527, 5th July near KL")).toBeUndefined();
  });
  it("returns undefined when title is bare run number without trailer", () => {
    expect(cleanKljTitle("Run # 528")).toBeUndefined();
  });
  it("preserves themed titles that legitimately start with 'near' (PR #1236 review)", () => {
    // "near" alone isn't a venue marker — only "near <CapitalizedPlace>" is.
    expect(cleanKljTitle("Run # 530, 6th October – Near Death Experience")).toBe(
      "Near Death Experience",
    );
  });
});

describe("parseKljTitleDate", () => {
  it("infers year from publish date when title omits it", () => {
    expect(
      parseKljTitleDate("Run # 531, 1st November – Halloween @ TBD", "2026-01-15T00:00:00Z"),
    ).toBe("2026-11-01");
  });
  it("respects an explicit year in the title", () => {
    expect(
      parseKljTitleDate("Run # 532, 6th December 2026 – Christmas Party", "2025-12-08T00:00:00Z"),
    ).toBe("2026-12-06");
  });
  it("returns null without a date token", () => {
    expect(parseKljTitleDate("Welcome to KLJ", "2026-01-01T00:00:00Z")).toBeNull();
  });
});

describe("parseKljBody", () => {
  const body = `
    <p>Fun times ahead!</p>
    <p>Run-site: Somewhere Nice</p>
    <p>Travel Time: about an hour</p>
    <p>Date: Sunday 1st November, 2026</p>
    <p>Hares: Alice &amp; Bob</p>
    <p>Co-Hares: Charlie</p>
    <p>Registration: 1:20 onwards</p>
    <p>Run Starts at: 2:00 pm</p>
  `;
  it("extracts all labeled fields", () => {
    const parsed = parseKljBody(body);
    expect(parsed.runSite).toBe("Somewhere Nice");
    expect(parsed.travelTime).toBe("about an hour");
    expect(parsed.date).toBe("2026-11-01");
    expect(parsed.hares).toBe("Alice & Bob");
    expect(parsed.coHares).toBe("Charlie");
    expect(parsed.registration).toBe("1:20 onwards");
    expect(parsed.startTime).toBe("14:00");
  });

  it("drops placeholder fields (TBD)", () => {
    const tbd = `<p>Run-site: TBD</p><p>Hares: TBD</p><p>Date: Sunday 1st November, 2026</p>`;
    const parsed = parseKljBody(tbd);
    expect(parsed.runSite).toBeUndefined();
    expect(parsed.hares).toBeUndefined();
    expect(parsed.date).toBe("2026-11-01");
  });

  it("strips leading 'probably' qualifier from runSite + flags as tentative (#1213)", () => {
    const html = `<p>Run-site: probably Nambee estate</p>
<p>Date: Sunday 1st November, 2026</p>`;
    const parsed = parseKljBody(html);
    expect(parsed.runSite).toBe("Nambee estate");
    expect(parsed.runSiteHedge).toMatch(/^probably /i);
  });

  it("does not flag tentative when runSite has no 'probably' prefix", () => {
    const html = `<p>Run-site: Nambee estate</p>
<p>Date: Sunday 1st November, 2026</p>`;
    const parsed = parseKljBody(html);
    expect(parsed.runSite).toBe("Nambee estate");
    expect(parsed.runSiteHedge).toBeUndefined();
  });

  it("leaves runSiteHedge undefined when runSite is missing", () => {
    const parsed = parseKljBody(`<p>Date: Sunday 1st November, 2026</p>`);
    expect(parsed.runSite).toBeUndefined();
    expect(parsed.runSiteHedge).toBeUndefined();
  });

  it("handles empty body", () => {
    expect(parseKljBody("")).toEqual({});
  });
});

describe("KLJ write-up and directions (#4254)", () => {
  // Shape of a real post; the contact and bank details are made up.
  const CONTENT = `<p>Happy New Year!</p>
<!-- <p>Call Someone on 012-345 6789</p><h2>Directions</h2><p>Old road</p> -->
<p>Run-site: Sungei Batangsi, probably (waiting for hares to confirm)<br />
Travel Time: probably about an hour<br />
Date: Sunday 10th January, 2027<br />
Hares: A family<br />
Registration: 1:00 onwards<br />
Run Starts at: 2:00 pm</p>
<p>As usual, we will have hot-dogs after the run.</p>
<p>Questions? Mail someone@example.org</p>
<h2>Registration &#038; Membership Renewal</h2>
<p>Bank transfer to account number 1234567890.</p>
<h3>How to pay</h3>
<p>Ask the treasurer.</p>
<h2>Directions</h2>
<p>Coordinates: 3.016235, 101.875244</p>
<p>&nbsp;</p>
<p>After 8.1km turn right and cross the bridge.<br />
After 8.3km turn left.</p>`;
  const parse = (content: string) => {
    const result = parseKljPost({ title: "Run # 533, 10th January @ Batangsi", content, url: "u", date: "2026-12-14T00:00:00" });
    if (!result.ok) throw new Error(result.reason);
    return result.event;
  };

  it("keeps the travel time, write-up and directions, and leaves out sign-in, payment, contacts and comments", () => {
    expect(parse(CONTENT).description?.split("\n")).toEqual([
      "Run-site: Sungei Batangsi, probably (waiting for hares to confirm)",
      "Travel Time: probably about an hour",
      "Registration: 1:00 onwards",
      "Happy New Year!",
      "As usual, we will have hot-dogs after the run.",
      "Directions:",
      "Coordinates: 3.016235, 101.875244",
      "After 8.1km turn right and cross the bridge.",
      "After 8.3km turn left.",
    ]);
  });

  it("takes the venue without its hedge and the pin from the stated coordinates", () => {
    expect(parse(CONTENT)).toMatchObject({ location: "Sungei Batangsi", latitude: 3.016235, longitude: 101.875244 });
  });

  it.each([
    "Transfer the money to our bank account", "Account name: A Society", "Maybank 5140 1234 5678", "Maybank 5140-12-345678", "Maybank 1234567", "Acc no. 1234567", "Tel: 772 81234", "Call 03.7728.1234",
    "Call Bob on 03-7728 1234", "WhatsApp 012-345 6789",
  ])("leaves out %j", (line) => {
    expect(parse(`<p>Date: Sunday 10th January, 2027</p><p>${line}</p><p>Bring a torch.</p>`).description).toBe("Bring a torch.");
  });

  it.each([
    "Meet at the river bank car park", "On account of rain, bring boots", "Season 2025-2026 opener", "River bank 2 km",
  ])("keeps %j", (line) => {
    expect(parse(`<p>Date: Sunday 10th January, 2027</p><p>${line}</p>`).description).toBe(line);
  });

  it("keeps directions written under the registration heading", () => {
    const html = "<p>Date: Sunday 10th January, 2027</p><h2>Registration</h2><p>Sign up.</p><h3>Directions</h3><p>Turn left.</p><h3>How to pay</h3><p>See Ahmad.</p>";
    expect(parse(html).description).toBe("Directions:\nTurn left.");
  });

  it("reads a full-precision pin", () => {
    const event = parse("<p>Date: Sunday 10th January, 2027</p><h2>Directions</h2><p>Coordinates: 3.01623512, 101.87524412</p>");
    expect(event).toMatchObject({ latitude: 3.01623512, longitude: 101.87524412, description: "Directions:\nCoordinates: 3.01623512, 101.87524412" });
  });

  it("drops an empty Directions section and leaves the pin alone", () => {
    const event = parse("<p>Run-site: TBD<br />Date: Sunday 10th January, 2027</p><h2>Directions</h2><p>TBD</p><p>On On!</p>");
    expect(event.description).toBe("On On!");
    expect(event.latitude).toBeUndefined();
  });
});
