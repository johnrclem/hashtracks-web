import { tz, tzOffset } from "@date-fns/tz";
import { format } from "date-fns";
import { utcMidnightMs } from "@/lib/date";
import { formatTime, timeToMinutes } from "@/lib/format";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * A zone rule newer than the tzdata some runtimes ship (#3084). It applies
 * only while the runtime's own data lacks it, so a current runtime is never
 * overridden. It covers code that goes through this module; direct `Intl`
 * calls still use the runtime's data, so adapters convert instants with
 * localDateTimeInZone instead.
 *
 * Only zones HashTracks uses are listed. Add an entry before onboarding a
 * kennel in a zone whose rules changed in a recent tzdata release, and see
 * .claude/rules/prod-data-ops.md for the SQL side.
 */
export interface TzdataPatch {
    zone: string;
    /** First instant the rule changes the offset. */
    fromUtcMs: number;
    /** Offset from then on, in minutes east of UTC. */
    offsetMinutes: number;
}

const TZDATA_PATCHES: readonly TzdataPatch[] = [
    // tzdata 2026b: British Columbia stays on -07 from 2026-11-01 (02:00 PDT).
    { zone: "America/Vancouver", fromUtcMs: Date.UTC(2026, 10, 1, 9), offsetMinutes: -7 * 60 },
    // tzdata 2026c: Alberta stays on -06 from 2026-11-01 (02:00 MDT).
    { zone: "America/Edmonton", fromUtcMs: Date.UTC(2026, 10, 1, 8), offsetMinutes: -6 * 60 },
];

/** Six weeks after the change: past it, a runtime without the rule shows the old offset. */
const PATCH_PROBE_DELAY_MS = 42 * DAY_MS;

/** Whether the runtime lacks each patch's rule; a runtime's tzdata doesn't change, so probe once. */
const runtimeLacksPatch = new WeakMap<TzdataPatch, boolean>();
function runtimeLacks(patch: TzdataPatch): boolean {
    let lacks = runtimeLacksPatch.get(patch);
    if (lacks === undefined) {
        lacks = tzOffset(patch.zone, new Date(patch.fromUtcMs + PATCH_PROBE_DELAY_MS)) !== patch.offsetMinutes;
        runtimeLacksPatch.set(patch, lacks);
    }
    return lacks;
}

/** Each zone name's canonical zone (Canada/Mountain → America/Edmonton); an unknown name maps to itself. */
const canonicalZones = new Map<string, string>();
function canonicalZone(timeZone: string): string {
    let zone = canonicalZones.get(timeZone);
    if (zone === undefined) {
        try {
            zone = new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
        } catch {
            zone = timeZone;
        }
        canonicalZones.set(timeZone, zone);
    }
    return zone;
}

/**
 * The patched offset of `timeZone` at `instantMs`, or undefined when no patch
 * applies (the runtime already has the rule, or none covers that instant).
 * A patch covers its zone's links too. `patches` is a parameter for tests.
 */
export function tzdataPatchOffset(
    timeZone: string,
    instantMs: number,
    patches: readonly TzdataPatch[] = TZDATA_PATCHES,
): number | undefined {
    if (Number.isNaN(instantMs)) return undefined;
    for (const patch of patches) {
        if (instantMs < patch.fromUtcMs) continue;
        // ICU's canonical names aren't always IANA's (Asia/Kolkata → Asia/Calcutta), so compare both sides.
        if (canonicalZone(patch.zone) !== canonicalZone(timeZone)) continue;
        if (runtimeLacks(patch)) return patch.offsetMinutes;
    }
    return undefined;
}

/** UTC offset of `timeZone` at `instantMs` in minutes east of UTC; NaN for an unknown zone. */
function zoneOffsetMinutes(timeZone: string, instantMs: number): number {
    return tzdataPatchOffset(timeZone, instantMs) ?? tzOffset(timeZone, new Date(instantMs));
}

/**
 * Creates an exact global UTC Date representing the start time of an event.
 *
 * Works from offsets alone, so the result doesn't depend on the host's own
 * timezone. Around a DST change it matches Postgres's `AT TIME ZONE`: a local
 * time skipped by a spring-forward takes the offset from before the change,
 * and a repeated local time takes the offset from after it.
 *
 * @param dateUtcNoon The date part (stored in DB as UTC noon of the local day)
 * @param timeStr Local time string "HH:MM" (24-hour)
 * @param timezone IANA timezone string (e.g., "America/New_York")
 * @returns An absolute Date object representing the global start time, or
 *   null for a missing or malformed time or an unknown timezone
 */
export function composeUtcStart(
    dateUtcNoon: Date,
    timeStr: string | null | undefined,
    timezone: string | null | undefined
): Date | null {
    if (!timeStr || !timezone) return null;
    const minuteOfDay = timeToMinutes(timeStr);
    if (minuteOfDay === null) return null;
    // The local wall-clock time, written as if it were UTC.
    const wallMs = utcMidnightMs(dateUtcNoon) + minuteOfDay * MINUTE_MS;
    if (Number.isNaN(wallMs)) return null;

    // The real instant lies within 14 hours of wallMs, so the offsets a day
    // either side bracket any DST change that could affect it.
    const before = zoneOffsetMinutes(timezone, wallMs - DAY_MS);
    if (Number.isNaN(before)) return null; // unknown zone
    const after = zoneOffsetMinutes(timezone, wallMs + DAY_MS);
    // Use the later offset unless the instant it gives doesn't have it (a
    // skipped hour). A repeated hour fits both and takes the later one.
    const useAfter = before === after || zoneOffsetMinutes(timezone, wallMs - after * MINUTE_MS) === after;
    // Offsets with seconds (local mean time) are fractional minutes.
    return new Date(Math.round(wallMs - (useAfter ? after : before) * MINUTE_MS));
}

/**
 * The local date ("YYYY-MM-DD") and wall-clock time ("HH:MM") of `instant` in
 * `timezone`: the inverse of composeUtcStart, with the same tzdata patches.
 * Adapters use it to read a UTC instant as local time. Null for an invalid
 * date or an unknown zone, so the caller picks its own fallback
 * (formatTimeInZone falls back to the host's zone instead).
 *
 * `runtimeTzdata` skips the patches. Use it only to undo a conversion the
 * runtime itself made from a local time (node-ical's TZID values): reading
 * back with the same data returns the source's own wall-clock time, where a
 * patch would move it.
 */
export function localDateTimeInZone(
    instant: Date,
    timezone: string,
    { runtimeTzdata = false }: { runtimeTzdata?: boolean } = {},
): { date: string; time: string } | null {
    const instantMs = instant.getTime();
    if (Number.isNaN(instantMs)) return null;
    const offset = runtimeTzdata ? tzOffset(timezone, instant) : zoneOffsetMinutes(timezone, instantMs);
    if (Number.isNaN(offset)) return null;
    // The local wall-clock time, written as if it were UTC. An offset with
    // seconds (local mean time) loses them when the minutes are read, as in Intl.
    const wall = new Date(instantMs + Math.round(offset * MINUTE_MS)).toISOString();
    return { date: wall.slice(0, 10), time: wall.slice(11, 16) };
}

/**
 * Gets the user's local timezone from their browser setting.
 */
export function getBrowserTimezone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
        return "America/New_York"; // Safe fallback
    }
}

