import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { authPost, fetchMe } from "../lib/authClient.js";

// Account creation: name, email and a password. Signing in immediately after
// registration keeps the flow to one step; the emailed code from /login is
// still available as a passwordless way in.
export default function RegisterPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [field, setField] = useState("");

  usePageMeta(
    "Create an account - kernscan",
    "Create your kernscan account to keep scans, plan allowances and settings in one place.",
  );

  useEffect(() => {
    let live = true;
    fetchMe().then((user) => {
      if (!live) return;
      if (user) navigate("/dashboard", { replace: true });
      else setChecking(false);
    });
    return () => {
      live = false;
    };
  }, [navigate]);

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setField("");
    try {
      await authPost("register", { name, email, password, website });
      navigate("/dashboard");
    } catch (err) {
      setError(err.message);
      setField(err.field || "");
    } finally {
      setBusy(false);
    }
  }

  const errorFor = (key) => (error && field === key ? { "aria-invalid": "true", "aria-describedby": "authError" } : {});

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Create account</p>
          <h1 className="page-title">Start with a free account</h1>
          <p className="page-lede">
            Keep your scans, plan allowance and settings under one login. No card needed.
          </p>
        </div>
      </section>

      <section className="page-section">
        <div className="container">
          {checking ? (
            <p className="auth-note">Checking your account...</p>
          ) : (
            <form className="auth-card" onSubmit={onSubmit} noValidate>
              <div className="auth-field">
                <label htmlFor="reg-name">Name</label>
                <input
                  id="reg-name"
                  type="text"
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  {...errorFor("name")}
                />
              </div>

              <div className="auth-field">
                <label htmlFor="reg-email">Email</label>
                <input
                  id="reg-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  {...errorFor("email")}
                />
              </div>

              <div className="auth-field">
                <label htmlFor="reg-password">Password</label>
                <div className="auth-pass">
                  <input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    {...errorFor("password")}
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
                <p className="auth-hint">At least 8 characters, with a letter and a number.</p>
              </div>

              {/* Honeypot: kept out of sight and out of the tab order. */}
              <div className="auth-honeypot" aria-hidden="true">
                <label htmlFor="reg-website">Website</label>
                <input
                  id="reg-website"
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>

              {error && (
                <p className="auth-error" id="authError" role="alert">
                  {error}
                </p>
              )}

              <div className="auth-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy ? "Creating your account..." : "Create account"}
                </button>
                <Link className="btn btn-secondary" to="/login">
                  I already have an account
                </Link>
              </div>

              <p className="auth-note">
                By creating an account you agree to our <Link className="tap-inline" to="/terms">Terms</Link> and{" "}
                <Link className="tap-inline" to="/privacy">Privacy Policy</Link>.
              </p>
            </form>
          )}
        </div>
      </section>
    </MarketingShell>
  );
}
