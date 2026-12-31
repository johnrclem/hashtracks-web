import { describe, it, expect } from "vitest";
import { normalizeGCalDescription } from "./adapter";
import { dogFriendlyFrom, extractTemplateFields, headedHashCash, leadingMiles } from "./template-fields";

/** ABQ H3's own event bodies, as the Calendar API returns them (`<strong>` labels). */
const DOGGY_STYLE_HTML =
  "<strong>Hares:</strong> MotherTrucker & Just Shawn \n<strong>What:</strong> It's the season of giving, so bring your doggies and something to donate for A Barking Chance dog rescue! List of needed items will be posted to the event. Also, this is Just Shawn's virgin lay!\n<strong>Type:</strong> A-A\n<strong>Length:</strong> About 4 miles\n<strong>Beer Stops:</strong>\n<strong>Friendliness:</strong> Largely shiggy-free, dog friendly; coitus trophies at your own risk.\n<strong>What to Bring:</strong> Dog onesies and other doggy-themed attire, bring a dog, donations for A Barking Chance, whistles, $5 hash cash, virgins, new hats & shoes, H2O, IDs, vessels, etc.\n<strong>On After:</strong> Canteen\n2381 Aztec Rd NE\nAlbuquerque, NM 87107";
const FESTIVUS_HTML =
  "<strong>Hares:</strong> Easy to Please, Whale's Vagina, Just Louise \n<strong>What:</strong> FESTIVUS 666 THE MARK OF THE BEAST. Dog friendly if you hate your dog. The third hare is a baby so you have no excuse.\n<strong>Type:</strong> A-A'\n<strong>Length:</strong> 3-5 miles, desert shiggy, altitude gain with 2-3 beer checks to motivate you uphill. Great views, incredible stories.\n<strong>Beer Stops:</strong>\n<strong>Friendliness:</strong> Not shin friendly, wear shiggy socks or pants.\n<strong>What to Bring:</strong> Bring your GAME FACE.\n<strong>On After:</strong> Boxing Bear Tramway";

const read = (html: string) => extractTemplateFields(normalizeGCalDescription(html).rawDescription ?? "");
/** A description whose only template line is this one. */
const readLine = (line: string) => extractTemplateFields(`Hares: Someone\n${line}\nWhat to Bring: water`);

describe("extractTemplateFields: ABQ H3's real template (#3126)", () => {
  it("reads the Nov 21 'Doggy Style Trail!' body, address lines under the venue included", () => {
    expect(read(DOGGY_STYLE_HTML)).toEqual({
      trailType: "A-A",
      trailLengthText: "About 4 miles",
      trailLengthMinMiles: 4,
      trailLengthMaxMiles: 4,
      difficulty: null, // "shiggy-free" names no level
      dogFriendly: true,
      onAfter: "Canteen, 2381 Aztec Rd NE, Albuquerque, NM 87107",
    });
  });

  it("clears the length bundle together when the line is a paragraph, and reads a hedged dog line as unknown (Festivus 666)", () => {
    expect(read(FESTIVUS_HTML)).toEqual({
      trailType: "A-A'",
      trailLengthText: null,
      trailLengthMinMiles: null,
      trailLengthMaxMiles: null,
      difficulty: null,
      dogFriendly: null,
      onAfter: "Boxing Bear Tramway",
    });
  });

  it("emits nothing for a description without the template, so the stored values are kept", () => {
    expect(extractTemplateFields("Hares: Someone\nWhat: A Tuesday social\nWhere: the park")).toEqual({});
    expect(extractTemplateFields("Celebrate Loudly It's Tuesday!")).toEqual({});
  });

  it("emits explicit nulls for labels that are present but empty", () => {
    expect(extractTemplateFields("Type:\nLength:\nBeer Stops:\nFriendliness:\nOn After:")).toEqual({
      trailType: null,
      trailLengthText: null,
      trailLengthMinMiles: null,
      trailLengthMaxMiles: null,
      difficulty: null,
      dogFriendly: null,
      onAfter: null,
    });
  });

  it("reads each label once, in any order, with the spellings hares use", () => {
    expect(extractTemplateFields("on-after: Marble Downtown\nTrail Type: A-B\ntype: A-A\nLength: 3-4 mi")).toEqual({
      onAfter: "Marble Downtown",
      trailType: "A-B",
      trailLengthText: "3-4 mi",
      trailLengthMinMiles: 3,
      trailLengthMaxMiles: 4,
    });
  });

  it("reads no dog verdict when the Friendliness line speaks for one of the two trails", () => {
    expect(readLine("Friendliness: No kiddos or doggos recommended for Eagle; Turkey is 🤷‍♂️").dogFriendly).toBeNull();
    expect(readLine("Friendliness: Dog friendly on the Turkey trail").dogFriendly).toBeNull();
    expect(readLine("Friendliness: Dog friendly").dogFriendly).toBe(true);
  });

  it("does not take a label from a link or from a longer label", () => {
    expect(extractTemplateFields("Details: https://example.com/type: A-A\nOn After After: Santa Fe Plaza")).toEqual({});
  });
});

