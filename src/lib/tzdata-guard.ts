import type { PrismaClient } from "@/generated/prisma/client";
import { databaseHost } from "./database-host.mjs";

/**
 * The oldest tzdata that agrees with prod's for every zone HashTracks uses:
 * 2026c put Alberta on year-round UTC-6 (#3084). Node 24.20+ and 26.6+ ship
 * it; Node 20 and 25 never will. Raise it when a zone we use changes again.
 */
export const MIN_TZDATA = "2026c";

/** True when `tz` (a tzdata release such as "2026e") is MIN_TZDATA or newer. */
export function isTzdataCurrent(tz: string | undefined = process.versions.tz): boolean {
    return tz !== undefined && /^\d{4}[a-z]+$/.test(tz) && tz >= MIN_TZDATA;
}

// Narrower than scripts/lib/prisma-guard.mjs's list (no 0.0.0.0, host.docker.internal,
// postgres, db): a docker-compose database counts as non-local here, the cautious side.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/** True for a database on this machine. False whenever `databaseHost` can't be sure, e.g. for a key=value string. */
export function isLocalDatabaseUrl(url: string): boolean {
    const host = databaseHost(url);
    return host !== null && LOCAL_HOSTS.has(host);
}

/**
 * Why a one-shot script on this runtime must not write to `databaseUrl`, or
 * null when it may: a local database, or tzdata as new as prod's. Code that
 * converts times in Node without src/lib/timezone.ts (a script's own Intl or
 * date-fns tz) would disagree with prod on an older runtime. SQL `AT TIME
 * ZONE` uses Postgres's tzdata, which this can't check (prod-data-ops.md).
 */
export function staleTzdataReason(
    databaseUrl: string | undefined,
    tz: string | undefined = process.versions.tz,
): string | null {
    if (!databaseUrl || isLocalDatabaseUrl(databaseUrl) || isTzdataCurrent(tz)) return null;
    return (
        `Node ${process.version} has tzdata ${tz ?? "(none)"}, older than prod's ${MIN_TZDATA} ` +
        `(Alberta's year-round UTC-6, #3084), so event times it converts can disagree with prod. ` +
        `Run scripts that write to a non-local database on Node 24.20+ (.nvmrc) or 26.6+, ` +
        `e.g. \`brew upgrade node\`.`
    );
}

// The Prisma operations that only read ($queryRaw is treated as one). Any
// other, including one a future Prisma adds, is refused: the guard fails closed.
const READ_OPERATIONS = new Set([
    "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany",
    "count", "aggregate", "groupBy",
    "$queryRaw", "$queryRawUnsafe",
]);

/**
 * The app's Prisma client (src/lib/db.ts) as a one-shot script gets it.
 * Outside Next.js, Vercel and Vitest, against a non-local database from a
 * stale runtime, every write throws and the first read warns. The check
 * runs per query rather than at import, so a script that only imports a
 * module using `prisma` still runs.
 */
export function guardScriptWrites(client: PrismaClient): PrismaClient {
    if (process.env.NEXT_RUNTIME || process.env.VERCEL || process.env.VITEST) return client;
    const reason = staleTzdataReason(process.env.DATABASE_URL);
    if (!reason) return client;
    let warned = false;
    // The extended client keeps PrismaClient's runtime shape.
    return client.$extends({
        query: {
            $allOperations({ operation, args, query }) {
                if (!READ_OPERATIONS.has(operation)) throw new Error(`Refusing ${operation}. ${reason}`);
                if (!warned) {
                    warned = true;
                    console.warn(`[tzdata] ${reason} Reads continue; writes are refused.`);
                }
                return query(args);
            },
        },
    }) as unknown as PrismaClient;
}
