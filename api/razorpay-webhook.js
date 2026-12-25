/* ============================================================
   kernscan - /api/razorpay-webhook

   Razorpay webhook receiver. Configure in Razorpay Dashboard ->
   Settings -> Webhooks:
     URL:    https://kernscan.in/api/razorpay-webhook
     Events: payment.captured, order.paid and the subscription.*
             events (subscription.charged activates/renews a plan;
             subscription.cancelled/completed/halted return it to Free)
     Secret: same value as VERCEL_RAZORPAY_WEBHOOK_SECRET

   The signature header x-razorpay-signature is an HMAC-SHA256 hex
   digest of the raw request body. Orders are created with
   notes: { plan, email } so the plan can be attached even when the
   buyer never returns to /checkout/success. The amount captured
   must cover the plan price before any plan is attached.
   ============================================================ */

import crypto from "node:crypto";
import { PLANS } from "./_lib/plans.js";
import { validateEmail } from "./_lib/emailGuard.js";
import { setPlan } from "./_lib/store.js";
import { runIdempotent } from "./_lib/idempotency.js";
import { instrument, logEvent } from "./_lib/log.js";

// Razorpay signs the exact bytes it sent, so keep the body unparsed.
export const config = { api: { bodyParser: false } };

const ORDER_EVENTS = new Set(["payment.captured", "order.paid"]);
// Every subscription.* event is acknowledged (200) so Razorpay does not retry.
// Only these change a plan: charged grants/renews; cancelled/completed/halted revoke.
const REVOKE_EVENTS = new Set(["subscription.cancelled", "subscription.completed", "subscription.halted"]);
const RAIZORPAY_API = "https://api.razorpay.com";
const OUTBOUND_TIMEOUT_MS = 8000;

function webhookSecret() {
  return process.env.VERCEL_RAZORPAY_WEBHOOK_SECRET || "";
}

function razorpayAuth() {
  const id = process.env.VERCEL_RAZORPAY_KEY_ID;
  const secret = process.env.VERCEL_RAZORPAY_KEY_SECRET;
  if (!id || !secret) return null;
  return "Basic " + Buffer.from(`${id}:${secret}`).toString("base64");
}

