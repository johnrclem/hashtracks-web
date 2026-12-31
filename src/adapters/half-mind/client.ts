/**
 * Honest client for Half-Mind's public finder API (half-mind.com).
 * Identifies itself, sends no disguise headers, never retries, and keeps
 * only the fields we need (never contact emails).
 */
import { safeFetch } from "@/adapters/safe-fetch";
import { DAY_MS, toUtcNoon } from "@/lib/kennel-status";
import { safeUrl } from "@/lib/safe-url";

export const HALF_MIND_API_URL = "https://half-mind.com/api/v1/kennels.php";
export const HALF_MIND_USER_AGENT = "HashTracks/1.0 (+https://www.hashtracks.xyz)";

/** A listing's status as Half-Mind reports it. */
export type HalfMindListingStatus = "alive" | "unknown" | "dead";
/** A stored row's `externalStatus`: the listing's status, or "missing" once a complete response stops listing it. */
export type HalfMindStatus = HalfMindListingStatus | "missing";

export interface HalfMindScope {
  country: string;
  state?: string;
}

export function scopeKey(s: HalfMindScope): string {
  return s.state ? `${s.country}/${s.state}` : s.country;
}

export interface HalfMindListing {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  country: string;
  latitude: number | null;
  longitude: number | null;
  status: HalfMindListingStatus;
  lastVerifiedAt: Date | null;
  schedule: string | null;
  /** The schedule entries as Half-Mind gives them, e.g. "Every Other Saturday 15:00 All Year". */
  scheduleEntries: string[];
  website: string | null;
  facebookUrl: string | null;
}

export interface HalfMindResult {
  listings: HalfMindListing[];
  truncated: boolean;
  /** Request-level failures (network, non-200, non-JSON, wrong shape): the response is unusable. */
  errors: string[];
  /** Rows skipped as malformed; the other listings are good, but the response is incomplete. */
  rowErrors: string[];
}

const MAX_VERIFIED_AGE_DAYS = 365;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

/** A request-level failure: the response is unusable. */
function fail(msg: string): HalfMindResult {
  return { listings: [], truncated: false, errors: [msg], rowErrors: [] };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function mapStatus(row: Record<string, unknown>): HalfMindListingStatus {
  const status = typeof row.status === "string" ? row.status.trim().toLowerCase() : "";
  const state = typeof row.current_state === "string" ? row.current_state.trim().toLowerCase() : "";
  if (status === "dead" || state.includes("dead")) return "dead";
  if (state === "alive and verified") return "alive";
  return "unknown";
}

/** "YYYY-MM-DD[ HH:MM:SS]" -> that date at UTC noon; null when invalid or after today's UTC date. */
function parseVerifiedAt(v: unknown, now: Date): Date | null {
  if (typeof v !== "string") return null;
  const datePart = v.trim().slice(0, 10);
  const parts = datePart.split("-");
  if (parts.length !== 3 || parts[0].length !== 4 || parts[1].length !== 2 || parts[2].length !== 2) return null;
  const [y, m, d] = parts.map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1990) return null;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.getTime() > toUtcNoon(now) ? null : date;
}

function to12Hour(token: string): string | null {
  const m = TIME_RE.exec(token);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2];
  if (h > 23 || Number(min) > 59) return null;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return min === "00" ? `${h12} ${suffix}` : `${h12}:${min} ${suffix}`;
}

/** A trailing DST or ST marks a seasonal schedule. */
const SEASON_SUFFIX = new Map([
  ["DST", "(summer)"],
  ["ST", "(winter)"],
]);

function cleanScheduleEntry(entry: string): string | null {
  const words = entry.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let skipNext = false;
  for (const [i, w] of words.entries()) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (w.toLowerCase() === "all" && words.at(i + 1)?.toLowerCase() === "year") {
      skipNext = true;
      continue;
    }
    const season = i === words.length - 1 && words.length > 1 ? SEASON_SUFFIX.get(w) : undefined;
    out.push(season ?? to12Hour(w) ?? w);
  }
  const text = out.join(" ").trim();
  if (text === "" || text.toLowerCase() === "variable") return null;
  return text;
}

