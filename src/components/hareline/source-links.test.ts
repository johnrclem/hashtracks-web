import { buildSourceLinks } from "./source-links";

describe("buildSourceLinks (#3767)", () => {
  it("lists a source URL that is also stored as an EventLink once", () => {
    const url = "https://hashrego.com/events/tbh3-12-down-downs-2026";
    const links = buildSourceLinks(url, [{ url, label: "Hash Rego" }]);
    expect(links.map((l) => l.url)).toEqual([url]);
  });

  it("keeps two different links", () => {
    const links = buildSourceLinks("https://www.facebook.com/events/1", [
      { url: "https://hashrego.com/events/x", label: "Hash Rego" },
    ]);
    expect(links.map((l) => l.url)).toEqual(["https://www.facebook.com/events/1", "https://hashrego.com/events/x"]);
  });

  it("drops non-http links and handles a missing source URL", () => {
    const links = buildSourceLinks(null, [
      { url: "javascript:alert(1)", label: "x" },
      { url: "https://vh3.ca/run/1", label: "Website" },
    ]);
    expect(links.map((l) => l.url)).toEqual(["https://vh3.ca/run/1"]);
  });
});
