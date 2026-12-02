import { extractCoordsFromMapsUrl } from "@/lib/geo";
import { MAPS_PIN_RES, mapsLinkGivesPin, mapsLinkGivesPinSql } from "./maps-link-pin";

const PINS = [
  "https://www.google.com/maps/place/The+Swan/@52.7238,-1.7936,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d52.7238!4d-1.7936",
  "https://www.google.com/maps/@40.748,-73.985,15z",
  "https://maps.google.com/?q=40.748,-73.985",
  "https://maps.google.com/?q=40.748%2C-73.985",
  "https://maps.google.com/maps?ll=40.748,-73.985&z=14",
  // A search link with a numeric query is a pin (iCal resolveLocationUrl / normalizeLocMapUrl).
  "https://www.google.com/maps/search/?api=1&query=40.748,-73.985",
  "https://www.google.com/maps/search/?api=1&query=40.748%2C-73.985",
];
const NOT_PINS = [
  // Mickleover's sheet adapter (#3015): a search by venue text.
  "https://www.google.com/maps/search/?api=1&query=Chequers%20Inn%2C%20DE73%207JH",
  "https://www.google.com/maps/search/?api=1&query=The%20Furnace%2C%20DE1%203BX",
  "https://maps.google.com/?q=Kezar+Pub,+San+Francisco",
  "https://g.page/some-pub",
  "https://www.streetmap.co.uk/map?x=123&y=456",
];

describe("mapsLinkGivesPin", () => {
  it.each(PINS)("counts a link merge reads coordinates from: %s", (url) => {
    expect(extractCoordsFromMapsUrl(url)).not.toBeNull();
    expect(mapsLinkGivesPin(url)).toBe(true);
  });

  it.each(NOT_PINS)("does not count a link merge geocodes: %s", (url) => {
    expect(extractCoordsFromMapsUrl(url)).toBeNull();
    expect(mapsLinkGivesPin(url)).toBe(false);
  });

  it("counts the short links merge resolves", () => {
    expect(mapsLinkGivesPin("https://maps.app.goo.gl/AbCdEf123")).toBe(true);
    expect(mapsLinkGivesPin("https://goo.gl/maps/AbCdEf123")).toBe(true);
    expect(mapsLinkGivesPin("https://goo.gl/AbCdEf123")).toBe(false);
  });

  it("handles a missing link", () => {
    expect(mapsLinkGivesPin(null)).toBe(false);
    expect(mapsLinkGivesPin("")).toBe(false);
  });
});

describe("mapsLinkGivesPinSql", () => {
  it("embeds every pattern without breaking the SQL string", () => {
    const sql = mapsLinkGivesPinSql(`r."rawData"->>'locationUrl'`);
    expect(sql.match(/~\*/g)?.length).toBe(MAPS_PIN_RES.length);
    // Two quotes around each pattern and two around each 'locationUrl'; no pattern holds a quote.
    expect(sql.match(/'/g)?.length).toBe(4 * MAPS_PIN_RES.length);
  });
});
