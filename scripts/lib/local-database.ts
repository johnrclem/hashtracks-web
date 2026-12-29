import { databaseHost } from "@/lib/database-host.mjs";
import { isLocalDatabaseUrl } from "@/lib/tzdata-guard";

/** For scripts that must never run against another machine's database, production above all. */
export function assertLocalDatabase(): void {
  if (!isLocalDatabaseUrl(process.env.DATABASE_URL ?? "")) {
    throw new Error("Refusing to run: DATABASE_URL is not a database on this machine.");
  }
}

/** The database a script is about to use, for its log. A URL with a `?host=` connects elsewhere than it reads. */
export function databaseHostLabel(url = process.env.DATABASE_URL ?? ""): string {
  return databaseHost(url) ? new URL(url).host : "(unclear from the URL)";
}
