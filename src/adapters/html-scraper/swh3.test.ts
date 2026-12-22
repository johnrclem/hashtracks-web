import { describe, it, expect, vi, afterEach } from "vitest";
import { parseSWH3Title, parseSWH3Time, parseSWH3Body, cleanTrailingPunct, SWH3Adapter, trimProseAfterZip, foldSameRunPosts } from "./swh3";

describe("trimProseAfterZip (#2680)", () => {
  it("drops directions/phone prose after the ZIP", () => {
    const raw = "7700 Perry Creek Rd, Raleigh, NC 27616 also known as the WRAL Soccer Park. More specifically: There's only one way into the Park. Or call GS: 201 655-2630.";
    expect(trimProseAfterZip(raw)).toBe("7700 Perry Creek Rd, Raleigh, NC 27616");
  });
  it("handles ZIP+4 and trims a phone-only tail", () => {
    expect(trimProseAfterZip("100 Main St, Cary, NC 27513-1234 Or call GS: 201 655-2630 for the gate")).toBe(
      "100 Main St, Cary, NC 27513-1234",
    );
  });
  it("keeps short suffixes and ZIP-less locations unchanged", () => {
    expect(trimProseAfterZip("Pullen Park, Raleigh, NC 27607 (shelter 2)")).toBe("Pullen Park, Raleigh, NC 27607 (shelter 2)");
    expect(trimProseAfterZip("Lake Johnson Park")).toBe("Lake Johnson Park");
  });
  it("is applied by parseSWH3Body", () => {
    const html = "<p>Where: 7700 Perry Creek Rd, Raleigh, NC 27616 also known as the WRAL Soccer Park. Or call GS: 201 655-2630.</p>";
    expect(parseSWH3Body(html).location).toBe("7700 Perry Creek Rd, Raleigh, NC 27616");
  });
});
import { safeFetch } from "../safe-fetch";
import type { Source } from "@/generated/prisma/client";

vi.mock("../safe-fetch", () => ({ safeFetch: vi.fn() }));

describe("foldSameRunPosts (#3523)", () => {
  const trail = {
    date: "2026-12-12", kennelTags: ["swh3"], runNumber: 1823, title: "SWH3 #1823",
    hares: "Comfort and Frau Farter", startTime: "13:30",
    location: "Forest Ridge Park: 2100 Old North Carolina 98 HWY, Wake Forest NC",
    sourceUrl: "https://swh3.wordpress.com/2026/12/09/swh3-1823-saturday-dec-12/",
  };
  const party = {
    date: "2026-12-12", kennelTags: ["swh3"], runNumber: 1823, title: "SWH3 #1823",
    startTime: "16:00", location: "3120 Queensland Rd, Raleigh",
    sourceUrl: "https://swh3.wordpress.com/2026/12/09/swh3-1823-saturday-dec-11/",
  };

  it("keeps the trail post and adds the party post's time and place", () => {
    for (const input of [[trail, party], [party, trail]]) {
      const out = foldSameRunPosts(input);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ hares: trail.hares, startTime: "13:30", location: trail.location, sourceUrl: trail.sourceUrl });
      expect(out[0].description).toBe("Also posted for this date: from 16:00 at 3120 Queensland Rd, Raleigh");
    }
  });

  it("leaves posts for different dates or runs alone", () => {
    const next = { ...party, date: "2026-12-20", runNumber: 1824 };
    expect(foldSameRunPosts([trail, next])).toEqual([trail, next]);
  });

  it("leaves two unnumbered posts on one date alone", () => {
    const a = { ...trail, runNumber: undefined };
    const b = { ...party, runNumber: undefined };
    expect(foldSameRunPosts([a, b])).toEqual([a, b]);
  });

  it("with no hares or start time on either post, keeps the first by URL and notes the other's place", () => {
    const a = { ...trail, hares: undefined, startTime: undefined };
    const b = { ...party, startTime: undefined };
    const [out] = foldSameRunPosts([b, a]);
    // "…dec-11/" sorts before "…dec-12/", so the party post's URL wins the tie.
    expect(out.sourceUrl).toBe(party.sourceUrl);
    expect(out.description).toBe(`Also posted for this date: at ${trail.location}`);
  });

  it("without hares on either post, keeps the earlier start", () => {
    const early = { ...trail, hares: undefined, description: "Theme" };
    const [out] = foldSameRunPosts([party, early]);
    expect(out.startTime).toBe("13:30");
    expect(out.description).toBe("Theme\nAlso posted for this date: from 16:00 at 3120 Queensland Rd, Raleigh");
  });
});

