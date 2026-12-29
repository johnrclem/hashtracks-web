/**
 * The host a Postgres URL connects to, lower case and without IPv6 brackets, or
 * null when that isn't certain. Shared by the guards that keep commands and
 * script writes away from production: scripts/safe-prisma.mjs (plain Node, so
 * this file is .mjs) and src/lib/tzdata-guard.ts.
 *
 * A `host` parameter overrides the URL's own host in node-postgres and in
 * Prisma, and Prisma still prints the URL's. libpq also reads `hostaddr`. Any
 * parameter that starts with "host" therefore gives null, even one that names
 * this machine. So does another scheme: `prisma+postgres:` hides the database
 * in its API key.
 *
 * @param {string} url
 * @returns {string | null}
 */
export function databaseHost(url) {
  if (!URL.canParse(url)) return null;
  const { protocol, hostname, searchParams } = new URL(url);
  if (protocol !== "postgresql:" && protocol !== "postgres:") return null;
  if ([...searchParams.keys()].some((key) => /^host/i.test(key))) return null;
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}
