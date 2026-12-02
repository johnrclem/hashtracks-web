import Link from "next/link";
import { regionPath } from "@/lib/region";
import type { NearbyRegion } from "@/lib/region-page";

/** Links to the indexed regions closest to this one. Renders nothing when there are none. */
export function NearbyRegions({ regions }: { readonly regions: readonly NearbyRegion[] }) {
  if (regions.length === 0) return null;
  return (
    <section aria-labelledby="nearby-regions-heading">
      <h2 id="nearby-regions-heading" className="mb-3 text-lg font-semibold">
        Hashing nearby
      </h2>
      <ul className="flex flex-wrap gap-2">
        {regions.map((r) => (
          <li key={r.slug}>
            <Link
              href={regionPath(r.slug)}
              className="inline-flex rounded-full border border-border/60 px-3 py-1 text-sm hover:bg-foreground/[0.04]"
            >
              {r.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
