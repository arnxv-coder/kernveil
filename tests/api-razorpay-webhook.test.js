import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/_lib/store.js", () => ({ setPlan: vi.fn(async () => null) }));

import { setPlan } from "../api/_lib/store.js";
import { clearIdempotencyMemory } from "../api/_lib/idempotency.js";

const env = { ...process.env };
const SECRET = "whsec_test_kernscan";
let webhookHandler;
let eventCounter = 0;

const B64 = "a2VybnNjYW4tc2lnbmF0dXJl";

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

function sign(raw, secret = SECRET) {
  return crypto.createHmac("sha256", secret).update(raw).digest("hex");
}

async function deliver(body, { signature, eventId, method = "POST" } = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const res = mockRes();
  const headers = {};
  if (signature !== null) headers["x-razorpay-signature"] = signature ?? sign(raw);
  if (eventId) headers["x-razorpay-event-id"] = eventId;
  await webhookHandler({ method, body: raw, headers }, res);
  return res;
}

function nextEventId() {
  eventCounter += 1;
  return `evt_kernscan_${Date.now()}_${eventCounter}`;
}

function orderEvent(name, { payment, order } = {}) {
  return {
    event: name,
    payload: {
      ...(payment ? { payment: { entity: payment } } : {}),
      ...(order ? { order: { entity: order } } : {}),
    },
  };
}

function subscriptionEvent(name, { payment, subscription } = {}) {
  return {
    event: name,
    payload: {
      ...(payment ? { payment: { entity: payment } } : {}),
      ...(subscription ? { subscription: { entity: subscription } } : {}),
    },
  };
}

beforeEach(async () => {
  process.env.VERCEL_RAZORPAY_KEY_ID = "rzp_test_key";
  process.env.VERCEL_RAZORPAY_KEY_SECRET = "rzp_test_secret";
  process.env.VERCEL_RAZORPAY_WEBHOOK_SECRET = SECRET;
  clearIdempotencyMemory();
  vi.clearAllMocks();
  vi.resetModules();
  webhookHandler = (await import("../api/razorpay-webhook.js")).default;
});

afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

describe("/api/razorpay-webhook - order payments", () => {
  it("attaches the plan from order notes when payment.captured arrives", async () => {
    const res = await deliver(
      orderEvent("payment.captured", {
        payment: {
          id: "pay_1",
          order_id: "order_1",
          amount: 39900,
          currency: "INR",
          status: "captured",
          email: "Buyer@Example.com",
          notes: { plan: "premium", email: "Buyer@Example.com" },
        },
      }),
      { eventId: nextEventId() },
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
    expect(setPlan).toHaveBeenCalledWith("buyer@example.com", "premium");
  });

  it("attaches the plan from order.notes on order.paid", async () => {
    const res = await deliver(
      orderEvent("order.paid", {
        order: {
          id: "order_2",
          amount_paid: 49900,
          currency: "INR",
          notes: { plan: "elite", email: "elite@example.com" },
          payments: [{ status: "captured" }],
        },
      }),
      { eventId: nextEventId() },
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
    expect(setPlan).toHaveBeenCalledWith("elite@example.com", "elite");
  });

  it("fetches the order when payment.captured carries no notes", async () => {
    const calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: "order_3",
          amount_paid: 29900,
          currency: "INR",
          notes: { plan: "essential", email: "essential@example.com" },
        }),
      };
    }));
    const res = await deliver(
      orderEvent("payment.captured", {
        payment: { id: "pay_3", order_id: "order_3", amount: 29900, currency: "INR", email: "essential@example.com" },
      }),
      { eventId: nextEventId() },
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
    expect(setPlan).toHaveBeenCalledWith("essential@example.com", "essential");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.razorpay.com/v1/orders/order_3");
    expect(calls[0].init.headers.Authorization).toMatch(/^Basic /);
  });

  it("does not attach a plan when the captured amount is below the plan price", async () => {
    const res = await deliver(
      orderEvent("payment.captured", {
        payment: {
          id: "pay_4",
          order_id: "order_4",
          amount: 29900,
          currency: "INR",
          email: "buyer@example.com",
          notes: { plan: "elite" },
        },
      }),
      { eventId: nextEventId() },
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: false });
    expect(setPlan).not.toHaveBeenCalled();
  });

  it("rejects an invalid signature without touching plans", async () => {
    const res = await deliver(
      orderEvent("payment.captured", {
        payment: { id: "pay_5", amount: 39900, currency: "INR", notes: { plan: "premium", email: "a@example.com" } },
      }),
      { signature: "deadbeef" },
    );
    expect(res.statusCode).toBe(401);
    expect(setPlan).not.toHaveBeenCalled();
  });

  it("processes the same Razorpay event id only once", async () => {
    const event = orderEvent("payment.captured", {
      payment: {
        id: "pay_6",
        amount: 29900,
        currency: "INR",
        email: "once@example.com",
        notes: { plan: "essential", email: "once@example.com" },
      },
    });
    const eventId = nextEventId();
    const first = await deliver(event, { eventId });
    const second = await deliver(event, { eventId });
    expect(first.body).toEqual({ ok: true, applied: true });
    expect(second.body).toEqual({ ok: true, applied: true });
    expect(setPlan).toHaveBeenCalledTimes(1);
  });

  it("ignores unrelated Razorpay events with a 200", async () => {
    const res = await deliver({ event: "refund.created", payload: {} }, { eventId: nextEventId() });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, ignored: true });
    expect(setPlan).not.toHaveBeenCalled();
  });

  it("returns 405 for non-POST, 503 without a webhook secret and 400 for bad JSON", async () => {
    const get = await deliver({}, { method: "GET" });
    expect(get.statusCode).toBe(405);

    delete process.env.VERCEL_RAZORPAY_WEBHOOK_SECRET;
    const noSecret = await deliver(orderEvent("payment.captured", { payment: {} }));
    expect(noSecret.statusCode).toBe(503);
    expect(noSecret.body.code).toBe("NO_WEBHOOK_SECRET");

    process.env.VERCEL_RAZORPAY_WEBHOOK_SECRET = SECRET;
    const badJson = await deliver("{not json", { eventId: nextEventId() });
    expect(badJson.statusCode).toBe(400);

    const badSig = await deliver("{}", { signature: "abc" });
    expect(badSig.statusCode).toBe(401);
  });
});

