/* ============================================================
   kernscan - /api/checkout (one endpoint with actions)

     POST {action:"create", plan, name?, email?}
       -> creates a Razorpay order for the plan's price and returns
          the checkout key_id / order_id / amount / currency.

     POST {action:"verify", order_id, email, plan}
       -> loads the order, requires it to be paid, and attaches the
          plan to the subscriber's email.

   Billing secrets: VERCEL_RAZORPAY_KEY_ID and
   VERCEL_RAZORPAY_KEY_SECRET. When they are missing, the create
   action reports that checkout is not configured.
   ============================================================ */

import { rejectCrossOrigin } from "./_lib/originGuard.js";
import { PLANS, planFor } from "./_lib/plans.js";
import { validateEmail } from "./_lib/emailGuard.js";
import { setPlan } from "./_lib/store.js";
import { withBreaker, noteFailure } from "./_lib/breaker.js";
import { rateLimit, clientIp } from "./_lib/ratelimit.js";
import { idempotencyKeyFrom, runIdempotent } from "./_lib/idempotency.js";
import { instrument, logEvent } from "./_lib/log.js";

const RAIZORPAY_API = "https://api.razorpay.com";
const OUTBOUND_TIMEOUT_MS = 8000;
const CHECKOUT_PER_IP = 20;
const CHECKOUT_WINDOW_MS = 10 * 60 * 1000;

function readBody(req) {
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  return req.body || {};
}

function razorpayAuth() {
  const id = process.env.VERCEL_RAZORPAY_KEY_ID;
  const secret = process.env.VERCEL_RAZORPAY_KEY_SECRET;
  if (!id || !secret) return null;
  return "Basic " + Buffer.from(id + ":" + secret).toString("base64");
}

