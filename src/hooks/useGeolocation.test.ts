import { isLocationAllowed } from "./useGeolocation";

describe("isLocationAllowed", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const withPermission = (query: () => Promise<{ state: string }>) => {
    vi.stubGlobal("navigator", { permissions: { query } });
  };

  it("is true only once the visitor has allowed it, so asking then shows no prompt", async () => {
    withPermission(async () => ({ state: "granted" }));
    expect(await isLocationAllowed()).toBe(true);

    withPermission(async () => ({ state: "prompt" }));
    expect(await isLocationAllowed()).toBe(false);
  });

  it("is false in browsers that can't say", async () => {
    withPermission(() => Promise.reject(new TypeError("unsupported")));
    expect(await isLocationAllowed()).toBe(false);

    vi.stubGlobal("navigator", {});
    expect(await isLocationAllowed()).toBe(false);
  });
});
