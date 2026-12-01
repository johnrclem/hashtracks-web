import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BADGE_HEIGHT,
  BADGE_PNG_PATH,
  BADGE_SVG_PATH,
  BADGE_WIDTH,
  OUTREACH_CAMPAIGN,
  badgeSnippetHtml,
  kennelOutreachUrl,
} from "./outreach";

describe("kennelOutreachUrl", () => {
  it("tags the production kennel page with the outreach campaign and the kennel slug", () => {
    const url = new URL(kennelOutreachUrl("nych3", "link"));
    expect(url.origin).toBe("https://www.hashtracks.xyz");
    expect(url.pathname).toBe("/kennels/nych3");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      utm_source: "kennel",
      utm_medium: "link",
      utm_campaign: "outreach-2026-12",
      utm_content: "nych3",
    });
  });

  it("keeps the campaign the WS8 visitor query counts", () => {
    // docs/growth/2026-11-diagnostic.md §2.3 matches this value literally.
    expect(OUTREACH_CAMPAIGN).toBe("outreach-2026-12");
  });

  it("names the surface in utm_medium and honours a base URL", () => {
    const url = new URL(kennelOutreachUrl("bos-moon", "share", "http://localhost:3000"));
    expect(url.href).toBe(
      "http://localhost:3000/kennels/bos-moon?utm_source=kennel&utm_medium=share&utm_campaign=outreach-2026-12&utm_content=bos-moon",
    );
  });
});

describe("badgeSnippetHtml", () => {
  const html = badgeSnippetHtml("nych3");

  it("links the badge image to the badge-tagged kennel page, with entities escaped", () => {
    expect(html).toBe(
      '<a href="https://www.hashtracks.xyz/kennels/nych3?utm_source=kennel&amp;utm_medium=badge&amp;utm_campaign=outreach-2026-12&amp;utm_content=nych3" target="_blank" rel="noopener">' +
        '<img src="https://www.hashtracks.xyz/badge/find-our-runs.svg" alt="Find our runs on HashTracks" width="152" height="44">' +
        "</a>",
    );
  });

  it("keeps the referrer and lets the link be followed", () => {
    expect(html).not.toMatch(/noreferrer|nofollow/);
  });
});

describe("badge files", () => {
  const publicPath = (p: string) => join(process.cwd(), "public", p);

  it("ship an SVG whose size matches the snippet", () => {
    const svg = readFileSync(publicPath(BADGE_SVG_PATH), "utf8");
    expect(svg).toContain(`width="${BADGE_WIDTH}" height="${BADGE_HEIGHT}"`);
    // An <img>-loaded SVG can't fetch anything; keep it self-contained.
    expect(svg).not.toMatch(/<(script|image|foreignObject)\b|@import|url\(/i);
  });

  it("ship a 2x PNG for sites that don't take SVG", () => {
    const png = readFileSync(publicPath(BADGE_PNG_PATH));
    expect(png.readUInt32BE(16)).toBe(BADGE_WIDTH * 2);
    expect(png.readUInt32BE(20)).toBe(BADGE_HEIGHT * 2);
  });
});