describe("cleanTrailingPunct (#1647)", () => {
  it("strips trailing dash from 'SWH3 #1792-'", () => {
    expect(cleanTrailingPunct("SWH3 #1792-")).toBe("SWH3 #1792");
  });

  it("strips trailing comma + spaces", () => {
    expect(cleanTrailingPunct("SWH3 #1782, ")).toBe("SWH3 #1782");
  });

  it("strips trailing colon", () => {
    expect(cleanTrailingPunct("Trail Name:")).toBe("Trail Name");
  });

  it("returns undefined for empty string", () => {
    expect(cleanTrailingPunct("")).toBeUndefined();
  });

  it("returns undefined when input is only punctuation", () => {
    expect(cleanTrailingPunct(" - ")).toBeUndefined();
  });

  it("preserves clean titles unchanged", () => {
    expect(cleanTrailingPunct("Crispy Creamer Invasion")).toBe("Crispy Creamer Invasion");
  });
});

describe("parseSWH3Title", () => {
  it("extracts run number and date from standard format", () => {
    const result = parseSWH3Title("SWH3 #1782- Saturday, March 14", "2026-03-09T17:00:00");
    expect(result.runNumber).toBe(1782);
    expect(result.date).toBe("2026-03-14");
  });

  it("handles comma separator", () => {
    const result = parseSWH3Title("SWH3 #1781, Saturday, March 7", "2026-03-09T17:00:00");
    expect(result.runNumber).toBe(1781);
    expect(result.date).toBe("2026-03-07");
  });

  it("handles abbreviated month with period", () => {
    const result = parseSWH3Title("SWH3 #1780, Saturday, Feb. 28", "2026-03-09T17:00:00");
    expect(result.runNumber).toBe(1780);
    expect(result.date).toBe("2026-02-28");
  });

  it("handles 'Trail' in title", () => {
    const result = parseSWH3Title("SWH3 Trail #1779, Sunday, Feb. 22", "2026-03-09T17:00:00");
    expect(result.runNumber).toBe(1779);
    expect(result.date).toBe("2026-02-22");
  });

  it("handles uppercase day name", () => {
    const result = parseSWH3Title("SWH3 #1774, SUNDAY Jan. 18", "2026-03-09T17:00:00");
    expect(result.runNumber).toBe(1774);
    expect(result.date).toBe("2026-01-18");
  });

  it("returns undefined date when no date in title", () => {
    const result = parseSWH3Title("SWH3 #1782 Special Event", "2026-03-09T17:00:00");
    expect(result.runNumber).toBe(1782);
    expect(result.date).toBeUndefined();
  });

  it("returns undefined runNumber when no # in title", () => {
    const result = parseSWH3Title("SWH3 Saturday, March 14", "2026-03-09T17:00:00");
    expect(result.runNumber).toBeUndefined();
  });
});

describe("parseSWH3Time — four digits without a colon (#3971)", () => {
  it.each([
    ["Meet 1403, Pack off 1436", "14:36"],
    ["Meet at 1400", "14:00"],
    ["Sunday, 20 December 2026", undefined],
    ["Sunday, 20 December 2026, meet 1400", "14:00"],
    ["Meet up at Forest Ridge Park: 2100 Old North Carolina 98 HWY", undefined],
  ])("%s → %s", (text, expected) => {
    expect(parseSWH3Time(text)).toBe(expected);
  });
});

