import { createHash } from "crypto";
import type { RawEventData } from "@/adapters/types";

// The `\x01` sentinel is a non-printable byte that adapters cannot emit as a
// real text value, so it can never collide with a legitimate cell.
const EXPLICIT_CLEAR_TOKEN = "\x01";

/**
 * Tri-state token covering `undefined` (no signal) / `null` (explicit clear) /
 * a defined value rendered via `render`. Used for every fingerprint-input
 * field whose contract treats `null` as a clear-stale-data signal — without
 * this, an adapter that previously emitted `undefined` and later emits `null`
 * (or vice versa) would fingerprint identically. The per-source dedup table
 * would then mark the RawEvent as a duplicate and `handleDuplicateFingerprint`
 * would skip the canonical UPDATE, silently dropping the explicit clear
 * (WS6 / #1516 Codex round 3+4).
 *
 * Tested in `fingerprint.test.ts` for `location` and `hares`; the same
 * invariant holds for every other field that uses this helper.
 */
function withClearSignal<T>(v: T | null | undefined, render: (val: T) => string): string {
  if (v === null) return EXPLICIT_CLEAR_TOKEN;
  if (v === undefined) return "";
  return render(v);
}
const triStateStringToken = (v: string | null | undefined) => withClearSignal(v, (s) => s);

/**
 * Generate a deterministic fingerprint for a raw event.
 * Used to detect unchanged events and skip re-processing.
 *
 * `kennelTags` is sorted before joining — adapters that emit multi-kennel
 * tags from set-typed sources (e.g. Hash Rego API) can return them in
 * non-deterministic order, and an unsorted join would produce a fresh
 * fingerprint on every scrape and break idempotency
 * (memory: feedback_fingerprint_stability — Seletar PR #541, 74 dups).
 *
 * Single-tag events fingerprint identically to pre-#1023 (single-element
 * sorted-join is the same string as the bare tag).
 */
