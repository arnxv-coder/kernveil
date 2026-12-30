/* ============================================================
   kernscan - live TLS certificate inspection.

   node:tls connects to the target host directly and reads the
   presented certificate's notBefore/notAfter, issuer and SANs.
   This is independent of the HTTP fetch: a site can answer over
   HTTPS while presenting an expired or wrong-host certificate,
   which the TLS layer would reject but the HTTP client may
   tolerate. We inspect the certificate ourselves so expiry is
   reported accurately instead of being assumed "pass" merely
   because a TLS handshake completed.
   ============================================================ */

import { connect } from "node:tls";

const CONNECT_TIMEOUT_MS = 8000;
const EXPIRY_WARN_DAYS = 30;
const EXPIRY_CRITICAL_DAYS = 14;

/**
 * Connect over TLS and read the peer certificate. Returns null when the
 * host cannot be reached or does not present a certificate.
 *
 * @returns {{
 *   notBefore: string,
 *   notAfter: string,
 *   daysUntilExpiry: number | null,
 *   expired: boolean,
 *   valid: boolean,
 *   issuerCN: string | null,
 *   sans: string[],
 *   error: string | null
 * }}
 */
export async function inspectTls(host, timeoutMs = CONNECT_TIMEOUT_MS) {
  const result = {
    notBefore: null,
    notAfter: null,
    daysUntilExpiry: null,
    expired: false,
    valid: false,
    issuerCN: null,
    sans: [],
    error: null,
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (typeof timer.unref === "function") timer.unref();

  let socket;
  try {
    socket = await new Promise((resolve, reject) => {
      const tlsSocket = connect({
        host,
        servername: host,
        rejectUnauthorized: false, // we inspect validity ourselves
        minVersion: "TLSv1.2",
        signal: ctrl.signal,
      });
      tlsSocket.once("secureConnect", () => resolve(tlsSocket));
      tlsSocket.once("error", reject);
    });
  } catch (err) {
    result.error = String(err && err.message ? err.message : err).slice(0, 200);
    clearTimeout(timer);
    return result;
  }

  clearTimeout(timer);

  try {
    const cert = socket.getPeerCertificate();
    if (cert && cert.valid_from && cert.valid_to) {
      result.notBefore = cert.valid_from;
      result.notAfter = cert.valid_to;
      result.issuerCN = cert.issuer && cert.issuer.CN ? cert.issuer.CN : null;
      result.sans = (cert.subjectaltname || "")
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);

      const now = Date.now();
      const expiry = new Date(cert.valid_to).getTime();
      const notBefore = new Date(cert.valid_from).getTime();

      result.daysUntilExpiry = Math.round((expiry - now) / 86400000);
      result.expired = expiry <= now;
      result.valid = !result.expired && now >= notBefore;
    } else {
      result.error = "No certificate presented by the peer.";
    }
  } catch (err) {
    result.error = String(err && err.message ? err.message : err).slice(0, 200);
  } finally {
    try {
      socket.destroy();
    } catch {
      /* ignore teardown errors */
    }
  }

  return result;
}
