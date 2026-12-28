/**
 * Compare two replay snapshots (`scripts/replay.ts`) and write the report a pipeline PR pastes.
 * Pure: no database and no files.
 */
import { scrubForGitHub } from "@/lib/audit-redact";

export type FieldValue = string | number | boolean | string[];

/** One replayed event. A field with nothing in it is left out of `fields`. */
export interface SnapshotEvent {
  /** Ids of the stored RawEvents that landed on this event, sorted. Event ids differ on every run; these don't. */
  rows: string[];
  /** Type of the most trusted source behind the event. */
  type: string;
  sources: string[];
  fields: Record<string, FieldValue>;
}

/** The fields that hold something, as a snapshot stores them. */
export function filledFields(record: Record<string, unknown>): SnapshotEvent["fields"] {
  const filled = Object.entries(record).filter(
    ([, value]) => value != null && value !== "" && !(Array.isArray(value) && value.length === 0),
  );
  return Object.fromEntries(filled) as SnapshotEvent["fields"];
}

export interface SnapshotMeta {
  commit: string;
  /** Hash of the stored rows and the kennel and source tables the replay read. */
  input: string;
  scope: string;
  asOf: string;
  /** Per source type: how many rows went in, and what merge did with them. */
  totals: Record<string, Record<string, number>>;
}

export interface Snapshot {
  meta: SnapshotMeta;
  events: SnapshotEvent[];
}

interface FieldChange {
  before: SnapshotEvent;
  after: SnapshotEvent;
  from: FieldValue | undefined;
  to: FieldValue | undefined;
}

interface TypeDiff {
  before: number;
  after: number;
  changed: number;
  added: SnapshotEvent[];
  removed: SnapshotEvent[];
  fields: Map<string, FieldChange[]>;
}

export interface SnapshotDiff {
  byType: Map<string, TypeDiff>;
  /** "GOOGLE_CALENDAR blocked: 3 → 5" lines for the merge totals that differ. */
  totals: string[];
  identical: boolean;
}

/**
 * Pair the events of two snapshots by the stored rows behind them: the pair sharing most rows
 * first, then one with the same kennel and date. An event that moved kennel or date is so one
 * changed event, not one removed and one added; a split shows one added, a fold one removed.
 */
export function pairEvents(before: SnapshotEvent[], after: SnapshotEvent[]): Map<SnapshotEvent, SnapshotEvent> {
  const byRow = new Map<string, SnapshotEvent>();
  for (const event of after) for (const row of event.rows) byRow.set(row, event);

  const candidates: { a: SnapshotEvent; b: SnapshotEvent; shared: number; sameSlot: number }[] = [];
  for (const a of before) {
    const shared = new Map<SnapshotEvent, number>();
    for (const row of a.rows) {
      const b = byRow.get(row);
      if (b) shared.set(b, (shared.get(b) ?? 0) + 1);
    }
    for (const [b, count] of shared) {
      const sameSlot = a.fields.kennel === b.fields.kennel && a.fields.date === b.fields.date ? 1 : 0;
      candidates.push({ a, b, shared: count, sameSlot });
    }
  }
  candidates.sort((x, y) => y.shared - x.shared || y.sameSlot - x.sameSlot);

  const pairs = new Map<SnapshotEvent, SnapshotEvent>();
  const taken = new Set<SnapshotEvent>();
  for (const { a, b } of candidates) {
    if (pairs.has(a) || taken.has(b)) continue;
    pairs.set(a, b);
    taken.add(b);
  }
  return pairs;
}

