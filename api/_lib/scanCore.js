/* ============================================================
   kernscan — real web/domain security scanner (server side)
   Used by the /api/scan endpoint. Performs live DNS and HTTP
   interrogation against a caller-supplied hostname.

   Deliberately dependency-free so it runs unmodified on
   serverless functions. Everything here is honest: a check that
   could not be completed reports "unknown" and says why, rather
   than guessing a result.
   ============================================================ */

const USER_AGENT = "kernscan-Scanner/1.0 (+https://kernscan.in)";
import { inspectTls } from "./tls.js";
const HTTP_TIMEOUT_MS = 6000;
const DNS_TIMEOUT_MS = 4000;
const OVERALL_DEADLINE_MS = 9000;
// Premium adds response-policy checks; Deep adds scoped discovery. The
// /api/scan function allows 30s on Vercel, so each tier keeps a bounded budget.
const PREMIUM_DEADLINE_MS = 16000;
const DEEP_DEADLINE_MS = 22000;

/* ---------- host normalisation ---------- */

export function normalizeHost(input) {
  let raw = String(input || "").trim().toLowerCase();
  if (!raw) throw new Error("Enter a domain to scan.");
  raw = raw.replace(/^[a-z]+:\/\//, "");
  raw = raw.split("/")[0].split("?")[0];
  raw = raw.split("@").pop();
  raw = raw.replace(/:\d+$/, "");
  if (!raw) throw new Error("Enter a domain to scan.");
  // Reject anything that is not a plain hostname.
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw)) {
    throw new Error("That does not look like a domain. Try something like example.com");
  }
  if (raw.endsWith(".example") || raw.endsWith(".test") || raw.endsWith(".invalid")) {
    throw new Error("That domain cannot be resolved publicly.");
  }
  return raw;
}

/* ---------- SSRF guard ---------- */

/**
 * True for any address that is not a public unicast address. Covers
 * loopback, RFC1918, CGNAT, link-local (including the cloud metadata
 * address 169.254.169.254), multicast, reserved ranges, and the IPv6
 * forms that embed an IPv4 address (IPv4-mapped, NAT64, 6to4, Teredo).
 *
 * Exported so the blocklist can be unit tested directly.
 */
export function isBlockedAddress(ip) {
  const addr = String(ip || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!addr) return true;
  if (!addr.includes(":")) return isBlockedIPv4(addr);

  const g = ipv6Groups(addr);

  // :: and ::1
  if (g.every((x) => x === 0)) return true;
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;

  // IPv4-mapped ::ffff:a.b.c.d and the deprecated IPv4-compatible ::a.b.c.d
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isBlockedIPv4(groupsToV4(g[6], g[7]));
  }
  // IPv4-translated ::ffff:0:a.b.c.d (SIIT) - same embedded-IPv4 risk.
  if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) {
    return isBlockedIPv4(groupsToV4(g[6], g[7]));
  }
  // Documentation 2001:db8::/32 and 3fff::/20; discard-only 100::/64.
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true;
  if ((g[0] & 0xfff0) === 0x3ff0) return true;
  if (g[0] === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return true;

  // Unique-local fc00::/7.
  if ((g[0] & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10.
  if ((g[0] & 0xffc0) === 0xfe80) return true;
  // Deprecated site-local fec0::/10.
  if ((g[0] & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8.
  if ((g[0] & 0xff00) === 0xff00) return true;
  // Teredo 2001::/32: block rather than unpack the tunneled address.
  if (g[0] === 0x2001 && g[1] === 0) return true;
  // 6to4 2002:V4::/48 - the IPv4 address lives in groups 1-2.
  if (g[0] === 0x2002) return isBlockedIPv4(groupsToV4(g[1], g[2]));
  // NAT64 64:ff9b::/96 - the IPv4 address lives in the last 32 bits.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isBlockedIPv4(groupsToV4(g[6], g[7]));
  }

  return false;
}

/** Expands an IPv6 address into its eight 16-bit groups. */
function ipv6Groups(addr) {
  const clean = addr.split("%")[0];
  // An embedded dotted-quad tail becomes two hex groups.
  let body = clean;
  let tail = [];
  const dotted = clean.match(/^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted) {
    const o = dotted[2].split(".").map(Number);
    tail = [((o[0] << 8) | o[1]).toString(16), ((o[2] << 8) | o[3]).toString(16)];
    body = dotted[1].replace(/:$/, "");
  }
  const [leftStr, rightStr] = body.split("::");
  const left = leftStr ? leftStr.split(":") : [];
  const right = rightStr ? rightStr.split(":") : [];
  const missing = Math.max(0, 8 - left.length - right.length - tail.length);
  const groups = [...left, ...Array(missing).fill("0"), ...right, ...tail];
  return groups.slice(0, 8).map((x) => parseInt(x || "0", 16) & 0xffff);
}

function groupsToV4(hi, lo) {
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function isBlockedIPv4(ip) {
  const m = String(ip).match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return true;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if ([a, b, c, Number(m[4])].some((n) => n > 255)) return true;
  if (a === 0) return true; // "this network"
  if (a === 10) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true; // private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

async function resolvePublicHost(host) {
  const res = await dohQuery("A", host);
  const v4 = (res.Answer || []).filter((r) => r.type === 1).map((r) => r.data);
  const res6 = await dohQuery("AAAA", host);
  const v6 = (res6.Answer || []).filter((r) => r.type === 28).map((r) => r.data);
  const all = [...v4, ...v6];
  if (!all.length) return { addresses: [], blocked: false };
  // If *any* answer is non-public, refuse: fetch may pick that address even
  // when a public one is also present (mixed A/AAAA answers are a classic
  // way past a naive "all addresses blocked" check).
  //
  // Residual risk: DNS can still change between this lookup and the fetch
  // (rebinding). Pinning the validated IP would require a custom agent; for
  // a lead-magnet scanner the check above is the accepted trade-off.
  if (all.some(isBlockedAddress)) return { addresses: all, blocked: true };
  return { addresses: all, blocked: false };
}

/* ---------- DNS over HTTPS ---------- */

const DOH_RESOLVERS = [
  "https://dns.google/resolve",
  "https://cloudflare-dns.com/dns-query",
];

async function dohQuery(type, name) {
  for (const base of DOH_RESOLVERS) {
    try {
      const url = `${base}?name=${encodeURIComponent(name)}&type=${type}`;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), DNS_TIMEOUT_MS);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { accept: "application/dns-json" },
      });
      clearTimeout(t);
      if (!res.ok) continue;
      const json = await res.json();
      if (json.Status === 0 || (json.Answer && json.Answer.length)) return json;
      // NOERROR with no answer is a valid "record absent" answer.
      if (json.Status === 0) return json;
    } catch {
      /* try the next resolver */
    }
  }
  return {};
}

function txtFrom(json) {
  return (json.Answer || [])
    .filter((r) => r.type === 16)
    .map((r) => (typeof r.data === "string" ? r.data : ""))
    .join("");
}

/* ---------- HTTP helpers ---------- */

async function timedFetch(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), HTTP_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "manual",
      signal: ctrl.signal,
      headers: { "user-agent": USER_AGENT, accept: "*/*" },
      ...opts,
    });
    return res;
  } finally {
    clearTimeout(t);
  }
}

/** Upper bound on how much of a scanned host's response we ever read. */
const MAX_BODY_BYTES = 256 * 1024;

/**
 * Reads a response body, stopping after maxBytes, so a hostile server cannot
 * stream an unbounded body into the function's memory within the timeout.
 */
