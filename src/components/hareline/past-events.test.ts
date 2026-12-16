import { appendOlderPage, dropFailedPages, storeFirstPage, type PastPages } from "./past-events";
import type { HarelineEvent } from "./EventCard";

vi.mock("@/app/hareline/actions", () => ({ loadEventsForTimeMode: vi.fn(), loadMorePastEvents: vi.fn() }));

const events = (...ids: string[]) => ids.map((id) => ({ id })) as HarelineEvent[];
const ids = (pages: PastPages, key: string) => {
  const list = pages[key];
  return list === "failed" ? list : list?.events.map((e) => e.id);
};

describe("storeFirstPage", () => {
  it("files a late answer under its own scope, not the one now on screen", () => {
    const pages = storeFirstPage({ "2026-12-16|london": { events: events("l1"), hasMore: true } },
      "2026-12-16|chicago", { events: events("c1"), hasMore: false });

    expect(ids(pages, "2026-12-16|london")).toEqual(["l1"]);
    expect(ids(pages, "2026-12-16|chicago")).toEqual(["c1"]);
  });

  it("drops lists loaded on an earlier UTC day", () => {
    const pages = storeFirstPage({ "2026-12-15|chicago": { events: events("old"), hasMore: true } },
      "2026-12-16|chicago", { events: events("new"), hasMore: true });

    expect(Object.keys(pages)).toEqual(["2026-12-16|chicago"]);
  });
});

describe("appendOlderPage", () => {
  const loaded: PastPages = { chicago: { events: events("c3", "c2"), hasMore: true } };

  it("adds the page after the events it continues, and takes over its hasMore", () => {
    const pages = appendOlderPage(loaded, "chicago", "c2", { events: events("c1"), hasMore: false });

    expect(pages.chicago).toEqual({ events: events("c3", "c2", "c1"), hasMore: false });
  });

  it("ignores a page for a list that was dropped or reloaded meanwhile, which would leave a gap", () => {
    const page = { events: events("c0"), hasMore: false };

    expect(appendOlderPage({}, "chicago", "c2", page)).toEqual({});
    expect(appendOlderPage(loaded, "chicago", "c1", page)).toBe(loaded);
  });
});

describe("dropFailedPages", () => {
  it("forgets only the lists that failed, so a retry keeps the loaded ones", () => {
    const loaded = { events: events("c1"), hasMore: true };

    expect(dropFailedPages({ chicago: loaded, london: "failed" })).toEqual({ chicago: loaded });
  });
});
