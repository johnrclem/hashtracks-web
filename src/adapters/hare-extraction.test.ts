import { describe, it, expect } from "vitest";
import { extractHares, cleanAndFilterHares, stripTrailingRoleClause } from "./hare-extraction";

type ExpectedRow = readonly [label: string, desc: string, expected: string];
type UndefinedRow = readonly [label: string, desc: string];
// A NullRow asserts the tri-state CLEAR signal: a candidate was captured but
// recognized as a non-hare, so extractHares returns `null` (clear stale
// canonical haresText) — distinct from `undefined` (no candidate at all).
type NullRow = readonly [label: string, desc: string];

interface ExpectedGroup {
  describe: string;
  template: string;
  table: ReadonlyArray<ExpectedRow>;
}

interface UndefinedGroup {
  describe: string;
  template: string;
  table: ReadonlyArray<UndefinedRow>;
}

interface NullGroup {
  describe: string;
  template: string;
  table: ReadonlyArray<NullRow>;
}

const EXPECTED_GROUPS: ExpectedGroup[] = [
  {
    describe: "extractHares — basic label patterns",
    template: "extracts from %s",
    table: [
      ["Hare: line", "Details\nHare: Mudflap\nON-IN: Some Bar", "Mudflap"],
      ["Hares: line", "Hares: Alice & Bob", "Alice & Bob"],
      // #1884 MH3-Mpls — space before the colon ("Hare : Butt Knuckles").
      ["'Hare :' space-before-colon", "Hare : Butt Knuckles\nTheme: 1984", "Butt Knuckles"],
      ["'Hares :' space-before-colon", "Hares : Alice & Bob", "Alice & Bob"],
      ["'Hare & Co-Hares:' (Voodoo H3 format)", "Hare & Co-Hares: Steven with a D\nStart Address: 123 Main", "Steven with a D"],
      ["'Hare & Co-Hares:' multiple names", "Hare & Co-Hares: Whordini & Mudflap", "Whordini & Mudflap"],
      ["Who: line", "Who: Charlie", "Charlie"],
      ["takes only first line of hare text", "Hare: Alice\nSome other info", "Alice"],
      ["Hare(s): pattern (jHavelina format)", "Trail info\nHare(s): Splat!\nLocation: Park", "Splat!"],
      ["'Hare [Name]' without colon (MH3 format)", "Details\nHare C*ck Swap\nLocation: Park", "C*ck Swap"],
      ["preserves names starting with 'the' (e.g. 'The Pope')", "Hare: The Pope", "The Pope"],
      // #1584 — natural-language "Hares are X and Y" form (Austin H3 #2278).
      ["'Hares are X and Y' form", "Hares are Smegma Balls and Dry Hose. Pool party at the park.", "Smegma Balls and Dry Hose"],
      ["'Hares are X and Y' to end of line", "Some intro.\nHares are Alice and Bob\nLocation: Park", "Alice and Bob"],
      ["lowercase 'hares are X and Y'", "hares are Cool Beans and Banana Boat.", "Cool Beans and Banana Boat"],
      // #1615 mid-sentence follow-up — Austin H3 publishes "...Birthday Hash! Hares are X..."
      // after a sentence terminator (exclam/period/question + space). The line-start
      // anchor in #1584 missed these. Lookbehind `(?<=[.!?]\s)` covers it. Capture
      // still bounded by the next `[.!?]\s` / newline / end-of-string.
      ["mid-sentence after exclamation", "Cookout - Birthday Hash! Hares are Smegma Balls and Dry Hose. Pool party after.", "Smegma Balls and Dry Hose"],
      ["mid-sentence after period", "Welcome to the trail. Hares are Alice and Bob. Meet at 6pm.", "Alice and Bob"],
      ["mid-sentence after question mark", "Ready for fun? Hares are Crusty Crab and Pearl. Bring water.", "Crusty Crab and Pearl"],
    ],
  },
  {
    // #1082 EPH3 #2719: source description sometimes has no newlines between
    // WHO/WHAT/WHEN sections — section-label lookahead now stops before the next label.
    describe: "extractHares — #1082 EPH3 concatenated section labels",
    template: "%s",
    table: [
      [
        "stops at next concatenated WHAT/WHEN section label without newlines",
        "WHO ARE THE HARES: TBDWHAT TIME IS THE HASH: @10am B-TRUCK OUT 9:50WHAT TO WEAR: Hash GearWHATIS THE COST: $7",
        "TBD",
      ],
      [
        "preserves multi-line WHO ARE THE HARES values (backwards compat)",
        "WHO ARE THE HARES: Leeroy\n\nWHAT TIME IS THE HASH: 10am",
        "Leeroy",
      ],
      [
        "captures multi-name hares before next section label",
        "WHO ARE THE HARES: choco & cuntswayloWHAT TIME IS THE HASH: 10am",
        "choco & cuntswaylo",
      ],
    ],
  },
  {
    describe: "extractHares — embedded label truncation (HTML field collapse)",
    template: "truncates at embedded %s label",
    table: [
      ["What:", "Who: AmazonWhat: A beautiful trail that doesn't start at the Mad Hanna", "Amazon"],
      ["Where:", "Hare: John DoeWhere: Some Bar, 123 Main St", "John Doe"],
      ["Hash Cash:", "Hare: AliceHash Cash: $5", "Alice"],
    ],
  },
  {
    // Fixes EPTX, O2H3 hare corruption.
    describe: "extractHares — boilerplate marker truncation",
    template: "truncates at '%s' marker",
    table: [
      ["WHAT TIME", "Hare: Captain Hash WHAT TIME: 6:30 PM", "Captain Hash"],
      ["WHERE", "Hare: Trail Blazer WHERE: The Pub, 123 Main St", "Trail Blazer"],
      ["Location", "Hare: Mudflap Location: Central Park", "Mudflap"],
      ["Cost", "Hare: Captain Cost: $5", "Captain"],
      ["HASH CASH", "Hare: Alice HASH CASH: $7", "Alice"],
      ["Directions", "Hare: Trail Blazer Directions: Take I-95 North", "Trail Blazer"],
      ["Meet at", "Hare: Mudflap Meet at the park at 6pm", "Mudflap"],
    ],
  },
  {
    describe: "extractHares — WHO (hares) DeMon format",
    template: "%s",
    table: [
      [
        "extracts from 'WHO (hares):' pattern",
        "WHO (hares): A Girl Named Steve\nWHAT TIME: 7:00 PM\nSome song lyrics\nHare drop another for the prince",
        "A Girl Named Steve",
      ],
      [
        // GCal API returns HTML like "<b>WHO (hares)</b>: Name" which after
        // stripHtmlTags may produce "WHO (hares)\n: Name" (newline before colon).
        "extracts WHO (hares): when HTML stripping splits label from colon",
        "WHO (hares)\n: A Girl Named Steve\nWHEN:Monday, March 21st, 2026\nWHAT: song lyrics with Hare drop another",
        "A Girl Named Steve",
      ],
    ],
  },
  {
    describe: "extractHares — co-hare commentary stripping",
    template: "strips %s",
    table: [
      ["*** separator", "Hare(s): Denny's Sucks *** could use a co-hare", "Denny's Sucks"],
      ["'could use a co-hare'", "Hare(s): Denny's Sucks could use a co-hare", "Denny's Sucks"],
      ["'need a cohare'", "Hare: Trail Blazer need a cohare for this one", "Trail Blazer"],
    ],
  },
  {
    describe: "extractHares — trailing phone strip (formatted variants)",
    template: "strips %s phone format",
    table: [
      ["dashed", "Hare: Dr Sh!t Yeah! 719-360-3805", "Dr Sh!t Yeah!"],
      ["parenthesized", "Hare: Trail Name (555) 123-4567", "Trail Name"],
      ["dotted", "Hares: Name1 & Name2 555.123.4567", "Name1 & Name2"],
    ],
  },
  {
    describe: "extractHares — multi-line continuation tables",
    template: "%s",
    table: [
      [
        "joins two names",
        "Hares:\nIvanna Hairy Buttchug\nIndiana Bones and the Temple of Poon",
        "Ivanna Hairy Buttchug, Indiana Bones and the Temple of Poon",
      ],
      ["joins three names", "Hares:\nAlice\nBob\nCarol", "Alice, Bob, Carol"],
      ["stops at blank line", "Hares:\nAlice\nBob\n\nSome other paragraph", "Alice, Bob"],
      ["stops at next field label", "Hares:\nAlice\nBob\nWhere: Some Pub", "Alice, Bob"],
      ["stops at URL continuation", "Hares:\nAlice\nhttps://example.com/trail-map", "Alice"],
      ["stops at boilerplate marker", "Hares:\nAlice\nHash Cash: $5", "Alice"],
      ["single-line hare regression (preserved)", "Hare: Mudflap\nON-IN: Some Bar", "Mudflap"],
      ["single-line hare with immediate next-label (preserved)", "Hares: Alice & Bob\nWhere: Park", "Alice & Bob"],
    ],
  },
  {
    // #742 BAH3, #809: bare 10-digit phone numbers should not pollute hare names.
    describe: "extractHares — bare 10-digit phone strip (#742 BAH3, #809)",
    template: "%s",
    table: [
      ["bare 10-digit suffix", "Hares: Slick Willy 2406185563", "Slick Willy"],
      ["formatted phone suffix", "Hares: Slick Willy 240-618-5563", "Slick Willy"],
      ["mid-string phone + commentary", "Hares: Any Cock'll Do Me, 2406185563 CALL for same day service", "Any Cock'll Do Me"],
      ["mid-string formatted phone", "Hares: Slick Willy 240-618-5563 text for address", "Slick Willy"],
      ["phone with 'Phone:' label", "Hares: Slick Willy, phone: 2406185563 for details", "Slick Willy"],
    ],
  },
  {
    describe: "extractHares — WHO ARE THE HARES template (#774 BJH3)",
    template: "captures %s from WHO ARE THE HARES: label",
    table: [
      ["single hare", "WHO ARE THE HARES: Leeroy", "Leeroy"],
      ["multiple hares", "WHO ARE THE HARES: Leeroy & Jenkins", "Leeroy & Jenkins"],
      ["case-insensitive", "Who Are The Hares: Leeroy", "Leeroy"],
    ],
  },
  {
    // #1981 Brasilia / 6th cross-kennel instance — role-header template family.
    // Real shapes drawn from brasiliah3.blogspot.com (Blogger bodies) plus the
    // "The Hares:" / "Perpetrator(s):" historical variants.
    describe: "extractHares — role-header template family (#1981)",
    template: "%s",
    table: [
      ["'The Hares:' inline", "The Hares: Sperm Bank", "Sperm Bank"],
      ["'The Hare:' inline", "The Hare: Just One Guy", "Just One Guy"],
      ["emoji-prefixed 'The Hares:'", "🐾 The Hares: Sperm Bank", "Sperm Bank"],
      ["'The Hares:' header + next line", "The Hares:\nAlice & Bob", "Alice & Bob"],
      ["'Perpetrator(s):' inline", "Perpetrator(s): Foo & Bar", "Foo & Bar"],
      ["'Perpetrators:' plural inline", "Perpetrators: Baz", "Baz"],
      ["'This week's perpetrator:' inline", "This week's perpetrator: Sperm Bank", "Sperm Bank"],
      ["curly-apostrophe 'This week's perpetrator:'", "This week’s perpetrator: Spunk Bubble", "Spunk Bubble"],
      [
        // The exact current-post shape (after the adapter collapses blank lines):
        // a "🐾 The Hare" banner, then the perpetrator header, then the name.
        "Brasilia banner + 'This week's perpetrator:' header + name",
        "🐾 The Hare\nThis week's perpetrator:\nSperm Bank",
        "Sperm Bank",
      ],
    ],
  },
  {
    describe: "extractHares — defensive hardening (#1999/#2008)",
    template: "%s",
    table: [
      // #1999 BAH3 — a real multi-name hare line still extracts cleanly (the
      // "Hares:" label prefix is consumed, never surfaced).
      ["BAH3 multi-name line keeps names, drops label", "Hares: Princess Jizzmine, Blinded by the Spooge, PITA\nStart: Park in Branch Ave Metro", "Princess Jizzmine, Blinded by the Spooge, PITA"],
      // #2008 PGH H3 — a non-kennel-code "Who:" value is a real hare and passes.
      ["non-kennel-code 'Who: ICP' passes", "Who: ICP", "ICP"],
      // #2008 PGH H3 row 4 — strip a trailing "and you, of course" conversational
      // tail rather than surfacing the whole sentence as hares.
      ["strips 'and you, of course' tail", "Hares: Just Johnny, Honeynut Squirreleo and you, of course.", "Just Johnny, Honeynut Squirreleo"],
    ],
  },
];

