import { afterEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { createScriptPool, scriptSslConfig } from "./db-pool";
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
  });
});

describe("createScriptPool on a runtime with old tzdata (#3084)", () => {
  it("refuses a pool for a non-local database", () => {
    vi.stubEnv("DATABASE_URL", PROD_URL);
    stubRuntimeTzdata("2026a");
    expect(() => createScriptPool()).toThrow(/Refusing a write connection\. .*tzdata 2026a/);
  });

  it("warns and opens a read-only pool", async () => {
    vi.stubEnv("DATABASE_URL", PROD_URL);
    stubRuntimeTzdata("2026a");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pool = createScriptPool({ readOnly: true });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Read-only, so continuing/));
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
    await Promise.all([local.end(), current.end()]);
  });
});