describe("extractTemplateFields: Type", () => {
  it.each([
    ["Type: A-A", "A-A"],
    ["Type: A-B (about 1.5 mile difference with shuttle/ catapults)", "A-B (about 1.5 mile difference with shuttle/ catapults)"],
    ["Type: A-A; SW corner of Highland Park", "A-A; SW corner of Highland Park"],
    ["Type: TBD", null],
    ["Type: ?", null],
    [`Type: ${"A-A ".repeat(30)}`, null],
  ])("%j → %j", (line, trailType) => {
    expect(readLine(line).trailType).toBe(trailType);
  });
});

describe("extractTemplateFields: Trail and Dog friendly lines (#3710, #3780)", () => {
  it.each<[string, Record<string, unknown>]>([
    ["TRAIL: A to A", { trailType: "A to A" }],
    ["Trail: A - B!!! This means trail ends not near where we are starting!", { trailType: "A - B" }],
    ["Trail: 3-3.5mi R#nner, 2-2.5mi W@lker", {}],
    ["Trail Type: AtoA/AtoB/AtoA'/AtoZ", { trailType: null }],
    ["Trail Type: A to A", { trailType: "A to A" }],
    ["Dog friendly: Yes", { dogFriendly: true }],
    ["DOG FRIENDLY: yes", { dogFriendly: true }],
    ["Dog friendly: No", { dogFriendly: false }],
    ["Dog friendly: kind of", { dogFriendly: null }],
    ["Dog Friendly: Yes/No/Trail Only", { dogFriendly: null }],
    ["Dog friendly:", { dogFriendly: null }],
  ])("%j", (line, expected) => {
    expect(readLine(line)).toEqual(expected);
  });

  it("reads Fort Collins #307's template", () => {
    expect(extractTemplateFields("TRAIL: A to A\nLENGTH: 4ish miles or less possibly how lost you wanks get\nDOG FRIENDLY: yes\nSTROLLER FRIENDLY: God no. Sorry folks!")).toEqual({
      trailType: "A to A",
      trailLengthText: "4ish miles or less possibly how lost you wanks get",
      trailLengthMinMiles: 4,
      trailLengthMaxMiles: 4,
      dogFriendly: true,
    });
  });
});

describe("extractTemplateFields: Length", () => {
  const bundle = (text: string | null, min: number | null, max: number | null) => ({
    trailLengthText: text,
    trailLengthMinMiles: min,
    trailLengthMaxMiles: max,
  });
  const lengthOf = (value: string) => readLine(`Length: ${value}`);

  it.each([
    ["3-4 miles", bundle("3-4 miles", 3, 4)],
    ["3.5 - 4", bundle("3.5 - 4", 3.5, 4)],
    ["About 4 miles", bundle("About 4 miles", 4, 4)],
    ["~ 4 miles", bundle("~ 4 miles", 4, 4)],
    ["~5 miles", bundle("~5 miles", 5, 5)],
    ["4-6+ miles", bundle("4-6+ miles", 4, 6)],
    ["3ish", bundle("3ish", 3, 3)],
    ["2.69 miles", bundle("2.69 miles", 2.69, 2.69)],
    ["3-4 miles. Moderate elevation gain and shiggy.", bundle("3-4 miles. Moderate elevation gain and shiggy.", 3, 4)],
  ])("reads the figure of %j", (value, expected) => {
    expect(lengthOf(value)).toEqual(expected);
  });

  it.each([
    // two trails: the text is the hares' own, no single distance to filter on
    "Turkey 3.69-4.69 miles, Eagles 6.9 miles",
    "3 mi Turkey 5 Eagle",
    "4 miles Eagles, less for turkeys",
    "3.69-4.69 miles, no Turkey-Eagle split, all off pavement",
    // a second figure, or a figure that is not miles
    "If Good weather - mapped 3.5 miles turkey. If shifty weather, then 2 miles.",
    "42 miles (lol but for real more like 3.78)",
    "Turkey/Eagle split ~ 3/69 miles",
    "5 km",
    // no figure to read
    "Four miles",
    "Short Trail 3 miles",
  ])("keeps %j as text and gives it no bounds", (value) => {
    expect(lengthOf(value)).toEqual(bundle(value, null, null));
  });

  it.each([
    "Short",
    "?",
    "TBD",
    // a duration is not a distance
    "2 hrs",
    "1.5 hours",
    "90 minutes",
    "There will be a trail.",
    "Gather at 6:30 Hares away at 7:00",
    "Launch from Bosque at Highway 550 in Bernalillo and Finish at Siphon Beach",
    "3-5 miles, desert shiggy, altitude gain with 2-3 beer checks to motivate you uphill. Great views, incredible stories.",
  ])("clears the bundle for %j (not a distance, or a paragraph the card would clip)", (value) => {
    expect(lengthOf(value)).toEqual(bundle(null, null, null));
  });
});