export async function readCapped(res, maxBytes = MAX_BODY_BYTES) {
  if (!res.body || typeof res.body.getReader !== "function") {
    const text = await res.text().catch(() => "");
    return text.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.byteLength) continue;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* stream already closed */
    }
  }
  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.byteLength, merged.byteLength - offset);
    merged.set(chunk.subarray(0, take), offset);
    offset += take;
    if (offset >= merged.byteLength) break;
  }
  return new TextDecoder("utf-8").decode(merged);
}

/* ---------- individual checks ---------- */

async function checkHttps(host) {
  // 1. Does cleartext get upgraded to TLS?
  try {
    const res = await timedFetch(`http://${host}/`); // kernscan-ignore: cleartext probe // kernscan-ignore: cleartext probe // kernscan-ignore: cleartext probe
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location") || "";
      if (loc.startsWith("https://")) {
        return checkTlsDeep(host, true, `Cleartext requests redirect to HTTPS (${res.status}).`);
      }
      return {
        rule: "https-enforced",
        status: "fail",
        summary: `HTTP redirects to a non-HTTPS location.`,
        evidence: [{ key: "Location", value: loc || "(empty)" }],
        weight: 10,
      };
    }
    // Served directly over cleartext.
    const res2 = await timedFetch(`http://${host}/`, { method: "HEAD" }); // kernscan-ignore: cleartext probe // kernscan-ignore: cleartext probe // kernscan-ignore: cleartext probe
    const hs = res2.headers.get("strict-transport-security");
    if (!hs) {
      return {
        rule: "https-enforced",
        status: "fail",
        summary: "The site answers on plain HTTP with no redirect to HTTPS. Visitors can be intercepted in transit.",
        evidence: [{ key: "HTTP response", value: String(res2.status) }],
        weight: 10,
      };
    }
    return checkTlsDeep(host, true, "HSTS is present but cleartext still answers.");
  } catch (err) {
    return {
      rule: "https-enforced",
      status: "unknown",
      summary: "Could not complete an HTTP request to this host.",
      evidence: [{ key: "Error", value: String(err && err.message ? err.message : err).slice(0, 160) }],
      weight: 0,
    };
  }
}

/**
 * Assess the HSTS policy browsers will actually enforce. A present header is
 * not enough: max-age=0 disables HSTS, and a very short lifetime offers only
 * brief protection after a successful HTTPS visit.
 */
export function assessHsts(value) {
  if (!value) {
    return {
      status: "fail",
      maxAge: null,
      summary: "Strict-Transport-Security is missing.",
      weight: 6,
    };
  }

  const directives = String(value).split(";").map((part) => part.trim());
  const maxAgeDirectives = directives.filter((part) => /^max-age\s*=/i.test(part));
  const values = maxAgeDirectives.map((part) => {
    const match = part.match(/^max-age\s*=\s*(\d+)$/i);
    return match && Number.isSafeInteger(Number(match[1])) ? Number(match[1]) : null;
  });

  if (values.length !== 1 || values[0] === null) {
    return {
      status: "fail",
      maxAge: null,
      summary: "Strict-Transport-Security must contain one valid numeric max-age directive.",
      weight: 6,
    };
  }

  const maxAge = values[0];
  if (maxAge === 0) {
    return {
      status: "fail",
      maxAge,
      summary: "Strict-Transport-Security uses max-age=0, which disables HSTS.",
      weight: 6,
    };
  }
  if (maxAge < 31536000) {
    return {
      status: "warn",
      maxAge,
      summary: "Strict-Transport-Security expires in less than one year, leaving a shorter protection window.",
      weight: 3,
    };
  }
  return {
    status: "pass",
    maxAge,
    summary: "Strict-Transport-Security is enabled for at least one year.",
    weight: 0,
  };
}

async function checkTlsDeep(host, enforced, note) {
  let res;
  try {
    res = await timedFetch(`https://${host}/`, { method: "GET" });
  } catch (err) {
    return {
      rule: "https-enforced",
      status: "fail",
      summary: "HTTPS could not be established - the certificate did not validate or the host refused the connection.",
      evidence: [{ key: "Error", value: String(err && err.message ? err.message : err).slice(0, 160) }],
      weight: 10,
    };
  }

  const headers = res.headers;
  const hsts = headers.get("strict-transport-security");
  const hstsAssessment = assessHsts(hsts);
  const evidence = [
    { key: "HTTPS response", value: String(res.status) },
    { key: "HSTS", value: hsts || "absent" },
    { key: "HSTS assessment", value: hstsAssessment.summary },
  ];

  if (enforced && hstsAssessment.status === "fail") {
    return {
      rule: "https-enforced",
      status: "fail",
      summary: `HTTPS works, but ${hstsAssessment.summary.toLowerCase()} Browsers can still be downgraded to HTTP.`,
      evidence,
      weight: hstsAssessment.weight,
    };
  }
  if (enforced && hstsAssessment.status === "warn") {
    return {
      rule: "https-enforced",
      status: "warn",
      summary: hstsAssessment.summary,
      evidence,
      weight: hstsAssessment.weight,
    };
  }
  if (!enforced) {
    return { rule: "https-enforced", status: "fail", summary: note, evidence, weight: 10 };
  }
  return {
    rule: "https-enforced",
    status: "pass",
    summary: hsts
      ? "HTTPS is enforced and HSTS is set."
      : "HTTPS is enforced.",
    evidence,
    weight: 0,
  };
}

const TLS_EXPIRY_CRITICAL_DAYS = 14;
const TLS_EXPIRY_WARN_DAYS = 30;

/**
 * Inspects the live certificate the peer presents over TLS. CT logs tell you
 * what a CA once signed; this tells you what a visitor's browser will see
 * right now, so expiry is never assumed away.
 */
async function checkTlsCertificate(host) {
  let tlsInfo;
  try {
    tlsInfo = await inspectTls(host);
  } catch (err) {
    return {
      rule: "tls-certificate",
      status: "unknown",
      summary: "Could not connect to inspect the presented certificate.",
      evidence: [{ key: "Error", value: String(err && err.message ? err.message : err).slice(0, 160) }],
      weight: 0,
    };
  }

  const days = tlsInfo.daysUntilExpiry;
  const expired = tlsInfo.expired;

  const evidence = [];
  if (tlsInfo.notAfter) evidence.push({ key: "Certificate expires", value: tlsInfo.notAfter });
  if (tlsInfo.notBefore) evidence.push({ key: "Certificate valid from", value: tlsInfo.notBefore });
  if (tlsInfo.issuerCN) evidence.push({ key: "Issuer", value: tlsInfo.issuerCN });
  if (tlsInfo.sans.length) evidence.push({ key: "SANs", value: tlsInfo.sans.join(", ") });
  if (tlsInfo.error) evidence.push({ key: "Error", value: tlsInfo.error });

  if (tlsInfo.error && days === null) {
    return {
      rule: "tls-certificate",
      status: "unknown",
      summary: tlsInfo.error || "Could not inspect the presented certificate.",
      evidence,
      weight: 0,
    };
  }

  if (expired) {
    return {
      rule: "tls-certificate",
      status: "fail",
      summary: `The presented certificate expired ${days >= 0 ? Math.abs(days) : Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago. Browsers will show a security warning.`,
      evidence,
      weight: 15,
    };
  }

  if (days <= TLS_EXPIRY_CRITICAL_DAYS) {
    return {
      rule: "tls-certificate",
      status: "warn",
      summary: `The presented certificate expires in ${days} day${days === 1 ? "" : "s"}. Renew it before it lapses.`,
      evidence,
      weight: 8,
    };
  }

  if (days <= TLS_EXPIRY_WARN_DAYS) {
    return {
      rule: "tls-certificate",
      status: "warn",
      summary: `The presented certificate expires in ${days} days. Plan renewal before the critical window.`,
      evidence,
      weight: 4,
    };
  }

  return {
    rule: "tls-certificate",
    status: "pass",
    summary: "The presented certificate is valid and not close to expiring.",
    evidence,
    weight: 0,
  };
}