// CLEAR cases: a candidate was captured and recognized as a bare kennel code —
// the one high-confidence non-hare (the hare field holds the kennel's own code).
// extractHares returns `null` so the merge tri-state scrubs a stale canonical
// haresText (self-heal — replaces the manual post-#2032 SQL cleanup). Lower-
// confidence rejects (generic answers, prose, date ranges) deliberately return
// `undefined` instead — see the UNDEFINED group below (Codex PR #2038 review).
const NULL_GROUPS: NullGroup[] = [
  {
    describe: "extractHares — bare kennel code is an explicit clear (#2008/#2032)",
    template: "returns null for %s",
    table: [
      // A bare kennel code (ends in H<digit>) is the kennel name, never a hash
      // name (BARE_KENNEL_CODE_RE). The first two are the original #2008 case;
      // the rest are the exact prod values scrubbed by hand after #2032 —
      // emitting null makes the next scrape self-heal them.
      ["bare kennel code 'Who: PGHH3'", "Who: PGHH3"],
      ["bare kennel code 'Hares: NYCH3'", "Hares: NYCH3"],
      ["#2032 cfh3 'Hares: DTWH3'", "Hares: DTWH3"],
      ["#2032 bjh3 'Who: EPH3'", "Who: EPH3"],
      ["#2032 nah3 'Hares: DMCH3'", "Hares: DMCH3"],
      ["#2032 nych3 'Who: NYH3'", "Who: NYH3"],
      ["#2032 dh3 'Hares: DH3'", "Hares: DH3"],
    ],
  },
];

