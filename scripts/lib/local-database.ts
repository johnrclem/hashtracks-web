import { isLocalDatabaseUrl } from "@/lib/tzdata-guard";

/** For scripts that must never run against another machine's database, production above all. */
export function assertLocalDatabase(): void {
  if (!isLocalDatabaseUrl(process.env.DATABASE_URL ?? "")) {
    throw new Error("Refusing to run: DATABASE_URL is not a database on this machine.");
  }
}
