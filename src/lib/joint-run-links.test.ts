import { DISPLAY_EVENT_WHERE } from "@/lib/event-filters";
import { JOINT_RUNS_SELECT, toJointRunLinks } from "./joint-run-links";

const DAY = new Date("2027-01-01T12:00:00Z");
const other = (fields = {}) => ({
  jointEvent: { id: "evt_ih3", date: DAY, runNumber: 1145, startTime: "13:00", kennel: { shortName: "Ithaca H3" }, ...fields },
});

it("selects only listings with a public card that no admin dismissed", () => {
  expect(JOINT_RUNS_SELECT.where).toEqual({ dismissedAt: null, jointEvent: DISPLAY_EVENT_WHERE });
});

describe("toJointRunLinks", () => {
  it("gives the other listing's kennel and number, and its start when that differs", () => {
    expect(toJointRunLinks({ date: DAY, startTime: "13:09", jointRuns: [other()] })).toEqual([
      { eventId: "evt_ih3", kennelName: "Ithaca H3", runNumber: 1145, startTime: "13:00" },
    ]);
  });

  it("leaves out a start that is the same", () => {
    expect(toJointRunLinks({ date: DAY, startTime: "13:00", jointRuns: [other()] })?.[0].startTime).toBeNull();
  });

  it("is undefined, so absent from a JSON payload, when nothing is linked or the other run moved", () => {
    expect(toJointRunLinks({ date: DAY, startTime: null, jointRuns: [] })).toBeUndefined();
    const moved = other({ date: new Date("2027-01-02T12:00:00Z") });
    expect(toJointRunLinks({ date: DAY, startTime: null, jointRuns: [moved] })).toBeUndefined();
  });
});
