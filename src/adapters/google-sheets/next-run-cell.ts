import type { RawEventData } from "../types";
import { cleanLocationName, isVenueUndecided, parse12HourTime, stripPlaceholder } from "../utils";

/** "RS2H3 2863 Fri 01 Jan 2027 2:00 pm": run number, date and, when set, the start. */
const NEXT_RUN_LINE_RE = /\b(\d{3,5}) [A-Z][a-z]{2},? (\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})\b(.*)$/;
const TIME_RE = /\b\d{1,2}:\d{2} ?[ap]m\b/i;
const HARE_RE = /^hares? ?:/i;
const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";

export type NextRun = Pick<RawEventData, "date" | "runNumber" | "title" | "hares" | "location" | "startTime" | "description">;

/** The lines under the "Next run" heading, down to the "." or empty cell that ends the block. */
function nextRunLines(rows: readonly string[][]): string[] {
  for (const [rowIdx, row] of rows.entries()) {
    const column = row.findIndex((cell) => /^next run$/i.test(cell.trim()));
    if (column < 0) continue;
    const cells = rows.slice(rowIdx + 1).map((below) => below[column]?.trim() ?? "");
    const end = cells.findIndex((cell) => cell === "" || cell === ".");
    return cells.slice(0, end < 0 ? undefined : end).flatMap((cell) => cell.split("\n")).map((line) => line.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Read RS2H3's "Next run" block on the sheet's first tab (#4362, #4363):
 *
 *   Next run
 *   RS2H3 2863 Fri 01 Jan 2027 2:00 pm
 *   New Year's Hangover Family Day @ Repulse Bay
 *   Hare :Hopeless
 *   Repulse Bay beach - Family Day Run
 *
 * The long-range tab drops a run once it is the next one, so this block is the only place it is listed.
 */
export function parseNextRunCell(rows: readonly string[][]): NextRun | null {
  const lines = nextRunLines(rows);
  const headIdx = lines.findIndex((line) => NEXT_RUN_LINE_RE.test(line));
  const head = NEXT_RUN_LINE_RE.exec(lines[headIdx] ?? "");
  if (!head) return null;
  const [, runNumber, day, monthName, year, rest] = head;
  const month = MONTHS.indexOf(monthName) / 3 + 1;
  if (!Number.isInteger(month) || month < 1) return null;

  const body = lines.slice(headIdx + 1);
  const hareIdx = body.findIndex((line) => HARE_RE.test(line));
  const headline = body.slice(0, hareIdx < 0 ? 1 : hareIdx).join(" ");
  const notes = hareIdx < 0 ? body.slice(1) : body.slice(hareIdx + 1);
  const at = headline.lastIndexOf("@");
  const place = at < 0 ? undefined : stripPlaceholder(headline.slice(at + 1).trim());
  // The first note can spell the place out: "Repulse Bay beach - Family Day Run".
  const fuller = notes[0]?.split(" - ")[0].trim();
  const venue = place && fuller?.toLowerCase().startsWith(place.toLowerCase()) ? fuller : place;
  const time = TIME_RE.exec(rest)?.[0];

  return {
    date: `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`,
    runNumber: Number.parseInt(runNumber, 10),
    title: stripPlaceholder((at < 0 ? headline : headline.slice(0, at)).trim()),
    hares: hareIdx < 0 ? undefined : stripPlaceholder(body[hareIdx].replace(HARE_RE, "").trim()),
    location: venue && !isVenueUndecided(venue) ? cleanLocationName(venue) ?? undefined : undefined,
    startTime: time ? parse12HourTime(time) : undefined,
    description: notes.join("\n") || undefined,
  };
}
