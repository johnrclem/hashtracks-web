---
description: Railway PostgreSQL database connection, Prisma workflow, and schema sync procedures
globs:
  - prisma/**
  - .env*
  - prisma.config.ts
---

# Database (Railway)

- **Host:** `trolley.proxy.rlwy.net:18763` (public TCP proxy -> PostgreSQL)
- **Connection:** `DATABASE_URL` in `.env` and `.env.local` (both must stay in sync)
- **Prisma config:** `prisma.config.ts` loads `DATABASE_URL` via `dotenv/config` (reads `.env`)
- **Node version:** Node 24 (`.nvmrc`, same as prod) -- run `eval "$(fnm env)" && fnm use 24` before any `npx prisma` command
- **Schema sync:** Vercel builds with `VERCEL_ENV=production` run `npx prisma migrate deploy` (the `buildCommand` conditional in `vercel.json`) to apply committed migrations under `prisma/migrations/`; preview builds run only read-only `migrate status`, so an unmerged branch's migrations don't apply from its preview. The gate is the environment, not merge status — keep `main` as the only Vercel production branch. Author new migrations locally with `npm run prisma -- migrate dev --name <change>`. **`npm run prisma -- db push` is strictly local dev only — never run it against the prod `DATABASE_URL`.** `npx prisma db seed` must still be run manually when new seed data is added (regions, kennels, sources, aliases).
- **Destructive commands must go through `npm run prisma`** (`scripts/safe-prisma.mjs`), which **fails closed**: it refuses `migrate dev` / `migrate reset` / `db push` / `db execute` / `mcp` unless `DATABASE_URL`'s host is on the local-safe allowlist (`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`, `host.docker.internal`, `postgres`, `db`). Any remote host — Railway, Neon, Supabase, anything else — is blocked. Never invoke `npx prisma migrate dev` (or `migrate reset` / `db push`) directly. The wrapper exists because PR #480 wiped `AuditLog` twice when `migrate dev` was run against the prod URL.
- **`migrate deploy` by hand** goes through the wrapper too, which refuses it on a non-local host. Prod gets migrations from the Vercel production build, which calls `prisma` itself and never the wrapper. If prod really has to be migrated by hand, the owner sets `ALLOW_REMOTE_MIGRATE_DEPLOY=1` in the shell for that one command; in a `.env` file it is ignored, and so is `VERCEL_ENV` (`vercel env pull` writes it to `.env.local`).
- **What the wrapper judges:** the host Prisma will connect to (`databaseHost` in `src/lib/database-host.mjs`, shared with `isLocalDatabaseUrl`). `postgresql://me@localhost/db?host=remote` connects to `remote`, so a URL with any `host…` parameter is refused, a socket path included. So are `--url` and `--config` on a guarded command.
- **Not covered:** anything that skips the wrapper (`npx prisma …`, `psql`), a tunnel that forwards a localhost port to prod, and `migrate resolve` and `db seed`, which the wrapper lets through to any host.
- **Direct access:** The Railway DB is reachable from the dev environment (no VPN/SSH needed) -- just ensure Node 24 is active
- **Local dev DB:** For migration authoring, run a local Postgres 17 instance as a copy of Railway. See `.claude/rules/local-dev-db.md` for setup, refresh, and safety notes. The `scripts/safe-prisma.mjs` wrapper accepts localhost and is the only supported path for `migrate dev`.