const HEADER_CHECKS = [
  { header: "content-security-policy", key: "Content-Security-Policy", weight: 6, why: "CSP limits what scripts and frames the page may load, cutting the impact of an injection bug." },
  { header: "x-frame-options", key: "X-Frame-Options", weight: 4, why: "Blocks other sites from framing yours (clickjacking)." },
  { header: "x-content-type-options", key: "X-Content-Type-Options", weight: 3, why: "Stops the browser guessing file types (MIME sniffing)." },
  { header: "referrer-policy", key: "Referrer-Policy", weight: 1, why: "Keeps internal URLs out of outbound referrers." },
];

const PREMIUM_EXPOSED_PATHS = [
  { path: "/.env.local", label: "Local environment file", why: "Local env files often hold live credentials." },
  { path: "/.env.production", label: "Production environment file", why: "A leaked production env exposes live keys." },
  { path: "/.aws/credentials", label: "AWS credentials", why: "Leaked cloud credentials can be used to take over your account." },
  { path: "/config.json", label: "Config file", why: "Stray config files leak API keys and internal endpoints." },
  { path: "/secrets.json", label: "Secrets file", why: "A file literally named secrets.json must never be public." },
];

async function checkSecurityHeaders(host) {
  let res;
  try {
    res = await timedFetch(`https://${host}/`);
  } catch {
    res = null;
  }
  if (!res) {
    return {
      rule: "security-headers",
      status: "unknown",
      summary: "Could not read response headers - the site did not answer over HTTPS.",
      evidence: [],
      weight: 0,
    };
  }
  const evidence = [];
  const missing = [];
  for (const c of HEADER_CHECKS) {
    const val = res.headers.get(c.header);
    evidence.push({ key: c.key, value: val || "absent" });
    if (!val) missing.push(c);
  }
  if (!missing.length) {
    return {
      rule: "security-headers",
      status: "pass",
      summary: "All recommended browser security headers are present.",
      evidence,
      weight: 0,
    };
  }
  const weight = missing.reduce((n, c) => n + c.weight, 0);
  return {
    rule: "security-headers",
    status: weight >= 10 ? "fail" : "warn",
    summary: `${missing.length} recommended security header${missing.length > 1 ? "s are" : " is"} missing: ${missing.map((m) => m.key).join(", ")}.`,
    evidence: [
      ...evidence,
      ...missing.map((m) => ({ key: `Why ${m.key} matters`, value: m.why })),
    ],
    weight,
  };
}

async function checkCors(host) {
  const probeOrigin = "https://kernscan.invalid";
  try {
    const res = await timedFetch(`https://${host}/`, {
      method: "OPTIONS",
      headers: {
        origin: probeOrigin,
        "access-control-request-method": "GET",
      },
    });
    const allowedOrigin = res.headers.get("access-control-allow-origin") || "absent";
    const allowCredentials = (res.headers.get("access-control-allow-credentials") || "").toLowerCase() === "true";
    const evidence = [
      { key: "OPTIONS response", value: String(res.status) },
      { key: "Access-Control-Allow-Origin", value: allowedOrigin },
      { key: "Access-Control-Allow-Credentials", value: allowCredentials ? "true" : "false or absent" },
    ];

    if (allowedOrigin === probeOrigin && allowCredentials) {
      return {
        rule: "cors-policy",
        status: "fail",
        summary: "The server reflects an arbitrary origin and allows credentials, which may expose user data cross-origin.",
        evidence,
        weight: 8,
      };
    }
    if (allowedOrigin === probeOrigin) {
      return {
        rule: "cors-policy",
        status: "warn",
        summary: "The server reflects an arbitrary origin. Review whether cross-origin access is intended and restricted to public data.",
        evidence,
        weight: 3,
      };
    }
    if (allowedOrigin === "*" && allowCredentials) {
      return {
        rule: "cors-policy",
        status: "warn",
        summary: "Wildcard CORS is combined with Access-Control-Allow-Credentials. Browsers reject this combination; verify the intended policy.",
        evidence,
        weight: 2,
      };
    }
    return {
      rule: "cors-policy",
      status: "pass",
      summary: allowedOrigin === "*"
        ? "The homepage allows wildcard CORS for non-credentialed requests. Confirm it serves only public data."
        : "The homepage did not allow the scanner's arbitrary origin; other routes were not assessed.",
      evidence,
      weight: 0,
    };
  } catch (err) {
    return {
      rule: "cors-policy",
      status: "unknown",
      summary: "Could not inspect the CORS preflight response.",
      evidence: [{ key: "Error", value: String(err && err.message ? err.message : err).slice(0, 140) }],
      weight: 0,
    };
  }
}

function getSetCookieValues(headers) {
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const combined = headers.get("set-cookie");
  return combined ? [combined] : [];
}

async function checkCookieSecurity(host) {
  try {
    const res = await timedFetch(`https://${host}/`);
    const cookies = getSetCookieValues(res.headers);
    if (!cookies.length) {
      return {
        rule: "cookie-security",
        status: "unknown",
        summary: "No Set-Cookie header was observed on the homepage; authentication cookies on other routes were not assessed.",
        evidence: [{ key: "Cookie headers", value: "none observed on /" }],
        weight: 0,
      };
    }

    const findings = [];
    const evidence = [];
    for (const raw of cookies.slice(0, 12)) {
      const [pair = ""] = raw.split(";", 1);
      const name = pair.split("=", 1)[0].trim().slice(0, 80) || "unnamed cookie";
      const attrs = raw.split(";").slice(1).map((part) => part.trim().toLowerCase());
      const sessionLike = /session|auth|token|jwt|sid/i.test(name);
      const hasSecure = attrs.some((attr) => attr === "secure");
      const hasHttpOnly = attrs.some((attr) => attr === "httponly");
      const sameSite = attrs.find((attr) => attr.startsWith("samesite="));
      const issues = [];

      if (!hasSecure) issues.push("Secure missing");
      if (sessionLike && !hasHttpOnly) issues.push("HttpOnly missing on a session-like cookie");
      if (sessionLike && !sameSite) issues.push("SameSite missing on a session-like cookie");
      if (sameSite === "samesite=none" && !hasSecure) issues.push("SameSite=None without Secure");
      evidence.push({ key: name, value: issues.length ? issues.join("; ") : "observed flags present" });
      if (issues.length) findings.push({ name, issues, sessionLike, hasSecure, hasHttpOnly, sameSite });
    }

    const hardFailures = findings.filter((item) =>
      (!item.hasSecure && item.sessionLike) || item.issues.includes("SameSite=None without Secure")
    );
    if (hardFailures.length) {
      return {
        rule: "cookie-security",
        status: "fail",
        summary: `Security-sensitive cookies lack required transport protections: ${hardFailures.map((item) => item.name).join(", ")}.`,
        evidence,
        weight: 7,
      };
    }
    if (findings.length) {
      return {
        rule: "cookie-security",
        status: "warn",
        summary: `Review cookie attributes on ${findings.map((item) => item.name).join(", ")}; only homepage cookies were inspected.`,
        evidence,
        weight: 3,
      };
    }
    return {
      rule: "cookie-security",
      status: "pass",
      summary: "Observed homepage cookies include the expected transport and session protections.",
      evidence,
      weight: 0,
    };
  } catch (err) {
    return {
      rule: "cookie-security",
      status: "unknown",
      summary: "Could not inspect homepage cookie headers.",
      evidence: [{ key: "Error", value: String(err && err.message ? err.message : err).slice(0, 140) }],
      weight: 0,
    };
  }
}

