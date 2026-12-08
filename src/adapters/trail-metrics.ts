import { stripPlaceholder } from "./utils";

/**
 * Trail length and Shiggy (difficulty) values as kennels write them: "3.69 miles",
 * "2-4 Miles", "Shiggy: 2.69". Shared by adapters that read these fields from
 * free text (Tidewater H3 detail pages, cHARLOTtesville H3 posts).
 */

/** Parse "2-4 Miles" / "2.69" / "Yes" into verbatim text + numeric bounds. */
export function parseTrailLength(raw: string | undefined): {
  text: string | null;
  min: number | null;
  max: number | null;
} {
  const text = stripPlaceholder(raw);
  if (!text) return { text: null, min: null, max: null };
  // Match the numbers, then use a plain `includes("-")` to detect a range —
  // avoids the backtracking-prone `\d+...\s*-\s*\d+...` pattern (S8786).
  const nums = text.match(/\d+(?:\.\d+)?/g);
  if (nums && nums.length >= 2 && text.includes("-")) {
    return { text, min: Number.parseFloat(nums[0]), max: Number.parseFloat(nums[1]) };
  }
  if (nums && nums.length >= 1) {
    const v = Number.parseFloat(nums[0]);
    return { text, min: v, max: v };
  }
  // Unparseable (e.g. "Yes") — keep verbatim text, clear bounds (atomic bundle).
  return { text, min: null, max: null };
}

/** Parse a Shiggy value into an Int 1–5 (rounded). Out-of-range → null. */
export function parseShiggy(raw: string | undefined): { difficulty: number | null; text: string | null } {
  const text = stripPlaceholder(raw);
  if (!text) return { difficulty: null, text: null };
  const m = /(\d+(?:\.\d+)?)/.exec(text);
  if (!m) return { difficulty: null, text };
  const v = Number.parseFloat(m[1]);
  if (!Number.isFinite(v) || v < 1 || v > 5) return { difficulty: null, text };
  return { difficulty: Math.round(v), text };
}
