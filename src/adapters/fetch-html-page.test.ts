import { fetchHTMLPage } from "./utils";

vi.mock("./safe-fetch", () => ({ safeFetch: vi.fn() }));
import { safeFetch } from "./safe-fetch";

describe("fetchHTMLPage", () => {
  it("names the network error code when the connection fails (#3967)", async () => {
    const cause = Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" });
    vi.mocked(safeFetch).mockRejectedValue(new TypeError("fetch failed", { cause }));
    const page = await fetchHTMLPage("https://example.org/runs");
    if (page.ok) throw new Error("expected a failed fetch");
    expect(page.result.errors).toEqual(["Fetch failed: TypeError: fetch failed (UND_ERR_CONNECT_TIMEOUT)"]);
    expect(page.result.errorDetails?.fetch?.[0].message).toContain("UND_ERR_CONNECT_TIMEOUT");
  });
});