async function checkCspQuality(host) {
  try {
    const res = await timedFetch(`https://${host}/`);
    const csp = res.headers.get("content-security-policy");
    if (!csp) {
      return {
        rule: "csp-quality",
        status: "unknown",
        summary: "No Content-Security-Policy was observed; its absence is already covered by the security-headers check.",
        evidence: [],
        weight: 0,
      };
    }

    const directives = new Map();
    for (const part of csp.split(";")) {
      const [name, ...values] = part.trim().split(/\s+/);
      if (name) directives.set(name.toLowerCase(), values.map((value) => value.toLowerCase()));
    }
    const script = directives.get("script-src") || directives.get("default-src") || [];
    const object = directives.get("object-src") || [];
    const frame = directives.has("frame-ancestors") || Boolean(res.headers.get("x-frame-options"));
    const risks = [];
    if (!directives.has("default-src")) risks.push("default-src is absent");
    if (script.some((value) => value === "*" || value === "'unsafe-inline'" || value === "'unsafe-eval'")) {
      risks.push("script policy contains a wildcard or unsafe execution source");
    }
    if (!object.includes("'none'")) risks.push("object-src is not restricted to 'none'");
    if (!frame) risks.push("neither frame-ancestors nor X-Frame-Options was observed");
    const evidence = [
      { key: "CSP directives", value: String(directives.size) },
      { key: "Policy review", value: risks.length ? risks.join("; ") : "no common high-risk patterns observed" },
    ];
    return {
      rule: "csp-quality",
      status: risks.length ? "warn" : "pass",
      summary: risks.length
        ? `Review the homepage Content-Security-Policy: ${risks.join("; ")}. Other routes were not assessed.`
        : "The homepage CSP avoids common high-risk patterns; this heuristic does not prove XSS resistance or cover other routes.",
      evidence,
      weight: risks.length ? Math.min(5, risks.length * 2) : 0,
    };
  } catch (err) {
    return {
      rule: "csp-quality",
      status: "unknown",
      summary: "Could not inspect Content-Security-Policy quality.",
      evidence: [{ key: "Error", value: String(err && err.message ? err.message : err).slice(0, 140) }],
      weight: 0,
    };
  }
}

async function checkSpf(host) {
  const json = await dohQuery("TXT", host);
  const txt = txtFrom(json);
  if (!txt) {
    return { rule: "spf", status: "warn", summary: "No SPF record found. Anyone can spoof mail from your domain.", evidence: [{ key: "TXT record", value: "absent" }], weight: 7 };
  }
  if (!/v=spf1/i.test(txt)) {
    return { rule: "spf", status: "warn", summary: "A TXT record exists but contains no v=spf1 policy.", evidence: [{ key: "SPF", value: txt.slice(0, 200) }], weight: 5 };
  }
  if (/(^|\s)[+~?]all/i.test(txt) && !/(-all|~all)/i.test(txt)) {
    return { rule: "spf", status: "warn", summary: "SPF ends in +all or ?all, which authorises every server on the internet to send mail as you.", evidence: [{ key: "SPF", value: txt.slice(0, 200) }], weight: 7 };
  }
  const qualifier = txt.match(/\s(-all|~all)/i);
  return {
    rule: "spf",
    status: "pass",
    summary: qualifier && /-all/i.test(qualifier[1])
      ? "SPF is configured and hard-fails (the strongest setting)."
      : "SPF is configured.",
    evidence: [{ key: "SPF", value: txt.slice(0, 200) }],
    weight: 0,
  };
}

async function checkDkim(host) {
  // Common selectors, queried in parallel so a scan never waits on a
  // long tail of NXDOMAIN lookups.
  const selectors = ["default", "google", "selector1", "selector2", "k1", "s1"];
  const results = await Promise.all(
    selectors.map(async (sel) => {
      const json = await dohQuery("TXT", `${sel}._domainkey.${host}`);
      const txt = txtFrom(json);
      return txt ? { selector: sel, record: txt } : null;
    })
  );
  const found = results.filter(Boolean).slice(0, 2);
  if (!found.length) {
    return { rule: "dkim", status: "unknown", summary: "No DKIM key found on the common selectors. If you send mail, sign it - providers often choose other selectors.", evidence: [{ key: "Selectors tried", value: selectors.join(", ") }], weight: 0 };
  }
  return {
    rule: "dkim",
    status: "pass",
    summary: `DKIM signing is configured (${found.length} selector${found.length > 1 ? "s" : ""} found).`,
    evidence: found.map((f) => ({ key: `_${f.selector}._domainkey`, value: f.record.slice(0, 120) })),
    weight: 0,
  };
}

async function checkDmarc(host) {
  const json = await dohQuery("TXT", `_dmarc.${host}`);
  const txt = txtFrom(json);
  if (!txt) {
    return { rule: "dmarc", status: "fail", summary: "No DMARC policy. Spoofed mail from your domain is not reported or blocked anywhere.", evidence: [{ key: "_dmarc record", value: "absent" }], weight: 10 };
  }
  const p = txt.match(/(?:^|;)\s*p\s*=\s*(\w+)/i);
  const policy = p ? p[1].toLowerCase() : null;
  if (!policy) {
    return { rule: "dmarc", status: "warn", summary: "A DMARC record exists but declares no policy.", evidence: [{ key: "DMARC", value: txt.slice(0, 200) }], weight: 6 };
  }
  if (policy === "none") {
    return { rule: "dmarc", status: "warn", summary: "DMARC is in monitoring mode (p=none), which only observes - it does not block spoofed mail.", evidence: [{ key: "DMARC", value: txt.slice(0, 200) }], weight: 6 };
  }
  if (policy === "quarantine") {
    return { rule: "dmarc", status: "warn", summary: "DMARC quarantines failing mail. p=reject is stronger.", evidence: [{ key: "DMARC", value: txt.slice(0, 200) }], weight: 4 };
  }
  return { rule: "dmarc", status: "pass", summary: `DMARC is enforcing with p=${policy}.`, evidence: [{ key: "DMARC", value: txt.slice(0, 200) }], weight: 0 };
}

/* ---------- DNS hygiene ---------- */

/** True when the DoH answer is a real DNS response, not a resolver failure. */
function dnsAnswered(json) {
  return Boolean(json) && typeof json.Status === "number";
}

/** Parses MX answers ("10 mail.example.com.") into { priority, host }. */
export function parseMx(answers) {
  return (answers || [])
    .filter((r) => r && r.type === 15)
    .map((r) => {
      const parts = String(r.data || "").trim().split(/\s+/);
      return { priority: Number(parts[0]) || 0, host: (parts[1] || "").replace(/\.$/, "").toLowerCase() };
    })
    .filter((r) => r.host);
}

/** "none" (no MX), "null" (RFC 7505: deliberately no mail) or "normal". */
export function classifyMx(records) {
  if (!records || !records.length) return { kind: "none", hosts: [] };
  const real = records.filter((r) => r.host && r.host !== ".");
  if (!real.length) return { kind: "null", hosts: [] };
  return { kind: "normal", hosts: [...new Set(real.map((r) => r.host))] };
}

/**
 * A security.txt is only trusted when it is not the site's HTML shell and
 * it actually carries a Contact line (RFC 9116 requires one).
 */
export function securityTxtLooksValid(text, contentType) {
  const t = String(text || "");
  if (/html/i.test(String(contentType || ""))) return false;
  if (/^\s*</.test(t)) return false;
  return /(^|\r?\n)\s*contact\s*:/i.test(t);
}

