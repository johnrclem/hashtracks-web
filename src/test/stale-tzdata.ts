/**
 * Make `Intl.DateTimeFormat` answer like a runtime with tzdata older than
 * 2026b: British Columbia and Alberta still fall back to standard time each
 * November (#3084). Everything that reads zones through Intl sees it
 * (node-ical, @date-fns/tz, the TZDATA_PATCHES probe), so a test on a current
 * runtime runs as a stale one would. Returns a function that restores Intl.
 *
 * Only the winters tests use are listed. Install it before the code under
 * test first formats in these zones: node-ical and @date-fns/tz cache their
 * formatters per zone.
 */

import { onTestFinished } from "vitest";

const runtimeTzdata = Object.getOwnPropertyDescriptor(process.versions, "tz")!;

/** Make `process.versions.tz` report `tz` until the current test ends. */
export function stubRuntimeTzdata(tz: string | undefined): void {
  Object.defineProperty(process.versions, "tz", { ...runtimeTzdata, value: tz });
  onTestFinished(() => {
    Object.defineProperty(process.versions, "tz", runtimeTzdata);
  });
}

type Window = readonly [fromUtcMs: number, toUtcMs: number];

const STALE_WINTERS: Record<string, { standardZone: string; windows: readonly Window[] }> = {
  // PST (-08) between the old fall-back and spring-forward instants.
  "America/Vancouver": {
    standardZone: "Etc/GMT+8",
    windows: [
      [Date.UTC(2026, 10, 1, 9), Date.UTC(2027, 2, 14, 10)],
      [Date.UTC(2027, 10, 7, 9), Date.UTC(2028, 2, 12, 10)],
    ],
  },
  // MST (-07).
  "America/Edmonton": {
    standardZone: "Etc/GMT+7",
    windows: [
      [Date.UTC(2026, 10, 1, 8), Date.UTC(2027, 2, 14, 9)],
      [Date.UTC(2027, 10, 7, 8), Date.UTC(2028, 2, 12, 9)],
    ],
  },
};

export function emulateStaleTzdata(): () => void {
  const RealDateTimeFormat = Intl.DateTimeFormat;

  function StaleDateTimeFormat(
    locales?: string | string[],
    options?: Intl.DateTimeFormatOptions,
  ): Intl.DateTimeFormat {
    const real = new RealDateTimeFormat(locales, options);
    const rule = STALE_WINTERS[real.resolvedOptions().timeZone];
    if (!rule) return real;
    const standard = new RealDateTimeFormat(locales, { ...options, timeZone: rule.standardZone });
    const pick = (date?: Date | number) => {
      const ms = date === undefined ? Date.now() : Number(date);
      return rule.windows.some(([from, to]) => ms >= from && ms < to) ? standard : real;
    };
    return {
      format: (date?: Date | number) => pick(date).format(date),
      formatToParts: (date?: Date | number) => pick(date).formatToParts(date),
      resolvedOptions: () => real.resolvedOptions(),
    } as Intl.DateTimeFormat;
  }
  StaleDateTimeFormat.supportedLocalesOf = RealDateTimeFormat.supportedLocalesOf;

  Intl.DateTimeFormat = StaleDateTimeFormat as unknown as typeof Intl.DateTimeFormat;
  return () => {
    Intl.DateTimeFormat = RealDateTimeFormat;
  };
}
