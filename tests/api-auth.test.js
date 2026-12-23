import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueToken } from "../api/_lib/verifyToken.js";
import { hashPassword } from "../api/_lib/password.js";

// The auth endpoint talks to Postgres for users/sessions and to a mail
// provider for the code. Both are stubbed at the module boundary so the
// routing, cookies and error paths of api/auth.js are what gets tested.
const dbState = vi.hoisted(() => ({ hasDb: true, query: null }));
const storeState = vi.hoisted(() => ({ hitLimit: null, getPlan: null }));

vi.mock("../api/_lib/db.js", () => ({
  hasDb: () => dbState.hasDb,
  query: (...args) => dbState.query(...args),
}));

vi.mock("../api/_lib/store.js", () => ({
  hitLimit: (...args) => storeState.hitLimit(...args),
  getPlan: (...args) => storeState.getPlan(...args),
}));

const realFetch = globalThis.fetch;

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

function req({ method = "POST", query = {}, body = {}, headers = {} } = {}) {
  return { method, query, body, headers };
}

let handler;

beforeEach(async () => {
  vi.resetModules();
  handler = (await import("../api/auth.js")).default;
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;

  dbState.hasDb = true;
  dbState.query = vi.fn(async () => ({ rows: [] }));
  storeState.hitLimit = vi.fn(async () => ({ blocked: false, retryMins: 0, count: 1, max: 10 }));
  storeState.getPlan = vi.fn(async () => "free");

  globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" }));
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
});