const sameValue = (a: FieldValue | undefined, b: FieldValue | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** A stored row that lands on another event counts as a change, even when neither event looks different. */
const compared = ({ fields, rows, type }: SnapshotEvent): SnapshotEvent["fields"] => ({
  ...fields, "stored rows": rows, "source type": type,
});

function diffTotals(before: SnapshotMeta["totals"], after: SnapshotMeta["totals"]): string[] {
  const lines: string[] = [];
  for (const type of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((a, b) => a.localeCompare(b))) {
    const [from, to] = [before[type] ?? {}, after[type] ?? {}];
    for (const name of new Set([...Object.keys(from), ...Object.keys(to)])) {
      const [was, is] = [from[name] ?? 0, to[name] ?? 0];
      if (was !== is) lines.push(`${type} ${name}: ${was} → ${is}`);
    }
  }
  return lines;
}

/** The fields that differ between the two sides of a pair. */
function changedFields(before: SnapshotEvent, after: SnapshotEvent): [name: string, change: FieldChange][] {
  const [was, is] = [compared(before), compared(after)];
  return [...new Set([...Object.keys(was), ...Object.keys(is)])]
    .filter((name) => !sameValue(was[name], is[name]))
    .map((name) => [name, { before, after, from: was[name], to: is[name] }]);
}

export function diffSnapshots(before: Snapshot, after: Snapshot): SnapshotDiff {
  const byType = new Map<string, TypeDiff>();
  const ofType = (type: string): TypeDiff => {
    let entry = byType.get(type);
    if (!entry) {
      entry = { before: 0, after: 0, changed: 0, added: [], removed: [], fields: new Map() };
      byType.set(type, entry);
    }
    return entry;
  };

  const pairs = pairEvents(before.events, after.events);
  const paired = new Set(pairs.values());
  for (const event of after.events) {
    ofType(event.type).after += 1;
    if (!paired.has(event)) ofType(event.type).added.push(event);
  }
  for (const event of before.events) {
    const entry = ofType(event.type);
    entry.before += 1;
    const now = pairs.get(event);
    if (!now) {
      entry.removed.push(event);
      continue;
    }
    const changes = changedFields(event, now);
    if (changes.length > 0) entry.changed += 1;
    for (const [name, change] of changes) {
      const list = entry.fields.get(name);
      if (list) list.push(change);
      else entry.fields.set(name, [change]);
    }
  }

  const totals = diffTotals(before.meta.totals, after.meta.totals);
  const eventsDiffer = [...byType.values()].some((t) => t.added.length + t.removed.length + t.changed > 0);
  return { byType, totals, identical: !eventsDiffer && totals.length === 0 };
}

// ── Report ──

const SAMPLE_WIDTH = 140;
/** How much of the text before the first difference a sample keeps. */
const SAMPLE_LEAD = 30;

function firstDifference(a: string, b: string): number {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return i;
}

const scrubText = (_: string, value: unknown): unknown => (typeof value === "string" ? scrubForGitHub(value).text : value);

/** A value on one line. Scrubbed before JSON puts an "\\n" against a phone number, and before it is cut. */
const asText = (value: FieldValue | undefined): string =>
  value === undefined ? "(empty)" : JSON.stringify(value, scrubText).replaceAll("`", "'");

function cut(text: string, start: number): string {
  const from = Math.max(0, start);
  const part = text.slice(from, from + SAMPLE_WIDTH);
  return `${from > 0 ? "…" : ""}${part}${from + SAMPLE_WIDTH < text.length ? "…" : ""}`;
}

function changeSample({ before, from, to }: FieldChange): string[] {
  const [was, is] = [asText(from), asText(to)];
  const start = firstDifference(was, is) - SAMPLE_LEAD;
  return [eventName(before), `  - ${cut(was, start)}`, `  + ${cut(is, start)}`];
}

const eventName = ({ fields, sources }: SnapshotEvent): string =>
  scrubForGitHub(`${String(fields.kennel)} ${String(fields.date)} (${sources.join(", ")})`).text;

const eventSample = (event: SnapshotEvent): string => `${eventName(event)} ${cut(asText(event.fields.title), 0)}`;

/** Evenly spread over the list, so samples don't all come from the first kennel. */
export function spread<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_, i) => items[Math.floor((i * items.length) / count)]);
}

function fieldRow(name: string, changes: FieldChange[]): string {
  const filled = changes.filter((c) => c.from === undefined).length;
  const cleared = changes.filter((c) => c.to === undefined).length;
  return `| ${name} | ${changes.length} | ${filled} | ${cleared} | ${changes.length - filled - cleared} |`;
}

const fenced = (lines: string[]): string[] => ["```text", ...lines, "```", ""];

function typeSection(type: string, diff: TypeDiff, samples: number): string[] {
  const lines = [`### ${type}`, ""];
  for (const [label, events] of [["Added", diff.added], ["Removed", diff.removed]] as const) {
    if (events.length > 0) lines.push(`${label} (${events.length}):`, "", ...fenced(spread(events, samples).map(eventSample)));
  }
  const fields = [...diff.fields].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  if (fields.length === 0) return lines;
  lines.push(
    "| Field | Events | Filled | Cleared | Changed |",
    "|---|---|---|---|---|",
    ...fields.map(([name, changes]) => fieldRow(name, changes)),
    "",
  );
  for (const [name, changes] of fields) {
    lines.push(`${name}:`, "", ...fenced(spread(changes, samples).flatMap(changeSample)));
  }
  return lines;
}

/** The report, as markdown ready for a PR. `samples` is the number of examples per field. */
export function formatReport(before: Snapshot, after: Snapshot, diff: SnapshotDiff, samples: number): string {
  const lines = [
    "## Replay diff",
    "",
    `Before: ${before.meta.commit}. After: ${after.meta.commit}.`,
    `Scope: ${after.meta.scope}. Copy as of ${after.meta.asOf}.`,
    "",
  ];
  if (before.meta.input !== after.meta.input) {
    lines.push("**The two snapshots read different data, so some differences may not come from the code.**", "");
  }
  const failed = (s: Snapshot) => Object.values(s.meta.totals).reduce((sum, totals) => sum + (totals.errors ?? 0), 0);
  if (failed(before) + failed(after) > 0) {
    lines.push(`Rows merge failed on, so not compared: ${failed(before)} before, ${failed(after)} after.`, "");
  }
  if (diff.identical) return [...lines, `No differences in ${after.events.length} events.`, ""].join("\n");

  const types = [...diff.byType].sort((a, b) => a[0].localeCompare(b[0]));
  lines.push(
    "| Source type | Before | After | Added | Removed | Changed |",
    "|---|---|---|---|---|---|",
    ...types.map(
      ([type, t]) => `| ${type} | ${t.before} | ${t.after} | ${t.added.length} | ${t.removed.length} | ${t.changed} |`,
    ),
    "",
  );
  if (diff.totals.length > 0) lines.push("Merge totals that differ:", "", ...diff.totals.map((line) => `- ${line}`), "");
  for (const [type, t] of types) {
    if (t.added.length + t.removed.length + t.changed > 0) lines.push(...typeSection(type, t, samples));
  }
  return lines.join("\n");
}
