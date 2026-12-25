import { useState, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import MarketingShell from "../components/MarketingShell.jsx";
import { usePageMeta } from "../lib/usePageMeta.js";
import { PLANS } from "../lib/plans-ui.js";

let razorpayPromise = null;

// The Razorpay Checkout script is loaded once per page load.
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (razorpayPromise) return razorpayPromise;
  razorpayPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load the payment script."));
    document.head.appendChild(s);
  });
  return razorpayPromise;
}

export default function CheckoutPage() {
  const [params] = useSearchParams();
  const planParam = params.get("plan") || "essential";
  const plan = PLANS.find((p) => p.id === planParam) || PLANS.find((p) => p.price > 0);
  const [form, setForm] = useState({ name: "Founder", email: "" });
  const [checkout, setCheckout] = useState(null);
  const [error, setError] = useState("");
  const [field, setField] = useState("");
  const [pending, setPending] = useState(false);
  const idemRef = useRef("");

  usePageMeta(
    "Checkout - kernscan",
    `Checkout for the ${plan ? plan.name : "paid"} plan. Card payments are handled by Razorpay, then the plan is attached to your email.`,
  );

  async function start(e) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (pending) return;
    setError("");
    setField("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError("Enter the email address you want the plan attached to.");
      setField("email");
      return;
    }
    setPending(true);
    if (!idemRef.current) {
      idemRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idemRef.current },
        body: JSON.stringify({ action: "create", plan: planParam, name: form.name, email: form.email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not start the checkout.");
        return;
      }
      setCheckout(data);
      await loadRazorpay();
      openCheckout(data);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function openCheckout(data) {
    const rpay = new window.Razorpay({
      key_id: data.key_id,
      amount: data.amount,
      currency: data.currency,
      order_id: data.order_id,
      name: data.planName,
      description: data.description,
      prefill: { name: form.name, email: form.email },
      handler(details) {
        const orderId = details.razorpay_order_id || details.order_id || details.orderId;
        try {
          sessionStorage.setItem(
            "kernscan.checkout",
            JSON.stringify({ order_id: orderId, plan: planParam, email: form.email }),
          );
        } catch {}
        window.location.href = "/checkout/success";
      },
    });
    rpay.open();
  }

  return (
    <MarketingShell>
      <section className="page-hero">
        <div className="container">
          <p className="eyebrow">Checkout</p>
          <h1 className="page-title">Unlock the paid plans.</h1>
          <p className="page-lede">
            {plan ? `${plan.name} is ₹${plan.price}/month with ${plan.deep} Premium or Deep scans per week. ` : ""}
            You will enter your email in the payment window; the plan is attached to that email after the
            payment.
          </p>
        </div>
      </section>

      <section className="section page-section">
        <div className="container">
          {checkout ? (
            <div className="auth-card">
              <p className="auth-signed">
                Checkout opened for <strong>{checkout.planName}</strong> (₹
                {(checkout.amount / 100).toFixed(0)}). Complete the payment in the Razorpay window.
                Your plan is attached to the email after the payment.
              </p>
              <p className="auth-note">
                If the window did not open, allow pop-ups and allow the checkout.razorpay.com domain.
              </p>
            </div>
          ) : (
            <form
              className="auth-card"
              onSubmit={start}
              noValidate
            >
              <div className="auth-field">
                <label htmlFor="checkout-email">Email</label>
                <input
                  id="checkout-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  aria-invalid={error && field === "email" ? "true" : undefined}
                  aria-describedby={error && field === "email" ? "checkoutError" : undefined}
                />
              </div>
              <div className="auth-field">
                <label htmlFor="checkout-name">Name (optional)</label>
                <input
                  id="checkout-name"
                  type="text"
                  name="name"
                  autoComplete="name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              {error && (
                <p className="auth-error" id="checkoutError" role="alert">
                  {error}
                </p>
              )}
              <div className="auth-actions">
                <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending ? "true" : undefined}>
                  {pending ? "Opening checkout…" : "Continue to payment"}
                </button>
              </div>
            </form>
          )}
          <p className="auth-note">
            <Link to="/pricing">See all plans</Link>
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
