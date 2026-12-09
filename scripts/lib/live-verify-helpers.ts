/** Small helpers shared by the read-only `scripts/live-verify-*.ts` adapter checks. */
import type { RawEventData } from "@/adapters/types";

/** A venue longer than this is a pasted paragraph (`cleanOnAfterText` drops it too). */
export const MAX_VENUE_LENGTH = 160;
export const BARE_URL_RE = /^https?:\/\/\S+$/i;
export const compareText = (a: string, b: string) => a.localeCompare(b);
export const newestFirst = (a: RawEventData, b: RawEventData) => compareText(b.date, a.date);

/** How many events carry a value, an explicit null (clear), or no field at all (preserve). */
export function tally(events: RawEventData[], pick: (e: RawEventData) => string | null | undefined) {
  let value = 0, cleared = 0, absent = 0;
  for (const e of events) {
    const v = pick(e);
    if (v === undefined) absent++;
    else if (v === null) cleared++;
    else value++;
  }
  return { value, cleared, absent };
}

export function groupByKennel(events: RawEventData[]): Map<string, RawEventData[]> {
  const byKennel = new Map<string, RawEventData[]>();
  for (const e of events) {
    const list = byKennel.get(e.kennelTags[0]);
    if (list) list.push(e);
    else byKennel.set(e.kennelTags[0], [e]);
  }
  return byKennel;
}

/** A bare link (a photo or event URL) or a paragraph is never a venue. */
export function isSuspiciousVenue(value: string | null | undefined): boolean {
  return typeof value === "string" && (BARE_URL_RE.test(value) || value.length > MAX_VENUE_LENGTH);
}
