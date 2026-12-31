import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { JointRunLink } from "@/lib/joint-run-links";
import { JointRunLine } from "./JointRunLine";

const { time } = vi.hoisted(() => ({ time: { preference: "EVENT_LOCAL" } }));
vi.mock("@/components/providers/time-preference-provider", () => ({ useTimePreference: () => time }));
vi.mock("@/lib/timezone", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/timezone")>()),
  getBrowserTimezone: () => "America/Los_Angeles",
}));

const link = (fields: Partial<JointRunLink> = {}): JointRunLink => ({
  eventId: "evt_ih3", kennelName: "Ithaca H3", runNumber: 1145, startTime: null, ...fields,
});
const html = (jointRuns?: JointRunLink[]) =>
  renderToStaticMarkup(createElement(JointRunLine, { event: { date: "2027-01-01T12:00:00.000Z", timezone: "America/New_York", jointRuns } }));
const text = (jointRuns?: JointRunLink[]) => html(jointRuns).replace(/<[^>]+>/g, "");

describe("JointRunLine", () => {
  it.each([
    ["the other kennel's number", [link()], "Also listed by Ithaca H3 as #1145"],
    ["a start that differs", [link({ startTime: "13:00" })], "Also listed by Ithaca H3 as #1145 for 1:00 PM"],
    ["no number", [link({ runNumber: null })], "Also listed by Ithaca H3"],
    ["every partner", [link(), link({ eventId: "evt_soh4", kennelName: "SOH4", runNumber: null })], "Also listed by Ithaca H3 as #1145, SOH4"],
  ])("shows %s", (_name, jointRuns, expected) => {
    expect(text(jointRuns)).toBe(expected);
  });

  it("shows the start in the visitor's zone when they chose that", () => {
    time.preference = "USER_LOCAL";
    try {
      expect(text([link({ startTime: "13:00" })])).toBe("Also listed by Ithaca H3 as #1145 for 10:00 AM");
    } finally {
      time.preference = "EVENT_LOCAL";
    }
  });

  it("links to the other event", () => {
    expect(html([link()])).toContain('href="/hareline/evt_ih3"');
  });

  it("renders nothing without links", () => {
    expect(html()).toBe("");
    expect(html([])).toBe("");
  });
});
