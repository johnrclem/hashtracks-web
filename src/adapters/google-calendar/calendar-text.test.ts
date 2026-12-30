import { SOURCES } from "../../../prisma/seed-data/sources";
import { buildRawEventFromGCalItem, compileSourceConfigPatterns } from "./adapter";
import { extractTrailProse } from "./trail-prose";
import { extractTemplateFields } from "./template-fields";
import { buildRawEventFromApollo } from "../meetup/adapter";
import { isVenueUndecided } from "../utils";
import { extractHares } from "../hare-extraction";
import { compileSilentSkipRules, matchSilentSkip } from "../skip-rules";

type Config = NonNullable<Parameters<typeof buildRawEventFromGCalItem>[1]>;

function build(item: Record<string, unknown>, config: Config = {}) {
  const event = buildRawEventFromGCalItem(
    { id: "e1", status: "confirmed", start: { dateTime: "2026-10-31T18:30:00-05:00" }, summary: "Trail", ...item } as never,
    { defaultKennelTag: "k", ...config },
    compileSourceConfigPatterns(config),
  );
  if (!event) throw new Error("event was dropped");
  return event;
}

describe("GCal venue that is not decided yet", () => {
  it.each([
    "TBD (Memphis, TN)",
    "TBD @ 123 Somplace Avenue, Jacksonville , FL",
    "Location TBD",
    "Venue: TBA",
    "Somewhere in Downtown Detroit -- Location is TBD for now!",
  ])("treats %j as undecided", (text) => expect(isVenueUndecided(text)).toBe(true));

  it.each([
    "TBA but will be near Rock n’ Bowl, 3016 S. Carrollton Avenue.",
    "Cadover Bridge. O/D.   TBC.",
    "Saint Matthews C of E School Derriford Plymouth - ///Urgent.snow.stand O/D TBC",
    "TBD Brewing, 12 Main St",
  ])("keeps %j", (text) => expect(isVenueUndecided(text)).toBe(false));

  it("clears a stored venue and sends no map link (#3885)", () => {
    const event = build({ location: "Somewhere in Downtown Detroit -- Location is TBD for now!" });
    expect(event.location).toBeNull();
    expect(event.locationUrl).toBeUndefined();
  });

  it("drops it from a \"w/ Hares - Location TBD\" title", () => {
    const event = build({ summary: "Christmas Eve Trail w/ PSA & Haystack - Location TBD" });
    expect(event).toMatchObject({ title: "Christmas Eve Trail", hares: "PSA & Haystack" });
    expect(event.location).toBeUndefined();
  });
});

