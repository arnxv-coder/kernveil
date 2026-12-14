/* ============================================================
   Kernveil - /api/monitoring
   Monitoring waitlist.

   POST { name, domain, email, plan?, billing? } -> { ok: true }

   Paid monitoring is not on sale yet, so this is the honest landing
   spot for the pricing buttons: the request is stored in Postgres and
   the visitor is told they will be emailed when their slot opens.
   Nothing is charged and no account is created.
   ============================================================ */

import { validateEmail } from "./_lib/emailGuard.js";
import { hasDb } from "./_lib/db.js";
import { hitLimit, saveWaitlist } from "./_lib/store.js";

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_IP_HOUR = 5;
const PLANS = new Set(["essential", "elite", "not-sure"]);
const BILLING = new Set(["monthly", "annual"]);

const ipHits = new Map(); // ip -> timestamps

function hit(map, key, limit) {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= limit) {
    map.set(key, list);
    const retryMins = Math.max(1, Math.ceil((list[0] + WINDOW_MS - now) / 60000));
    return { blocked: true, retryMins };
  }
  list.push(now);
  map.set(key, list);
  return { blocked: false };
}

async function hourlyLimit(key, limit) {
  if (hasDb()) {
    try {
      return await hitLimit(key, limit, WINDOW_MS);
    } catch (e) {
      console.warn(`[monitoring] shared rate limit unavailable: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    }
  }
  return hit(ipHits, key, limit);
}

function clientIp(req) {
  const real = req.headers["x-real-ip"];
  if (typeof real === "string" && real.length) return real;
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",").pop().trim();
  return "unknown";
}

/** "https://www.Example.com/path" -> "example.com". */
function normalizeDomain(raw) {
  let v = String(raw || "").trim().toLowerCase();
  if (!v) return "";
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  v = v.split("/")[0].split("?")[0].split("#")[0];
  v = v.replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
  return v;
}

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST." });
  }

  let name;
  let domain;
  let email;
  let plan = "not-sure";
  let billing = "monthly";
  let ref = "";
  try {
    const raw = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    // Honeypot: hidden from people, so a filled value means a bot.
    if (typeof raw.website === "string" && raw.website.trim()) {
      return res.status(400).json({ error: "Malformed request." });
    }
    name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
    domain = normalizeDomain(raw.domain);
    email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
    if (typeof raw.plan === "string" && PLANS.has(raw.plan)) plan = raw.plan;
    if (typeof raw.billing === "string" && BILLING.has(raw.billing)) billing = raw.billing;
    ref = typeof raw.ref === "string" ? raw.ref.trim().toLowerCase().slice(0, 32).replace(/[^a-z0-9_-]/g, "") : "";
  } catch {
    return res.status(400).json({ error: "Malformed request." });
  }

  if (!name) return res.status(400).json({ error: "Tell us your name.", field: "name" });
  if (!domain || domain.length > 253 || !DOMAIN_RE.test(domain)) {
    return res.status(400).json({ error: "That does not look like a domain.", field: "domain" });
  }
  const check = validateEmail(email);
  if (!check.ok) return res.status(400).json({ error: check.error, field: "email" });

  if (!hasDb()) {
    return res.status(503).json({
      error: "The waitlist is not switched on yet. Try again later.",
      code: "NO_DB",
    });
  }

  const limit = await hourlyLimit(`monitoring:ip:${clientIp(req)}`, MAX_PER_IP_HOUR);
  if (limit.blocked) {
    return res.status(429).json({
      error: `Too many waitlist requests from this network. Try again in ${limit.retryMins} minute${limit.retryMins > 1 ? "s" : ""}.`,
    });
  }

  try {
    const id = await saveWaitlist({ name, domain, email: check.email, plan, billing, ref });
    if (!id) {
      return res.status(503).json({ error: "The waitlist is temporarily unavailable. Try again later." });
    }
    return res.status(201).json({ ok: true });
  } catch (e) {
    console.warn(`[monitoring] could not save waitlist entry: ${String(e && e.message ? e.message : e).slice(0, 160)}`);
    return res.status(503).json({ error: "The waitlist is temporarily unavailable. Try again later." });
  }
}