const UNDEFINED_GROUPS: UndefinedGroup[] = [
  {
    describe: "extractHares — no-candidate cases (preserve existing)",
    template: "returns undefined for %s",
    table: [
      ["no hare info present", "No hare info here"],
      // No label at line start, so no candidate is ever captured.
      ["false-match 'hare off at'", "Pack off at 7:30, hare off at 7:15"],
      // Verb-form lowercase — the `[A-Z*]` regex anchor bars the capture, so
      // nothing is captured at all (no signal → preserve, NOT clear).
      ["'Hares are getting ready'", "Hares are getting ready for the trail."],
      ["'Hares are running tomorrow'", "Hares are running tomorrow."],
      ["mid-sentence lowercase 'the hares are bringing'", "Tonight the hares are bringing dogs and friends."],
      // #1981 role-header family — prose that mentions "hare"/"perpetrator" but
      // is NOT a labeled hare line (no colon). No capture → preserve.
      ["prose 'the hare set a cracking trail'", "Last week the hare set a cracking trail through the park."],
      ["prose 'thanks to the hare'", "Big thanks to the hare from last week."],
      ["prose 'we chased the hares'", "We chased the hares through the park for hours."],
      ["prose 'Perpetrators of' (no colon)", "Perpetrators of the great beer theft remain at large."],
      ["banner 'The Hare' with no name (no colon)", "🐾 The Hare"],
    ],
  },
  {
    // Captured-but-rejected LOW-confidence cases. A candidate WAS extracted but
    // is ambiguous or a mis-capture, NOT proof the event has no hare — so these
    // return `undefined` (preserve), never `null` (clear). Promoting them to a
    // clear could wipe a real haresText set by another field/source on a
    // same-trust rescrape (Codex PR #2038 review). Only bare kennel codes (the
    // NULL group above) clear.
    describe: "extractHares — low-confidence rejects preserve (do not clear)",
    template: "returns undefined for %s",
    table: [
      // Generic "who is the hare" answers (GENERIC_WHO_ANSWER_RE) — "Who:" is an
      // ambiguous audience field; "everyone" is not a statement of no-hare.
      ["generic 'that be you'", "Who: that be you"],
      ["open slot 'IT COULD BE YOU' (#3708)", "Hare(s): IT COULD BE YOU  ** Contact Misman if you want to hare"],
      ["'everyone'", "Who: everyone"],
      // Prepositional / verb prose leak after a real label (PROSE_PREFIX_RE).
      ["preposition 'at' prefix", "Hare: at the corner of 5th and Main"],
      ["preposition 'from' prefix", "Hare: from the old pub to the new one"],
      ["song lyric after 'Hare drop'", "Some intro\nHare drop another for the prince of this\nMore lyrics"],
      // #1584 — natural-language "Hares are X". HARES_ARE_PROSE_FIRST_WORD_RE is
      // a mixed bag: "Needed/Wanted" read as placeholders, but "Welcome/Going/
      // Looking" can imply hares exist — too ambiguous to clear.
      ["'Hares are Needed for volunteers'", "Hares are Needed for July volunteers."],
      ["'Hares are Welcome'", "Hares are Welcome at the pool party."],
      ["'Hares are Wanted'", "Hares are Wanted — apply within."],
      ["'Hares are Going to set early'", "Hares are Going to set early."],
      ["'Hares are Looking for help'", "Hares are Looking for help."],
      ["'Hares are Volunteers for July'", "Hares are Volunteers for July."],
      ["'Hares are Needs more volunteers'", "Hares are Needs more volunteers."],
      ["all-caps 'Hares are NEEDED for July'", "Hares are NEEDED for July."],
      ["all-caps 'Hares are WELCOME at the party'", "Hares are WELCOME at the party."],
      ["mid-sentence 'Hares are Needed'", "Sign up now! Hares are Needed for July."],
      ["mid-sentence 'Hares are Welcome'", "Bring friends. Hares are Welcome to the pool party."],
      // (Date-range mis-fields are covered in their own describe block below.)
    ],
  },
  {
    describe: "extractHares — adversarial prose protection under label-only header",
    template: "%s does not pollute hares",
    table: [
      // Label-only header whose continuation is all prose/field-labels → the
      // captured value is empty after cleaning → undefined (no candidate), not
      // a clear: a blank "Hares:" header shouldn't wipe a hare another source set.
      ["sentence-like prose", "Hares:\nBring a flashlight.\nMeet at the park."],
      ["lines containing colons (unrecognized field labels)", "Hares:\nNote: see FB for details\nDistance: 5k"],
    ],
  },
];

