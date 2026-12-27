/**
 * A 12-hour clock time written inside other text: "4pm Carlucci Land Mini Golf",
 * "7km @ 12:30pm", "Time: 3 p.m.", "Noon start". Returns where the time stands as
 * well as its value, so an adapter can take it out of a venue or hare cell.
 */
import { formatAmPmTime } from "./utils";

const MERIDIEM_TIME_RE = /(?<![\d:.])(\d{1,2})(?:[:.](\d\d))?\s?([ap])\.?\s?m\b\.?/i;
const NOON_RE = /\b(?:12\s|12)?(?:noon|midday)\b/i;

export interface ClockMention {
  /** "HH:MM", 24-hour. */
  time: string;
  /** Where the mention starts in the text, and where the text after it starts. */
  start: number;
  end: number;
}

/** The first am/pm time (or "noon") in `text`, or undefined when it names none. */
export function findClockTime(text: string): ClockMention | undefined {
  const m = MERIDIEM_TIME_RE.exec(text);
  const hour = m ? Number.parseInt(m[1], 10) : 0;
  const minute = m?.[2] ? Number.parseInt(m[2], 10) : 0;
  if (m && hour >= 1 && hour <= 12 && minute <= 59) {
    return { time: formatAmPmTime(hour, minute, `${m[3]}m`), start: m.index, end: m.index + m[0].length };
  }
  const noon = NOON_RE.exec(text);
  return noon ? { time: "12:00", start: noon.index, end: noon.index + noon[0].length } : undefined;
}
