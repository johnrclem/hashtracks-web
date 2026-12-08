import { stripPlaceholder } from "./utils";

/**
 * Trail length and Shiggy (difficulty) values as kennels write them: "3.69 miles",
 * "2-4 Miles", "Shiggy: 2.69". Shared by adapters that read these fields from
 * free text (Tidewater H3 detail pages, cHARLOTtesville H3 posts).
 */

/**
 * Numbers written in `text`: "3.69 miles" → [3.69], "2-4 Miles" → [2, 4].
 * Reads runs of digits and dots, so no regex repeats inside a repeat.
 */
function readNumbers(text: string): number[] {
  const numbers: number[] = [];
  for (const token of text.match(/[\d.]+/g) ?? []) {
    const digitAt = token.search(/\d/);
    if (digitAt >= 0) numbers.push(Number.parseFloat(token.slice(digitAt)));
  }
  return numbers;
}

/** Parse "2-4 Miles" / "2.69" / "Yes" into verbatim text + numeric bounds. */
export function parseTrailLength(raw: string | undefined): {
  text: string | null;
  min: number | null;
  max: number | null;
} {
  const text = stripPlaceholder(raw);
  if (!text) return { text: null, min: null, max: null };
  // Read the numbers, then use a plain `includes("-")` to detect a range —
  // avoids the backtracking-prone `\d+...\s*-\s*\d+...` pattern (S8786).
  const nums = readNumbers(text);
  if (nums.length >= 2 && text.includes("-")) return { text, min: nums[0], max: nums[1] };
  if (nums.length >= 1) return { text, min: nums[0], max: nums[0] };
  // Unparseable (e.g. "Yes") — keep verbatim text, clear bounds (atomic bundle).
  return { text, min: null, max: null };
}

/** Parse a Shiggy value into an Int 1–5 (rounded). Out-of-range → null. */
export function parseShiggy(raw: string | undefined): { difficulty: number | null; text: string | null } {
  const text = stripPlaceholder(raw);
  if (!text) return { difficulty: null, text: null };
  const [v] = readNumbers(text);
  if (v === undefined) return { difficulty: null, text };
  if (!Number.isFinite(v) || v < 1 || v > 5) return { difficulty: null, text };
  return { difficulty: Math.round(v), text };
}