for (const group of EXPECTED_GROUPS) {
  describe(group.describe, () => {
    it.each(group.table.map((row) => [...row]))(group.template, (_label, desc, expected) => {
      expect(extractHares(desc as string)).toBe(expected);
    });
  });
}

for (const group of UNDEFINED_GROUPS) {
  describe(group.describe, () => {
    it.each(group.table.map((row) => [...row]))(group.template, (_label, desc) => {
      expect(extractHares(desc as string)).toBeUndefined();
    });
  });
}

for (const group of NULL_GROUPS) {
  describe(group.describe, () => {
    it.each(group.table.map((row) => [...row]))(group.template, (_label, desc) => {
      expect(extractHares(desc as string)).toBeNull();
    });
  });
}

describe("extractHares — custom patterns", () => {
  const LAID_BY = String.raw`(?:^|\n)\s*Laid by:\s*(.+)`;
  const WHO_ARE_THE_HARES = String.raw`(?:^|\n)\s*WHO ARE THE HARES:\s*(.+)`;

  it.each([
    ["uses provided custom patterns", "WHO ARE THE HARES:  Used Rubber & Leeroy", [WHO_ARE_THE_HARES], "Used Rubber & Leeroy"],
    ["uses custom 'Laid by' pattern", "Laid by: Speedy Gonzalez", [LAID_BY], "Speedy Gonzalez"],
    ["falls back to defaults when customPatterns is undefined", "Hare: DefaultMatch", undefined, "DefaultMatch"],
    ["falls back to defaults when customPatterns is empty array", "Hare: DefaultMatch", [], "DefaultMatch"],
    ["skips malformed custom patterns gracefully", "Laid by: Speedy", ["[invalid(", LAID_BY], "Speedy"],
    // #1999 — a custom pattern that captures the label along with the value
    // (e.g. a broad line grab) must not surface the "Hares:" prefix; the
    // defensive leading-label strip removes it.
    ["defensive label strip on label-inclusive capture", "Hares: Mudflap & Whordini", [String.raw`(?:^|\n)\s*(Hares:.+)`], "Mudflap & Whordini"],
  ] as const)("%s", (_label, desc, patterns, expected) => {
    expect(extractHares(desc, patterns as string[] | undefined)).toBe(expected);
  });

  it.each([
    // No custom pattern matches → no candidate captured → undefined (preserve).
    ["custom patterns replace defaults — Hare: no longer matches", "Hare: Mudflap", [LAID_BY]],
    // Custom pattern matches but the value is a generic answer → undefined
    // (low-confidence reject; only bare kennel codes clear).
    ["still filters generic answers with custom patterns", "Laid by: everyone", [LAID_BY]],
  ] as const)("%s", (_label, desc, patterns) => {
    expect(extractHares(desc, [...patterns])).toBeUndefined();
  });
});