/** Create a Razorpay order for a plan and return the checkout params. */
async function createOrder(raw) {
  if (typeof raw.plan !== "string" || !Object.prototype.hasOwnProperty.call(PLANS, raw.plan)) {
    return { error: "Unknown plan." };
  }
  if (!PLANS[raw.plan].priceInr) return { error: "That plan does not need checkout." };
  let email = "";
  if (raw.email) {
    const check = validateEmail(raw.email);
    if (!check.ok) return { error: check.error };
    email = check.email;
  }
  const auth = razorpayAuth();
  if (!auth) return { error: "Checkout is not configured yet." };

  const plan = planFor(raw.plan);
  const payload = {
    amount: PLANS[plan].priceInr * 100,
    currency: "INR",
    description: `kernscan ${PLANS[plan].name} (monthly)`,
    // Razorpay's Orders API accepts flat string notes; the paid webhook reads
    // these back to attach the right plan even if the buyer closes the tab.
    notes: email ? { plan, email } : { plan },
  };
  let res;
  try {
    res = await withBreaker(
      "razorpay",
      () =>
        fetch(`${RAIZORPAY_API}/v1/orders`, {
          method: "POST",
          headers: { Authorization: auth, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
        }),
      () => null,
    );
  } catch {
    return { error: "Could not reach the payment provider." };
  }
  if (!res) return { error: "Payments are temporarily unavailable. Please try again in a minute." };
  if (res.status >= 500) noteFailure("razorpay");
  if (!res.ok) {
    let code = "";
    try {
      const body = await res.json();
      code = (body && body.error && (body.error.code || body.error.description || body.error.reason)) || "";
    } catch {
      // ignore unreadable error bodies
    }
    logEvent("error", "razorpay_order_failed", { status: res.status, code: String(code).slice(0, 140) });
    if (res.status === 401 || res.status === 403) {
      return { error: "Payment provider rejected the credentials. The Razorpay keys need to be checked." };
    }
    return { error: "Could not create the payment order." };
  }
  const order = await res.json();
  if (!order || !order.id) {
    return { error: "The payment provider returned an unexpected response." };
  }
  return {
    key_id: process.env.VERCEL_RAZORPAY_KEY_ID,
    order_id: order.id,
    amount: typeof order.amount === "number" ? order.amount : payload.amount,
    currency: typeof order.currency === "string" ? order.currency : payload.currency,
    plan,
    planName: PLANS[plan].name,
    description: order.description || payload.description,
  };
}

/** Confirm an order is paid and attach its plan to the subscriber. */
async function verifyOrder(raw) {
  const orderId = String(raw.order_id || "").trim();
  if (!orderId) return { error: "Missing order id." };
  if (typeof raw.plan !== "string" || !Object.prototype.hasOwnProperty.call(PLANS, raw.plan)) {
    return { error: "Missing plan." };
  }
  const auth = razorpayAuth();
  if (!auth) return { error: "Checkout is not configured yet." };

  let res;
  try {
    res = await withBreaker(
      "razorpay",
      () =>
        fetch(`${RAIZORPAY_API}/v1/orders/${encodeURIComponent(orderId)}`, {
          headers: { Authorization: auth },
          signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
        }),
      () => null,
    );
  } catch {
    return { error: "Could not reach the payment provider." };
  }
  if (!res) return { error: "Payments are temporarily unavailable. Please try again in a minute." };
  if (res.status >= 500) noteFailure("razorpay");
  if (!res.ok) {
    logEvent("error", "razorpay_verify_failed", { status: res.status });
    if (res.status === 401 || res.status === 403) {
      return { error: "Payment provider rejected the credentials. The Razorpay keys need to be checked." };
    }
    return { error: "Could not load that order." };
  }
  const order = await res.json();
  if (!order || order.status !== "paid") {
    return { error: "That order is not paid yet." };
  }

  // The plan the buyer actually paid for. Notes written at order creation are
  // authoritative; a caller-supplied plan is only a fallback for old orders, and
  // must still be covered by the amount paid (no Essential → Elite upgrades).
  const notes = order.notes && typeof order.notes === "object" ? order.notes : {};
  const notePlan =
    typeof notes.plan === "string" &&
    Object.prototype.hasOwnProperty.call(PLANS, notes.plan) &&
    PLANS[notes.plan].priceInr > 0
      ? notes.plan
      : null;
  const plan = notePlan || planFor(raw.plan);
  const expectedPaise = PLANS[plan].priceInr * 100;
  const paidPaise =
    typeof order.amount_paid === "number" && order.amount_paid > 0
      ? order.amount_paid
      : typeof order.amount === "number"
        ? order.amount
        : 0;
  if (paidPaise < expectedPaise) {
    return { error: "That payment does not cover this plan." };
  }

  // The prefill email from the checkout form, or the one on the payment/order.
  const email =
    (order.payment && order.payment.email) ||
    (Array.isArray(order.payments) && order.payments[0] && order.payments[0].email) ||
    notes.email ||
    raw.email;
  if (!email) return { error: "No email on that order." };
  const check = validateEmail(email);
  if (!check.ok) return { error: check.error };

  await setPlan(check.email, plan);
  logEvent("info", "checkout_verified", { plan, orderId: orderId.slice(0, 40) });
  return { ok: true, plan };
}

async function handler(req, res) {
  if (rejectCrossOrigin(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  res.setHeader("Cache-Control", "no-store");
  let raw;
  try {
    raw = readBody(req);
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }

  const limited = await rateLimit(`checkout:ip:${clientIp(req)}`, CHECKOUT_PER_IP, CHECKOUT_WINDOW_MS);
  if (limited.blocked) {
    res.setHeader("Retry-After", String(limited.retryMins * 60));
    return res.status(429).json({
      error: `Too many checkout attempts. Try again in ${limited.retryMins} minute${limited.retryMins > 1 ? "s" : ""}.`,
    });
  }

  try {
    if (raw.action === "verify") {
      const result = await verifyOrder(raw);
      if (result.error) return res.status(400).json({ error: result.error });
      return res.status(200).json({ ok: true, plan: result.plan });
    }
    if (raw.action && raw.action !== "create") {
      return res.status(400).json({ error: `Unknown action: ${raw.action}` });
    }
    // Replays with the same Idempotency-Key return the original order instead
    // of creating a second Razorpay order (double-click, network retry).
    const key = idempotencyKeyFrom(req, raw);
    const result = await runIdempotent("checkout.create", key, () => createOrder(raw));
    if (result.error) return res.status(400).json(result);
    return res.status(200).json(result);
  } catch (err) {
    logEvent("error", "checkout_failed", { error: String((err && err.message) || err).slice(0, 200) });
    return res.status(500).json({ error: "Something went wrong." });
  }
}

export default instrument("checkout", handler);
