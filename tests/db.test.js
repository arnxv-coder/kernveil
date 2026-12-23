import { describe, expect, it, vi } from "vitest";

// Pins the contract between api/_lib/db.js and the Neon serverless driver:
// v1's sql.query resolves to a rows array directly. Callers in api/ destructure
// or index that array, so a wrapper that returned { rows } (or the driver
// returning something else) would break every query - this test would catch it.
const driver = vi.hoisted(() => ({ rows: [], lastCall: null, connections: [] }));

vi.mock("@neondatabase/serverless", () => ({
  neon: (connectionString) => {
    driver.connections.push(connectionString);
    return {
      query: async (text, params) => {
        driver.lastCall = { text, params };
        return driver.rows;
      },
    };
  },
}));

async function freshDb() {
  vi.resetModules();
  return import("../api/_lib/db.js");
}

describe("api/_lib/db.js", () => {
  it("reports no database when neither URL variable is set", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    const { hasDb, query } = await freshDb();
    expect(hasDb()).toBe(false);
    await expect(query("select 1")).rejects.toThrow(/No database/);
  });

  it("resolves query() to the rows array itself, with parameters passed through", async () => {
    process.env.DATABASE_URL = "postgres://user:pass@example.neon.tech/db";
    delete process.env.POSTGRES_URL;
    driver.rows = [{ id: "u1", email: "ada@example.com" }];
    const { hasDb, query } = await freshDb();

    const result = await query("select id, email from users where id = $1", ["u1"]);

    expect(hasDb()).toBe(true);
    expect(result).toBe(driver.rows);
    expect(Array.isArray(result)).toBe(true);
    expect(result[0].email).toBe("ada@example.com");
    expect(driver.lastCall).toEqual({
      text: "select id, email from users where id = $1",
      params: ["u1"],
    });
  });

  it("falls back to POSTGRES_URL when DATABASE_URL is absent", async () => {
    delete process.env.DATABASE_URL;
    process.env.POSTGRES_URL = "postgres://user:pass@neon.example/db";
    const { hasDb } = await freshDb();
    expect(hasDb()).toBe(true);
    delete process.env.POSTGRES_URL;
  });
});