async function checkDnssec(host) {
  const ds = await dohQuery("DS", host);
  if (!dnsAnswered(ds)) {
    return { rule: "dnssec", status: "unknown", summary: "Could not query DS records for this domain.", evidence: [], weight: 0 };
  }
  const records = (ds.Answer || []).filter((r) => r.type === 43).map((r) => r.data);
  if (records.length) {
    return {
      rule: "dnssec",
      status: "pass",
      summary: "DNSSEC is enabled - DNS answers for this domain are signed and cannot be silently forged.",
      evidence: records.slice(0, 2).map((r, i) => ({ key: `DS ${i + 1}`, value: String(r).slice(0, 160) })),
      weight: 0,
    };
  }
  return {
    rule: "dnssec",
    status: "warn",
    summary: "No DNSSEC - DNS answers can be spoofed or tampered with in transit (cache poisoning, forged records).",
    evidence: [{ key: "DS record", value: "absent" }],
    weight: 5,
  };
}

async function checkCaa(host) {
  const json = await dohQuery("CAA", host);
  if (!dnsAnswered(json)) {
    return { rule: "caa", status: "unknown", summary: "Could not query CAA records for this domain.", evidence: [], weight: 0 };
  }
  const records = (json.Answer || []).filter((r) => r.type === 257).map((r) => String(r.data || ""));
  if (records.length) {
    return {
      rule: "caa",
      status: "pass",
      summary: "CAA restricts which certificate authorities may issue certificates for this domain.",
      evidence: records.slice(0, 4).map((r, i) => ({ key: `CAA ${i + 1}`, value: r.slice(0, 160) })),
      weight: 0,
    };
  }
  return {
    rule: "caa",
    status: "warn",
    summary: "No CAA records - any certificate authority may issue a certificate for this domain.",
    evidence: [{ key: "CAA", value: "absent" }],
    weight: 3,
  };
}

async function checkMx(host) {
  const json = await dohQuery("MX", host);
  if (!dnsAnswered(json)) {
    return { rule: "mx", status: "unknown", summary: "Could not query MX records for this domain.", evidence: [], weight: 0 };
  }
  const mx = classifyMx(parseMx(json.Answer));
  if (mx.kind === "null") {
    return { rule: "mx", status: "pass", summary: "This domain explicitly accepts no mail (null MX), which is the honest way to say so.", evidence: [{ key: "MX", value: "0 ." }], weight: 0 };
  }
  if (mx.kind === "none") {
    return {
      rule: "mx",
      status: "warn",
      summary: "No MX records - mail to this domain bounces. If it should not receive mail, publish a null MX (0 .) to say so explicitly.",
      evidence: [{ key: "MX", value: "absent" }],
      weight: 3,
    };
  }
  const resolved = await Promise.all(
    mx.hosts.slice(0, 5).map(async (h) => {
      const j = await dohQuery("A", h);
      const addrs = (j.Answer || []).filter((r) => r.type === 1).map((r) => r.data);
      return { host: h, addrs };
    })
  );
  const evidence = resolved.map((r) => ({ key: `MX ${r.host}`, value: r.addrs.length ? r.addrs.join(", ") : "does not resolve" }));
  const dead = resolved.filter((r) => !r.addrs.length);
  if (dead.length === resolved.length) {
    return {
      rule: "mx",
      status: "fail",
      summary: "Every MX host fails to resolve - mail is silently lost, and a lapsed mail service can be claimed by an attacker.",
      evidence,
      weight: 8,
    };
  }
  if (dead.length) {
    return {
      rule: "mx",
      status: "warn",
      summary: `${dead.length} of ${resolved.length} MX hosts do not resolve - some mail is lost, and a lapsed mail service can be claimed by an attacker.`,
      evidence,
      weight: 4,
    };
  }
  return {
    rule: "mx",
    status: "pass",
    summary: `Mail is handled by ${resolved.length} host${resolved.length > 1 ? "s" : ""}, all of which resolve.`,
    evidence,
    weight: 0,
  };
}

/**
 * Fetches a security.txt path, following up to two HTTPS redirects but only
 * within the scanned host's own subtree (www.example.com is fine for
 * example.com; anything else is refused). This keeps the redirect handling
 * from becoming an SSRF hole while matching how real sites publish the file.
 */
async function fetchSecurityTxt(host, path) {
  let url = `https://${host}${path}`;
  for (let hop = 0; hop < 3; hop++) {
    let res;
    try {
      res = await timedFetch(url);
    } catch {
      return { error: true };
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location") || "";
      try {
        const next = new URL(loc, url);
        const sameSite = next.hostname === host || next.hostname.endsWith(`.${host}`);
        if (next.protocol !== "https:" || !sameSite) return { res };
        url = next.toString();
        continue;
      } catch {
        return { res };
      }
    }
    return { res, url };
  }
  return {};
}

async function checkSecurityTxt(host) {
  const paths = ["/.well-known/security.txt", "/security.txt"];
  let answered = false;
  for (const p of paths) {
    const { res, url, error } = await fetchSecurityTxt(host, p);
    if (error) continue;
    answered = true;
    if (!res || res.status !== 200) continue;
    const text = await readCapped(res).catch(() => "");
    const contentType = res.headers.get("content-type") || "";
    if (!securityTxtLooksValid(text, contentType)) continue; // SPA catch-all shell, not a real file
    const shown = url ? new URL(url).pathname : p;
    const contact = (text.match(/contact\s*:\s*([^\r\n]+)/i) || [])[1] || "listed";
    return {
      rule: "security-txt",
      status: "pass",
      summary: `A security.txt is published at ${shown}, so researchers know how to report an issue.`,
      evidence: [
        { key: "Location", value: shown },
        { key: "Contact", value: String(contact).slice(0, 100) },
      ],
      weight: 0,
    };
  }
  if (!answered) {
    return { rule: "security-txt", status: "unknown", summary: "Could not check for security.txt - the site did not answer over HTTPS.", evidence: [], weight: 0 };
  }
  return {
    rule: "security-txt",
    status: "warn",
    summary: "No security.txt - researchers have no published way to report a vulnerability to you.",
    evidence: [{ key: "Paths checked", value: paths.join(", ") }],
    weight: 2,
  };
}

/* ---------- exposed files ---------- */

/**
 * Many hosts answer *every* path with HTTP 200 and the same page. That is
 * normal for single-page apps (Vercel/Netlify rewrites, static hosts, many
 * CMSs) and it means a naive "did /.env return 200?" test reports five
 * critical vulnerabilities on every SPA in the world.
 *
 * So we first probe a random path that cannot exist, and treat any response
 * that matches it as the catch-all page rather than a real file. We also
 * require the response to look like the file type we asked for, and require
 * its body to differ from both the site root and the baseline page.
 */