describe("parseSWH3Body", () => {
  it("ignores the Next Week's Hare line (#3523)", () => {
    const html = `
      <p><strong>Time:</strong> Meet at 2:00 for a 2:30 start</p>
      <p><strong>Where:</strong> 100 Main St, Raleigh, NC 27601</p>
      <p><strong>Next Week's Hare:</strong> Some Hasher on Sunday, Dec. 20</p>
    `;
    expect(parseSWH3Body(html).hares).toBeUndefined();
    expect(parseSWH3Body(html.replace("Next Week's Hare", "Next Week’s Hare")).hares).toBeUndefined();
  });

  it("keeps the trail's own Hares line next to a Next Week's Hare line", () => {
    const html = `
      <p><strong>Hares:</strong> Comfort and Tight Lips</p>
      <p><strong>Next Week's Hare:</strong> Some Hasher</p>
    `;
    expect(parseSWH3Body(html).hares).toBe("Comfort and Tight Lips");
  });

  it("extracts fields from <strong> labeled pattern", () => {
    const html = `
      <p class="wp-block-paragraph"><strong>What's da Word?</strong> Durham Trail with Creek Week Prelube!</p>
      <p class="wp-block-paragraph"><strong>Time: </strong>Meet at 2:00 for a 2:30 start for the hash</p>
      <p class="wp-block-paragraph"><strong>Where:</strong> Park at 2510 Meridian Parkway, Durham for the hash</p>
      <p class="wp-block-paragraph"><strong>Hares: </strong>Comfort and Tight Lips</p>
    `;
    const result = parseSWH3Body(html);
    expect(result.startTime).toBe("14:30");
    expect(result.location).toBe("Park at 2510 Meridian Parkway, Durham");
    expect(result.hares).toBe("Comfort and Tight Lips");
    expect(result.trailName).toBe("Durham Trail with Creek Week Prelube!");
  });

  it("extracts fields from plain text pattern", () => {
    const html = `
      <p class="wp-block-paragraph">What's da Word? Crispy Creamer Invasion: Dough or Die</p>
      <p class="wp-block-paragraph">Where: Quarry at Grant Park in Winston Salem</p>
      <p class="wp-block-paragraph">When: 1 PM</p>
    `;
    const result = parseSWH3Body(html);
    expect(result.startTime).toBe("13:00");
    expect(result.location).toBe("Quarry at Grant Park in Winston Salem");
    expect(result.trailName).toBe("Crispy Creamer Invasion: Dough or Die");
  });

  it("extracts hares with 'The Hares:' label", () => {
    const html = `
      <p class="wp-block-paragraph">When: Feb 28th, 2026 @ 2pm</p>
      <p class="wp-block-paragraph">Where: Meet @ Fred Fletcher Park, 820 Clay Street, Raleigh</p>
      <p class="wp-block-paragraph">The Hares: Bukkake and The Beast, Pukey McPuke Face</p>
    `;
    const result = parseSWH3Body(html);
    expect(result.hares).toBe("Bukkake and The Beast, Pukey McPuke Face");
    expect(result.location).toContain("Fred Fletcher Park");
  });

  it("extracts on-after", () => {
    const html = `
      <p>Where: Some Park</p>
      <p>Hares: Runner McRunface</p>
      <p>On-After: Lynwood Grill</p>
    `;
    const result = parseSWH3Body(html);
    expect(result.onAfter).toBe("Lynwood Grill");
  });

  it("handles Hare(s): variant", () => {
    const html = `
      <p>Hare(s): Dicktaphone and mystery co-hare</p>
      <p>Time: 2 pm gather, 2:30 pack off!</p>
    `;
    const result = parseSWH3Body(html);
    expect(result.hares).toBe("Dicktaphone and mystery co-hare");
    expect(result.startTime).toBe("14:30");
  });

  it("strips jp-relatedposts section", () => {
    const html = `
      <p>Hares: Good Hare</p>
      <div id="jp-relatedposts" class="jp-relatedposts">
        <p>SWH3 #1700- Saturday, January 10</p>
      </div>
    `;
    const result = parseSWH3Body(html);
    expect(result.hares).toBe("Good Hare");
  });

  it("returns undefined for missing fields", () => {
    const html = `<p>Just some random text without labels</p>`;
    const result = parseSWH3Body(html);
    expect(result.startTime).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.hares).toBeUndefined();
  });

  it("captures the raw When: text as whenText (#2667 title-date fallback source)", () => {
    const html = `<p>When: Saturday, April 11th</p><p>Meet: Noon, Pack off at 12:30</p>`;
    const result = parseSWH3Body(html);
    expect(result.whenText).toBe("Saturday, April 11th");
  });
});

