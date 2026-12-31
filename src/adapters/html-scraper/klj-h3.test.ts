import { cleanKljTitle, parseKljBody, parseKljPost } from "./klj-h3";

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
  it.each([
    ["KLJHHH run #425: Sunday 2nd October 2016", undefined],
    ["KLJHHH run #426 – November 6 2016 – Halloween run!", "Halloween run!"],
    ["Run #430. Back to Bundoora on the 5th March", "Back to Bundoora on the 5th March"],
    ["Run #446: Sunday 1st July 2017 Kerling Hot Spring nr KKB", "Kerling Hot Spring nr KKB"],
  ])("strips the prefix of %s", (typed, title) => expect(cleanKljTitle(typed)).toBe(title));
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

describe("run dates (#4249)", () => {
  const parse = (title: string, published: string, dateLine?: string) => {
    const content = dateLine ? `<p>Date: ${dateLine}</p>` : "<p>See you there</p>";
    const result = parseKljPost({ title, content, url: "https://www.kljhhh.org/x/", date: `${published}T10:00:00` });
    return result.ok ? result.event : undefined;
  };

  it.each([
    // The date isn't right behind the run number.
    ["KLJHHH run #425: Sunday 2nd October 2016", "2016-09-29", undefined, "2016-10-02"],
    ["KLJHHH run #426 – November 6 2016 – Halloween run!", "2016-09-30", undefined, "2016-11-06"],
    ["Run #430. Back to Bundoora on the 5th March", "2017-02-18", undefined, "2017-03-05"],
    ["Run #438 – BOO! Its the Halloween run! 5th November @ Bundoora", "2017-10-25", undefined, "2017-11-05"],
    // No year: the next such date after the post was published, not after today.
    ["Run #466, 1st March 2020 @ Serendah Recreational Waterfall", "2020-02-25", "Sunday 1st March", "2020-03-01"],
    ["Run # 531, 1st November – Halloween @ TBD", "2026-01-15", undefined, "2026-11-01"],
    ["Run # 533, 2nd January @ Batangsi", "2026-12-07", undefined, "2027-01-02"],
    // The year is a typo, and the weekday tells.
    ["Run #446: Sunday 1st July 2017 Kerling Hot Spring nr KKB", "2018-06-14", undefined, "2018-07-01"],
    ["Run #464, 12th January 2019 @ Kem Rimba Tamu", "2019-12-10", "Sunday 12th January", "2020-01-12"],
    ["Run #463, 8th December 2019 – Christmas Party", "2019-11-27", "Sunday 8th December, 2018", "2019-12-08"],
    ["Run #463, 8th December 2019 – Christmas Party", "2023-11-05", "Sunday 8th December, 2018", "2019-12-08"],
    ["Run # 540, 5th Sept 2027 – Theme", "2027-08-01", undefined, "2027-09-05"],
    ["Run # 540 – November 7 2027 – Halloween, not 31st October", "2027-08-01", undefined, "2027-11-07"],
    ["Run # 540 @ Ulu Rening", "2027-07-01", "1st of August 2027", "2027-08-01"],
    ["Run # 540 @ Ulu Rening", "2027-07-01", "Sunday, 01/08/2027", "2027-08-01"],
    ["Run # 540, 1st August 2027 – Theme", "2027-07-01", "Sunday, 08/08/2027", "2027-08-08"],
    ["Run # 540, 1st August 2027 – Theme", "2027-07-01", "08/08/2027", "2027-08-08"],
    // Posted the day after the run.
    ["Run # 540 @ Ulu Rening", "2027-08-02", "Sunday 1st August", "2027-08-01"],
    // The body corrects the title; a weekday that fits no reading changes nothing.
    ["Run # 532, 6th December 2026 – Christmas Party", "2025-12-08", "Sunday 13th December, 2026", "2026-12-13"],
    ["Run # 532, 6th December 2026 – Christmas Party", "2025-12-08", "Friday 6th December, 2026", "2026-12-06"],
  ])("%s (posted %s, date line %s) is on %s", (title, published, dateLine, date) => {
    expect(parse(title, published, dateLine)?.date).toBe(date);
  });

  it.each(["Run #428 Routes taken", "Run #467, Nambi Estate, near Rasa", "Run #468, 31st February 2020"])(
    "finds no date in %s",
    (title) => expect(parse(title, "2017-01-10")).toBeUndefined(),
  );

  it.each([
    ["Run # 540, 1st August 2027 – Christmas Party - CANCELLED", "Christmas Party - CANCELLED", true],
    ["Run # 540, 1st August 2027 – CANCELLED", "CANCELLED", true],
    ["Run # 540 CANCELLED - now back on, 1st August 2027", "now back on, 1st August 2027", undefined],
    ["Run # 540 CANCELLED/POSTPONED to 8th August 2027", "/POSTPONED to 8th August 2027", undefined],
  ])("%s: only a run that is off is marked", (typed, title, calledOff) => {
    const event = parse(typed, "2027-07-01");
    expect(event?.title).toBe(title);
    expect(event?.calledOff).toBe(calledOff);
  });

  it.each([["3pm (please be there early)", "15:00"], ["1:30 pm", "13:30"], ["12 pm", "12:00"]])(
    "reads a start typed as \"Run starts: %s\"",
    (typed, time) => expect(parseKljBody(`<p>Run starts: ${typed}</p>`).startTime).toBe(time),
  );

  it("marks a run called off in the title, also when the word is glued to the date (#4251)", () => {
    const title = "Run # 471 CANCELED10th January @ Bukit Tinggi / Janda Baik";
    expect(parse(title, "2021-01-05", "Sunday 10th January, 2021")).toMatchObject({
      date: "2021-01-10", runNumber: 471, title: "Run #471 - CANCELLED", calledOff: true,
    });
    expect(parse("Run # 532, 6th December 2026 – Christmas Party", "2025-12-08")).not.toHaveProperty("calledOff");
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
    expect(parsed.dateText).toBe("Sunday 1st November, 2026");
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
    expect(parsed.dateText).toBe("Sunday 1st November, 2026");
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