describe("POST /api/auth?action=request", () => {
  it("rejects a malformed address", async () => {
    const res = mockRes();
    await handler(req({ query: { action: "request" }, body: { email: "nope" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("email");
  });

  it("rejects the honeypot quietly", async () => {
    const res = mockRes();
    await handler(req({ query: { action: "request" }, body: { email: "a@example.com", website: "x" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("Malformed request.");
  });

  it("returns NO_PROVIDER when no mail provider is configured", async () => {
    const res = mockRes();
    await handler(req({ query: { action: "request" }, body: { email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe("NO_PROVIDER");
  });

  it("sends the code and sets the one-time cookie", async () => {
    process.env.BREVO_API_KEY = "test-key";
    const res = mockRes();
    await handler(req({ query: { action: "request" }, body: { email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.sent).toBe(true);
    expect(res.headers["set-cookie"]).toContain("kv_token=");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("rate-limits resends to the same address", async () => {
    process.env.BREVO_API_KEY = "test-key";
    storeState.hitLimit = vi.fn(async (key) =>
      key.startsWith("auth:cooldown")
        ? { blocked: true, retryMins: 1, count: 2, max: 1 }
        : { blocked: false, retryMins: 0, count: 1, max: 10 },
    );
    const res = mockRes();
    await handler(req({ query: { action: "request" }, body: { email: "a@example.com" } }), res);
    expect(res.statusCode).toBe(429);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth?action=verify", () => {
  it("refuses without a database, because sessions need one", async () => {
    dbState.hasDb = false;
    const res = mockRes();
    await handler(req({ query: { action: "verify" }, body: { email: "a@example.com", code: "123456" } }), res);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe("NO_DATABASE");
  });

  it("rejects a wrong code and refreshes the attempt counter", async () => {
    const token = issueToken("123456", "a@example.com");
    const res = mockRes();
    await handler(
      req({
        query: { action: "verify" },
        body: { email: "a@example.com", code: "000000" },
        headers: { cookie: `kv_token=${token}` },
      }),
      res,
    );
    expect(res.statusCode).toBe(401);
    expect(res.body.field).toBe("code");
    expect(res.headers["set-cookie"]).toContain("kv_token=");
  });

  it("creates the user once, starts a session and clears the code cookie", async () => {
    dbState.query = vi.fn(async (sql, params) => {
      if (/insert into users/.test(sql)) {
        return { rows: [{ id: "u1", email: params[0], created_at: new Date().toISOString() }] };
      }
      return { rows: [] };
    });
    const token = issueToken("123456", "a@example.com");
    const res = mockRes();
    await handler(
      req({
        query: { action: "verify" },
        body: { email: "a@example.com", code: "123456" },
        headers: { cookie: `kv_token=${token}` },
      }),
      res,
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    const cookies = res.headers["set-cookie"].join("; ");
    expect(cookies).toContain("kv_session=");
    expect(cookies).toMatch(/kv_token=; Max-Age=0/);
  });
});

describe("GET /api/auth?action=me", () => {
  it("returns user null without a session", async () => {
    const res = mockRes();
    await handler(req({ method: "GET", query: { action: "me" } }), res);
    expect(res.statusCode).toBe(401);
    expect(res.body.user).toBeNull();
  });

  it("returns the user, plan and recent scans with a session", async () => {
    dbState.query = vi.fn(async (sql, params) => {
      if (/from sessions/.test(sql)) {
        return { rows: [{ id: "u1", email: params[0] === undefined ? "a@example.com" : "a@example.com", created_at: new Date().toISOString() }] };
      }
      if (/from leads/.test(sql)) {
        return { rows: [{ id: "s1", host: "example.com", score: 76, grade: "B", created_at: new Date().toISOString() }] };
      }
      return { rows: [] };
    });
    const res = mockRes();
    await handler(
      req({ method: "GET", query: { action: "me" }, headers: { cookie: "kv_session=abc" } }),
      res,
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.user.email).toBe("a@example.com");
    expect(res.body.user.plan.id).toBe("free");
    expect(res.body.user.scans).toHaveLength(1);
  });
});

describe("POST /api/auth?action=logout", () => {
  it("clears the session cookie", async () => {
    const res = mockRes();
    await handler(req({ query: { action: "logout" }, headers: { cookie: "kv_session=abc" } }), res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["set-cookie"]).toContain("Max-Age=0");
  });
});

describe("POST /api/auth?action=register", () => {
  const goodBody = { name: "Ada Lovelace", email: "ada@example.com", password: "correct-horse-1" };

  it("creates the account, hashes the password and starts a session", async () => {
    let inserted = null;
    dbState.query = vi.fn(async (sql, params) => {
      if (/insert into users/.test(sql)) {
        inserted = { sql, params };
        return { rows: [{ id: "u-new", email: params[0], name: params[1], created_at: new Date().toISOString() }] };
      }
      return { rows: [] };
    });
    const res = mockRes();
    await handler(req({ query: { action: "register" }, body: goodBody }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.user).toEqual({ email: "ada@example.com", name: "Ada Lovelace" });
    expect(res.headers["set-cookie"]).toContain("kv_session=");
    expect(inserted.params[0]).toBe("ada@example.com");
    expect(inserted.params[1]).toBe("Ada Lovelace");
    expect(inserted.params[2]).toMatch(/^scrypt\$/);
    expect(inserted.params[2]).not.toContain("correct-horse-1");
  });

  it("rejects a bad name, email or password with the field to fix", async () => {
    let res = mockRes();
    await handler(req({ query: { action: "register" }, body: { ...goodBody, name: "A" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("name");

    res = mockRes();
    await handler(req({ query: { action: "register" }, body: { ...goodBody, email: "nope" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("email");

    res = mockRes();
    await handler(req({ query: { action: "register" }, body: { ...goodBody, password: "short1" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("password");
  });

  it("rejects the honeypot quietly", async () => {
    const res = mockRes();
    await handler(req({ query: { action: "register" }, body: { ...goodBody, website: "spam.biz" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("Malformed request.");
  });

  it("returns 409 when the address already has a password account", async () => {
    dbState.query = vi.fn(async (sql) => {
      if (/from users/.test(sql)) {
        return { rows: [{ id: "u1", email: "ada@example.com", password_hash: "scrypt$1" }] };
      }
      return { rows: [] };
    });
    const res = mockRes();
    await handler(req({ query: { action: "register" }, body: goodBody }), res);
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe("EMAIL_TAKEN");
  });

  it("returns NO_DATABASE when persistence is not configured", async () => {
    dbState.hasDb = false;
    const res = mockRes();
    await handler(req({ query: { action: "register" }, body: goodBody }), res);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe("NO_DATABASE");
  });
});

describe("POST /api/auth?action=login", () => {
  it("signs in with the right password", async () => {
    const hash = await hashPassword("correct-horse-1");
    dbState.query = vi.fn(async (sql) => {
      if (/select id, email, name, password_hash/.test(sql)) {
        return { rows: [{ id: "u1", email: "ada@example.com", name: "Ada", password_hash: hash }] };
      }
      return { rows: [] };
    });
    const res = mockRes();
    await handler(
      req({ query: { action: "login" }, body: { email: "ada@example.com", password: "correct-horse-1" } }),
      res,
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.user).toEqual({ email: "ada@example.com", name: "Ada" });
    expect(res.headers["set-cookie"]).toContain("kv_session=");
  });

  it("gives the same 401 for a wrong password and an unknown account", async () => {
    const hash = await hashPassword("correct-horse-1");
    dbState.query = vi.fn(async (sql) => {
      if (/select id, email, name, password_hash/.test(sql)) {
        return { rows: [{ id: "u1", email: "ada@example.com", name: "Ada", password_hash: hash }] };
      }
      return { rows: [] };
    });
    let res = mockRes();
    await handler(
      req({ query: { action: "login" }, body: { email: "ada@example.com", password: "wrong-horse-1" } }),
      res,
    );
    expect(res.statusCode).toBe(401);
    const wrong = res.body.error;

    dbState.query = vi.fn(async () => ({ rows: [] }));
    res = mockRes();
    await handler(
      req({ query: { action: "login" }, body: { email: "nobody@example.com", password: "whatever-1" } }),
      res,
    );
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe(wrong);
    expect(res.body.field).toBe("password");
  });

  it("refuses a passwordless account until a password is set", async () => {
    dbState.query = vi.fn(async (sql) => {
      if (/select id, email, name, password_hash/.test(sql)) {
        return { rows: [{ id: "u1", email: "ada@example.com", name: null, password_hash: null }] };
      }
      return { rows: [] };
    });
    const res = mockRes();
    await handler(
      req({ query: { action: "login" }, body: { email: "ada@example.com", password: "correct-horse-1" } }),
      res,
    );
    expect(res.statusCode).toBe(401);
  });

  it("rate-limits repeated attempts per address", async () => {
    storeState.hitLimit = vi.fn(async (key) =>
      key.startsWith("auth:login:addr")
        ? { blocked: true, retryMins: 15, count: 11, max: 10 }
        : { blocked: false, retryMins: 0, count: 1, max: 40 },
    );
    const res = mockRes();
    await handler(
      req({ query: { action: "login" }, body: { email: "ada@example.com", password: "correct-horse-1" } }),
      res,
    );
    expect(res.statusCode).toBe(429);
    expect(res.body.error).toMatch(/Too many sign-in attempts/);
  });

  it("validates the email and requires a password", async () => {
    let res = mockRes();
    await handler(req({ query: { action: "login" }, body: { email: "nope", password: "x" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("email");

    res = mockRes();
    await handler(req({ query: { action: "login" }, body: { email: "ada@example.com", password: "" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe("password");
  });
});

describe("routing", () => {
  it("404s an unknown action", async () => {
    const res = mockRes();
    await handler(req({ query: { action: "nope" } }), res);
    expect(res.statusCode).toBe(404);
  });
});
