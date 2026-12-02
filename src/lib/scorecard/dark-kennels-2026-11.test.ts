import { readFileSync } from "node:fs";
import path from "node:path";

import { DARK_EXTRA_2026_11, DARK_KENNELS_2026_11 } from "./dark-kennels-2026-11";

const DOC = readFileSync(path.join(process.cwd(), "docs/ops/dark-kennels-2026-11.md"), "utf8");

describe("WS5 dark-kennel list", () => {
  it("holds the 98 kennels frozen on 2 Dec 2026, once each", () => {
    const codes = DARK_KENNELS_2026_11.map((k) => k.code);
    expect(codes).toHaveLength(98);
    expect(new Set(codes).size).toBe(98);
    expect(DARK_KENNELS_2026_11.filter((k) => k.bucket === "no_source")).toHaveLength(29);
  });

  it("puts a batch on every prod write and nowhere else", () => {
    for (const k of [...DARK_KENNELS_2026_11, ...DARK_EXTRA_2026_11]) {
      const write = k.disposition === "STOPPED" || k.disposition === "LISTING_ONLY";
      expect(k.batch !== undefined, k.code).toBe(write);
    }
  });

  it("only marks listing-only a kennel with no run ever seen (the nightly refresh clears it otherwise)", () => {
    for (const k of DARK_KENNELS_2026_11.filter((r) => r.disposition === "LISTING_ONLY")) {
      expect(k.lastRealRun, k.code).toBeNull();
    }
  });

  it("gives source work an issue to land in", () => {
    for (const k of DARK_KENNELS_2026_11.filter((r) => r.disposition === "NEW_SOURCE")) {
      expect(k.issue, k.code).toBeGreaterThan(0);
    }
  });

  it("matches the doc: every kennel has one row there, with its disposition", () => {
    const label = { STOPPED: "Stopped", LISTING_ONLY: "Listing-only", FIX_SOURCE: "Fix source", NEW_SOURCE: "New source", NO_ACTION: "No action" };
    for (const k of [...DARK_KENNELS_2026_11, ...DARK_EXTRA_2026_11]) {
      const rows = DOC.split("\n").filter((line) => line.startsWith(`| \`${k.code}\` |`));
      expect(rows, k.code).toHaveLength(1);
      expect(rows[0], k.code).toContain(`| ${label[k.disposition]}${k.batch ? ` (batch ${k.batch})` : ""} |`);
    }
  });
});
