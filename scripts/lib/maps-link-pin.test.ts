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
  // Directions links: merge reads the destination, a place or plain coordinates.
  "https://www.google.com/maps/dir//Sublette+Park,+St.+Louis,+MO/@38.5971,-90.4216,12z/data=!4m8!4m7!1m0!1m5!1m1!1s0x1:0x2!2m2!1d-90.2824!2d38.6075",
  "https://www.google.com/maps/dir//Sublette+Park,+St.+Louis,+MO/data=!4m9!4m8!1m0!1m5!1m1!19sChIJ!2m2!1d-90.2824!2d38.6075!3e0",
  "https://www.google.com/maps/dir//38.6733962,-90.3562148/@38.6322581,-90.390739,19220m/data=!3m1!1e3",
  "https://www.google.com/maps/dir//38.6733962,-90.3562148?entry=ttu",
  "https://www.google.com/maps/dir/Union+Station/38.6386,+-90.2849/data=!3m1!1e3",
  "https://www.google.com/maps/dir/Sabre+Springs+Park/data=!4m7!4m6!1m5!1m4!1s0x1:0x2!8m2!3d32.9509019!4d-117.0961758",
  // Links named with the coordinates themselves.
  "https://www.google.com/maps/place/37.456571+126.990082",
  "https://www.google.com/maps/place/40%C2%B050'14.7%22N+3%C2%B032'26.8%22W",
  "https://www.google.com/maps/place/ 37.542526+127.016940",
  "https://www.google.com/maps/place/24.735667, 46.331389",
  "https://www.google.com/maps/place/+40%C2%B050'14.7%22N+3%C2%B032'26.8%22W",
  "https://www.google.com/maps/search/-33.873530,+151.229978?entry=tts",
  "https://www.google.com/maps/search/32.910452%2C-117.082769",
];
const NOT_PINS = [
  "https://www.google.com/maps/search/Chequers+Inn,+DE73+7JH",
  "https://www.google.com/maps/place/1521+Washington+Place,+San+Diego",
  // A directions link with only a map view names no place.
  "https://www.google.com/maps/dir//Sublette+Park,+St.+Louis,+MO/@38.5971,-90.4216,12z",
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
