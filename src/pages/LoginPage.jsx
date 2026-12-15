import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

// One form for both sign-up and sign-in: you prove you own the address with
// a one-time code, and the account is created the first time you do.
export default function LoginPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  usePageMeta(
    "Sign in - Kernveil",
    "Sign in to Kernveil with a one-time code. No password to remember, nothing to leak.",
  );

  async function post(action, body) {
    const res = await fetch(`/api/auth?action=${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
    return data;
  }

  async function onRequest(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("request", { email });
      setStep("code");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onVerify(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("verify", { email, code });
      navigate("/dashboard");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Account</p>
          <h1 className="page-title">
            {step === "email" ? "Sign in or create an account" : "Check your email"}
          </h1>
          <p className="page-lede">
            {step === "email"
              ? "No password. We email you a one-time code, and that is both sign-up and sign-in."
              : `We sent a 6-digit code to ${email}. It expires in 10 minutes.`}
          </p>
        </div>
      </section>

      <section className="page-section">
        <div className="container">
          <form className="auth-card" onSubmit={step === "email" ? onRequest : onVerify} noValidate>
            <label className="auth-field">
              <span>Email</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={step === "code"}
              />
            </label>

            {step === "code" && (
              <label className="auth-field">
                <span>Code from the email</span>
                <input
                  type="text"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoFocus
                />
              </label>
            )}

            {error && <p className="auth-error" role="alert">{error}</p>}

            <div className="auth-actions">
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "One moment..." : step === "email" ? "Email me a code" : "Sign in"}
              </button>
              {step === "code" && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => { setStep("email"); setCode(""); setError(""); }}
                >
                  Use a different address
                </button>
              )}
            </div>

            <p className="auth-note">
              {step === "email" ? (
                <>Prefer not to sign in? <Link className="tap-inline" to="/scan">Run a free scan</Link> - it works without an account.</>
              ) : (
                <>Nothing arrived? Check spam, or wait a minute and try again - we rate-limit resends.</>
              )}
            </p>
          </form>
        </div>
      </section>
    </MarketingShell>
  );
}
