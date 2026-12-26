import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { fetchMeState, fetchQuotaStatus } from "../lib/authClient.js";

function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function normalizePlan(user, quota) {
  const raw = user && user.plan;
  const id = raw && typeof raw === "object" ? raw.id : typeof raw === "string" ? raw : "free";
  const name = raw && typeof raw === "object" ? raw.name : typeof raw === "string" ? raw : "Free";
  const fromPlan = raw && typeof raw === "object" ? Number(raw.deepPerWeek) : NaN;
  const deepPerWeek = Number.isFinite(fromPlan) ? fromPlan : quota ? quota.limit : 2;
  return { id: id || "free", name: name || "Free", deepPerWeek };
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [state, setState] = useState({
    loading: true,
    user: null,
    quota: null,
    quotaError: "",
    error: "",
    signingOut: false,
  });
  const loadSeq = useRef(0);

  usePageMeta("Dashboard - kernscan", "Your kernscan plan, scan history and account.");

  // Account and quota load in parallel; the client shares any identical
  // in-flight request, so a retry cannot stack duplicate calls.
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setState((prev) => ({ ...prev, loading: true, error: "", quotaError: "" }));
    const [me, quota] = await Promise.all([fetchMeState(), fetchQuotaStatus()]);
    if (seq !== loadSeq.current) return;
    if (me.status === "ok") {
      setState({
        loading: false,
        user: me.user,
        quota: quota.ok ? quota : null,
        quotaError: quota.ok || quota.unauthenticated ? "" : quota.error,
        error: "",
        signingOut: false,
      });
      return;
    }
    setState({
      loading: false,
      user: null,
      quota: null,
      quotaError: "",
      error: me.status === "error" ? me.error : "",
      signingOut: false,
    });
  }, []);

  useEffect(() => {
    load();
    return () => {
      // A later load or unmount makes the pending response stale.
      loadSeq.current += 1;
    };
  }, [load]);

  async function signOut() {
    if (state.signingOut) return;
    setState((prev) => ({ ...prev, signingOut: true }));
    await fetch("/api/auth?action=logout", { method: "POST" }).catch(() => {});
    navigate("/");
  }

  const user = state.user;
  const plan = normalizePlan(user, state.quota);
  const scans = user && Array.isArray(user.scans) ? user.scans : [];
  const quota = state.quota;
  const rawUsed = quota ? (typeof quota.rawUsed === "number" ? quota.rawUsed : quota.used) : 0;
  const remaining = quota ? Math.max(0, quota.limit - rawUsed) : 0;
  const quotaPct = quota ? Math.min(100, Math.round((rawUsed / quota.limit) * 100)) : 0;

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Dashboard</p>
          <h1 className="page-title">
            {user ? user.name || user.email : "Your account"}
          </h1>
          <p className="page-lede">
            {user && user.name ? `Signed in as ${user.email}. ` : ""}
            Your plan, your advanced-scan allowance and the scans tied to your address.
          </p>
        </div>
      </section>

      <section className="page-section">
        <div className="container">
          {state.loading && (
            <p className="auth-note" role="status">
              Loading your account...
            </p>
          )}

          {!state.loading && state.error && (
            <div className="auth-card">
              <p className="auth-error" role="alert">
                {state.error}
              </p>
              <p className="auth-note">
                Sign-in needs the database and email provider configured on this deployment.
                Your session has not been changed.
              </p>
              <div className="auth-actions">
                <button className="btn btn-primary" type="button" onClick={load}>
                  Try again
                </button>
                <Link className="btn btn-ghost" to="/login">
                  Go to log in
                </Link>
              </div>
            </div>
          )}

          {!state.loading && !state.error && !user && (
            <div className="auth-card">
              <p>You are not signed in.</p>
              <div className="auth-actions">
                <Link className="btn btn-primary" to="/login">
                  Log in
                </Link>
                <Link className="btn btn-secondary" to="/register">
                  Create account
                </Link>
                <Link className="btn btn-ghost" to="/scan">
                  Run a free scan
                </Link>
              </div>
            </div>
          )}

          {user && (
            <>
              <div className="auth-card">
                <p>
                  Signed in as <strong>{user.email}</strong>
                  {user.hasPassword
                    ? " with a password."
                    : " with an email code - add a password next time you register to use one."}
                </p>
                <p>
                  Plan: <strong>{plan.name}</strong> - {plan.deepPerWeek} Premium or Deep scans a week
                  {plan.id === "free" ? " on the free tier." : "."}
                </p>

                {quota && (
                  <div className="auth-quota">
                    <div className="auth-quota-head">
                      <span>Advanced scans this week</span>
                      <span className="mono">
                        <strong>{rawUsed}</strong> / {quota.limit}
                      </span>
                    </div>
                    <div
                      className="auth-quota-track"
                      role="progressbar"
                      aria-label="Weekly advanced scan allowance used"
                      aria-valuemin={0}
                      aria-valuemax={quota.limit}
                      aria-valuenow={Math.min(rawUsed, quota.limit)}
                      aria-valuetext={`${rawUsed} of ${quota.limit} used this week`}
                    >
                      <span style={{ width: `${quotaPct}%` }} />
                    </div>
                    <p className="auth-note">
                      {remaining > 0
                        ? `${remaining} left before the weekly reset.`
                        : "Allowance used up - it resets automatically each week."}{" "}
                      Covers Premium or Deep website scans and codebase scans from the CLI.
                    </p>
                  </div>
                )}

                {!quota && state.quotaError && (
                  <p className="auth-note">
                    Scan usage is unavailable right now ({state.quotaError}).{" "}
                    <button className="auth-inline-link" type="button" onClick={load}>
                      Retry
                    </button>
                  </p>
                )}

                <div className="auth-actions">
                  <Link className="btn btn-primary" to="/scan">
                    New scan
                  </Link>
                  <Link className="btn btn-secondary" to="/pricing">
                    Plans
                  </Link>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={signOut}
                    disabled={state.signingOut}
                  >
                    {state.signingOut ? "Signing out..." : "Sign out"}
                  </button>
                </div>
              </div>

              <div className="auth-card" style={{ marginTop: 24 }}>
                <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Your scans</h2>
                {scans.length === 0 ? (
                  <p className="auth-note">
                    Nothing here yet. Scans appear after you run one and sign in with the same address.
                  </p>
                ) : (
                  <ul className="auth-scans">
                    {scans.map((s) => (
                      <li key={s.id}>
                        <span className="mono">{s.host}</span>
                        <span>{s.grade ? `${s.grade} - ${s.score}/100` : "No grade"}</span>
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
