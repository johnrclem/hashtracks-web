/**
 * Pure helpers shared between `prisma/seed.ts` and its test files. `seed.ts`
 * has a top-level `main().catch(...)` that connects to Postgres on import, so
 * tests cannot import from it directly. Put pure helpers here; `seed.ts`
 * re-exports them so call sites keep their original path.
 */

/** Strips a literal "/" (Next.js path-separator collision — #1422). Mirror of
 *  `src/lib/kennel-utils.ts` toSlug; the alignment test in seed-utils.test.ts
 *  enforces parity. */
export function toSlug(shortName: string): string {
  return shortName
    .toLowerCase()
    .replaceAll(/[()]/g, "")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "");
}

/** The slice of a Prisma client {@link findStopDisabledSourceIds} reads. */
interface StopConfirmationReader {
  kennelConfirmation: {
    findMany(args: {
      where: { kind: "STOPPED"; revertedAt: null };
      select: { disabledSourceIds: true };
    }): Promise<{ disabledSourceIds: string[] }[]>;
  };
}

/**
 * Sources an open kennel stop turned off (#3378). `stopKennelFor` disables a
 * stopped kennel's sources and lists them on the STOPPED confirmation; until an
 * admin reverts the stop, the seed must not switch them back on.
 */
export async function findStopDisabledSourceIds(prisma: StopConfirmationReader): Promise<Set<string>> {
  const stops = await prisma.kennelConfirmation.findMany({
    where: { kind: "STOPPED", revertedAt: null },
    select: { disabledSourceIds: true },
  });
  return new Set(stops.flatMap((s) => s.disabledSourceIds));
}

/**
 * The `enabled` value the seed should write to an existing source, or
 * `undefined` to leave it alone: the seed row doesn't set it, it already
 * matches, or it would turn on a source an open kennel stop turned off.
 */
export function seedEnabledUpdate(
  seedEnabled: boolean | undefined,
  source: { id: string; enabled: boolean },
  stopDisabledSourceIds: ReadonlySet<string>,
): boolean | undefined {
  if (seedEnabled === undefined || seedEnabled === source.enabled) return undefined;
  if (seedEnabled && stopDisabledSourceIds.has(source.id)) return undefined;
  return seedEnabled;
}