describe("GCal opt-in text settings", () => {
  it("reads \"Hash Cash/Fee\" (#3908)", () => {
    expect(build({ description: "Hash Cash/Fee: $3" }).cost).toBe("$3");
  });

  it("reads 6:69 pm as 7:09 pm (#3872)", () => {
    const item = { summary: "🌲 EH3 Hashy Hour 🍺 6:69 pm- Wetlands", start: { date: "2026-10-30" } };
    expect(build(item, { includeAllDayEvents: true }).startTime).toBe("19:09");
  });

  it("reads a venue label the built-ins miss, only when the source lists it (#3937)", () => {
    const description = "Where this shitty trail lurks: 9835 East Way Drive, Semmes AL 36575";
    expect(build({ description }).location).toBeUndefined();
    const locationPatterns = [String.raw`^Where this [^:\n]{0,30}trail lurks:\s*([^\n]+)`];
    expect(build({ description }, { locationPatterns }).location).toBe("9835 East Way Drive, Semmes AL 36575");
    expect(build({ description, location: "Langan Park" }, { locationPatterns }).location).toBe("Langan Park");
  });

  it.each([
    ["There is no run fee. Bring your own drinks", String.raw`\b(no run fee)\b`, "Free"],
    ["The H5 is a manuwahi (no cost) event", String.raw`\bmanuwahi \((no (?:cost|charge))\)`, "Free"],
    ["Free Hash!! It's hot!", String.raw`^(Free) (?:trail|hash)\b`, "Free"],
    ["we have to pay the whittier h3 hash cash of $5 but", String.raw`\bhash cash of (\$\d+)`, "$5"],
  ])("reads the fee in %j", (description, pattern, cost) => {
    expect(build({ description }).cost).toBeUndefined();
    expect(build({ description }, { costPatterns: [pattern] }).cost).toBe(cost);
  });

  it("prefers a labelled fee over costPatterns", () => {
    expect(build({ description: "Free trail\nHash Cash: $7" }, { costPatterns: ["^(Free) trail"] }).cost).toBe("$7");
  });

  it("reads an on-after sentence, and clears it when the venue is open (#3802)", () => {
    const onAfterPatterns = [String.raw`^On after will be ([^.!\n]+?)(?= they have\b|[.!\n]|$)`];
    expect(build({ description: "On after will be Taco Rosa Newport Beach they have Happy Hour" }, { onAfterPatterns }).onAfter)
      .toBe("Taco Rosa Newport Beach");
    expect(build({ description: "On after will be TBD" }, { onAfterPatterns }).onAfter).toBeNull();
  });

  it("uses the description's map link as the pin, with or without a venue (#3858)", () => {
    const config = { descriptionMapLink: true };
    const link = "https://maps.app.goo.gl/aaDUotBu4uPePGgr5?g_st=al";
    expect(build({ description: `No signs use GPS\n\n${link}` }).locationUrl).toBeUndefined();
    expect(build({ description: `No signs use GPS\n\n${link}` }, config).locationUrl).toBe(link);
    expect(build({ description: `<a href="${link}">map</a>`, location: "Goat Pond" }, config).locationUrl).toBe(link);
  });

  it("reads trail prose only for the listed kennels", () => {
    const description = "Trail will be about 3.5 miles.";
    expect(build({ description }, { readTrailProse: ["other"] })).not.toHaveProperty("trailLengthText");
    expect(build({ description }, { readTrailProse: ["k"] }).trailLengthMinMiles).toBe(3.5);
  });
});

describe("extractTrailProse (#3916 Honolulu H5)", () => {
  it("shows both options and the range across them", () => {
    expect(extractTrailProse("The turkey option will be around 3 miles; eagle option will be approximately 3.69 miles.")).toEqual({
      trailLengthText: "around 3 miles / approximately 3.69 miles", trailLengthMinMiles: 3, trailLengthMaxMiles: 3.69,
    });
  });

  it("reads a range, a level and dogs", () => {
    const text = "Trail will be 3-4 miles long (Shiggy level 2). None of the trail will be stroller-friendly, but trail is *keiki* (kids) and hash dog-friendly.";
    expect(extractTrailProse(text)).toEqual({
      trailLengthText: "3-4 miles", trailLengthMinMiles: 3, trailLengthMaxMiles: 4, difficulty: 2, dogFriendly: true,
    });
  });

  it("gives an upper bound no minimum", () => {
    expect(extractTrailProse("The trail will be less than 3 miles")).toMatchObject({ trailLengthMinMiles: null, trailLengthMaxMiles: 3 });
  });

  it.each([
    ["a figure for one of the two trails", "Turkeys get 3 miles, eagles get 4."],
    ["levels that differ", "The eagle option has shiggy level 2. The turkey option has shiggy level 1."],
    ["a level range", "Shiggy level 2-3 depending on the path"],
    ["a level off the scale", "The trail has shiggy level 0"],
    ["the walk from parking", "Mother Waldron Park is about 1/4 mile from Howzit. The trail starts .5 miles from the station"],
    ["dogs on one trail only", "The turkey option will be dog-friendly"],
  ])("states nothing for %s", (_label, text) => expect(extractTrailProse(text)).toEqual({}));
});

describe("Fort Eustis template labels (#3784)", () => {
  it("reads Length, Mileage, Shiggy and De-Trails", () => {
    expect(extractTemplateFields("Length: 3~5 mi\nShiggy: 2.69\nOn after: Brickhouse Tavern")).toEqual({
      trailLengthText: "3~5 mi", trailLengthMinMiles: 3, trailLengthMaxMiles: 5, difficulty: 3, onAfter: "Brickhouse Tavern",
    });
    expect(extractTemplateFields("De-Trails : A - A trail\nShiggy : 0.69\nMileage : about 3.5")).toEqual({
      trailType: "A - A", difficulty: null, trailLengthText: "about 3.5", trailLengthMinMiles: 3.5, trailLengthMaxMiles: 3.5,
    });
  });

  it("clears on an unanswered label", () => {
    expect(extractTemplateFields("Length: ?\nShiggy: ?")).toEqual({
      trailLengthText: null, trailLengthMinMiles: null, trailLengthMaxMiles: null, difficulty: null,
    });
  });

  it("is off for a Meetup group unless the source asks for it", () => {
    const post = { __typename: "Event", id: "1", title: "Trail #2591", dateTime: "2026-11-07T15:00:00-05:00", description: "Length: 3~5 mi" };
    expect(buildRawEventFromApollo(post, {}, "feh3")).not.toHaveProperty("trailLengthText");
    expect(buildRawEventFromApollo(post, {}, "feh3", undefined, false, undefined, { blocks: new Set(), readTemplateFields: true }))
      .toMatchObject({ trailLengthMinMiles: 3, trailLengthMaxMiles: 5 });
  });
});