async function probeForFile(host, targetPath, baseline, rootFingerprint) {
  let res;
  try {
    res = await timedFetch(`https://${host}${targetPath}`);
  } catch {
    return { hit: false, note: `${targetPath} - could not check` };
  }

  if (res.status !== 200) {
    return { hit: false, note: `${targetPath} - not exposed (HTTP ${res.status})` };
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const text = await readCapped(res).catch(() => "");
  const sample = text.slice(0, 400);

  // Identical to the catch-all 404 page for a path that cannot exist.
  if (baseline && baseline.ok) {
    if (sample.length === baseline.length && sample === baseline.sample) {
      return { hit: false, note: `${targetPath} - not exposed (catch-all response)` };
    }
    // Very close in size to the baseline page: still almost certainly the SPA shell.
    const sizeDelta = Math.abs(sample.length - baseline.length);
    if (sizeDelta <= 8 && sample.slice(0, 120) === baseline.sample.slice(0, 120)) {
      return { hit: false, note: `${targetPath} - not exposed (catch-all response)` };
    }
  }

  // Identical to the site root: the router is serving the app for all paths.
  if (rootFingerprint && sample.slice(0, 120) === rootFingerprint) {
    return { hit: false, note: `${targetPath} - not exposed (same as site root)` };
  }

  // A .env or SQL dump is never HTML. HTML here means we got the app shell.
  const looksHtml = contentType.includes("text/html") || sample.trim().slice(0, 40).startsWith("<!doctype html");
  if (looksHtml) {
    return { hit: false, note: `${targetPath} - not exposed (returned an HTML page)` };
  }

  // Content type must be plausible for the kind of file we asked for.
  const expectsText = /json|javascript|plain|sql|text|xml|octet-stream/.test(contentType);
  if (contentType && !expectsText) {
    return { hit: false, note: `${targetPath} - not exposed (unexpected type ${contentType.split(";")[0]})` };
  }

  return {
    hit: true,
    note: `${targetPath} returned HTTP 200 (${contentType.split(";")[0] || "unknown type"}, ${text.length} bytes)`,
  };
}

// Extra paths reserved for Deep after the Premium exposure list.
const DEEP_EXPOSED_PATHS = [
  { path: "/.ssh/id_rsa", label: "SSH private key", why: "A leaked private key gives shell access to your servers." },
  { path: "/id_rsa", label: "SSH private key (root)", why: "A leaked private key gives shell access to your servers." },
  { path: "/database.sql", label: "Database dump", why: "A database dump exposes all of your data." },
  { path: "/dump.sql", label: "Database dump", why: "A database dump exposes all of your data." },
  { path: "/backup.zip", label: "Backup archive", why: "Archives of the site leak source code and configuration." },
  { path: "/phpinfo.php", label: "PHP info page", why: "phpinfo leaks server versions, paths and configuration." },
  { path: "/server-status", label: "Server status page", why: "Apache's status page leaks traffic and internal hostnames." },
  { path: "/.svn/entries", label: "SVN metadata", why: "Exposed VCS metadata leaks source code and history." },
];

async function checkExposedFiles(host, depth = "standard") {
  const exposedPaths = [
    { path: "/.env", label: "Environment file", why: "A leaked .env exposes database passwords and API keys." },
    { path: "/.git/config", label: "Git metadata", why: "An exposed .git directory leaks source code and history." },
    { path: "/backup.sql", label: "Database backup", why: "A stray database dump exposes all of your data." },
    { path: "/wp-config.php.bak", label: "WordPress config backup", why: "Backup files of config files leak credentials." },
    { path: "/.DS_Store", label: "macOS directory file", why: "Leaks folder structure and sometimes filenames." },
    ...(depth === "premium" || depth === "deep" ? PREMIUM_EXPOSED_PATHS : []),
    ...(depth === "deep" ? DEEP_EXPOSED_PATHS : []),
  ];

  // A path that cannot exist on any real host.
  const baselinePath = "/__kernscan_missing_" + Math.random().toString(36).slice(2, 12) + "__";

  const [baselineRes, rootRes] = await Promise.all([
    timedFetch(`https://${host}${baselinePath}`).then(async (r) => {
      const t = await readCapped(r).catch(() => "");
      return { ok: true, status: r.status, sample: t.slice(0, 400), length: t.length };
    }).catch(() => ({ ok: false })),
    timedFetch(`https://${host}/`).then(async (r) => {
      const t = await readCapped(r).catch(() => "");
      return t.slice(0, 120);
    }).catch(() => null),
  ]);

  const evidence = [];
  const exposed = [];
  const skipped = [];

  const probed = await Promise.all(
    exposedPaths.map(async (target) => {
      const result = await probeForFile(host, target.path, baselineRes, rootRes);
      return { target, ...result };
    })
  );

  for (const row of probed) {
    if (row.hit) exposed.push(row.target);
    else if (String(row.note).includes("could not check")) skipped.push(row.target.label);
    evidence.push({ key: row.target.label, value: row.note });
  }

  if (baselineRes.ok) {
    evidence.push({
      key: "Catch-all baseline",
      value: `${baselinePath} returned HTTP ${baselineRes.status} (${baselineRes.length} bytes)`,
    });
  }

  if (exposed.length) {
    return {
      rule: "exposed-files",
      status: "fail",
      summary: `${exposed.length} sensitive file${exposed.length > 1 ? "s are" : " is"} publicly reachable: ${exposed.map((e) => e.label).join(", ")}.`,
      evidence: [...evidence, ...exposed.map((e) => ({ key: `Why ${e.label} matters`, value: e.why }))],
      weight: 15,
    };
  }

  if (baselineRes.ok && baselineRes.status === 200 && skipped.length === exposedPaths.length) {
    return {
      rule: "exposed-files",
      status: "unknown",
      summary: `This host returns the same page for every path, so we could not confirm whether any of the ${exposedPaths.length} sensitive files are exposed.`,
      evidence,
      weight: 0,
    };
  }

  return {
    rule: "exposed-files",
    status: "pass",
    summary: `No common sensitive files are publicly reachable (${exposedPaths.length} paths checked).`,
    evidence,
    weight: 0,
  };
}

/* ---------- Deep-only checks (opt-in) ---------- */

// Common service names probed during a deep scan. www and cdn are ordinary;
// the rest are the ones attackers try first.
const COMMON_SUBDOMAINS = ["www", "mail", "api", "admin", "dev", "staging", "test", "vpn", "ftp", "cdn", "portal", "dashboard"];
// Names that should never be publicly reachable without protection.
const SENSITIVE_SUBDOMAINS = new Set(["admin", "dev", "staging", "test", "portal", "dashboard"]);

/** Splits an Allow header into an upper-case method list. */
export function parseAllowHeader(value) {
  return String(value || "")
    .split(",")
    .map((m) => m.trim().toUpperCase())
    .filter(Boolean);
}

async function checkHttpMethods(host) {
  const evidence = [];
  let traceEnabled = false;
  let disclosure = null;

  try {
    const res = await timedFetch(`https://${host}/`, { method: "OPTIONS" });
    evidence.push({ key: "OPTIONS response", value: String(res.status) });
    const allow = res.headers.get("allow");
    evidence.push({ key: "Allow", value: allow || "not advertised" });
    if (parseAllowHeader(allow).includes("TRACE")) traceEnabled = true;
    const server = res.headers.get("server");
    const powered = res.headers.get("x-powered-by");
    if (server) evidence.push({ key: "Server", value: server.slice(0, 120) });
    if (powered) evidence.push({ key: "X-Powered-By", value: powered.slice(0, 120) });
    if (server && /\d+\.\d+/.test(server)) disclosure = `The Server banner discloses a version (${server.slice(0, 80)})`;
    if (powered) disclosure = `X-Powered-By discloses the stack (${powered.slice(0, 80)})`;
  } catch (err) {
    evidence.push({ key: "OPTIONS error", value: String(err && err.message ? err.message : err).slice(0, 160) });
  }

  try {
    const res = await timedFetch(`https://${host}/`, { method: "TRACE" });
    evidence.push({ key: "TRACE response", value: String(res.status) });
    if (res.status >= 200 && res.status < 300) traceEnabled = true;
  } catch {
    evidence.push({ key: "TRACE response", value: "refused" });
  }

  if (traceEnabled) {
    return {
      rule: "http-methods",
      status: "fail",
      summary: "The HTTP TRACE method is enabled, which can echo cookies and headers back to an attacker (cross-site tracing).",
      evidence,
      weight: 6,
    };
  }
  if (disclosure) {
    return {
      rule: "http-methods",
      status: "warn",
      summary: `${disclosure}. Hiding it slows down targeted attacks.`,
      evidence,
      weight: 2,
    };
  }
  return {
    rule: "http-methods",
    status: "pass",
    summary: "Dangerous HTTP methods are not enabled and the server does not disclose its stack.",
    evidence,
    weight: 0,
  };
}

function safeUrlForEvidence(value) {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}${url.pathname}`.slice(0, 180);
  } catch {
    return "unparseable redirect location";
  }
}

function safeLocationForEvidence(location, base) {
  try {
    return safeUrlForEvidence(new URL(location, base).toString());
  } catch {
    return "unparseable redirect location";
  }
}

function redirectIsInScope(url, host) {
  if (!url || !["http:", "https:"].includes(url.protocol)) return false;
  if (url.username || url.password || url.hostname.toLowerCase() !== host) return false;
  return !url.port || (url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443");
}

async function checkRedirectChain(host) {
  const chain = [];
  let url = `http://${host}/`; // kernscan-ignore: cleartext probe // kernscan-ignore: cleartext probe // kernscan-ignore: cleartext probe
  let outOfScope = false;
  for (let hop = 0; hop < 5; hop++) {
    let current;
    try {
      current = new URL(url);
    } catch {
      outOfScope = true;
      break;
    }
    if (!redirectIsInScope(current, host)) {
      outOfScope = true;
      break;
    }
    try {
      const dns = await resolvePublicHost(host);
      if (dns.blocked || !dns.addresses.length) {
        chain.push({ url, status: "blocked", location: null });
        outOfScope = true;
        break;
      }
    } catch {
      chain.push({ url, status: "unknown", location: null });
      break;
    }

    let res;
    try {
      res = await timedFetch(url, { method: "GET" });
    } catch {
      chain.push({ url, status: "error", location: "request failed" });
      break;
    }
    const location = res.headers.get("location") || "";
    chain.push({ url, status: res.status, location: location ? safeLocationForEvidence(location, url) : null });
    if (res.status < 300 || res.status >= 400 || !location) break;

    let next;
    try {
      next = new URL(location, url);
    } catch {
      outOfScope = true;
      break;
    }
    // Never follow redirects to another hostname or a non-web/custom port.
    // Report the destination as evidence, but keep the scan on the submitted host.
    if (!redirectIsInScope(next, host)) {
      url = next.toString();
      outOfScope = true;
      break;
    }
    url = next.toString();
  }

  const evidence = chain.map((c, i) => ({
    key: `Hop ${i + 1}`,
    value: `${safeUrlForEvidence(c.url)} -> ${c.status}${c.location ? ` (${c.location})` : ""}`,
  }));
  if (outOfScope) evidence.push({ key: "Scope", value: "Redirect destination was not requested because it left the scanned host or failed address validation." });

  const finalUrl = url;
  let finalHost = host;
  try {
    finalHost = new URL(finalUrl).hostname;
  } catch {
    /* keep the scanned host */
  }

  if (!finalUrl.startsWith("https://")) {
    return {
      rule: "redirect-chain",
      status: "fail",
      summary: "The redirect chain never reaches HTTPS, so visitors stay on an unencrypted connection.",
      evidence,
      weight: 5,
    };
  }
  const downgrade = chain.slice(1).find((c) => String(c.url).startsWith("http://")); // kernscan-ignore: plain-HTTP detection // kernscan-ignore: plain-HTTP detection // kernscan-ignore: plain-HTTP detection
  if (downgrade) {
    return {
      rule: "redirect-chain",
      status: "fail",
      summary: "A redirect sends visitors back to plain HTTP in the middle of the chain.",
      evidence,
      weight: 5,
    };
  }
  const bareFinal = finalHost.replace(/^www\./, "");
  const bareOriginal = host.replace(/^www\./, "");
  if (bareFinal !== bareOriginal || outOfScope) {
    return {
      rule: "redirect-chain",
      status: "warn",
      summary: bareFinal !== bareOriginal
        ? `Redirects leave the scanned hostname for ${finalHost}; the destination was not requested.`
        : "A redirect destination was not followed because it left the scanned host or could not be validated.",
      evidence,
      weight: 3,
    };
  }
  if (chain.length > 2) {
    return {
      rule: "redirect-chain",
      status: "warn",
      summary: `${chain.length} hops before reaching the final page - each one costs a round trip.`,
      evidence,
      weight: 1,
    };
  }
  return {
    rule: "redirect-chain",
    status: "pass",
    summary: "Redirects go straight to HTTPS on the same host.",
    evidence,
    weight: 0,
  };
}

