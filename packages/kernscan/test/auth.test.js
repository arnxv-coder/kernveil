import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Keep the test config inside a throwaway home so the real ~/.kernscan is untouched.
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "kernscan-auth-"));
const prior = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
process.env.HOME = sandbox;
process.env.USERPROFILE = sandbox;

const auth = await import("../src/auth.js");

function reply(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function capture(responder) {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    return responder(String(url), opts);
  };
  return calls;
}

after(() => {
  if (prior.HOME === undefined) delete process.env.HOME;
  else process.env.HOME = prior.HOME;
  if (prior.USERPROFILE === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = prior.USERPROFILE;
  fs.rmSync(sandbox, { recursive: true, force: true });
});

test("config lives under the user's home directory", () => {
  assert.equal(path.dirname(auth.configPath()), sandbox);
  assert.equal(path.basename(auth.configPath()), ".kernscan");
});

test("login stores a 0600 token config and sends the credentials", async () => {
  auth.clearConfig();
  const calls = capture(() =>
    reply({ token: "tok-123", user: { email: "a@example.com", name: "Ada" } })
  );

  const user = await auth.login("a@example.com", "Password123");
  assert.equal(user.email, "a@example.com");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/kernscan\.in\/api\/auth\?action=login$/);
  assert.equal(calls[0].opts.method, "POST");
  assert.equal(calls[0].opts.headers.Authorization, undefined);
  assert.equal(calls[0].opts.body, JSON.stringify({ email: "a@example.com", password: "Password123" }));

  assert.deepEqual(auth.readConfig(), { token: "tok-123", email: "a@example.com", name: "Ada" });
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(auth.configPath()).mode & 0o777, 0o600);
  }
});

test("login rejects a response without a session token", async () => {
  auth.clearConfig();
  capture(() => reply({ user: { email: "a@example.com" } }));
  await assert.rejects(auth.login("a@example.com", "Password123"), /no session token/);
  assert.equal(auth.readConfig(), null);
});

test("login surfaces API errors with their code", async () => {
  auth.clearConfig();
  capture(() => reply({ error: "Invalid email or password.", code: "BAD_CREDENTIALS" }, 401));
  await assert.rejects(
    auth.login("a@example.com", "wrong"),
    (err) => err.message === "Invalid email or password." && err.code === "BAD_CREDENTIALS" && err.status === 401
  );
  assert.equal(auth.readConfig(), null);
});

test("whoami sends the bearer token and returns account plus weekly quota", async () => {
  auth.writeConfig({ token: "tok-abc", email: "a@example.com" });
  const calls = capture((url) => {
    if (url.includes("action=me")) {
      return reply({ user: { email: "a@example.com", name: "Ada", plan: { id: "premium" } } });
    }
    return reply({ ok: true, user: { plan: "premium" }, limit: 25, used: 3 });
  });

  const result = await auth.whoami();
  assert.equal(result.me.user.email, "a@example.com");
  assert.equal(result.quota.limit, 25);
  assert.equal(result.quota.used, 3);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.opts.headers.Authorization, "Bearer tok-abc");
    assert.match(call.opts.headers["User-Agent"], /^kernscan-node\//);
  }
});

test("whoami still returns the account when usage is temporarily unavailable", async () => {
  auth.writeConfig({ token: "tok-abc", email: "a@example.com" });
  capture((url) => {
    if (url.includes("action=me")) return reply({ user: { email: "a@example.com" } });
    return reply({ error: "Quota storage down." }, 503);
  });

  const result = await auth.whoami();
  assert.equal(result.me.user.email, "a@example.com");
  assert.equal(result.quota, null);
});

test("consumeCodebaseQuota posts to the quota endpoint with the bearer token", async () => {
  auth.writeConfig({ token: "tok-xyz", email: "a@example.com" });
  const calls = capture(() => reply({ ok: true, plan: "free", limit: 2, used: 1 }));

  const quota = await auth.consumeCodebaseQuota();
  assert.equal(quota.used, 1);
  assert.equal(calls[0].url, "https://kernscan.in/api/quota?action=consume");
  assert.equal(calls[0].opts.method, "POST");
  assert.equal(calls[0].opts.headers.Authorization, "Bearer tok-xyz");
  assert.equal(calls[0].opts.body, JSON.stringify({ kind: "codebase" }));
});

test("consumeCodebaseQuota propagates a used-up allowance", async () => {
  auth.writeConfig({ token: "tok-xyz", email: "a@example.com" });
  capture(() =>
    reply(
      {
        ok: false,
        code: "DEEP_QUOTA",
        error: "Advanced scan limit reached (2 per week on free).",
        plan: "free",
        limit: 2,
        used: 2,
        retryMins: 4320,
      },
      429
    )
  );

  await assert.rejects(
    auth.consumeCodebaseQuota(),
    (err) => err.code === "DEEP_QUOTA" && err.status === 429 && err.data.retryMins === 4320
  );
});

test("signed-out accounts cannot read identity or consume quota", async () => {
  auth.clearConfig();
  await assert.rejects(auth.whoami(), /Not signed in\. Run: kernscan login/);
  await assert.rejects(auth.consumeCodebaseQuota(), /Codebase scans need a kernscan account/);
});

test("logout revokes the session best-effort and removes the config", async () => {
  auth.writeConfig({ token: "tok-old", email: "a@example.com" });
  const calls = capture(() => reply({ ok: true }));
  await auth.logout();
  assert.equal(auth.readConfig(), null);
  assert.equal(calls[0].url, "https://kernscan.in/api/auth?action=logout");
  assert.equal(calls[0].opts.method, "POST");
  assert.equal(calls[0].opts.headers.Authorization, "Bearer tok-old");

  auth.writeConfig({ token: "tok-old", email: "a@example.com" });
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  await auth.logout();
  assert.equal(auth.readConfig(), null);
});
