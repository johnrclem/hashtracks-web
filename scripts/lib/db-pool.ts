import pg from "pg";
import { isLocalDatabaseUrl, staleTzdataReason } from "@/lib/tzdata-guard";

/**
 * TLS settings for a one-shot script's database connection.
 *
 * Strict validation by default. Set BACKFILL_ALLOW_SELF_SIGNED_CERT=1 for
 * local Railway proxy dev — the public proxy uses a self-signed cert that
 * Node can't validate out of the box. The insecure mode is a deliberate
 * env-var toggle so it can never be silently active in production.
 * A local database (localhost, or `sslmode=disable` in the URL) gets no TLS.
 */
export function scriptSslConfig(url: string): pg.ClientConfig["ssl"] {
  if (url.includes("sslmode=disable") || isLocalDatabaseUrl(url)) return false;
  return { rejectUnauthorized: process.env.BACKFILL_ALLOW_SELF_SIGNED_CERT !== "1" };
}

/** Startup option that makes every transaction on a connection read-only. */
export const READ_ONLY_SESSION = "-c default_transaction_read_only=on";

/**
 * Create a PG pool for one-shot scripts with safe TLS defaults (see scriptSslConfig).
 *
 * On a runtime whose tzdata is older than prod's, a pool for a non-local
 * database is refused (#3084). Pass `readOnly: true` from a script that only
 * reads to get a warning and a pool on which Postgres refuses writes instead.
 */
export function createScriptPool({ readOnly = false }: { readOnly?: boolean } = {}): pg.Pool {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is required");
  }
  const staleTzdata = staleTzdataReason(url);
  if (staleTzdata) {
    if (!readOnly) throw new Error(`Refusing a write connection. ${staleTzdata}`);
    console.warn(`[tzdata] ${staleTzdata} Read-only, so continuing; Postgres will refuse any write.`);
  }
  return new pg.Pool({
    connectionString: url,
    ssl: scriptSslConfig(url),
    // Holds a stale runtime's read-only pool to its word: every transaction is read-only.
    ...(staleTzdata ? { options: READ_ONLY_SESSION } : {}),
  });
}
