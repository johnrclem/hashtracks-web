/**
 * One-shot backfill for Dienstag Schnitzeljagd Truppe (dst-h3), runs #38-#68, June 2010 to
 * 4 January 2011 (#3520).
 *
 * HashTracks already has these 31 runs, from the Stuttgart calendar. Their calendar titles are
 * only "DST H3", so 27 show the first line of the description as the title ("Hi DST'ers!"), and
 * with no hare or run number they all count as schedule-only ("Usual schedule"). The kennel's own
 * archive has both: http://dsth3.gotothehash.net/trails2010.html and trails2011.html, joined by
 * date. Every calendar event matched one archive row.
 *
 * The rows go through the merge pipeline instead of a data migration because
 * `refreshScheduleOnlyFlags` reads RawEvents: an edited Event alone would keep the badge. Each row
 * carries its calendar instance's own link, so it replaces that instance's older RawEvent there.
 * Fields left out (venue, time, description) keep their stored values. Four titles that are right
 * as they are stay ("DST H3 50th Run", three plain "DST H3").
 *
 * Years outside the calendar's 90-day window, so no scrape or reconcile reaches these rows.
 *
 * Usage:
 *   Dry run:  npx tsx scripts/backfill-dst-h3-2010-history.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-dst-h3-2010-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";

const SOURCE_NAME = "Stuttgart H3 Google Calendar";
const KENNEL_TIMEZONE = "Europe/Berlin";
const CALENDAR_ID = "1op2o8a7q9k5gif7m7b4n2ft7g";
const SERIES_ID = "qpftir1nshouf2ie797rojni1k";

/** [date, run number, hares, title when it isn't "DST #N"] */
const RUNS: [date: string, runNumber: number, hares: string, title?: string][] = [
  ["2010-06-08", 38, "Dutchy"],
  ["2010-06-15", 39, "Hazukashii"],
  ["2010-06-22", 40, "Weenie Woman & The Saint"],
  ["2010-06-29", 41, "Frank & Beans"],
  ["2010-07-06", 42, "Dutchy", "DST H3"],
  ["2010-07-13", 43, "Hazukashii", "DST H3"],
  ["2010-07-20", 44, "Yark Sucker"],
  ["2010-07-27", 45, "Shut Up"],
  ["2010-08-03", 46, "NN Dale"],
  ["2010-08-10", 47, "Darling"],
  ["2010-08-17", 48, "Flour"],
  ["2010-08-24", 49, "Puking Cougar"],
  ["2010-08-31", 50, "Weenie Woman & The Saint", "DST H3 50th Run"],
  ["2010-09-07", 51, "Dutchy"],
  ["2010-09-14", 52, "Hazukashii"],
  ["2010-09-21", 53, "Hazukashii"],
  ["2010-09-28", 54, "Yark Sucker"],
  ["2010-10-05", 55, "Loser"],
  ["2010-10-12", 56, "Tinman", "DST H3"],
  ["2010-10-19", 57, "Darling"],
  ["2010-10-26", 58, "Pole Dancer"],
  ["2010-11-02", 59, "Flour"],
  ["2010-11-09", 60, "Hazukashii"],
  ["2010-11-16", 61, "Weenie Woman & The Saint"],
  ["2010-11-23", 62, "Hazukashii"],
  ["2010-11-30", 63, "Dutchy"],
  ["2010-12-07", 64, "Tinman"],
  ["2010-12-14", 65, "Dutchy"],
  ["2010-12-21", 66, "Weenie Woman & The Saint"],
  ["2010-12-28", 67, "Hazukashii"],
  ["2011-01-04", 68, "Weenie Woman"],
];

/** The link of the weekly series' instance on that date (18:30 in Stuttgart). */
function calendarLink(date: string): string {
  const utcHour = date < "2010-10-31" ? 16 : 17;
  const instance = `${SERIES_ID}_${date.replaceAll("-", "")}T${utcHour}3000Z ${CALENDAR_ID}@g`;
  return `https://www.google.com/calendar/event?eid=${Buffer.from(instance).toString("base64").replace(/=+$/, "")}`;
}

/** The archive rows as RawEvents. */
export function loadDstH3History(): RawEventData[] {
  return RUNS.map(([date, runNumber, hares, title]) => ({
    date,
    kennelTags: ["dst-h3"],
    title: title ?? `DST #${runNumber}`,
    runNumber,
    hares,
    sourceUrl: calendarLink(date),
  }));
}

if (process.argv[1]?.endsWith("backfill-dst-h3-2010-history.ts")) {
  runBackfillScript({
    sourceName: SOURCE_NAME,
    kennelTimezone: KENNEL_TIMEZONE,
    label: "Loading DST H3 archive rows #38-#68",
    fetchEvents: async () => loadDstH3History(),
  }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
