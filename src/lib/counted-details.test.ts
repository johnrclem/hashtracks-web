import { VISIBLE_EVENT_FIELDS } from "@/lib/admin/audit-prompt-shared";

import { COUNTED_DETAILS, postgresPattern } from "./counted-details";

const matches = (label: string, text: string) => COUNTED_DETAILS.find((d) => d.label === label)?.pattern.test(text);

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
    ["On-after", "On-After: TBD"],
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
    for (const { pattern } of COUNTED_DETAILS) {
      expect(postgresPattern(pattern)).not.toContain(String.raw`\b`);
      expect(postgresPattern(pattern)).toContain(String.raw`\y`);
    }
  });
});
