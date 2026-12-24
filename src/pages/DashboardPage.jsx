import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";

function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, user: null, error: "" });

  usePageMeta("Dashboard - kernscan", "Your kernscan plan, scan history and account.");

  useEffect(() => {
    let live = true;
    fetch("/api/auth?action=me")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (res.status === 401) setState({ loading: false, user: null, error: "" });
        else if (!res.ok) setState({ loading: false, user: null, error: data.error || "Could not load your account." });
        else setState({ loading: false, user: data.user, error: "" });
      })
      .catch(() => {
        if (live) setState({ loading: false, user: null, error: "Could not reach the server." });
      });
    return () => {
      live = false;
    };
  }, []);

  async function signOut() {
    await fetch("/api/auth?action=logout", { method: "POST" }).catch(() => {});
    navigate("/");
  }

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Dashboard</p>
          <h1 className="page-title">
            {state.user ? state.user.name || state.user.email : "Your account"}
          </h1>
          <p className="page-lede">
            {state.user && state.user.name ? `Signed in as ${state.user.email}. ` : ""}
            Your plan, your advanced-scan allowance and the scans tied to your address.
          </p>
        </div>
      </section>

      <section className="page-section">
        <div className="container">
          {state.loading && <p className="auth-note">Loading your account...</p>}

          {!state.loading && state.error && (
            <div className="auth-card">
              <p className="auth-error" role="alert">{state.error}</p>
              <p className="auth-note">Sign-in needs the database and email provider configured on this deployment.</p>
            </div>
          )}

          {!state.loading && !state.error && !state.user && (
            <div className="auth-card">
              <p>You are not signed in.</p>
              <div className="auth-actions">
                <Link className="btn btn-primary" to="/login">Log in</Link>
                <Link className="btn btn-secondary" to="/register">Create account</Link>
                <Link className="btn btn-ghost" to="/scan">Run a free scan</Link>
              </div>
            </div>
          )}

          {state.user && (
            <>
              <div className="auth-card">
                <p>
                  Signed in as <strong>{state.user.email}</strong>
                  {state.user.hasPassword
                    ? " with a password."
                    : " with an email code - add a password next time you register to use one."}
                </p>
                <p>
                  Plan: <strong>{state.user.plan.name}</strong> - {state.user.plan.deepPerWeek} Premium or Deep scans a week
                  {state.user.plan.id === "free" ? " on the free tier." : "."}
                </p>
                <div className="auth-actions">
                  <Link className="btn btn-primary" to="/scan">New scan</Link>
                  <Link className="btn btn-secondary" to="/pricing">Plans</Link>
                  <button className="btn btn-ghost" type="button" onClick={signOut}>Sign out</button>
                </div>
              </div>

              <div className="auth-card" style={{ marginTop: 24 }}>
                <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Your scans</h2>
                {state.user.scans.length === 0 ? (
                  <p className="auth-note">
                    Nothing here yet. Scans appear after you run one and sign in with the same address.
                  </p>
                ) : (
                  <ul className="auth-scans">
                    {state.user.scans.map((s) => (
                      <li key={s.id}>
                        <span className="mono">{s.host}</span>
                        <span>{s.grade ? `${s.grade} · ${s.score}/100` : "No grade"}</span>
                        <span className="auth-note">{when(s.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    </MarketingShell>
  );
}