/**
 * Format `date` as wall-clock time in `timezone`, applying the same tzdata
 * patches as composeUtcStart so the two stay inverses.
 */
function formatInZone(date: Date, timezone: string, fmt: string): string {
    try {
        const patched = tzdataPatchOffset(timezone, date.getTime());
        if (patched !== undefined) {
            return format(new Date(date.getTime() + patched * MINUTE_MS), fmt, { in: tz("UTC") });
        }
        return format(date, fmt, { in: tz(timezone) });
    } catch {
        return format(date, fmt); // Fallback to system local if error
    }
}

/**
 * Formats an absolute Date object into a readable time string in a specific timezone.
 */
export function formatTimeInZone(date: Date, timezone: string, fmt = "h:mm a"): string {
    return formatInZone(date, timezone, fmt);
}

/**
 * Format a local "HH:MM" time for display in `displayTz`, anchored to the
 * event's date. Composes an absolute instant from (date, time, eventTimezone)
 * and renders it in `displayTz`; falls back to plain HH:MM AM/PM formatting
 * when timezone data is unavailable. Shared by the card, detail panel, and full
 * detail page so the start–end range renders consistently (#2135).
 */
export function formatLocalTimeForDisplay(
    dateUtcNoon: string,
    time: string,
    eventTimezone: string | null,
    displayTz: string | null,
): string {
    const composed = eventTimezone ? composeUtcStart(new Date(dateUtcNoon), time, eventTimezone) : null;
    return composed && displayTz ? formatTimeInZone(composed, displayTz) : formatTime(time);
}

/**
 * Formats an absolute Date object into a readable date string in a specific timezone.
 */
export function formatDateInZone(date: Date, timezone: string, fmt = "EEE, MMM d"): string {
    return formatInZone(date, timezone, fmt);
}

/**
 * Gets a short abbreviation for a given timezone at a specific point in time (e.g. EST/EDT).
 */
export function getTimezoneAbbreviation(date: Date, timezone: string): string {
    // A runtime lacking a patched rule would name the old zone (MST for Alberta).
    const patched = tzdataPatchOffset(timezone, date.getTime());
    if (patched !== undefined) return `GMT${patched < 0 ? "-" : "+"}${Math.abs(patched) / 60}`;
    try {
        const parts = Intl.DateTimeFormat("en-US", {
            timeZone: timezone,
            timeZoneName: "short",
        }).formatToParts(date);

        const tzPart = parts.find(p => p.type === "timeZoneName");
        return tzPart ? tzPart.value : "";
    } catch {
        return "";
    }
}

/**
 * Format any Date as YYYY-MM-DD in the given IANA timezone. Falls back to
 * UTC if the timezone is invalid.
 */
export function formatYmdInTimezone(date: Date, timezone: string | null | undefined): string {
    const zone = timezone && isValidTimezone(timezone) ? timezone : "UTC";
    return formatInZone(date, zone, "yyyy-MM-dd");
}

/**
 * Returns "today" as YYYY-MM-DD in the given IANA timezone. Used for trip
 * status comparisons (isPast / isSoon) so a Hawaii trip ending 2026-04-14
 * stays "active" while it's still 2026-04-14 in Honolulu, even after UTC
 * has rolled into 2026-04-15.
 */
export function todayInTimezone(timezone: string | null | undefined): string {
    return formatYmdInTimezone(new Date(), timezone);
}

/**
 * Validates whether a provided string is a valid IANA timezone.
 */
export function isValidTimezone(timezone: string): boolean {
    if (!timezone || typeof timezone !== "string") return false;
    // Require IANA format (Region/City) — reject legacy abbreviations like "EST"
    if (timezone !== "UTC" && !timezone.includes("/")) return false;

    try {
        Intl.DateTimeFormat(undefined, { timeZone: timezone });
        return true;
    } catch {
        return false;
    }
}