describe("leadingMiles", () => {
  it.each([
    ["3-4", { min: 3, max: 4 }],
    ["3.5 - 4 miles", { min: 3.5, max: 4 }],
    ["approx 5", { min: 5, max: 5 }],
    ["Approximately 2.5 miles", { min: 2.5, max: 2.5 }],
    ["~3", { min: 3, max: 3 }],
    ["5-3", null], // reversed
    ["3 or 4 miles, 5 with the loop", null],
    ["nine", null],
    ["10 meters", null],
    ["2 hrs", null],
    ["90 min", null],
    ["4 mi", { min: 4, max: 4 }], // "mi" is miles, not "min"
    ["", null],
  ])("%j → %j", (text, miles) => {
    expect(leadingMiles(text)).toEqual(miles);
  });
});

describe("extractTemplateFields: shiggy from Friendliness", () => {
  const difficultyOf = (friendliness: string) => readLine(`Friendliness: ${friendliness}`).difficulty;

  it.each([
    ["Dog and kid friendly if they can take the heat, 1/5 shiggy rating.", 1],
    ["No children, no pups, shiggy 2.5/5", 3],
    ["Hike in the East Mountains, shiggy ~ 4.69", 5],
    ["Shiggy level: 4", 4],
    ["shiggy scale 2", 2],
  ])("%j → %j", (friendliness, difficulty) => {
    expect(difficultyOf(friendliness)).toBe(difficulty);
  });

  it.each([
    "A-A, 3 miles",
    "Very Shiggy, all up hill - 42 miles",
    "Dog Friendly, 420 Friendly, (not for kids)",
    "its always good beer hunting weather and 4 leggers welcome",
    "B4 + FJS White Dress R*n: Saltburn Style",
    "Largely shiggy-free, dog friendly",
    "shiggy 7",
    "shiggy 0",
    "3/5 stars for kids",
    "",
  ])("is null for %j: a bare number in the line is never a shiggy level", (friendliness) => {
    expect(difficultyOf(friendliness)).toBeNull();
  });
});