export function generateFingerprint(data: RawEventData): string {
  // Dedupe before sorting so an adapter that accidentally emits a duplicate
  // tag (`["A", "B", "A"]`) fingerprints the same as the canonical set
  // (`["A", "B"]`) — preserves idempotency across set-typed sources.
  const sortedTags = [...new Set(data.kennelTags)].sort((a, b) => a.localeCompare(b));
  // Every nullable field flows through withClearSignal so an explicit-clear
  // `null` hashes distinctly from `undefined`. Without this, an adapter that
  // flips from "no signal" to "explicit clear" (e.g. Facebook hosted-events
  // emitting `runNumber: null` on placeholder titles) would dedup against the
  // prior RawEvent row and the canonical UPDATE would never fire.
  const input = [
    data.date,
    sortedTags.join(","),
    withClearSignal(data.runNumber, (n) => n.toString()),
    data.title ?? "",
    triStateStringToken(data.location),
    data.locationUrl ?? "",
    triStateStringToken(data.hares),
    triStateStringToken(data.description),
    triStateStringToken(data.startTime),
    data.sourceUrl ?? "",
    // #1316 — structured hareline fields. Without these, a hareline edit
    // that only flips "Trail type: A to A → A to B" (or dogFriendly /
    // prelube) hashes identically and the scrape short-circuits as
    // unchanged, so the canonical Event never picks up the new value.
    // First scrape after deploy triggers a one-time re-merge wave (the
    // merge UPDATE branch fires per row); no duplicates because the
    // (sourceId, fingerprint) unique index + source-kennel guard hold.
    triStateStringToken(data.trailType),
    withClearSignal(data.dogFriendly, (b) => (b ? "1" : "0")),
    triStateStringToken(data.prelube),
    // WS6 Codex round 5: also cover the remaining mutable nullable fields so
    // an adapter that edits or explicit-clears any of them doesn't dedup
    // against the prior RawEvent row. Triggers a one-time re-merge wave on
    // first deploy (same comment block as #1316 above applies).
    triStateStringToken(data.endTime),
    triStateStringToken(data.cost),
    triStateStringToken(data.trailLengthText),
    withClearSignal(data.trailLengthMinMiles, (n) => n.toString()),
    withClearSignal(data.trailLengthMaxMiles, (n) => n.toString()),
    withClearSignal(data.difficulty, (n) => n.toString()),
    // #1579 follow-up — locationStreet (independent of location, see GSheets
    // `columns.address`). Without this, OKissMe-style adapters that newly
    // emit `locationStreet` for an existing event get fingerprint-deduped
    // against the prior RawEvent row, so the canonical UPDATE never fires
    // and `Event.locationStreet` stays null forever.
    //
    // CRITICAL: gated via spread (same pattern as `endDate` below — Codex P1
    // review on #1560). An unconditional `triStateStringToken(...)` token
    // would change the fingerprint of every existing RawEvent on next scrape
    // (since most events have `locationStreet: undefined`), doubling the
    // RawEvent table for the entire active source set. By gating, events
    // that don't carry a street fingerprint identically pre/post-deploy;
    // only adapters that newly emit or explicit-clear the street (OKissMe
    // after its config update; future address-aware adapters) re-fingerprint
    // their specific rows. The `=== undefined` check preserves tri-state
    // semantics: `null` still distinguishes from `undefined` and contributes
    // the EXPLICIT_CLEAR_TOKEN, so a flip from "had street" → "explicit
    // clear" still re-fingerprints.
    ...(data.locationStreet === undefined
      ? []
      : [`locationStreet=${triStateStringToken(data.locationStreet)}`]),
    // #1560 — endDate (multi-day series). Adapters shifting an event from
    // single-day to multi-day (or extending the range) must invalidate the
    // RawEvent dedup so the canonical UPDATE fires.
    //
    // CRITICAL: we ONLY append the endDate token when endDate is set. An
    // unconditional `endDate ?? ""` token would change the fingerprint of
    // every existing single-day RawEvent on next scrape — doubling the
    // RawEvent table for the entire active source set (Codex P1 review).
    // By gating, single-day events pre-#1560 and post-#1560 fingerprint
    // identically; only adapters that newly emit endDate (SFH3 umbrellas,
    // future Hash Rego date-range parsers) cause a one-time re-merge of
    // their specific multi-day rows.
    //
    // seriesId itself stays out of the fingerprint: it groups raws across
    // days but every raw still carries a distinct (date, runNumber, hares)
    // tuple, and including seriesId would couple sibling raws' dedup state.
    // seriesParent likewise stays out: the boolean is metadata for the
    // linker, not display content.
    ...(data.endDate ? [`endDate=${data.endDate}`] : []),
    // #1624 — eventLabel (shared-sheet sub-event badge). Same gated-spread
    // pattern as locationStreet/endDate above: most existing events have no
    // label, so an unconditional token would re-fingerprint every row on the
    // next scrape. Only rows whose adapter actually emits `eventLabel` (or
    // explicit-clears it via `null`) re-fingerprint.
    ...(data.eventLabel === undefined
      ? []
      : [`eventLabel=${triStateStringToken(data.eventLabel)}`]),
    // #2711 — onAfter (post-run venue). Same gated-spread pattern as
    // locationStreet/eventLabel above, NOT the unconditional prelube-style
    // token: no adapter emits `onAfter` yet, so an unconditional token would
    // re-fingerprint every existing RawEvent on the next scrape for nothing.
    // Gated, rows without the field hash exactly as before; only rows whose
    // adapter newly emits (or explicit-clears via `null`) `onAfter` re-merge.
    ...(data.onAfter === undefined
      ? []
      : [`onAfter=${triStateStringToken(data.onAfter)}`]),
    // Coordinates participate so a corrected lat/lng reaches the canonical Event.
    // Adapters that emit per-event coordinates from a mutable source field (Riyadh
    // H3's DMS `location_gps`; Harrier Central's syncLat/syncLong) can change the
    // pin while every other field stays identical — date/run/title/location/
    // locationUrl/startTime all unchanged. Without a coord token the RawEvent
    // fingerprint matches the prior row, the scrape dedups it, and
    // handleDuplicateFingerprint → refreshExistingEvent only touches dateUtc/
    // timezone, so the corrected coordinates are silently dropped (adversarial
    // review on #2387). Same gated-spread pattern as locationStreet/endDate above:
    // coord-less events fingerprint identically pre/post-deploy, so only
    // coord-bearing rows re-fingerprint once (a distributed, per-source, idempotent
    // re-merge — cf. the #1316 hareline-field wave).
    ...(data.latitude === undefined && data.longitude === undefined
      ? []
      : [`geo=${data.latitude ?? ""},${data.longitude ?? ""}`]),
    // Kennel Status 1 — recurringSeriesId (GCal repeating-instance marker). Same
    // gated-spread pattern as locationStreet/endDate above: one-off events carry
    // no key and fingerprint exactly as before; only repeating instances
    // re-fingerprint, a one-time re-merge wave for those rows.
    ...(data.recurringSeriesId === undefined
      ? []
      : [`recurringSeriesId=${data.recurringSeriesId}`]),
  ].join("|");

  return createHash("sha256").update(input).digest("hex");
}