describe("extractHares — anchored single-case scenarios", () => {
  it("inline hare on label line does NOT sweep in continuation prose", () => {
    // Continuation only triggers for label-only headers; an inline hare is
    // assumed complete (following prose is description, not co-hares).
    const desc = "Hares: Alice\nBob the Hare did a thing yesterday\nWhere: Park";
    expect(extractHares(desc)).toBe("Alice");
  });

  it("strips phone from full description context", () => {
    const description =
      "March Madness!\nRilea's Pub 5672 N Union Blvd\nHare: Dr Sh!t Yeah! 719-360-3805\nBring: whistle";
    expect(extractHares(description)).toBe("Dr Sh!t Yeah!");
  });

  it("stops at overly long continuation line (prose, not a name)", () => {
    const longLine = "This is a long paragraph describing the trail that goes on for many words in a row";
    const desc = `Hares:\nAlice\n${longLine}`;
    expect(extractHares(desc)).toBe("Alice");
  });
});

describe("extractHares — description-sentence trailer strip (#1551 Wasatch)", () => {
  it.each([
    {
      name: "single name + sentence description",
      desc: "hare: Nipples. A Wasarch/Bash crossover event. Bring your bike and ride the trails around Bingham Creek Regional park.",
      expected: "Nipples",
    },
    {
      name: "Dr. <name> survives — only 1 word after period",
      desc: "Hare: Dr. Strange",
      expected: "Dr. Strange",
    },
    {
      name: "St. <name> survives — only 1 word after period",
      desc: "Hare: St. John",
      expected: "St. John",
    },
    {
      name: "two short words after period strip threshold not met",
      desc: "Hare: Alice. Bob",
      expected: "Alice. Bob",
    },
    {
      name: "Title-Case-only tail preserved — 'Dr. Strange. Captain Hook' (Codex review)",
      desc: "Hare: Dr. Strange. Captain Hook",
      expected: "Dr. Strange. Captain Hook",
    },
    {
      name: "Title-Case-only tail preserved — 'Mr. Happy. Big Fun Bob' (Codex review)",
      desc: "Hare: Mr. Happy. Big Fun Bob",
      expected: "Mr. Happy. Big Fun Bob",
    },
    {
      name: "honorific period skipped — 'Dr. Strange. A crossover event…' truncates to 'Dr. Strange' (Claude bot review)",
      desc: "Hare: Dr. Strange. A crossover event with disc golf and snacks",
      expected: "Dr. Strange",
    },
    {
      name: "honorific period skipped — 'St. Mary. The trail starts at noon' truncates to 'St. Mary'",
      desc: "Hare: St. Mary. The trail starts at the park at noon",
      expected: "St. Mary",
    },
    {
      name: "Mrs. honorific skipped",
      desc: "Hare: Mrs. Robinson. A trail with surprises and beverages",
      expected: "Mrs. Robinson",
    },
  ])("$name", ({ desc, expected }) => {
    expect(extractHares(desc)).toBe(expected);
  });
});

describe("extractHares — date-range rejection (#1547 ABQ)", () => {
  // A captured value that is a campout date range is not a hare, but it's a
  // low-confidence mis-field, so extractHares returns undefined (preserve), not
  // null (clear) — only bare kennel codes clear (Codex PR #2038 review).
  it.each([
    {
      name: "weekday + slash-date range rejected",
      desc: "hare: Friday 5/22-Monday 5/25",
    },
    {
      name: "bare slash-date range rejected",
      desc: "Hares: 5/22-5/25",
    },
    {
      name: "date range embedded after a name still rejects (whole captured value is a date range)",
      desc: "Who: 12/31 - 1/2",
    },
  ])("$name", ({ desc }) => {
    expect(extractHares(desc)).toBeUndefined();
  });
});