async function checkSubdomains(host) {
  const found = [];
  await Promise.all(
    COMMON_SUBDOMAINS.map(async (label) => {
      const name = `${label}.${host}`;
      const res = await dohQuery("A", name).catch(() => ({}));
      const addresses = (res.Answer || []).filter((r) => r.type === 1).map((r) => r.data);
      if (addresses.length) found.push({ label, name, addresses });
    })
  );
  found.sort((a, b) => COMMON_SUBDOMAINS.indexOf(a.label) - COMMON_SUBDOMAINS.indexOf(b.label));

  // Probe only the sensitive names, and only after the same public-address
  // guard the main scan uses - a subdomain must never point us at a private IP.
  const sensitive = found.filter((f) => SENSITIVE_SUBDOMAINS.has(f.label)).slice(0, 4);
  const probes = await Promise.all(
    sensitive.map(async (f) => {
      const dns = await resolvePublicHost(f.name);
      if (dns.blocked) return { ...f, probe: "resolves to a private address - not probed" };
      if (!dns.addresses.length) return { ...f, probe: "no public address" };
      try {
        const res = await timedFetch(`https://${f.name}/`);
        return { ...f, probe: `answered HTTP ${res.status}`, httpStatus: res.status };
      } catch {
        return { ...f, probe: "no HTTPS answer" };
      }
    })
  );

  const evidence = found.map((f) => ({
    key: f.name,
    value: `resolves (${f.addresses.slice(0, 3).join(", ")})`,
  }));
  for (const p of probes) evidence.push({ key: `Probe ${p.name}`, value: p.probe });

  const reachable = probes.filter((p) => p.httpStatus === 200);
  if (reachable.length) {
    return {
      rule: "subdomains",
      status: "warn",
      summary: `Sensitive subdomains returned HTTP 200: ${reachable.map((p) => p.name).join(", ")}. A 200 response does not establish whether authentication is required.`,
      evidence,
      weight: 2,
    };
  }
  const silent = probes.filter((p) => !p.httpStatus);
  if (silent.length) {
    return {
      rule: "subdomains",
      status: "warn",
      summary: `${silent.map((p) => p.name).join(", ")} resolve${silent.length === 1 ? "s" : ""} in DNS but did not answer over HTTPS - confirm ${silent.length === 1 ? "it is" : "they are"} intentional.`,
      evidence,
      weight: 3,
    };
  }
  const protectedOnes = probes.filter((p) => p.httpStatus === 401 || p.httpStatus === 403);
  const redirects = probes.filter((p) => p.httpStatus >= 300 && p.httpStatus < 400);
  if (redirects.length) {
    return {
      rule: "subdomains",
      status: "warn",
      summary: `Sensitive subdomains redirect to another page; review whether the destination is an authentication gate: ${redirects.map((p) => p.name).join(", ")}.`,
      evidence,
      weight: 2,
    };
  }
  const serverErrors = probes.filter((p) => p.httpStatus >= 500);
  if (serverErrors.length) {
    return {
      rule: "subdomains",
      status: "unknown",
      summary: `Sensitive subdomains returned server errors, so authentication could not be assessed: ${serverErrors.map((p) => p.name).join(", ")}.`,
      evidence,
      weight: 0,
    };
  }
  return {
    rule: "subdomains",
    status: "pass",
    summary: found.length
      ? `No sensitive subdomain is openly reachable (${found.length} of ${COMMON_SUBDOMAINS.length} common names resolve${protectedOnes.length ? "; admin-style names require auth" : ""}).`
      : `None of the ${COMMON_SUBDOMAINS.length} common subdomain names resolve.`,
    evidence,
    weight: 0,
  };
}

