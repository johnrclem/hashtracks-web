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
- **Prisma config:** `prisma.config.ts` loads `DATABASE_URL` via `dotenv.config()` (reads `.env`)
- **Node version:** Node 24 (`.nvmrc`, same as prod) -- run `eval "$(fnm env)" && fnm use 24` before any `npx prisma` command
- **Schema sync:** Vercel builds with `VERCEL_ENV=production` run `npx prisma migrate deploy` (the `buildCommand` conditional in `vercel.json`) to apply committed migrations under `prisma/migrations/`; preview builds run only read-only `migrate status`, so an unmerged branch's migrations don't apply from its preview. The gate is the environment, not merge status — keep `main` as the only Vercel production branch. Author new migrations locally with `npm run prisma -- migrate dev --name <change>`. **`npm run prisma -- db push` is strictly local dev only — never run it against the prod `DATABASE_URL`.** `npx prisma db seed` must still be run manually when new seed data is added (regions, kennels, sources, aliases).
- **Destructive commands are refused on a non-local host.** `scripts/lib/prisma-guard.mjs` **fails closed**: `migrate dev` / `migrate reset` / `db push` / `db execute` / `mcp` run only when `DATABASE_URL`'s host is on the local-safe allowlist (`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`, `host.docker.internal`, `postgres`, `db`). `prisma.config.ts` asks it on every Prisma command run from the repo root, so `npx prisma` is covered as well as `npm run prisma` (`scripts/safe-prisma.mjs`). Still use `npm run prisma`: only the wrapper reads `.env.local`. The guard exists because PR #480 wiped `AuditLog` twice when `migrate dev` was run against the prod URL.
- **`migrate deploy`** is refused on a non-local host too, unless `ALLOW_REMOTE_MIGRATE_DEPLOY=1` is set in the shell. The Vercel build command (`vercel.json`, `vercel-build`) sets it for its own production deploy; **remove it there and production stops migrating**. If prod really has to be migrated by hand, the owner sets it for that one command. In a `.env` file it is ignored, and `VERCEL_ENV` is no exemption (`vercel env pull` can write it to `.env.local`).
- **What the guard judges:** the host Prisma will connect to (`databaseHost` in `src/lib/database-host.mjs`, shared with `isLocalDatabaseUrl`). `postgresql://me@localhost/db?host=remote` connects to `remote`, so a URL with any `host…` parameter is refused, a socket path included. So are `--url` and `--config` on a guarded command.
- **Not covered:** anything that skips `prisma.config.ts` (`psql`, `npx prisma` with `--config <other file>` or from a subfolder with `--url`, Prisma run from a checkout older than this guard), a tunnel that forwards a localhost port to prod, and `migrate resolve` and `db seed`, which may reach any host.
- **Direct access:** The Railway DB is reachable from the dev environment (no VPN/SSH needed) -- just ensure Node 24 is active
- **Local dev DB:** For migration authoring, run a local Postgres 17 instance as a copy of Railway. See `.claude/rules/local-dev-db.md` for setup, refresh, and safety notes. The `scripts/safe-prisma.mjs` wrapper accepts localhost and is the only supported path for `migrate dev`.