describe("dogFriendlyFrom", () => {
  it.each([
    "Dog friendly",
    "Dog Friendly; Not Kid-Friendly",
    "Dog friendly? Yes. Kid Friendly? No.",
    "Dog Friendly, 420 Friendly, (not for kids)",
    "Dog Friendly: Yes",
    "Dog Yes, Kid No",
    "Dogs - yes, Kids - OK",
    "Dog friendly No Kids plz Short flat shig free",
    "No kids, dogs okay.",
    "No kids, but dogs are ok",
    "Dog friendly, but leave the kids at home.",
    "Largely shiggy-free, dog friendly; coitus trophies at your own risk.",
    "Dogs are always welcome cause they clean up the puke.",
    "Well mannered leashed dogs are welcome on trail and the O'Niell's patio.",
    "Doggos welcome on trail",
    "Kids-no, dogs-yes, urban shiggy",
    "Dogs are allowed",
    "Dogs welcome - no shiggy",
    "Dogs are welcome, not kids",
  ])("%j → yes", (friendliness) => {
    expect(dogFriendlyFrom(friendliness)).toBe(true);
  });

  it.each([
    "NOT DOG FRIENDLY.",
    "Not kid or dog friendly",
    "Not dog or kid friendly Expect shiggy. The bosque is a little flooded.",
    "No Dogs, No Kids",
    "No children, no pups, shiggy 2.5/5",
    "no kids no dogs",
    "Sry- no doggos or kiddos for this one",
    "Friendly only to cacti. No dogs, kids, or gringos.",
    "Light shiggy, minimal elevation change, Will be Dark!, No kids or dogs please",
    "Dog friendly: no",
    // the negation comes after the dog, past an auxiliary
    "Dogs are not allowed",
    "Dogs are not welcome",
    "Dogs are not friendly",
    "Dogs aren't allowed",
    "Dogs are not very friendly",
    "Dogs not permitted",
  ])("%j → no", (friendliness) => {
    expect(dogFriendlyFrom(friendliness)).toBe(false);
  });

  it.each([
    // hedged
    "Dog friendly if you hate your dog",
    "Dog friendly if you're dog can handle possible snow and mud.",
    "Not really dog friendly if you want to pet the alpacas.",
    "Dogs/kids might get dirty 😉 use your best judgement....",
    "Probably best without dogs and no coitus trophies.",
    "Kid friendly depending on parents, dog friendly, mostly uneven mesa",
    // dogs named without a verdict
    "Dogs/kids are acceptable with well trained parents.",
    "Dogs: On leash; Kids: On leash.",
    "Dog - on leash / walkable - not very steep",
    // pieces that disagree: the trail and the on-after
    "This hash is Kid-friendly! Trail is dog friendly, but on-after will be indoors (not dog friendly).",
    // a "not" that answers nothing about the dog
    "Dogs not a problem",
    // a negation too far from the dog to refuse it
    "Not recommended for kids or dogs as it will be hot.",
    // no dog in it at all
    "Not shin friendly, wear shiggy socks or pants.",
    "Kid Friendly: Yes! (if you don’t really love them)",
    "No human children, but fur babies welcome!",
    "?",
    "",
  ])("%j → unknown", (friendliness) => {
    expect(dogFriendlyFrom(friendliness)).toBeNull();
  });
});

describe("extractTemplateFields: On After", () => {
  const onAfterOf = (block: string) => extractTemplateFields(block).onAfter;

  it.each([
    ["On After: Rumor Brewing", "Rumor Brewing"],
    ["On After:\nSidewinders", "Sidewinders"],
    ["On After: On-After: Boxing Bear on Candelaria and Tramway", "Boxing Bear on Candelaria and Tramway"],
    ["On After: Rumor Brewing and Pizza\n28 Arroyo Seco Rd, Cedar Crest, NM 87008", "Rumor Brewing and Pizza, 28 Arroyo Seco Rd, Cedar Crest, NM 87008"],
    // the venue stops at a blank line, a next label, or two address lines
    ["On After: Poki Poki Cevicheria\n\nNOTE: THIS TRAIL STARTS AT 2 PM", "Poki Poki Cevicheria"],
    ["On After: The Railyard\n\n---\n\nPrelube will be at Violet Crown", "The Railyard"],
    ["On After: The Mine Shaft Tavern & Cantina, Madrid NM\nType: A-A\nLength: 5 miles", "The Mine Shaft Tavern & Cantina, Madrid NM"],
    ["On After: TACO's house for a BBQ\nNote: On After in BYOB, please also bring a side", "TACO's house for a BBQ"],
    ["On After: Bar\n1 Main St\nTown, NM\nA third line of prose", "Bar, 1 Main St, Town, NM"],
    // a map link pasted after the venue is not part of it
    ["On After: The Hopper  https://maps.app.goo.gl/YWq2wjSXir2B5BhPA?g_st=i", "The Hopper"],
    ["On After: Bosque Brewery Cottonwood\nhttps://maps.app.goo.gl/B4eMkFTm6BmntT4JA", "Bosque Brewery Cottonwood"],
    // phone autocorrect capitalises a link that starts a line
    ["On After: The Hopper\nHttps://maps.app.goo.gl/B4eMkFTm6BmntT4JA", "The Hopper"],
  ])("reads %j", (block, venue) => {
    expect(onAfterOf(block)).toBe(venue);
  });

  it.each([
    "On After:",
    "On After: TBD",
    "On After: tbd",
    "On After: TBD!",
    "On After: TBD at trail",
    "On After: On-After TBD by pack",
    "On After: TBD but most likely Hops Brewery",
    "On After: Not sure yet",
    "On After: No venue as of yet",
    "On After: No formal on after planned. 4 beers in 30-ish minutes is enough.",
    "On After: Will be deciding at final circle 👌",
    "On After: Post one in the group!", // jHavelina's template prompt (#4220)
    "On After: https://www.jemezmountainbrewhouse.com/",
    `On After: ${"Casa De Skittles and Dicks, 5208 Corundum Ct. NW. We will provide food and drinks. ".repeat(3)}`,
  ])("is null for %j: no venue named, a bare link, or a paragraph", (block) => {
    expect(onAfterOf(block)).toBeNull();
  });
});

