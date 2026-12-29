import { afterEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { READ_ONLY_SESSION, createScriptPool, scriptSslConfig } from "./db-pool";
import { stubRuntimeTzdata } from "@/test/stale-tzdata";

const PROD_URL = "postgresql://user@db.example.com:5432/hashtracks";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("scriptSslConfig", () => {
  it("uses no TLS for a local database or sslmode=disable, strict TLS otherwise", () => {
    expect(scriptSslConfig("postgresql://me@localhost:5432/x")).toBe(false);
    expect(scriptSslConfig(`${PROD_URL}?sslmode=disable`)).toBe(false);
    expect(scriptSslConfig(PROD_URL)).toEqual({ rejectUnauthorized: true });
    expect(scriptSslConfig("postgresql://me@localhost/x?host=db.example.com")).toEqual({ rejectUnauthorized: true });
  });
});

describe("createScriptPool on a runtime with old tzdata (#3084)", () => {
  it("refuses a pool for a non-local database", () => {
    vi.stubEnv("DATABASE_URL", PROD_URL);
    stubRuntimeTzdata("2026a");
    expect(() => createScriptPool()).toThrow(/Refusing a write connection\. .*tzdata 2026a/);
  });

  it("warns and opens a pool on which Postgres refuses writes", async () => {
    vi.stubEnv("DATABASE_URL", PROD_URL);
    stubRuntimeTzdata("2026a");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pool = createScriptPool({ readOnly: true });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Read-only, so continuing/));
    expect(pool.options).toMatchObject({ options: READ_ONLY_SESSION });
    await pool.end();
  });

  it("opens a pool for a local database or on a current runtime", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://me@localhost:5432/hashtracks_dev");
    stubRuntimeTzdata("2026a");
    const local = createScriptPool();
    vi.stubEnv("DATABASE_URL", PROD_URL);
    stubRuntimeTzdata("2026e");
    const current = createScriptPool();
    expect(local).toBeInstanceOf(pg.Pool);
    expect(current).toBeInstanceOf(pg.Pool);
    // Only a stale runtime's pool is held read-only.
    expect(local.options).not.toHaveProperty("options");
    expect(current.options).not.toHaveProperty("options");
    await Promise.all([local.end(), current.end()]);
  });
});