async function rawBody(req) {
  if (typeof req.body === "string" && req.body.length) return req.body;
  if (Buffer.isBuffer(req.body) && req.body.length) return req.body.toString("utf8");
  if (req.body && typeof req.body === "object" && Object.keys(req.body).length) {
    // Fallback for runtimes/tests that already parsed the JSON body.
    return JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function verifySignature(raw, signature) {
  const secret = webhookSecret();
  const given = Array.isArray(signature) ? signature[0] : signature;
  if (!secret || !given) return false;
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(given).trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function planFromNotes(notes) {
  if (!notes || typeof notes !== "object") return null;
  const plan = notes.plan;
  if (typeof plan !== "string") return null;
  if (!Object.prototype.hasOwnProperty.call(PLANS, plan)) return null;
  return PLANS[plan].priceInr > 0 ? plan : null;
}

function notesFrom(...sources) {
  return Object.assign({}, ...sources.map((s) => (s && typeof s.notes === "object" ? s.notes : null)));
}

/** Extract the fields we care about from a webhook payload. */
export function parseEvent(body) {
  const event = String((body && body.event) || "");
  const isSubscription = event.startsWith("subscription.");
  if (!isSubscription && !ORDER_EVENTS.has(event)) return { event, ignored: true };

  const payload = (body && body.payload) || {};
  const payment = (payload.payment && payload.payment.entity) || null;
  const order = (payload.order && payload.order.entity) || null;
  const subscription = (payload.subscription && payload.subscription.entity) || null;
  const notes = notesFrom(subscription, payment, order);

  let amountPaise = 0;
  if (event === "order.paid") {
    amountPaise = Number((order && (order.amount_paid ?? order.amount)) || 0);
  } else {
    amountPaise = Number((payment && payment.amount) || (order && order.amount_paid) || 0);
  }

  return {
    event,
    kind: isSubscription ? "subscription" : "order",
    ignored: false,
    plan: planFromNotes(notes),
    email:
      (payment && payment.email) ||
      notes.email ||
      (order && order.email) ||
      (subscription && subscription.email) ||
      (subscription && subscription.customer && subscription.customer.email) ||
      "",
    amountPaise: Number.isFinite(amountPaise) ? amountPaise : 0,
    currency:
      (payment && payment.currency) ||
      (order && order.currency) ||
      (subscription && subscription.currency) ||
      "",
    orderId: (payment && payment.order_id) || (order && order.id) || "",
    subscriptionId: (subscription && subscription.id) || (payment && payment.subscription_id) || "",
    paymentId: (payment && payment.id) || "",
    paymentStatus: (payment && payment.status) || "",
  };
}

async function razorpayGet(path) {
  const auth = razorpayAuth();
  if (!auth) return null;
  try {
    const res = await fetch(`${RAIZORPAY_API}${path}`, {
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Check the payment covers the plan, then attach it to the verified email. */
async function grantPlan({ plan, email, amountPaise, currency }) {
  if (currency && currency !== "INR") return { ok: false, reason: "currency" };
  if (!plan) return { ok: false, reason: "unknown_plan" };
  if (!email) return { ok: false, reason: "no_email" };
  const check = validateEmail(email);
  if (!check.ok) return { ok: false, reason: "invalid_email" };
  const expectedPaise = PLANS[plan].priceInr * 100;
  if (!(amountPaise >= expectedPaise)) {
    return { ok: false, reason: "amount_mismatch", plan, expectedPaise, amountPaise };
  }
  await setPlan(check.email, plan);
  return { ok: true, plan, email: check.email, action: "granted" };
}

async function processOrder(parsed) {
  let { plan, email, amountPaise } = parsed;

  // payment.captured usually carries no order notes, and order.notes may be
  // omitted from the payload - fetch the order from Razorpay when needed.
  if ((!plan || !email || !amountPaise) && parsed.orderId) {
    const order = await razorpayGet(`/v1/orders/${encodeURIComponent(parsed.orderId)}`);
    if (order) {
      const notes = notesFrom(order);
      if (!plan) plan = planFromNotes(notes);
      if (!email && notes.email) email = String(notes.email);
      if (!amountPaise && typeof order.amount_paid === "number") amountPaise = order.amount_paid;
    }
  }
  return grantPlan({ plan, email, amountPaise, currency: parsed.currency });
}

async function processSubscription(parsed) {
  let { plan, email, amountPaise } = parsed;

  if (parsed.event === "subscription.charged") {
    if (parsed.paymentStatus && parsed.paymentStatus !== "captured") {
      return { ok: false, reason: "payment_not_captured" };
    }
    if ((!plan || !email || !amountPaise) && parsed.subscriptionId) {
      const sub = await razorpayGet(`/v1/subscriptions/${encodeURIComponent(parsed.subscriptionId)}`);
      if (sub) {
        const notes = notesFrom(sub);
        if (!plan) plan = planFromNotes(notes);
        if (!email && notes.email) email = String(notes.email);
      }
    }
    return grantPlan({ plan, email, amountPaise, currency: parsed.currency });
  }

  if (!REVOKE_EVENTS.has(parsed.event)) {
    // authenticated / activated / pending / paused / resumed / updated / ...
    return { ok: true, noop: true, reason: "subscription_event_acknowledged" };
  }

  // Cancelled, completed or halted: return the subscriber to Free - but only
  // when this subscription was created with our notes convention, so webhooks
  // for unrelated Razorpay subscriptions are left alone.
  if ((!plan || !email) && parsed.subscriptionId) {
    const sub = await razorpayGet(`/v1/subscriptions/${encodeURIComponent(parsed.subscriptionId)}`);
    if (sub) {
      const notes = notesFrom(sub);
      if (!plan) plan = planFromNotes(notes);
      if (!email && notes.email) email = String(notes.email);
    }
  }
  if (!plan || !email) return { ok: true, noop: true, reason: "subscription_not_ours" };
  const check = validateEmail(email);
  if (!check.ok) return { ok: true, noop: true, reason: "invalid_email" };
  await setPlan(check.email, "free");
  return { ok: true, plan: "free", email: check.email, action: "revoked" };
}

async function processEvent(parsed) {
  if (parsed.kind === "subscription") return processSubscription(parsed);
  return processOrder(parsed);
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (!webhookSecret()) {
    return res.status(503).json({ error: "Webhook is not configured.", code: "NO_WEBHOOK_SECRET" });
  }

  let raw;
  try {
    raw = await rawBody(req);
  } catch {
    return res.status(400).json({ error: "Could not read the request body." });
  }
  if (!verifySignature(raw, req.headers["x-razorpay-signature"])) {
    logEvent("warn", "razorpay_webhook_bad_signature", {});
    return res.status(401).json({ error: "Invalid signature." });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: "Malformed payload." });
  }
  const parsed = parseEvent(body);
  if (parsed.ignored) return res.status(200).json({ ok: true, ignored: true });

  try {
    const eventId = String(req.headers["x-razorpay-event-id"] || "").trim();
    const run = () => processEvent(parsed);
    const result =
      eventId && /^[A-Za-z0-9_.:-]{8,128}$/.test(eventId)
        ? await runIdempotent("razorpay.webhook", eventId, run)
        : await run();
    if (result && result.ok && !result.noop) {
      logEvent("info", "razorpay_webhook_applied", {
        event: parsed.event,
        action: result.action || "granted",
        plan: result.plan || null,
      });
    } else if (result && result.ok) {
      logEvent("info", "razorpay_webhook_acknowledged", { event: parsed.event, reason: result.reason });
    } else {
      logEvent("warn", "razorpay_webhook_ignored", {
        event: parsed.event,
        reason: (result && result.reason) || "unknown",
        plan: (result && result.plan) || null,
      });
    }
    return res.status(200).json({ ok: true, applied: Boolean(result && result.ok && !result.noop) });
  } catch (err) {
    logEvent("error", "razorpay_webhook_failed", {
      error: String((err && err.message) || err).slice(0, 200),
    });
    return res.status(500).json({ error: "Could not process the webhook." });
  }
}

export default instrument("razorpay-webhook", handler);
