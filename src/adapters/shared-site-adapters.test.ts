import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { displayDomain } from "@/lib/format";
import { SOURCES } from "../../prisma/seed-data/sources";
import { getAdapter } from "./registry";
import { SHARED_SITE_ADAPTERS } from "./shared-site-adapters";

const SRC = path.resolve(__dirname, "..");
const SITE_ADAPTERS = path.join(SRC, "adapters/html-scraper");
const REGISTRY = path.join(SRC, "adapters/registry.ts");

/** The site adapter a module specifier in `from` points at (`bfm`), or undefined. */
function siteAdapter(specifier: string, from: string): string | undefined {
  if (!/^(?:@|\.{1,2})\/[\w./-]+$/.test(specifier)) return undefined;
  const target = specifier.startsWith("@/") ? path.join(SRC, specifier.slice(2)) : path.resolve(path.dirname(from), specifier);
  return path.dirname(target) === SITE_ADAPTERS ? path.basename(target) : undefined;
}

/** Site adapters some module other than the registry imports. */
function importedSiteAdapters(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith("generated"))
    .map((f) => path.join(SRC, f))
    .filter((f) => f !== REGISTRY)
    .flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/(?:from|import\()\s*["']([^"']+)["']/g)].flatMap((m) => siteAdapter(m[1], f) ?? []),
    );
}

/** Site adapter → the hosts its seeded sources are on. */
function hostsBySiteAdapter(): Map<string, Set<string>> {
  const fileByClass = new Map<string, string>();
  for (const m of readFileSync(REGISTRY, "utf8").matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)) {
    const name = siteAdapter(m[2], REGISTRY);
    if (name) for (const cls of m[1].split(",")) fileByClass.set(cls.trim(), name);
  }
  const hosts = new Map<string, Set<string>>();
  for (const source of SOURCES) {
    if (source.type !== "HTML_SCRAPER") continue;
    const config = "config" in source ? (source.config as Record<string, unknown>) : null;
    const name = fileByClass.get(getAdapter(source.type, source.url, config).constructor.name);
    if (name) hosts.set(name, (hosts.get(name) ?? new Set()).add(displayDomain(source.url)));
  }
  return hosts;
}

it("lists exactly the site adapters that another module imports or that serve several hosts", () => {
  const hosts = hostsBySiteAdapter();
  expect(hosts.size).toBeGreaterThan(100);
  const shared = new Set(importedSiteAdapters());
  for (const [name, seen] of hosts) if (seen.size > 1) shared.add(name);

  const update = "update src/adapters/shared-site-adapters.ts";
  expect([...shared].filter((name) => !SHARED_SITE_ADAPTERS.has(name)), `now shared, ${update}`).toEqual([]);
  expect([...SHARED_SITE_ADAPTERS].filter((name) => !shared.has(name)), `no longer shared, ${update}`).toEqual([]);
});