/* ---------- orchestration ---------- */

export const RULE_TITLES = {
  "https-enforced": "HTTPS enforcement",
  "tls-certificate": "TLS certificate",
  "security-headers": "Security headers",
  spf: "SPF record",
  dkim: "DKIM signing",
  dmarc: "DMARC policy",
  dnssec: "DNSSEC",
  caa: "CAA records",
  mx: "Mail routing (MX)",
  "security-txt": "security.txt",
  "exposed-files": "Exposed sensitive files",
  "cors-policy": "Cross-origin policy",
  "cookie-security": "Cookie security",
  "csp-quality": "Content security policy quality",
  "http-methods": "HTTP methods & stack disclosure",
  "redirect-chain": "Redirect chain",
  subdomains: "Subdomain exposure",
};

const FIXES = {
  "https-enforced": "Redirect HTTP to HTTPS and set Strict-Transport-Security with a max-age of at least one year. Add includeSubDomains only after verifying every subdomain supports HTTPS; treat preload as an explicit opt-in.",
  "tls-certificate": "Check that certificate renewal is automated and covers every hostname you serve (www and apex).",
  "security-headers": "Add Content-Security-Policy, X-Frame-Options: DENY, X-Content-Type-Options: nosniff and Referrer-Policy to your responses.",
  spf: "Add a v=spf1 record listing only your real mail servers and end it with -all.",
  dkim: "Turn on DKIM signing with your mail provider and confirm the selector's DNS record is published.",
  dmarc: "Publish a DMARC record at _dmarc with p=reject once SPF and DKIM are reliable.",
  dnssec: "Enable DNSSEC at your DNS provider and publish the DS record at your registrar.",
  caa: "Add CAA records naming the certificate authorities you actually use (e.g. Let's Encrypt) and forbid the rest.",
  mx: "Point MX records at mail hosts that still exist, and remove or publish a null MX for lapsed services.",
  "security-txt": "Publish /.well-known/security.txt with a Contact line so researchers know how to report issues.",
  "exposed-files": "Remove or block these files at the web server and rotate any credentials that were exposed.",
  "cors-policy": "Allow only the origins that need access. Do not reflect arbitrary Origin values when credentials are allowed.",
  "cookie-security": "Set Secure on cookies, HttpOnly on session cookies, and an appropriate SameSite policy. Recheck authentication routes, not just the homepage.",
  "csp-quality": "Use a restrictive Content-Security-Policy; avoid wildcard script sources and unsafe-inline/unsafe-eval where feasible.",
  "http-methods": "Disable TRACE at the web server or CDN and strip version banners from Server and X-Powered-By.",
  "redirect-chain": "Redirect HTTP straight to HTTPS on the canonical hostname in one hop, and keep HSTS on the final host.",
  subdomains: "Retire unused subdomains, and put authentication in front of admin, dev, staging and portal names.",
};

/** Caps a single check so one slow host can never stall the whole scan. */
function withDeadline(promise, rule, deadlineMs = OVERALL_DEADLINE_MS) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          rule,
          status: "unknown",
          summary: "This check took too long to complete and was skipped.",
          evidence: [],
          weight: 0,
        }),
      deadlineMs
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function scanHost(rawHost, options = {}) {
  const depth = options.depth === "deep" ? "deep" : options.depth === "premium" ? "premium" : "standard";
  const deadline = depth === "deep" ? DEEP_DEADLINE_MS : depth === "premium" ? PREMIUM_DEADLINE_MS : OVERALL_DEADLINE_MS;
  const host = normalizeHost(rawHost);

  const dns = await resolvePublicHost(host);
  if (dns.blocked) {
    throw new Error("That domain resolves to a private address and cannot be scanned.");
  }
  if (!dns.addresses.length) {
    return {
      host,
      depth,
      scannedAt: new Date().toISOString(),
      dnsOk: false,
      checks: [],
      score: null,
      grade: "unknown",
      totals: { fail: 0, warn: 0, pass: 0, unknown: 0 },
    };
  }

  const standardChecks = [
    withDeadline(checkHttps(host), "https-enforced", deadline),
    withDeadline(checkTlsCertificate(host), "tls-certificate", deadline),
    withDeadline(checkSecurityHeaders(host), "security-headers", deadline),
    withDeadline(checkSpf(host), "spf", deadline),
    withDeadline(checkDkim(host), "dkim", deadline),
    withDeadline(checkDmarc(host), "dmarc", deadline),
    withDeadline(checkDnssec(host), "dnssec", deadline),
    withDeadline(checkCaa(host), "caa", deadline),
    withDeadline(checkMx(host), "mx", deadline),
    withDeadline(checkSecurityTxt(host), "security-txt", deadline),
    withDeadline(checkExposedFiles(host, depth), "exposed-files", deadline),
  ];
  const deepChecks = [
    withDeadline(checkHttpMethods(host), "http-methods", deadline),
    withDeadline(checkRedirectChain(host), "redirect-chain", deadline),
    withDeadline(checkSubdomains(host), "subdomains", deadline),
  ];
  const premiumChecks = [
    withDeadline(checkCors(host), "cors-policy", deadline),
    withDeadline(checkCookieSecurity(host), "cookie-security", deadline),
    withDeadline(checkCspQuality(host), "csp-quality", deadline),
  ];

  const checks = await Promise.all([
    ...standardChecks,
    ...(depth === "premium" || depth === "deep" ? premiumChecks : []),
    ...(depth === "deep" ? deepChecks : []),
  ]);

  const scored = checks.map((c) => ({
    rule: c.rule,
    title: RULE_TITLES[c.rule] || c.rule,
    status: c.status,
    summary: c.summary,
    evidence: c.evidence || [],
    weight: c.weight || 0,
    fix: c.status === "pass" || c.status === "unknown" ? null : FIXES[c.rule] || null,
  }));

  const totals = {
    fail: scored.filter((c) => c.status === "fail").length,
    warn: scored.filter((c) => c.status === "warn").length,
    pass: scored.filter((c) => c.status === "pass").length,
    unknown: scored.filter((c) => c.status === "unknown").length,
  };

  const expectedWeight = scored.reduce((n, c) => n + (c.weight || 0), 0);
  const penalty = scored.reduce((n, c) => c.status === "fail" || c.status === "warn" ? n + (c.weight || 0) : n, 0);
  const unknownWeight = scored.reduce((n, c) => c.status === "unknown" ? n + Math.round((c.weight || 0) / 2) : n, 0);
  const totalWeight = expectedWeight > 0 ? expectedWeight : scored.length;

  const score = Math.max(0, Math.round(100 - ((penalty + unknownWeight) / totalWeight) * 100));
  const coverage = totalWeight > 0 ? Math.round((expectedWeight - unknownWeight) / totalWeight * 100) : 0;

  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F";

  return {
    host,
    depth,
    scannedAt: new Date().toISOString(),
    dnsOk: true,
    addresses: dns.addresses.slice(0, 3),
    checks: scored,
    score,
    grade,
    totals,
    coverage,
    complete: totals.unknown === 0,
  };
}

/** Reduced payload shown before the visitor submits an email address. */
export function toPreview(result) {
  if (!result || !result.dnsOk) {
    return { host: result?.host, depth: result?.depth || "standard", resolvable: false, score: null, grade: null, totals: null };
  }
  return {
    host: result.host,
    depth: result.depth || "standard",
    resolvable: true,
    score: result.score,
    grade: result.grade,
    totals: result.totals,
    issues: result.checks.filter((c) => c.status === "fail" || c.status === "warn").length,
  };
}