/** Charlotte H3 Meetup #1255 (9 Jan 2027): every line is bold Markdown, and lines sit in their own paragraphs. */
const CHARLOTTE_1255 =
  "**Trail # 1255 - Elections, Dips, & Spreads!**\n\n**Hare: Leo**\n\n**Shiggy: TBD**\n\n**Turds (dogs): Not this the**\n\n**Extra Credit:**\n\n**Pre-lube: TBD**\n\n**On After: Andrews**";
/** Charlotte H3 Meetup #1252 (31 Oct 2026): the same labels without bold. */
const CHARLOTTE_1252 =
  "**Trail # 1252**\nTheme: Zombie AlpacaLips\nHare: LeoharDead\nTrail Type: Infected Zombie Hares in the Woods\nShiggy: 2.69\nTurds (dogs): Bring em', more meat for the hares.\nExtra Credit: Not Available\nPre-lube: 1:00pm Picasso's Sports Café\n\n230 E Harris Blvd, Charlotte, NC 28262\nOn After: Surf Inn\n\n3549 N Sharon Amity Rd, Charlotte, NC 28205";
/** jHavelina H3 calendar #2101 (3 Oct 2026). */
const JHAV_2101 =
  "Hare(s): Touching Me Softly\nStart Location: Loma Alta Trailhead\nBitch (Dog) Friendly: No\nHash Cash: $5\nTrail Type: A-A\nPre Lube: Rocking K Ranch\nOn Afters: Pack decision at circle\n\nWe're the jHavelina Hash House Harriers";

describe("extractTemplateFields: Charlotte H3 (#3276) and jHavelina H3 (#4220)", () => {
  it("reads Charlotte's plain labels, pre-lube included", () => {
    expect(extractTemplateFields(CHARLOTTE_1252)).toEqual({
      trailType: "Infected Zombie Hares in the Woods",
      difficulty: 3,
      dogFriendly: null, // "Bring em'" is no verdict the reader trusts
      prelube: "1:00pm Picasso's Sports Café",
      onAfter: "Surf Inn",
    });
  });

  it("reads the same labels when the line is bold Markdown", () => {
    expect(extractTemplateFields(CHARLOTTE_1255)).toEqual({
      difficulty: null,
      dogFriendly: null,
      prelube: null,
      onAfter: "Andrews",
    });
    expect(readLine("**On After:** Surf Inn").onAfter).toBe("Surf Inn");
    expect(readLine("**Turds (dogs): No**").dogFriendly).toBe(false);
  });

  it("reads jHavelina's spellings", () => {
    expect(extractTemplateFields(JHAV_2101)).toEqual({
      trailType: "A-A",
      dogFriendly: false,
      prelube: "Rocking K Ranch",
      onAfter: "Pack decision at circle",
    });
  });

  it.each([
    ["Pre Lube: BOGI's house @ 11am", "BOGI's house @ 11am"],
    ["Pre-Lube: The Compound at Check-in, 4:30", "The Compound at Check-in, 4:30"],
    ["Prelube: Zerai's Bar", "Zerai's Bar"],
    ["Pre Lube: TBD", null],
    ["Pre Lube:", null],
    ["Pre Lube: Post one in the group!", null],
  ])("reads %j as %j", (line, expected) => {
    expect(readLine(line)).toEqual({ prelube: expected });
  });
});

it("reads the price under a HASH CASH heading (#3807)", () => {
  expect(headedHashCash("### 💰 HASH CASH\n£5 per hasher")).toBe("£5");
  expect(headedHashCash("Bring hash cash")).toBeUndefined();
});
