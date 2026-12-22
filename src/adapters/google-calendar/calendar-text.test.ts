import { buildRawEventFromGCalItem, compileSourceConfigPatterns } from "./adapter";
import { extractTrailProse } from "./trail-prose";
import { extractTemplateFields } from "./template-fields";
import { buildRawEventFromApollo } from "../meetup/adapter";
import { isVenueUndecided } from "../utils";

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

  it("reads an on-after sentence, and nothing when the venue is open (#3802)", () => {
    const onAfterPatterns = [String.raw`^On after will be ([^.!\n]+?)(?= they have\b|[.!\n]|$)`];
    expect(build({ description: "On after will be Taco Rosa Newport Beach they have Happy Hour" }, { onAfterPatterns }).onAfter)
      .toBe("Taco Rosa Newport Beach");
    expect(build({ description: "On after will be TBD" }, { onAfterPatterns })).not.toHaveProperty("onAfter");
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