describe("calendar text edge cases found in review", () => {
  it.each([
    "Joe's Bar, 123 Main St, Detroit. On-after location TBD",
    "Central Park, New York (exact location TBD)",
    "TBC (The Brewing Company), 12 High St",
  ])("keeps the named venue in %j", (text) => expect(isVenueUndecided(text)).toBe(false));

  it("takes the description's venue when LOCATION is undecided", () => {
    const event = build({ location: "TBD (Memphis, TN)", description: "Where: Overton Park, 1914 Poplar Ave" });
    expect(event.location).toBe("Overton Park, 1914 Poplar Ave");
  });

  it("does not store an undecided venue from the description", () => {
    const event = build({ location: "https://maps.app.goo.gl/abcDEF", description: "Where: TBD (Memphis, TN)" });
    expect(event.location).not.toBe("TBD (Memphis, TN)");
    expect(build({ description: "Where: TBD (Memphis, TN)" }).location).toBeNull();
  });

  it("reads a clean map link, and never over LOCATION's own", () => {
    const config = { descriptionMapLink: true };
    expect(build({ description: "Start: https://maps.app.goo.gl/AbC123&nbsp;<br>Bring beer" }, config).locationUrl).toBe("https://maps.app.goo.gl/AbC123");
    const own = { location: "https://maps.app.goo.gl/START1", description: "On after: https://maps.app.goo.gl/PUB99" };
    expect(build(own, config).locationUrl).toBe("https://maps.app.goo.gl/START1");
    expect(build({ ...own, location: "TBD (Chiang Mai)" }, config).locationUrl).toBeUndefined();
  });

  it("clears the on-after when its line says TBD, and leaves it alone without one", () => {
    const config = { onAfterPatterns: ["^on after: (.+)$"] };
    expect(build({ description: "On After: TBD" }, config).onAfter).toBeNull();
    expect(build({ description: "Bring beer" }, config)).not.toHaveProperty("onAfter");
  });

  it("survives a wrong-typed readTrailProse", () => {
    expect(build({ description: "The trail is 3 miles." }, { readTrailProse: true } as never)).not.toHaveProperty("trailLengthText");
  });

  it("keeps the Shiggy line's level beside a Friendliness line", () => {
    expect(extractTemplateFields("Shiggy: 3\nFriendliness: Dogs welcome")).toMatchObject({ difficulty: 3, dogFriendly: true });
  });

  it.each([
    "The trail is not stroller or dog friendly.",
    "None of the trail is dog-friendly.",
    "Trails aren't dog friendly.",
    "Trail is not stroller-friendly or dog-friendly",
  ])("reads %j as no dogs", (text) => expect(extractTrailProse(text).dogFriendly).toBe(false));

  it("keeps a negation in its own clause", () => {
    const text = "None of the trail will be stroller-friendly, but trail is keiki (kids) and hash dog-friendly.";
    expect(extractTrailProse(text).dogFriendly).toBe(true);
  });

  it("reads \".5 miles\" as half a mile", () => {
    expect(extractTrailProse("The trail is about .5 miles.")).toMatchObject({ trailLengthMinMiles: 0.5, trailLengthMaxMiles: 0.5 });
  });

  it.each([
    "Trail starts 30 miles north of Honolulu.",
    "The eagle trail is 5 miles. The eagle beer check is at 3 miles.",
  ])("reads no length from %j", (text) => expect(extractTrailProse(text)).not.toHaveProperty("trailLengthText"));

  it("reads no level from a shiggy range", () => {
    expect(extractTrailProse("The trail is shiggy level 2.5-3.5.")).not.toHaveProperty("difficulty");
  });

  it("ends hare names at a street", () => {
    expect(extractHares("Hares are Just Bob at Main St. Bring dogs")).toBe("Just Bob at Main St");
  });
});