describe("SWH3Adapter.fetch — date fallback (#2667)", () => {
  afterEach(() => vi.mocked(safeFetch).mockReset());

  it("falls back to the body's When: field when the title has no date suffix", async () => {
    // Real shape of https://swh3.wordpress.com/2026/04/07/swh3-trail-1786/ —
    // title is bare "SWH3 Trail #1786", no date; only the body's "When:"
    // field carries the trail date. Previously this failed the whole post.
    const posts = [
      {
        id: 3798,
        date: "2026-04-07T14:34:53",
        link: "https://swh3.wordpress.com/2026/04/07/swh3-trail-1786/",
        title: { rendered: "SWH3 Trail #1786" },
        content: {
          rendered:
            "<p>What's da Word: Karen Trail: Volume VII</p>" +
            "<p>Hares: Quick to Shoot and 50 Shades of Vanilla</p>" +
            "<p>When: Saturday, April 11th</p>" +
            "<p>Meet: Noon, Pack off at 12:30</p>" +
            "<p>Where: 408 Sarazen Drive, Clayton</p>",
        },
      },
    ];
    vi.mocked(safeFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => posts,
    } as unknown as Response);

    const result = await new SWH3Adapter().fetch({} as Source);

    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].date).toBe("2026-04-11");
    expect(result.events[0].runNumber).toBe(1786);
  });

  it("reads a post that labels its fields 'When?' and 'Where?' (#3971)", async () => {
    const posts = [
      {
        id: 4155,
        date: "2026-12-17T16:04:01",
        link: "https://swh3.wordpress.com/2026/12/17/swh3-hash-1824/",
        title: { rendered: "SWH3 Hash #1824" },
        content: {
          rendered:
            '<p class="wp-block-paragraph">What’s the Word? Gift Exchange Hash</p>\n\n\n\n' +
            '<p class="wp-block-paragraph">Hares: Santa Slapper, Mystery Elves</p>\n\n\n\n' +
            '<p class="wp-block-paragraph">When? Sunday, 20 December 2026</p>\n\n\n\n' +
            '<p class="wp-block-paragraph">Meet 1403, Pack off 1436</p>\n\n\n\n' +
            '<p class="wp-block-paragraph">Where? Parkside Elementary School<br>332 Parkside Valley Dr, Morrisville, NC 27560</p>',
        },
      },
    ];
    vi.mocked(safeFetch).mockResolvedValue({ ok: true, status: 200, json: async () => posts } as unknown as Response);

    const result = await new SWH3Adapter().fetch({} as Source, { days: 3650 });

    expect(result.errors).toEqual([]);
    expect(result.events).toEqual([
      expect.objectContaining({
        date: "2026-12-20", runNumber: 1824, startTime: "14:36",
        location: "Parkside Elementary School", hares: "Santa Slapper, Mystery Elves",
      }),
    ]);
  });

  it("still fails loud when neither the title nor the When: field has a date", async () => {
    const posts = [
      {
        id: 1,
        date: "2026-04-07T14:34:53",
        link: "https://swh3.wordpress.com/x/",
        title: { rendered: "SWH3 Trail #9999" },
        content: { rendered: "<p>Hares: Nobody</p>" },
      },
    ];
    vi.mocked(safeFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => posts,
    } as unknown as Response);

    const result = await new SWH3Adapter().fetch({} as Source);

    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("No date found in title");
  });

  it("does not resolve a time-only When: field to the publish date (PR review finding)", async () => {
    // A bare title + a "When:" field carrying ONLY a time ("2:30 pm", no
    // date at all) would otherwise let chrono silently fill in the publish
    // date as if it were the trail date. requireCertainDate on the
    // chronoParseDate fallback must reject this and fail loud instead of
    // emitting a wrong-but-plausible date.
    const posts = [
      {
        id: 2,
        date: "2026-04-07T14:34:53",
        link: "https://swh3.wordpress.com/y/",
        title: { rendered: "SWH3 Trail #9998" },
        content: { rendered: "<p>When: 2:30 pm</p><p>Hares: Nobody</p>" },
      },
    ];
    vi.mocked(safeFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => posts,
    } as unknown as Response);

    const result = await new SWH3Adapter().fetch({} as Source);

    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("No date found in title");
  });
});