describe("extractHares — Co-Hare merge + annotation strip (#1212 GLH3)", () => {
  // Each row is independent — no shared object state between them. Note that
  // the annotation-strip cases stand alone (no Co-Hare line) and the
  // capital-leading test verifies the strip is gated on lowercase-only.
  it.each([
    { name: "single Co-Hare line", desc: "Hare: Just Ayaka\nCo-Hare: Backseat Muffher\nDirections: ...", expected: "Just Ayaka, Backseat Muffher" },
    { name: "Co-Hares plural", desc: "Hare: Alice\nCo-Hares: Bob & Carol", expected: "Alice, Bob & Carol" },
    { name: "Cohare no-dash", desc: "Hare: Alice\nCohare: Bob", expected: "Alice, Bob" },
    { name: "multiple Co-Hare lines", desc: "Hare: Alice\nCo-Hare: Bob\nCo-Hare: Carol\nLocation: ...", expected: "Alice, Bob, Carol" },
    { name: "token compare on comma-joined primary", desc: "Hare: Alice and Bob\nCo-Hare: Bob\nCo-Hare: Carol", expected: "Alice and Bob, Carol" },
    { name: "duplicate Co-Hare already in primary", desc: "Hare: Alice and Bob\nCo-Hare: Bob", expected: "Alice and Bob" },
    { name: "trailing lowercase commentary stripped", desc: "Hare: Just Ayaka - it's her first time haring!", expected: "Just Ayaka" },
    { name: "capital-leading second name preserved", desc: "Hare: Alice - Bob", expected: "Alice - Bob" },
    { name: "lone Hare line — primary only", desc: "Hare: Alice", expected: "Alice" },
    { name: "unrelated description text — primary only", desc: "Hare: Alice\nLocation: 123 Main St", expected: "Alice" },
  ])("$name", ({ desc, expected }) => {
    expect(extractHares(desc)).toBe(expected);
  });
});

// ── cleanAndFilterHares — hash ROLE-label strip (#2368 StumpH3) ──

describe("cleanAndFilterHares — role labels (#2368 StumpH3)", () => {
  it.each([
    ["Hare-Deaf Dick. Jedi-Premature Evacuation", "Deaf Dick, Premature Evacuation"],
    ["Hare- Just Jessie", "Just Jessie"],
    ["Hares- I'm Gonna Cum and Cum Squadron, Jedi- I'm Gonna Cum", "I'm Gonna Cum and Cum Squadron, I'm Gonna Cum"],
    ["Hare-Big Shitter Jedi-I'm Gonna Cum", "Big Shitter, I'm Gonna Cum"],
    ["Hare and Jedi: Mouthful.", "Mouthful"],
    ["Hare/Jedi double doody: RPM", "RPM"],
    ["Knotty By Nature. Jedi: Just Val", "Knotty By Nature, Just Val"],
    ["Hared by Purdy Mouth, the W.T.F.", "Purdy Mouth, the W.T.F"],
  ])("strips role labels: %j → %j", (raw, expected) => {
    expect(cleanAndFilterHares(raw)).toBe(expected);
  });

  it("leaves a plain hare name untouched (no labels)", () => {
    expect(cleanAndFilterHares("Khuming Rouge")).toBe("Khuming Rouge");
    expect(cleanAndFilterHares("Mudflap & Trail Blazer")).toBe("Mudflap & Trail Blazer");
  });
});

describe("trailing support-role clause (#2615 Boston)", () => {
  it("drops a 'Bag car <name>' clause from the Who: line", () => {
    expect(extractHares("Who: Finger In My and Frosty, Bag car No Man on the Moon")).toBe("Finger In My and Frosty");
  });
  it("drops a sweep / beer car clause after ';' too", () => {
    expect(stripTrailingRoleClause("Alpha, Beta; sweep: Gamma")).toBe("Alpha, Beta");
    expect(stripTrailingRoleClause("Alpha, beer car Delta")).toBe("Alpha");
  });
  it("leaves names that merely contain a role word alone", () => {
    expect(stripTrailingRoleClause("Sweeper Todd, Bagcarrier")).toBe("Sweeper Todd, Bagcarrier");
    expect(stripTrailingRoleClause("Alpha, Beta")).toBe("Alpha, Beta");
  });
});

describe("extractHares — phone-link residue and semicolon label (#2790, #2799)", () => {
  it("drops the markdown tel: link wrapping a phone number (PGH H3 #2259)", () => {
    const description = "Hare: Whiff [(412-979-3314](tel:(412)%20979-3314))\nCome join me.";
    expect(extractHares(description)).toBe("Whiff");
  });

  it("reads a semicolon label with names on the following lines (Basel #392)", () => {
    const description = "A -A Run\n.\nHares;\nGeorge Moonie\nChunder Woman\n.\nNo Bag Car";
    expect(extractHares(description)).toBe("George Moonie, Chunder Woman");
  });
});

describe("extractHares — 'Looking for' (#2995 HCH3)", () => {
  it("keeps a hash name that starts with 'Looking for'", () => {
    expect(extractHares("Hares: Looking for Ass")).toBe("Looking for Ass");
  });

  it.each(["Looking for a hare", "Looking for YOU!", "Looking for volunteers", "Looking for hares", "Looking", "Looking for Two hares"])(
    "still treats '%s' as a call for hares",
    (text) => {
      expect(extractHares(`Hares: ${text}`)).toBeUndefined();
    },
  );
});