describe("LAH3 hares named only in the title (#4307)", () => {
  const config = SOURCES.find((s) => s.name === "LAH3 Google Calendar")?.config as Config;

  it.each([
    ["LAH3 - Naughty Ice and Dandy Man Cam", "Naughty Ice and Dandy Man Cam", "LAH3 Trail"],
    ["LAH3 - Cervix-A-Lot", "Cervix-A-Lot", "LAH3 Trail"],
    ["LAH3 - EARLY START! Cell Yor Ass & Hard In The Saddle", "Cell Yor Ass & Hard In The Saddle", "LAH3 - EARLY START!"],
    ["LAH3 - Open contact Scooby to Hare", undefined, "LAH3 - Open contact Scooby to Hare"],
    ["LAH3 - Superhero Hash 2027", undefined, "LAH3 - Superhero Hash 2027"],
    ["LAH3 - Return to El Seguendo!", undefined, "LAH3 - Return to El Seguendo!"],
    ["LAH3 - Chalk of Many Colors Trail", undefined, "LAH3 - Chalk of Many Colors Trail"],
  ])("%j → %j", (summary, hares, title) => {
    const event = build({ summary }, config);
    expect(event.hares ?? undefined).toBe(hares);
    expect(event.title).toBe(title);
  });
});

describe("Houston joint runs (#4313)", () => {
  const config = SOURCES.find((s) => s.name === "Houston Hash Calendar")?.config as Config;

  it.each([
    ["Space City H3 #334 - Joint Trail with Galveston H3", ["space-city-h3", "galh3"]],
    ["Galveston H3 #21 - Joint Trail with Space City H3", ["galh3", "space-city-h3"]],
    ["Galveston H3 #22", ["galh3"]],
    ["Space City H3 #335", ["space-city-h3"]],
  ])("files %j under %j", (summary, kennels) => {
    expect(build({ summary }, config).kennelTags).toEqual(kennels);
  });
});

describe("Larryville H3 calendar (#4279, #4280)", () => {
  const config = SOURCES.find((s) => s.name === "Larryville H3 Google Calendar")?.config as Config;

  it.each([
    ["Join MIA for the 715th running of the Larryville Hash House Harriers!", "MIA"],
    ["Dress up and join your hares Pussy Patrol and Just Zack for the 698th running", "Pussy Patrol and Just Zack"],
    ["Join your belated birthday-gorl hare, Creams4Streams, for the 683rd-Y running", "Creams4Streams"],
    ["Dip your bill with hares Inspect Her Hot Pocket and Liquor Up Front, Jimmy in the Back for the 711th running", "Inspect Her Hot Pocket and Liquor Up Front, Jimmy in the Back"],
    ["Join Pussy Patrol and an undetermined number of cohares for a long ass run", "Pussy Patrol"],
  ])("reads the hares in %j", (description, hares) => {
    expect(build({ description }, config).hares).toBe(hares);
  });

  it.each([
    "Join [REDACTED] for the 707th running of the Larryville Hash House Harriers!",
    "Join the Larryville Hash House Harriers and Cupid for our 669th trail.",
    "Join Larryville H3 for the 720th running",
  ])("reads no hares in %j", (description) => {
    expect(build({ description }, config).hares).toBeUndefined();
  });

  it.each(["MISMANAGEMENT", "LH3 MISMAN MEETING", "Misman / necklace making party"])(
    "does not list %j",
    (summary) => expect(() => build({ summary }, config)).toThrow("event was dropped"),
  );

  it.each([
    ["Secret Satan", "*Private Event*", true],
    ["TaTa Game Night!", "This is a LH3 TaTa event/Private-ish party.", true],
    ["LH3 #720 - Trail", "Private party in the back room afterwards", false],
  ])("skips a private party: %j", (summary, description, skipped) => {
    const rules = compileSilentSkipRules((config as Record<string, unknown>).silentlySkipPatterns);
    expect(matchSilentSkip(build({ summary, description }, config), rules) !== null).toBe(skipped);
  });
});
