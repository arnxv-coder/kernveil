import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { authPost, fetchMe } from "../lib/authClient.js";

// Sign-in has two doors to the same account: email + password, or a one-time
// code mailed to the address (which also creates the account on first use).
export default function LoginPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [signedIn, setSignedIn] = useState(null);
  const [mode, setMode] = useState("password");
  const [step, setStep] = useState("email"); // code mode: email -> code
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [field, setField] = useState("");

  usePageMeta(
    "Log in - kernscan",
    "Log in to your kernscan account with your password or a one-time email code.",
  );

  useEffect(() => {
    let live = true;
    fetchMe().then((user) => {
      if (!live) return;
      setSignedIn(user);
      setChecking(false);
    });
    return () => {
      live = false;
    };
  }, []);

  function switchMode(next) {
    setMode(next);
    setStep("email");
    setCode("");
    setError("");
    setField("");
  }

  async function run(action, body, onDone) {
    setBusy(true);
    setError("");
    setField("");
    try {
      await authPost(action, body);
      onDone();
    } catch (err) {
      setError(err.message);
      setField(err.field || "");
    } finally {
      setBusy(false);
    }
  }

  function onPassword(e) {
    e.preventDefault();
    run("login", { email, password }, () => navigate("/dashboard"));
  }

  function onRequest(e) {
    e.preventDefault();
    run("request", { email }, () => setStep("code"));
  }

  function onVerify(e) {
    e.preventDefault();
    run("verify", { email, code }, () => navigate("/dashboard"));
  }

  async function signOut() {
    await fetch("/api/auth?action=logout", { method: "POST" }).catch(() => {});
    setSignedIn(null);
    setPassword("");
  }

  const heading =
    step === "code" && mode === "code" ? "Check your email" : "Log in to kernscan";
  const lede =
    step === "code" && mode === "code"
      ? `We sent a 6-digit code to ${email}. It expires in 10 minutes.`
      : "Use your password, or ask for a one-time code by email instead.";

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Account</p>
          <h1 className="page-title">{checking || signedIn ? "Your account" : heading}</h1>
          <p className="page-lede">
            {checking ? "Checking your session..." : signedIn ? "You are already signed in on this browser." : lede}
          </p>
        </div>
      </section>

      <section className="page-section">
        <div className="container">
          {checking && <p className="auth-note">One moment...</p>}

          {!checking && signedIn && (
            <div className="auth-card">
              <p className="auth-signed">
                Signed in as <strong>{signedIn.name ? `${signedIn.name} · ${signedIn.email}` : signedIn.email}</strong>
              </p>
              <div className="auth-actions">
                <Link className="btn btn-primary" to="/dashboard">Go to dashboard</Link>
                <button className="btn btn-secondary" type="button" onClick={signOut}>Sign out</button>
              </div>
              <p className="auth-note">
                Want a different account? Sign out, then log in with the other address.
              </p>
            </div>
          )}

          {!checking && !signedIn && (
            <form
              className="auth-card"
              onSubmit={mode === "password" ? onPassword : step === "email" ? onRequest : onVerify}
              noValidate
            >
              {step === "email" && (
                <div className="auth-tabs" role="group" aria-label="Sign-in method">
                  <button
                    className="auth-tab"
                    type="button"
                    aria-pressed={mode === "password"}
                    onClick={() => switchMode("password")}
                  >
                    Password
                  </button>
                  <button
                    className="auth-tab"
                    type="button"
                    aria-pressed={mode === "code"}
                    onClick={() => switchMode("code")}
                  >
                    Email code
                  </button>
                </div>
              )}

              <div className="auth-field">
                <label htmlFor="login-email">Email</label>
                <input
                  id="login-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  readOnly={step === "code"}
                  aria-invalid={error && field === "email" ? "true" : undefined}
                  aria-describedby={error && field === "email" ? "authError" : undefined}
                />
              </div>

              {mode === "password" && (
                <div className="auth-field">
                  <label htmlFor="login-password">Password</label>
                  <div className="auth-pass">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      name="password"
                      autoComplete="current-password"
                      required
                      maxLength={1024}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      aria-invalid={error && field === "password" ? "true" : undefined}
                      aria-describedby={error && field === "password" ? "authError" : undefined}
                    />
                    <button
                      className="auth-pass-toggle"
                      type="button"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>
              )}

              {mode === "code" && step === "code" && (
                <div className="auth-field">
                  <label htmlFor="login-code">Code from the email</label>
                  <input
                    id="login-code"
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
                    aria-invalid={error && field === "code" ? "true" : undefined}
                    aria-describedby={error && field === "code" ? "authError" : undefined}
                  />
                </div>
              )}

              {error && (
                <p className="auth-error" id="authError" role="alert">
                  {error}
                </p>
              )}

              <div className="auth-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy
                    ? "One moment..."
                    : mode === "password"
                      ? "Log in"
                      : step === "email"
                        ? "Email me a code"
                        : "Log in with code"}
                </button>
                {mode === "password" && (
                  <button className="btn btn-ghost" type="button" onClick={() => switchMode("code")}>
                    Email me a code instead
                  </button>
                )}
                {mode === "code" && step === "code" && (
                  <button
                    className="btn btn-secondary"
                    type="button"
                    onClick={() => { setStep("email"); setCode(""); setError(""); setField(""); }}
                  >
                    Use a different address
                  </button>
                )}
              </div>

              {mode === "code" && step === "code" ? (
                <p className="auth-note">
                  Nothing arrived? Check spam, or wait a minute and try again - we rate-limit resends.
                </p>
              ) : (
                <p className="auth-alt">
                  {mode === "password" ? "New to kernscan? " : "No account yet? The code creates one on first use. "}
                  <Link className="tap-inline" to="/register">Create an account</Link>
                </p>
              )}

              <p className="auth-note">
                Prefer not to sign in? <Link className="tap-inline" to="/scan">Run a free scan</Link> - it works without an account.
              </p>
            </form>
          )}
        </div>
      </section>
    </MarketingShell>
  );
}