describe("extractHares — hare lines the labelled patterns missed (#3288, #3336, #3339)", () => {
  it.each([
    // #3288 Cherry City: emoji, bullet or markdown before the label.
    ["⏰ Meet: 12:30 PM\n🐇 Hares off: 1:00 PM HST\n\n🐇 HARES: Blowhard & Circle Twerk\n💰 HASH CASH: $5", "Blowhard & Circle Twerk"],
    ["⏰ Meet: 12:30 PM | Hares off: 1:00 PM\n\n🎯 Hare: ButtTalez\n\nLocation: Turner Lake", "ButtTalez"],
    ["Start: Gallon House\n• Hares: Not Flick, Not Hurl\n• Cost: $5", "Not Flick, Not Hurl"],
    ["**HARES:** Free Hand & High Strung\n**WHERE:** TBA", "Free Hand & High Strung"],
    ["**Hare(s): Dingle & Good Girl**", "Dingle & Good Girl"],
    // #3336 BVDH3: "Hares <names>" with no colon, on a line of its own.
    ["Hares Happy Meal/Little Fin\n\nShitty Trail in a grass skirt. Luau afterwards.", "Happy Meal/Little Fin"],
    ["Hares Jack the Ripper,\nOn on!", "Jack the Ripper"],
    // #3339 Houston: "Laid by", up to the end of the names.
    ["Greed Trail!\n\nLaid by Forrest Green and CockTails! Woo-oo! 30 lbs of flour because they're greedy.", "Forrest Green and CockTails! Woo-oo"],
    ["Laid by Forrest Green and CockTails! Woo-oo.\n\nTrail is free.", "Forrest Green and CockTails! Woo-oo"],
    ["Laid by Whale's Vagina & Dot and hosted by Geek & Lorna Doones, come for a trail", "Whale's Vagina & Dot"],
  ])("reads %j", (description, expected) => {
    expect(extractHares(description)).toBe(expected);
  });

  it.each([
    "🐇 Hares off: 1:00 PM HST",
    "Hares Away: 3:15 PM",
    "Hares Needed!",
    "Hares Gayzelle and Genital Direction have got ants in their pants and they're ready to dance. Break out your costumes.",
    "Trail laid by 6pm. Prelube at Craft Beer Cellar.",
    "Laid by none other than Tube of Goo, you can expect a short trail",
    "Laid by Your Favorite Hare.",
    "🐰 Hares: a select crew of some of Bern H3's finest",
  ])("finds no hare in %j", (description) => {
    expect(extractHares(description)).toBeUndefined();
  });
});

describe("cleanAndFilterHares — 'Your …' intros and 'All …' names (#3288)", () => {
  it.each([
    ["Your dynamic duo — Blowhard & Fluffer", "Blowhard & Fluffer"],
    ["Your favorite hare, Dick in a Box", "Dick in a Box"],
    ["Your Hare will be Red Rim Jim Job", "Red Rim Jim Job"],
    ["your outgoing JGMS: Jolly Green Knob and Corn on the Cock", "Jolly Green Knob and Corn on the Cock"],
    ["Yours Truly: Dustballs", "Dustballs"],
    ["All Shaft, no Head", "All Shaft, no Head"],
    ["All Balls & Team Hoi!t", "All Balls & Team Hoi!t"],
    // Hash names that open with "Everybody" were never treated as an audience.
    ["Everybody's Twerkin' for the Weekend", "Everybody's Twerkin' for the Weekend"],
  ])("keeps the names in %j", (value, expected) => {
    expect(cleanAndFilterHares(value)).toBe(expected);
  });

  it.each([
    "All the hashers",
    "All you silly hashers",
    "All are invited",
    "All!",
    "Everyone who wants to start the year off right!",
    "Your lame ass",
    "Yourself!",
    "Yourselves",
    "Your Best Friend Cougar Rican",
    "Your guess is as good as mine!",
    "Your New GMs!",
    // The "All" names now let through must not be a sentence.
    "All Shaft no Head invites you to his yearly impromptu Formal Affair.",
    "Your Majesty, Wankers Dozen, first of his name & Bangus Some Angus, a 69th-level wizard",
  ])("rejects %j as an audience or a sentence", (value) => {
    expect(cleanAndFilterHares(value)).toBeUndefined();
  });
});

