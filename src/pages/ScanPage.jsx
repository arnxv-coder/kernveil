import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BrandMark } from "../components/Icons.jsx";
import { getRef } from "../lib/attribution.js";

const STATUS_META = {
  pass: { label: "Pass", tone: "ok" },
  warn: { label: "Needs work", tone: "warn" },
  fail: { label: "Failing", tone: "bad" },
  unknown: { label: "Not checked", tone: "none" },
};

const GRADE_TONE = { A: "ok", B: "ok", C: "warn", D: "bad", F: "bad" };

const MIX_ORDER = ["bad", "warn", "ok", "none"];
const MIX_LABEL = { bad: "Failing", warn: "Needs work", ok: "Passed", none: "Not checked" };

// ECharts-style summary: one glanceable bar plus a text legend, so the result
// is never conveyed by color alone.
function ScanMix({ checks }) {
  const counts = { ok: 0, warn: 0, bad: 0, none: 0 };
  checks.forEach((c) => {
    counts[(STATUS_META[c.status] || STATUS_META.unknown).tone] += 1;
  });
  const total = checks.length;
  if (!total) return null;
  const parts = MIX_ORDER.filter((t) => counts[t] > 0);
  const summary = parts.map((t) => `${counts[t]} ${MIX_LABEL[t].toLowerCase()}`).join(", ");
  return (
    <div className="scan-mix">
      <p className="scan-mix-title">Results at a glance</p>
      <div className="scan-mix-bar" role="img" aria-label={`Check results: ${summary}`}>
        {parts.map((t) => (
          <span
            key={t}
            className="scan-mix-seg"
            data-tone={t}
            style={{ width: `${(counts[t] / total) * 100}%`, "--d": parts.indexOf(t) * 90 }}
          />
        ))}
      </div>
      <ul className="scan-mix-legend">
        {parts.map((t) => (
          <li key={t} data-tone={t}>
            <i aria-hidden="true" />
            {MIX_LABEL[t]} <span className="mono">{counts[t]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function gradeWord(grade) {
  return { A: "Strong", B: "Good", C: "Needs work", D: "Weak", F: "At risk" }[grade] || "Unknown";
}

// The full report is the heaviest part of the page; memo keeps typing in the
// host/email fields from re-rendering every check row.
const ChecksList = memo(function ChecksList({ checks, fixed, onToggleFixed }) {
  return (
    <ul className="scan-checks">
      {checks.map((c, i) => {
        const meta = STATUS_META[c.status] || STATUS_META.unknown;
        const canFix = c.status === "fail" || c.status === "warn";
        const isFixed = Boolean(fixed[c.rule]);
        return (
          <li
            key={c.rule}
            className={`scan-check${isFixed ? " is-fixed" : ""}`}
            data-tone={meta.tone}
            style={{ "--i": Math.min(i, 14) }}
          >
            <div className="scan-check-head">
              <span className="scan-check-title">{c.title}</span>
              <span className="scan-badge" data-tone={meta.tone}>{meta.label}</span>
            </div>
            <p className="scan-check-summary">{c.summary}</p>
            {c.evidence && c.evidence.length > 0 && (
              <dl className="scan-evidence">
                {c.evidence.map((e, i) => (
                  <div key={i} className="scan-evidence-row">
                    <dt>{e.key}</dt>
                    <dd>{e.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {c.fix && <p className="scan-fix"><strong>Fix:</strong> {c.fix}</p>}
            {canFix && (
              <button
                type="button"
                className="scan-mark-fixed"
                aria-pressed={isFixed}
                onClick={() => onToggleFixed(c.rule)}
              >
                {isFixed ? "Marked fixed - re-scan to verify" : "Mark fixed"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
});

export default function ScanPage() {
  const [host, setHost] = useState("");
  const [email, setEmail] = useState("");
  // Honeypot field: hidden from people, so a filled value means a bot.
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [report, setReport] = useState(null);
  const [sentTo, setSentTo] = useState(null);
  const [notice, setNotice] = useState(null);
  const [unlocking, setUnlocking] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const [fieldError, setFieldError] = useState(null);
  // "standard" runs the 11 core checks; "deep" adds subdomain enumeration,
  // the redirect chain, HTTP method probing and a longer exposed-file list.
  const [depth, setDepth] = useState("standard");
  // The server's weekly deep-scan allowance for this visitor, when known.
  const [quota, setQuota] = useState(null);
  // Findings the visitor says they fixed - local only, cleared by a re-scan.
  const [fixed, setFixed] = useState({});
  const [searchParams] = useSearchParams();
  const autoRan = useRef(false);
  const resultRef = useRef(null);
  // Guards against double submits (Enter twice) and against a late response
  // from a scan that was reset while it was still running.
  const inFlight = useRef(false);
  const codeInFlight = useRef(false);
  const runSeq = useRef(0);

  useEffect(() => {
    const el = resultRef.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    el.animate(
      [
        { opacity: 0, transform: "translateY(14px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 420, easing: "cubic-bezier(0.22,1,0.36,1)" }
    );
  }, [preview, report]);

  const runScan = useCallback(async (withEmail, hostOverride) => {
    if (inFlight.current) return;
    const value = String(hostOverride ?? host).trim();
    if (!value) {
      setError("Enter a domain to scan.");
      return;
    }
    inFlight.current = true;
    const run = ++runSeq.current;
    setError(null);
    setNotice(null);
    setBusy(true);
    if (withEmail) setUnlocking(true);
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin", // carries the signed verification cookie
        body: JSON.stringify({
          host: value,
          ...(depth === "deep" ? { depth: "deep" } : {}),
          ...(withEmail ? { email: email.trim(), code: code.trim() } : {}),
          ...(getRef() ? { ref: getRef() } : {}),
          ...(trap ? { website: trap } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (run !== runSeq.current) return; // reset while the request was running
      if (data.quota) setQuota(data.quota);
      if (!res.ok) {
        if (data.needsCode) setCodeSent(true);
        setFieldError(data.field === "code" ? "code" : data.field === "email" ? "email" : null);
        setError(data.error || "That scan could not be completed. Try again.");
        return;
      }
      setFieldError(null);
      setPreview(data.preview || null);
      if (data.emailed) {
        setSentTo(data.emailedTo);
        setReport(null);
      } else if (data.report) {
        // Delivery failed, so show it here rather than dead-ending.
        setSentTo(null);
        setReport(data.report);
      } else if (data.message) {
        setError(data.message);
      }
    } catch {
      if (run === runSeq.current) setError("Network error — the scan could not be reached.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setUnlocking(false);
    }
  }, [host, email, code, trap, depth]);

  // A ?domain= arriving from the hero form starts the scan by itself - the
  // visitor asked for it on the previous page, so they should not have to
  // press the button twice.
  useEffect(() => {
    const domain = searchParams.get("domain");
    if (!domain || autoRan.current) return;
    autoRan.current = true;
    const value = domain.trim().slice(0, 253);
    if (!value) return;
    setHost(value);
    runScan(false, value);
  }, [searchParams, runScan]);

  const toggleFixed = useCallback((rule) => {
    setFixed((prev) => {
      const next = { ...prev };
      if (next[rule]) delete next[rule];
      else next[rule] = true;
      return next;
    });
  }, []);

  const onSubmit = (e) => {
    e.preventDefault();
    runScan(false);
  };

  const sendCode = async () => {
    if (codeInFlight.current) return;
    const value = email.trim();
    if (!value) {
      setFieldError("email");
      setError("Enter your email address first.");
      return;
    }
    codeInFlight.current = true;
    setError(null);
    setFieldError(null);
    setSendingCode(true);
    try {
      const res = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin", // carries the signed verification cookie
        body: JSON.stringify({ email: value, ...(trap ? { website: trap } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFieldError(data.code === "NO_PROVIDER" ? null : "email");
        setError(data.error || "We could not send a code to that address.");
        return;
      }
      setCodeSent(true);
      setNotice("Check your inbox — we sent a 6-digit code.");
    } catch {
      setError("Network error — we could not reach the server.");
    } finally {
      codeInFlight.current = false;
      setSendingCode(false);
    }
  };

  const onUnlock = (e) => {
    e.preventDefault();
    if (!codeSent) {
      sendCode();
      return;
    }
    runScan(true);
  };

  const reset = () => {
    runSeq.current += 1; // ignore any response still in flight
    setPreview(null);
    setReport(null);
    setSentTo(null);
    setError(null);
    setNotice(null);
    setEmail("");
    setCode("");
    setCodeSent(false);
    setFieldError(null);
    setFixed({});
  };

  return (
    <div className="scan-page">
      <header className="scan-nav">
        <Link to="/" className="scan-brand">
          <BrandMark />
          <span>Kernveil</span>
        </Link>
        <Link to="/" className="scan-back">← Back to site</Link>
      </header>

      <main className="scan-main">
        <section className="scan-hero">
          <p className="scan-eyebrow">Free domain security check</p>
          <h1 className="scan-title">Is your website secure?</h1>
          <p className="scan-lede">
            We check your live domain for the misconfigurations attackers actually use:
            missing HTTPS enforcement, absent security headers, broken email authentication,
            and publicly exposed files.
          </p>
        </section>

        <form className="scan-form" onSubmit={onSubmit}>
          <label className="scan-label" htmlFor="scan-host">Your domain</label>
          <div className="scan-row">
            <input
              id="scan-host"
              className="scan-input"
              type="text"
              inputMode="url"
              placeholder="example.com"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              autoComplete="url"
              spellCheck="false"
            />
            <button className="scan-go" type="submit" disabled={busy}>
              {busy && !unlocking ? "Scanning…" : "Scan my domain"}
            </button>
          </div>
          <div className="scan-depth" role="group" aria-label="Scan depth">
            <button
              type="button"
              className="scan-depth-opt"
              data-active={depth === "standard"}
              aria-pressed={depth === "standard"}
              onClick={() => setDepth("standard")}
            >
              Standard
            </button>
            <button
              type="button"
              className="scan-depth-opt"
              data-active={depth === "deep"}
              aria-pressed={depth === "deep"}
              onClick={() => setDepth("deep")}
            >
              Deep scan
            </button>
            <span className="scan-depth-note">
              {depth === "deep"
                ? "Adds subdomain, redirect and HTTP-method checks, plus 13 more exposed-file paths. Takes longer."
                : "The 11 core checks, in a few seconds."}
            </span>
          </div>
          {quota && depth === "deep" && (
            <p className="scan-quota" data-empty={quota.remaining <= 0}>
              {quota.remaining > 0
                ? `Deep scans this week: ${quota.remaining} of ${quota.limit} left (${quota.planName} plan).`
                : `No deep scans left this week on the ${quota.planName} plan.`}{" "}
              <a href="/#pricing">See plans</a>
            </p>
          )}
          <div className="scan-trap" aria-hidden="true">
            <label htmlFor="scan-website">Website</label>
            <input
              id="scan-website"
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={trap}
              onChange={(e) => setTrap(e.target.value)}
            />
          </div>
          <p className="scan-hint">A real scan, not a sample. Nothing is stored without your email.</p>
        </form>

        {error && (
          <div className="scan-alert scan-alert-bad" role="alert">{error}</div>
        )}

        {notice && (
          <div className="scan-alert scan-alert-ok" role="status">{notice}</div>
        )}

        {busy && !preview && (
          <section className="scan-result scan-skeleton" aria-hidden="true">
            <div className="scan-score">
              <span className="scan-skeleton-block scan-skeleton-grade" />
              <div className="scan-score-meta">
                <span className="scan-skeleton-block" style={{ width: "140px" }} />
                <span className="scan-skeleton-block" style={{ width: "220px" }} />
              </div>
            </div>
            <ul className="scan-checks">
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="scan-check scan-skeleton-row">
                  <span className="scan-skeleton-block" style={{ width: `${52 - i * 6}%` }} />
                  <span className="scan-skeleton-block" style={{ width: `${88 - i * 4}%` }} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {preview && preview.resolvable && (
          <section className="scan-result" ref={resultRef}>
            {sentTo ? (
              <div className="scan-sent">
                <span className="scan-sent-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <h2 className="scan-sent-title">Your report is on its way.</h2>
                <p className="scan-sent-sub">
                  We sent the full report for <strong>{preview.host}</strong> to{" "}
                  <strong>{sentTo}</strong>. It has every check, the exact record we
                  found, and how to fix what failed.
                </p>
                <p className="scan-sent-note">
                  It should arrive within a minute. Check spam if it hasn't — and make sure
                  you allow mail from the sending address.
                </p>
                <div className="scan-sent-actions">
                  <button className="scan-go scan-go-ghost" type="button" onClick={reset}>
                    Scan another domain
                  </button>
                  <Link className="scan-sent-home" to="/">Back to Kernveil</Link>
                </div>
              </div>
            ) : !report ? (
              <div className="scan-teaser">
                <div className="scan-score">
                  <span className="scan-grade" data-tone={GRADE_TONE[preview.grade] || "none"}>
                    {preview.grade}
                  </span>
                  <div className="scan-score-meta">
                    <strong>{preview.host}</strong>
                    <span>{gradeWord(preview.grade)} — {preview.score}/100{preview.depth === "deep" ? " · Deep scan" : ""}</span>
                  </div>
                </div>
                <p className="scan-teaser-line">
                  {preview.issues > 0
                    ? `${preview.issues} issue${preview.issues > 1 ? "s" : ""} found.`
                    : "No issues found in the checks we ran."}
                </p>
                <div className="scan-gate">
                  <p className="scan-gate-title">Get the full report</p>
                  <p className="scan-gate-sub">
                    Every failing check, the exact record we found, and how to fix it.
                  </p>

                  <form className="scan-row" onSubmit={onUnlock}>
                    <input
                      className="scan-input"
                      type="email"
                      placeholder="you@company.com"
                      value={email}
                      onChange={(e) => { setEmail(e.target.value); setCodeSent(false); }}
                      autoComplete="email"
                      readOnly={codeSent}
                      aria-invalid={fieldError === "email"}
                      required
                    />
                    {codeSent ? (
                      <>
                        <input
                          className="scan-input scan-code"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={6}
                          placeholder="6-digit code"
                          value={code}
                          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          autoComplete="one-time-code"
                          aria-label="Verification code"
                          aria-invalid={fieldError === "code"}
                          required
                        />
                        <button className="scan-go" type="submit" disabled={busy}>
                          {unlocking ? "Sending…" : "Get report"}
                        </button>
                      </>
                    ) : (
                      <button className="scan-go" type="submit" disabled={sendingCode}>
                        {sendingCode ? "Sending…" : "Email me the report"}
                      </button>
                    )}
                  </form>

                  <p className="scan-hint">
                    {codeSent
                      ? "Enter the code we sent. It expires in 10 minutes."
                      : "We'll email you a 6-digit code to confirm the address, then send the report. Disposable inboxes are not accepted."}
                  </p>

                  {codeSent && (
                    <button
                      className="scan-resend"
                      type="button"
                      onClick={() => {
                        // Let the visitor correct the address instead of
                        // silently resending to the same inbox.
                        setCodeSent(false);
                        setCode("");
                        setNotice(null);
                      }}
                    >
                      Use a different address
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="scan-full">
                <div className="scan-score">
                  <span className="scan-grade" data-tone={GRADE_TONE[report.grade] || "none"}>
                    {report.grade}
                  </span>
                  <div className="scan-score-meta">
                    <strong>{report.host}</strong>
                    <span>{gradeWord(report.grade)} — {report.score}/100</span>
                  </div>
                </div>

                <ScanMix checks={report.checks} />

                <ChecksList checks={report.checks} fixed={fixed} onToggleFixed={toggleFixed} />

                <div className="scan-actions-row">
                  <button
                    className="scan-go scan-go-ghost"
                    type="button"
                    onClick={() => {
                      setFixed({});
                      runScan(false);
                    }}
                    disabled={busy}
                  >
                    {busy ? "Re-scanning…" : "Re-scan to verify fixes"}
                  </button>
                  {Object.keys(fixed).length > 0 && (
                    <span className="scan-actions-note mono">
                      {Object.keys(fixed).length} marked fixed - re-scan checks them again
                    </span>
                  )}
                </div>

                <div className="scan-cta">
                  <div>
                    <p className="scan-cta-title">Keep watching this automatically</p>
                    <p className="scan-cta-sub">
                      Weekly re-scans, an alert the moment something breaks or a certificate
                      is about to expire. From ₹299/month, cancel anytime.
                    </p>
                  </div>
                  <Link className="scan-go scan-go-ghost" to="/#pricing">
                    See monitoring plans
                  </Link>
                </div>

                <button className="scan-reset" type="button" onClick={reset}>Scan another domain</button>
              </div>
            )}
          </section>
        )}

        <section className="scan-what">
          <h2>What we check</h2>
          <ul>
            <li><strong>HTTPS enforcement</strong> — whether plain HTTP is upgraded and HSTS is set.</li>
            <li><strong>TLS certificate</strong> — validity and expiry, from public certificate logs.</li>
            <li><strong>Security headers</strong> — CSP, clickjacking and MIME-sniffing protection.</li>
            <li><strong>Email authentication</strong> — SPF, DKIM and DMARC, read from live DNS.</li>
            <li><strong>DNS hygiene</strong> — DNSSEC signing, CAA and mail routing (MX).</li>
            <li><strong>security.txt</strong> — whether researchers have a published way to report issues.</li>
            <li><strong>Exposed files</strong> — .env, .git, database dumps and config backups.</li>
          </ul>
        </section>
      </main>

      <footer className="scan-foot">
        <p>Scans are point-in-time and read public data only.</p>
      </footer>
    </div>
  );
}