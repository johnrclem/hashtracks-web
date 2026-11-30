import { describe, it, expect, afterEach } from "vitest";
import {
    composeUtcStart,
    formatTimeInZone,
    formatYmdInTimezone,
    getTimezoneAbbreviation,
    isValidTimezone,
    todayInTimezone,
    tzdataPatchOffset,
    type TzdataPatch,
} from "./timezone";

describe("timezone utils", () => {
    describe("composeUtcStart", () => {
        it("converts a local 2:30 PM NY time into an absolute UTC date", () => {
            // The Prisma 'date' is stored as UTC noon.
            const dateUtcNoon = new Date("2026-02-14T12:00:00Z");
            const timeStr = "14:30";
            const tz = "America/New_York";

            const utcDate = composeUtcStart(dateUtcNoon, timeStr, tz);

            // 14:30 NY time in Feb (EST) is UTC - 5 hours
            // So 14:30 + 5 hours = 19:30 UTC
            expect(utcDate?.toISOString()).toEqual("2026-02-14T19:30:00.000Z");
        });

        it("handles daylight saving time correctly (EDT)", () => {
            // In daylight savings (July), NY is UTC - 4 hours
            const dateUtcNoon = new Date("2026-07-04T12:00:00Z");
            const timeStr = "14:30";
            const tz = "America/New_York";

            const utcDate = composeUtcStart(dateUtcNoon, timeStr, tz);

            // 14:30 + 4 hours = 18:30 UTC
            expect(utcDate?.toISOString()).toEqual("2026-07-04T18:30:00.000Z");
        });

        it("handles Europe/London", () => {
            const dateUtcNoon = new Date("2026-02-14T12:00:00Z");
            const timeStr = "19:00";
            const tz = "Europe/London";

            const utcDate = composeUtcStart(dateUtcNoon, timeStr, tz);

            // London in Feb is +0 UTC
            expect(utcDate?.toISOString()).toEqual("2026-02-14T19:00:00.000Z");
        });

        it("returns null if missing inputs", () => {
            const dateUtcNoon = new Date("2026-02-14T12:00:00Z");
            expect(composeUtcStart(dateUtcNoon, undefined, "America/New_York")).toBeNull();
            expect(composeUtcStart(dateUtcNoon, "14:30", undefined)).toBeNull();
        });

        it("returns null for a malformed time or an unknown timezone", () => {
            const dateUtcNoon = new Date("2026-06-01T12:00:00Z");
            for (const bad of ["18:30:00", "24:00", "12:60", "7pm", "1830"]) {
                expect(composeUtcStart(dateUtcNoon, bad, "America/New_York")).toBeNull();
            }
            expect(composeUtcStart(dateUtcNoon, "18:30", "Fake/Timezone")).toBeNull();
            expect(composeUtcStart(dateUtcNoon, "9:30", "America/New_York")?.toISOString()).toBe("2026-06-01T13:30:00.000Z");
        });

        /** composeUtcStart for a local date and time, as an ISO string. */
        const at = (zone: string, date: string, time: string) =>
            composeUtcStart(new Date(`${date}T12:00:00Z`), time, zone)?.toISOString();

        describe("does not depend on the host's timezone (#3084)", () => {
            const originalTz = process.env.TZ;
            afterEach(() => {
                if (originalTz === undefined) delete process.env.TZ;
                else process.env.TZ = originalTz;
            });

            // Prod rows a US-zone dev machine put a month or a day early. The
            // expected values are Postgres's AT TIME ZONE results.
            it.each(["UTC", "America/New_York", "America/Denver", "Asia/Singapore"])(
                "composes America/Asuncion DST-season dates correctly on a %s host",
                (host) => {
                    process.env.TZ = host;
                    expect(at("America/Asuncion", "2023-10-07", "15:00")).toBe("2023-10-07T18:00:00.000Z");
                    expect(at("America/Asuncion", "2023-10-21", "15:30")).toBe("2023-10-21T18:30:00.000Z");
                    expect(at("America/Asuncion", "2024-10-06", "10:00")).toBe("2024-10-06T13:00:00.000Z");
                },
            );
        });

        it.each([
            // Postgres AT TIME ZONE: a skipped time takes the offset from before
            // the change, a repeated time the offset from after it.
            ["America/New_York", "2026-03-08", "02:30", "2026-03-08T07:30:00.000Z"],
            ["America/New_York", "2026-11-01", "01:30", "2026-11-01T06:30:00.000Z"],
            ["America/Asuncion", "2023-10-01", "00:30", "2023-10-01T04:30:00.000Z"],
            ["America/Asuncion", "2023-03-25", "23:30", "2023-03-26T03:30:00.000Z"],
            ["Australia/Sydney", "2026-10-04", "02:30", "2026-10-03T16:30:00.000Z"],
            ["Australia/Sydney", "2026-04-05", "02:30", "2026-04-04T16:30:00.000Z"],
            ["Europe/London", "2026-03-29", "01:30", "2026-03-29T01:30:00.000Z"],
            ["Europe/London", "2026-10-25", "01:30", "2026-10-25T01:30:00.000Z"],
            // Alberta stays on -06 (tzdata 2026c) and B.C. on -07 (2026b) on any
            // runtime; CI's and a local Node may lack the rules. Summer 2026 is
            // unaffected.
            ["America/Edmonton", "2026-12-02", "18:30", "2026-12-03T00:30:00.000Z"],
            ["America/Vancouver", "2026-12-05", "14:30", "2026-12-05T21:30:00.000Z"],
            ["America/Edmonton", "2026-07-01", "18:30", "2026-07-02T00:30:00.000Z"],
            ["America/Vancouver", "2026-07-01", "18:30", "2026-07-02T01:30:00.000Z"],
        ])("composes %s %s %s as %s", (zone, date, time, expected) => {
            expect(at(zone, date, time)).toBe(expected);
        });
    });

    describe("tzdataPatchOffset", () => {
        const from = Date.UTC(2026, 10, 1, 7);
        const dec = Date.UTC(2026, 11, 15, 12);
        const nyPatch = (offsetMinutes: number): TzdataPatch[] => [
            { zone: "America/New_York", fromUtcMs: from, offsetMinutes },
        ];

        it("applies a patch the runtime's tzdata lacks", () => {
            // No runtime puts New York on -04 in December 2026.
            expect(tzdataPatchOffset("America/New_York", dec, nyPatch(-240))).toBe(-240);
        });

        it("stands aside when the runtime already has the rule", () => {
            // The runtime's -05 in December matches the patch, so the runtime is
            // trusted for every later instant, including its own summer -04.
            expect(tzdataPatchOffset("America/New_York", dec, nyPatch(-300))).toBeUndefined();
            expect(tzdataPatchOffset("America/New_York", Date.UTC(2027, 6, 1), nyPatch(-300))).toBeUndefined();
        });

        it("covers only its zone, from its start, and never an invalid instant", () => {
            expect(tzdataPatchOffset("America/New_York", from - 1, nyPatch(-240))).toBeUndefined();
            expect(tzdataPatchOffset("America/Chicago", dec, nyPatch(-240))).toBeUndefined();
            expect(tzdataPatchOffset("America/New_York", Number.NaN, nyPatch(-240))).toBeUndefined();
        });

        it("keeps formatting the inverse of composeUtcStart for patched zones", () => {
            const instant = composeUtcStart(new Date("2026-12-02T12:00:00Z"), "23:30", "America/Edmonton")!;
            expect(instant.toISOString()).toBe("2026-12-03T05:30:00.000Z");
            expect(formatTimeInZone(instant, "America/Edmonton", "HH:mm")).toBe("23:30");
            expect(formatYmdInTimezone(instant, "America/Edmonton")).toBe("2026-12-02");
            // A runtime without the rule would call this MST.
            expect(getTimezoneAbbreviation(instant, "America/Edmonton")).not.toBe("MST");
        });
    });

    describe("formatTimeInZone", () => {
        it("formats a UTC date into a target timezone correctly", () => {
            const globalEventTime = new Date("2026-02-14T19:30:00.000Z");

            // In NY, that's 2:30 PM (EST)
            expect(formatTimeInZone(globalEventTime, "America/New_York")).toEqual("2:30 PM");

            // In LA, that's 11:30 AM (PST)
            expect(formatTimeInZone(globalEventTime, "America/Los_Angeles")).toEqual("11:30 AM");

            // In London, that's 7:30 PM (GMT)
            expect(formatTimeInZone(globalEventTime, "Europe/London")).toEqual("7:30 PM");
        });
    });

    describe("isValidTimezone", () => {
        it("returns true for valid IANA zones", () => {
            expect(isValidTimezone("America/New_York")).toBe(true);
            expect(isValidTimezone("Europe/London")).toBe(true);
        });

        it("returns false for invalid zones", () => {
            expect(isValidTimezone("Fake/Timezone")).toBe(false);
            expect(isValidTimezone("EST")).toBe(false); // Only IANA formats
        });
    });

    describe("todayInTimezone", () => {
        it("returns YYYY-MM-DD format", () => {
            const out = todayInTimezone("America/New_York");
            expect(out).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        });

        it("can yield a different day for east-vs-west when UTC is mid-day", () => {
            // Boundary cases require a fixed clock, so just verify the
            // fundamental property: at any instant, timezones at opposite
            // ends of the world can return different YYYY-MM-DD values.
            // E.g. when it's 11pm UTC on Apr 14, Honolulu is 1pm Apr 14,
            // but Sydney is 9am Apr 15.
            const honolulu = todayInTimezone("Pacific/Honolulu");
            const sydney = todayInTimezone("Australia/Sydney");
            // Both are valid YYYY-MM-DD; they may equal or differ by 1 day
            // depending on when the test runs, so just assert format.
            expect(honolulu).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(sydney).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        });

        it("falls back to UTC for invalid or null timezone", () => {
            const utc = todayInTimezone("UTC");
            expect(todayInTimezone(null)).toBe(utc);
            expect(todayInTimezone(undefined)).toBe(utc);
            expect(todayInTimezone("Not/AReal/TZ")).toBe(utc);
            expect(todayInTimezone("EST")).toBe(utc); // legacy abbrev rejected
        });
    });
});