describe("/api/razorpay-webhook - subscription events", () => {
  const charged = (overrides = {}) =>
    subscriptionEvent("subscription.charged", {
      payment: {
        id: "pay_sub_1",
        amount: 39900,
        currency: "INR",
        status: "captured",
        email: "sub@example.com",
        ...overrides.payment,
      },
      subscription: {
        id: "sub_1",
        status: "active",
        notes: { plan: "premium", email: "sub@example.com" },
        ...overrides.subscription,
      },
    });

  it("attaches the plan on subscription.charged", async () => {
    const res = await deliver(charged(), { eventId: nextEventId() });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
    expect(setPlan).toHaveBeenCalledWith("sub@example.com", "premium");
  });

  it("does not attach a plan when subscription.charged payment is not captured", async () => {
    const res = await deliver(charged({ payment: { status: "failed" } }), { eventId: nextEventId() });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: false });
    expect(setPlan).not.toHaveBeenCalled();
  });

  it("fetches the subscription when a charged payment has no plan notes", async () => {
    const calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "sub_2", notes: { plan: "elite", email: "fallback@example.com" }, status: "active" }),
      };
    }));
    const res = await deliver(
      subscriptionEvent("subscription.charged", {
        payment: { id: "pay_sub_2", amount: 49900, currency: "INR", status: "captured", email: "fallback@example.com" },
        subscription: { id: "sub_2", notes: {} },
      }),
      { eventId: nextEventId() },
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
    expect(setPlan).toHaveBeenCalledWith("fallback@example.com", "elite");
    expect(calls).toEqual(["https://api.razorpay.com/v1/subscriptions/sub_2"]);
  });

  it("acknowledges lifecycle events without changing the plan", async () => {
    for (const name of ["subscription.authenticated", "subscription.activated", "subscription.pending", "subscription.paused", "subscription.resumed"]) {
      const res = await deliver(
        subscriptionEvent(name, { subscription: { id: "sub_3", notes: { plan: "premium", email: "sub@example.com" } } }),
        { eventId: nextEventId() },
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ ok: true, applied: false });
    }
    expect(setPlan).not.toHaveBeenCalled();
  });

  it("returns the subscriber to Free on cancellation / completion / halt", async () => {
    for (const name of ["subscription.cancelled", "subscription.completed", "subscription.halted"]) {
      vi.clearAllMocks();
      const res = await deliver(
        subscriptionEvent(name, { subscription: { id: "sub_4", notes: { plan: "premium", email: "gone@example.com" } } }),
        { eventId: nextEventId() },
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ ok: true, applied: true });
      expect(setPlan).toHaveBeenCalledWith("gone@example.com", "free");
    }
  });

  it("leaves unrelated subscriptions alone when revoked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: "sub_other", notes: { order_ref: "something-else" }, status: "cancelled" }),
    })));
    const res = await deliver(
      subscriptionEvent("subscription.cancelled", { subscription: { id: "sub_other", notes: {} } }),
      { eventId: nextEventId() },
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: false });
    expect(setPlan).not.toHaveBeenCalled();
  });
});
