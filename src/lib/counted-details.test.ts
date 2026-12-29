import { VISIBLE_EVENT_FIELDS } from "@/lib/admin/audit-prompt-shared";

import { COUNTED_DETAILS, postgresPattern } from "./counted-details";

/** What the scorecard's query does, in JavaScript. */
function matches(label: string, text: string): boolean {
  const detail = COUNTED_DETAILS.find((d) => d.label === label);
  const filled = (detail?.unfilled ?? []).reduce((t, p) => t.replaceAll(p, " "), text);
  return detail?.patterns.some((p) => p.test(filled)) ?? false;
}

describe("COUNTED_DETAILS", () => {
  it.each([
    ["Hash Cash", "Hash Cash: $7"],
    ["Hash Cash", "Fee: 500 yen"],
    ["Hares", "Hare: Hurry Curry"],
    ["Trail Type", "TRAIL TYPE: A to A"],
    ["Trail Length", "Length: 2.5-3 miles"],
    ["Shiggy Level", "Shiggy Scale: 2/5"],
    ["Shiggy Level", "Shiggy: 3, bring socks"],
    ["Dog Friendly", "Dog-friendly: Yes, on leads"],
    ["Pre-lube", "Prelube: Dos Amigos"],
    ["On-after", "On-Inn: Casa Mites"],
    ["On-after", "ON AFTER: Full Tilt"],
    ["On-after", "On-On: Brunel"],
    ["Hash Cash", "Hash Cash $4"],
    ["Hash Cash", "Hash Cash: free"],
    ["Trail Type", "Type: A to A"],
    ["Trail Type", "Trail: A-B"],
    ["Shiggy Level", "Shiggy Level: 3."],
    ["Pre-lube", "Pre Lube: Bar Redux"],
    // Hash names that only start like an open slot.
    ["Hares", "Hares: Open Sesame"],
    ["Hares", "Hares: Needle"],
    // A quote, a bracket or bold marks before the value, and names in other scripts.
    ["Hares", 'Hares: "Mudflap"'],
    ["Hares", "**Hares:** Mudflap"],
    ["Hares", "Hare: Élan"],
    ["Trail Type", "Trail Type: (A to A)"],
    ["Pre-lube", "Prelube: “Dos Amigos”"],
    ["On-after", "On-After: @ Full Tilt"],
    ["On-after", "On-after: 腳下飲食店"],
    ["On-after", "On-in: Pay your own way at Murphy's"],
    ["On-after", "On-in: Pay your own way 東京"],
    ["On-after", "On-in: On us: at Murphy's"],
    ["On-after", "On-in: On us: Lot's of beer! On-After: Full Tilt"],
    ["On-after", "On-in: Pay your own way (London rules)\nOn-After: Full Tilt"],
    // An open slot elsewhere doesn't hide a named hare.
    ["Hares", "Hares: needed\nHare: Hurry Curry"],
  ])("%s: counts %j", (label, text) => {
    expect(matches(label, `Come run!\n${text}\nBring a whistle.`)).toBe(true);
  });

  it.each([
    // A blank template line isn't a value, even with text on the next line.
    ["Hares", "Hares:\nNotes: none"],
    ["On-after", "On-After:\nThings to bring: whistle"],
    ["Hares", "Hare: needed!"],
    ["Hares", "Hares: YOU?"],
    ["Hares", "Hares: Need Hares!"],
    ["Hares", "Hares: Open\nLocation: the park"],
    ["Hares", "Hares: ???"],
    ["Hares", "Hare: [TBA]"],
    ["Hares", "Hares: (needed!)"],
    ["Hares", "Hares: *open*"],
    ["Hares", "Hares :**\r\nLocation: the park"],
    ["On-after", "On-After: TBD"],
    ["On-after", "On-After: (TBD)"],
    ["On-after", "on-after: ?"],
    // Who pays at the on-in, not where it is (HashNYC).
    ["On-after", "Hash cash: $10\nOn-in: Pay your own way (London rules)"],
    ["On-after", "On-in: Pay your own way (London rules)\nMap: https://maps.app.goo.gl/x"],
    ["On-after", "On-in: On us: Lot's of beer! And whatever you bring to the party"],
    ["Pre-lube", "Prelube: none"],
    ["Trail Type", "Type: Social"],
    ["Trail Type", "Trail: 5pm sharp"],
    ["On-after", "On on, Mudflap"],
    // London's walk from the station, not a trail length.
    ["Trail Length", "Distance: 1042 meters from Earlsfield"],
    // Outside the field's whole 1 to 5, or a range.
    ["Shiggy Level", "Shiggy: 0.69"],
    ["Shiggy Level", "Shiggy: 3.5"],
    ["Shiggy Level", "Shiggy rating: 1-5"],
    ["Shiggy Level", "Shiggy: 3/10"],
    ["Dog Friendly", "Dog-friendly: Y/N"],
  ])("%s: leaves out %j", (label, text) => {
    expect(matches(label, text)).toBe(false);
  });

  it("names fields the audits know from the event page", () => {
    for (const { label } of COUNTED_DETAILS) expect(VISIBLE_EVENT_FIELDS.toLowerCase()).toContain(label.toLowerCase());
  });
});

describe("postgresPattern", () => {
  it("turns JavaScript's word boundary into Postgres's, where \\b is a backspace", () => {
    for (const { patterns, unfilled = [] } of COUNTED_DETAILS) {
      expect(postgresPattern([...patterns, ...unfilled])).not.toContain(String.raw`\b`);
      expect(postgresPattern(patterns)).toContain(String.raw`\y`);
    }
  });

  it("joins several patterns, so any one of them matches", () => {
    expect(postgresPattern([/\bfee/i, /cost\b/i])).toBe(String.raw`\yfee|cost\y`);
  });
});
