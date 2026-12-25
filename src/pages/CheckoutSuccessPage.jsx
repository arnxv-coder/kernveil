import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { PLANS } from "../lib/plans-ui.js";

const STORAGE_KEY = "kernscan.checkout";

function readPendingCheckout() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data.order_id !== "string" || typeof data.email !== "string") return null;
    return data;
  } catch {
    return null;
  }
}

function clearPendingCheckout() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage may be unavailable in private windows */
  }
}

const PLAN_NAMES = Object.fromEntries(PLANS.map((p) => [p.id, p.name]));

/**
 * Landing page after Razorpay Checkout. The plan is only attached once
 * /api/checkout verifies the order is actually paid, so this page waits on
 * that reply and lets the visitor retry if the network dropped or the
 * payment is still settling.
 */
export default function CheckoutSuccessPage() {
  const [phase, setPhase] = useState("checking"); // checking | done | error | missing
  const [plan, setPlan] = useState(null);
  const [message, setMessage] = useState("");
  const started = useRef(false);

  usePageMeta(
    "Payment confirmation - kernscan",
    "Confirms your kernscan plan payment with Razorpay and attaches the plan to your email.",
  );

  const confirm = useCallback(async () => {
    const pending = readPendingCheckout();
    if (!pending) {
      setPhase("missing");
      setMessage("We could not find a recent checkout in this browser. If you paid, reply to the receipt email and we will attach the plan by hand.");
      return;
    }
    setPhase("checking");
    setMessage("");
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          order_id: pending.order_id,
          email: pending.email,
          plan: pending.plan,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setPlan(data.plan || pending.plan);
        setPhase("done");
        clearPendingCheckout();
        return;
      }
      setPhase("error");
      setMessage(data.error || "We could not confirm the payment yet.");
    } catch {
      setPhase("error");
      setMessage("The network dropped while confirming your payment.");
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    confirm();
  }, [confirm]);

  const planName = (plan && PLAN_NAMES[plan]) || plan || "paid";

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Checkout</p>
          <h1 className="page-title">
            {phase === "done" ? "You're in." : "Confirming your payment."}
          </h1>
          <p className="page-lede">
            {phase === "done"
              ? `The ${planName} plan is now attached to the email you paid with.`
              : "This takes a moment. Keep this tab open while we check the payment with Razorpay."}
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container">
          <div className="auth-card" aria-live="polite">
            {phase === "checking" && (
              <div className="checkout-skeleton" role="status" aria-label="Confirming payment">
                <span className="checkout-skeleton-row" />
                <span className="checkout-skeleton-row is-short" />
                <span className="checkout-skeleton-row is-shortest" />
              </div>
            )}

            {phase === "done" && (
              <>
                <p className="auth-signed">
                  Payment confirmed. <strong>{planName}</strong> is attached to your email - sign in with
                  that address, or enter it on the scan page, to use your paid scans.
                </p>
                <div className="auth-actions">
                  <Link className="btn btn-primary" to="/scan">
                    Run a scan
                  </Link>
                  <Link className="btn btn-ghost" to="/dashboard">
                    Open your dashboard
                  </Link>
                </div>
              </>
            )}

            {(phase === "error" || phase === "missing") && (
              <>
                <p className="auth-error" role="alert">
                  {message}
                </p>
                <div className="auth-actions">
                  {phase === "error" ? (
                    <button className="btn btn-primary" type="button" onClick={confirm}>
                      Check again
                    </button>
                  ) : (
                    <Link className="btn btn-primary" to="/pricing">
                      See the plans
                    </Link>
                  )}
                  <Link className="btn btn-ghost" to="/contact">
                    Contact us
                  </Link>
                </div>
              </>
            )}
          </div>
          <p className="auth-note">
            <Link to="/pricing">See all plans</Link>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