describe("extractHares — hares named in prose (#3340, #3110, #3036)", () => {
  it.each([
    // #3340 SacH3: the name opens the sentence.
    ["What to expect: Shitmare is your hare. Bring a headlamp.", "Shitmare"],
    ["Butt Pirate and Suck Master will be your hares in celebration of 79 laps around the sun.", "Butt Pirate and Suck Master"],
    // #3110 Y2H3: "your hare(s), <names>" and "LIVE HARES, <names>".
    ["Come join your hare, Tiny Two Stroke at Yokohama Station.", "Tiny Two Stroke"],
    ["Join your hares, Cock, Anal, and Shart, for the Summer Solstice.", "Cock, Anal, and Shart"],
    ["LIVE HARES, Gerbil Stuffer and Just Jo (let's name this guy).", "Gerbil Stuffer and Just Jo"],
    // #3036 Music City: "Your hares will be / are / is <names>".
    ["We are getting our plans in order. Your hares will be Whore with No Name and Semen Commander that promise an A to A trail.", "Whore with No Name and Semen Commander"],
    ["Cost will be $1 and your hare will be A$$hole. There is beer left over.", "A$$hole"],
    ["Wizard of Oz Trail is here, your hare will be Ranger Smurf. Wear a costume.", "Ranger Smurf"],
    ["Questions: Your hare is Spike, 206-550-8681", "Spike"],
    ["Your hare is Gropey, On-Afters at Casa FlyDirty. More detrails to cum!", "Gropey"],
    ["Your hare is Just Beggin' for it and, if you find yourself still here, you are elite.", "Just Beggin' for it"],
    ["your hare is DICKLESS ARMSTRONG -\nRobin (206) 935-7916", "DICKLESS ARMSTRONG"],
    ["Your hares are Top Shelf and Ffigawi to celebrate Ffigawi's relocation to Houston!", "Top Shelf and Ffigawi"],
    ["Your hares are Smegma Balls and Squeef for this wonderful, but short, trail.", "Smegma Balls and Squeef"],
    ["BEER!! Join your hares (Fee Fi Fo Fuck, Diddy Kong M.D. & Just Jeff) for a romp.", "Fee Fi Fo Fuck, Diddy Kong M.D. & Just Jeff"],
    // An honorific's period doesn't end the name.
    ["Your hare is Dr. Strange.", "Dr. Strange"],
    ["Your hares are Mr. Happy and Big Fun Bob. Bring a torch.", "Mr. Happy and Big Fun Bob"],
    ["Start at 6. Mrs. Doubtfire is your hare.", "Mrs. Doubtfire"],
    ["Come join your hare, St. Pauli Girl at the station.", "St. Pauli Girl"],
  ])("reads %j", (description, expected) => {
    expect(extractHares(description)).toBe(expected);
  });

  it.each([
    "Hhhello this is your hares speaking.",
    "This Tuesday Mr Frodo will be your hare.",
    "He is your hare. Meet at the pub.",
    "Who is your hare? Guess.",
    "Start at 6.\nIt is your hare's birthday!",
    "Thanks for coming out for my virgin haring! Since both of your hares are Boston natives, wear Red Sox gear.",
    // A modal verb makes it a clause, not a name list.
    "Your hare will be A$$hole and Maple Valley rules will apply.",
  ])("finds no hare in %j", (description) => {
    expect(extractHares(description)).toBeUndefined();
  });
});

describe("extractHares — the no-colon 'Hare <Name>' line (#3036)", () => {
  it("keeps a capitalised name", () => {
    expect(extractHares("Hare C*ck Swap\nStart: the park")).toBe("C*ck Swap");
  });

  it.each([
    // Under /i, [A-Z*] matched lowercase and these became hares.
    "Other-A to B.\nHare says it is the easiest trail he has ever laid.",
    "Hare recommends parking at the end and walking over to the start.",
    // A committee post in AGM nominations, not this run's hare.
    "RA: Grab me by the Pussy\nHare Raiser: Cavity Search and Stick a Dick in it\nWeb Slave: Canada Wet",
    "HARE RAISER: Bob",
  ])("finds no hare in %j", (description) => {
    expect(extractHares(description)).toBeUndefined();
  });

  it("drops a dashed 'Hares –' label inside a 'Who:' answer", () => {
    expect(extractHares("Hello, halfminds.\nWHO: Hares – Clitterbug and Princess Lay Me\nWHAT: Trail #808")).toBe(
      "Clitterbug and Princess Lay Me",
    );
  });
});

describe("calendar text round (Dec 2026)", () => {
  it("keeps an honorific in \"Hares are Dr. …\" (#3801 Foothill)", () => {
    expect(extractHares("Hares are Dr. Strange Glove and Cum Shui\n\nRun start is at the park")).toBe("Dr. Strange Glove and Cum Shui");
  });

  it("does not read the audience line as hares (#3874 Eugene)", () => {
    expect(extractHares("Who: Hounds, Hares and Half Minds of all persuasions")).toBeUndefined();
  });
});

describe("cleanAndFilterHares — what the hares will do (#4361)", () => {
  it.each([
    ["Homeo and Nut Mechanic will have some refreshing Mimosa Juice waiting for you.", "Homeo and Nut Mechanic"],
    ["Free Will Have Mercy", "Free Will Have Mercy"],
    ["Corn on the Cock and MRJ. Hares will provide beer", "Corn on the Cock and MRJ"],
    ["Alice. Trail will be fun today", "Alice"],
  ])("reads the hares of %j", (raw, expected) => {
    expect(cleanAndFilterHares(raw)).toBe(expected);
  });
});

it("doesn't take a sentence about nobody for a hare", () => {
  expect(extractHares("Hares Nobody knows who will set the trail")).toBeUndefined();
  expect(extractHares("Hares Alice and Bob will have the trail")).toBe("Alice and Bob");
});

it("cuts a call for help after the names (#4004)", () => {
  expect(cleanAndFilterHares("¿COMING OR GOING? — WE NEED YOU! 🚨")).toBe("¿COMING OR GOING?");
});
