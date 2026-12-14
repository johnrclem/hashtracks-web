import { readFileSync } from "node:fs";
import path from "node:path";
import { parseNurembergDate, parseNurembergPage, splitHares } from "./nuremberg-hash";

// The live /run-info/ `content.rendered` from WP REST (2026-11-05).
const RENDERED = readFileSync(path.join(__dirname, "fixtures/nuremberg-hash-run-info-2026-11-05.html.fixture"), "utf-8");

describe("parseNurembergDate", () => {
  it.each([
    ["Saturday 10th October 2026", "2026-10-10"],
    ["Saturday 31th October 2026", "2026-10-31"],
    ["January 17th, 2026 (Saturday)", "2026-01-17"],
    ["July 11th 2026 (Saturday)", "2026-07-11"],
    ["July 25-27th 2025 (Friday-Sunday)", "2025-07-25"],
    ["December 19+20th 2025 (Saturday)", "2025-12-19"],
  ])("%s → %s", (input, expected) => {
    expect(parseNurembergDate(input)).toBe(expected);
  });
  it("rejects month-only rows", () => {
    expect(parseNurembergDate("January")).toBeNull();
  });
});

describe("splitHares", () => {
  it("splits on + and &", () => {
    expect(splitHares("Squeeze It + MFT")).toBe("MFT, Squeeze It");
    expect(splitHares("TBA")).toBeUndefined();
  });
});

describe("parseNurembergPage", () => {
  const { events } = parseNurembergPage(RENDERED);
  const on = (date: string) => events.find((e) => e.date === date);

  it("uses the detail block for the next run", () => {
    expect(on("2026-10-10")).toMatchObject({
      kennelTags: ["nh3-de"],
      runNumber: 102,
      title: "The double Hare r*n (co-r*n with Munich MH3)",
      hares: "MFT, Squeeze It",
      startTime: "14:00",
      location: "Ingolstadt",
      locationUrl: "https://maps.app.goo.gl/cymtinofEcmof1tSA",
    });
  });

  it("keeps a TBA maps link out of locationUrl", () => {
    expect(on("2026-10-31")).toMatchObject({ runNumber: 103, title: "Halloween r*n", location: "Nürnberg", locationUrl: undefined });
  });

  it("adds hareline-only rows and skips cancelled ones", () => {
    expect(on("2026-12-12")).toMatchObject({ title: "X-mas r*n", location: "Nürnberg", hares: undefined });
    expect(on("2026-12-12")?.runNumber).toBeUndefined();
    expect(on("2026-11-28")).toMatchObject({ location: undefined, hares: undefined });
    expect(on("2026-01-17")).toBeUndefined();
  });

  it("reports the cancelled row, but not the unscheduled month", () => {
    expect(parseNurembergPage(RENDERED).cancelledRuns).toEqual([
      { date: "2026-01-17", kennelTags: ["nh3-de"], onlyRunThatDay: true },
    ]);
  });

  describe("a run with a detail block", () => {
    const detail = (date: string, title: string) =>
      `<table><tr><td>Number:</td><td>NH3 Run #108 – ${title}</td></tr><tr><td>Date:</td><td>${date}</td></tr><tr><td>Time:</td><td>14:00</td></tr></table>`;
    const hareline = (...rows: string[]) => `<table><tr><td>Date</td><td>HARE</td><td>LOCATION</td></tr>${rows.join("")}</table>`;
    const off = { date: "2027-01-16", kennelTags: ["nh3-de"], runNumber: 108, startTime: "14:00", onlyRunThatDay: true };

    it("is cancelled when the hareline cancels its date", () => {
      const page = parseNurembergPage(
        detail("Saturday 16th January 2027", "Snow r*n")
        + hareline("<tr><td>January 16th, 2027 (Saturday)</td><td>Cancelled</td><td>Cancelled</td></tr>"),
      );
      expect(page.events).toEqual([]);
      expect(page.cancelledRuns).toEqual([{ ...off, title: "Snow r*n" }]);
    });

    it("is cancelled when its own block says so, and the hareline row goes with it", () => {
      const page = parseNurembergPage(
        detail("Saturday 16th January 2027", "CANCELLED")
        + hareline("<tr><td>January 16th, 2027 (Saturday)</td><td>MFT</td><td>Fürth</td></tr>"),
      );
      expect(page.events).toEqual([]);
      expect(page.cancelledRuns).toEqual([{ ...off, title: "CANCELLED" }]);
    });

    const row = (day: number, hare: string, place: string) =>
      `<tr><td>January ${day}th, 2027</td><td>${hare}</td><td>${place}</td></tr>`;
    const dates = (html: string) => {
      const page = parseNurembergPage(html);
      return [page.events.map((e) => e.date), page.cancelledRuns.map((r) => r.date)];
    };

    it.each(["#108 CANCELLED", "#108 - CANCELLED", "#108 – Snow r*n (CANCELLED)", "#108 – Cancelled due to snow"])(
      "is cancelled when its number reads %s",
      (number) => {
        expect(dates(detail("Saturday 16th January 2027", "x").replace("#108 – x", number))).toEqual([[], ["2027-01-16"]]);
      },
    );

    it("stays on when its theme or venue only starts with the word", () => {
      const block = detail("Saturday 16th January 2027", "Cancelled Flights r*n")
        .replace("</table>", "<tr><td>Venue:</td><td>Cancelled booking! New venue: Fürth</td></tr></table>");
      expect(dates(block)).toEqual([["2027-01-16"], []]);
    });

    it("leaves a run moved to the next day on when the old block is called off", () => {
      const moved = hareline(row(16, "Cancelled", "Cancelled"), row(17, "MFT", "Fürth"));
      for (const title of ["Snow r*n", "CANCELLED"]) {
        expect(dates(detail("Saturday 16th January 2027", title) + moved)).toEqual([["2027-01-17"], ["2027-01-16"]]);
      }
    });

    it("stays on when the same date is listed again, as a row or as a block", () => {
      expect(dates(hareline(row(16, "Cancelled", "Cancelled"), row(16, "MFT", "Fürth")))).toEqual([["2027-01-16"], []]);
      const page = parseNurembergPage(
        detail("Saturday 16th January 2027", "CANCELLED")
        + detail("Saturday 16th January 2027", "New r*n").replace("#108", "#109"),
      );
      expect(page.events.map((e) => e.runNumber)).toEqual([109]);
      expect(page.cancelledRuns).toEqual([]);
    });

    it("stays on when only a neighbouring date is cancelled", () => {
      const page = parseNurembergPage(
        detail("Sunday 17th January 2027", "Snow r*n")
        + hareline("<tr><td>January 16th, 2027 (Saturday)</td><td>Cancelled</td><td>Cancelled</td></tr>"),
      );
      expect(page.events.map((e) => e.date)).toEqual(["2027-01-17"]);
      expect(page.cancelledRuns.map((r) => r.date)).toEqual(["2027-01-16"]);
    });
  });

  it("lets a detail block replace a nearby weekend hareline row", () => {
    expect(on("2025-12-19")).toBeUndefined();
    expect(on("2025-12-20")?.runNumber).toBe(91);
  });

  it("emits one event per date", () => {
    expect(new Set(events.map((e) => e.date)).size).toBe(events.length);
  });
});
