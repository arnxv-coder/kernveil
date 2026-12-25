import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/store.js", () => ({ setPlan: vi.fn(async () => null) }));

import { setPlan } from "../api/_lib/store.js";
import { clearIdempotencyMemory } from "../api/_lib/idempotency.js";

const env = { ...process.env };
let checkoutHandler;

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

async function post(body, headers = {}) {
  const res = mockRes();
  await checkoutHandler({ method: "POST", body, headers }, res);
  return res;
}

beforeEach(async () => {
  process.env.VERCEL_RAZORPAY_KEY_ID = "rzp_test_key";
  process.env.VERCEL_RAZORPAY_KEY_SECRET = "rzp_test_secret";
  clearIdempotencyMemory();
  vi.clearAllMocks();
  vi.resetModules();
  checkoutHandler = (await import("../api/checkout.js")).default;
});

afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

describe("/api/checkout", () => {
  it("creates a Razorpay order for a paid plan with the right amount and auth", async () => {
    const calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "order_ABC123", amount: 39900, currency: "INR", status: "created" }),
      };
    }));

    const res = await post({ action: "create", plan: "premium", name: "Asha", email: "Asha@Example.com" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      key_id: "rzp_test_key",
      order_id: "order_ABC123",
      amount: 39900,
      currency: "INR",
      plan: "premium",
      planName: "Premium",
      description: "kernscan Premium (monthly)",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.razorpay.com/v1/orders");
    expect(calls[0].init.headers.Authorization).toBe(
      "Basic " + Buffer.from("rzp_test_key:rzp_test_secret").toString("base64"),
    );
    const sent = JSON.parse(calls[0].init.body);
    expect(sent).toEqual({
      amount: 39900,
      currency: "INR",
      description: "kernscan Premium (monthly)",
      notes: { plan: "premium", email: "asha@example.com" },
    });
    expect(sent.prefill).toBeUndefined();
  });

  it("is idempotent: the same Idempotency-Key creates only one order", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n += 1;
      return { ok: true, status: 200, json: async () => ({ id: `order_${n}`, amount: 29900, currency: "INR" }) };
    }));
    const headers = { "idempotency-key": "checkout-key-12345" };
    const a = await post({ action: "create", plan: "essential" }, headers);
    const b = await post({ action: "create", plan: "essential" }, headers);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(a.body.order_id).toBe(b.body.order_id);
    expect(n).toBe(1);
  });

  it("rejects unknown or free plans without calling Razorpay", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await post({ action: "create", plan: "gold" })).body.error).toBe("Unknown plan.");
    expect((await post({ action: "create", plan: "free" })).body.error).toBe("That plan does not need checkout.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports checkout as not configured when Razorpay keys are missing", async () => {
    delete process.env.VERCEL_RAZORPAY_KEY_ID;
    const res = await post({ action: "create", plan: "premium" });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("Checkout is not configured yet.");
  });

  it("verifies a paid order and attaches the plan to the email", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        id: "order_paid",
        status: "paid",
        amount_paid: 49900,
        currency: "INR",
        payment: { email: "Buyer@Example.com" },
      }),
    })));
    const res = await post({ action: "verify", order_id: "order_paid", plan: "elite", email: "other@example.com" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, plan: "elite" });
    expect(setPlan).toHaveBeenCalledWith("buyer@example.com", "elite");
  });

  it("trusts the order's notes plan, not a higher plan supplied by the browser", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        id: "order_paid2",
        status: "paid",
        amount_paid: 29900,
        currency: "INR",
        notes: { plan: "essential", email: "notes@example.com" },
        payment: { email: "buyer@example.com" },
      }),
    })));
    const res = await post({ action: "verify", order_id: "order_paid2", plan: "elite", email: "other@example.com" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, plan: "essential" });
    expect(setPlan).toHaveBeenCalledWith("buyer@example.com", "essential");
  });

  it("refuses a paid amount that does not cover the plan price", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        id: "order_underpaid",
        status: "paid",
        amount_paid: 29900,
        currency: "INR",
        notes: { plan: "elite" },
        payment: { email: "buyer@example.com" },
      }),
    })));
    const res = await post({ action: "verify", order_id: "order_underpaid", plan: "elite", email: "buyer@example.com" });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("That payment does not cover this plan.");
    expect(setPlan).not.toHaveBeenCalled();
  });

  it("refuses unpaid orders and cross-origin requests", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: "order_open", status: "created" }),
    })));
    const unpaid = await post({ action: "verify", order_id: "order_open", plan: "premium", email: "a@example.com" });
    expect(unpaid.statusCode).toBe(400);
    expect(unpaid.body.error).toBe("That order is not paid yet.");
    expect(setPlan).not.toHaveBeenCalled();

    const cross = await post(
      { action: "create", plan: "premium" },
      { origin: "https://evil.example", host: "kernscan.in", "x-forwarded-proto": "https" },
    );
    expect(cross.statusCode).toBe(403);
  });
});