function scheduleEntries(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === "string");
  if (typeof raw !== "string") return [];
  const t = raw.trim();
  if (t.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(t.replaceAll("'", '"'));
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
    } catch {
      // fall through to bracket stripping
    }
    return t.slice(1, t.endsWith("]") ? -1 : undefined).split(",").map((s) => s.replaceAll("'", "").replaceAll('"', "").trim());
  }
  return [t];
}

export function cleanHalfMindSchedule(raw: unknown): string | null {
  const parts = scheduleEntries(raw)
    .map(cleanScheduleEntry)
    .filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function parseHalfMindResponse(body: unknown, now: Date): HalfMindResult {
  if (!isRecord(body) || !Array.isArray(body.items)) {
    return fail("Half-Mind response had an unexpected shape");
  }
  const listings: HalfMindListing[] = [];
  const rowErrors: string[] = [];
  body.items.forEach((row: unknown, index: number) => {
    if (!isRecord(row)) {
      rowErrors.push(`Half-Mind row ${index} is not an object`);
      return;
    }
    const idNum = num(row.id);
    const name = str(row.name);
    if (idNum === null || name === null) {
      rowErrors.push(`Half-Mind row ${index} is missing id or name`);
      return;
    }
    listings.push({
      id: String(idNum),
      name,
      city: str(row.city),
      state: str(row.state),
      country: str(row.country) ?? "",
      latitude: num(row.lat),
      longitude: num(row.lng),
      status: mapStatus(row),
      lastVerifiedAt: parseVerifiedAt(row.last_verified, now),
      schedule: cleanHalfMindSchedule(row.schedules),
      scheduleEntries: scheduleEntries(row.schedules).filter(Boolean),
      website: safeUrl(str(row.website)),
      facebookUrl: safeUrl(str(row.facebook)),
    });
  });
  return { listings, truncated: body.truncated === true, errors: [], rowErrors };
}

/**
 * A Half-Mind check counts only when the listing claims active, was verified
 * within a year (by UTC date, today counting as day 1), and gives a page and a pin.
 */
export function passesImportBar(
  l: Pick<HalfMindListing, "status" | "lastVerifiedAt" | "website" | "facebookUrl" | "latitude" | "longitude">,
  now: Date,
): boolean {
  if (l.status !== "alive" || !l.lastVerifiedAt) return false;
  if (toUtcNoon(now) - toUtcNoon(l.lastVerifiedAt) >= MAX_VERIFIED_AGE_DAYS * DAY_MS) return false;
  if (!l.website && !l.facebookUrl) return false;
  return l.latitude !== null && l.longitude !== null;
}

/** Listings of one country (or state), dead ones included. */
export function fetchHalfMindListings(scope: HalfMindScope, now: Date = new Date()): Promise<HalfMindResult> {
  return request({ country: scope.country, ...(scope.state ? { state: scope.state } : {}) }, now);
}

/** Listings within `radiusMiles` of a point, dead ones included. */
export function fetchHalfMindNear(
  point: { latitude: number; longitude: number },
  radiusMiles: number,
  now: Date = new Date(),
): Promise<HalfMindResult> {
  return request(
    { lat: point.latitude.toFixed(3), lng: point.longitude.toFixed(3), radius: String(radiusMiles) },
    now,
  );
}

async function request(query: Record<string, string>, now: Date): Promise<HalfMindResult> {
  const params = new URLSearchParams({ ...query, dead: "1" });

  let res: Response;
  try {
    res = await safeFetch(`${HALF_MIND_API_URL}?${params.toString()}`, {
      headers: { "User-Agent": HALF_MIND_USER_AGENT, Accept: "application/json" },
    });
  } catch {
    return fail("Half-Mind API request failed");
  }
  if (!res.ok) return fail(`Half-Mind API returned HTTP ${res.status}`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return fail("Half-Mind API returned a non-JSON body");
  }
  return parseHalfMindResponse(body, now);
}
