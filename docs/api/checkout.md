---
description: POST /api/checkout — create a Razorpay order for a paid plan and verify payment to attach the plan to an email.
---

# /api/checkout

Runs Razorpay payments for the paid plans. One `POST` endpoint with an `action` field: `create` makes an order, `verify` checks that the order is paid and attaches the plan to the subscriber's email.

| Plan | Price (INR / month) | Weekly advanced scans |
| --- | --- | --- |
| essential | ₹299 | 7 |
| premium | ₹399 | 25 |
| elite | ₹499 | 50 |

`free` has no price and cannot be checked out.

## `POST` — create an order

```http
POST /api/checkout
Content-Type: application/json
Idempotency-Key: 5b1c...

{ "action": "create", "plan": "premium", "name": "Riya Sharma", "email": "you@example.com" }
```

| Field | Notes |
| --- | --- |
| `action` | `"create"` (optional; omitted defaults to create) |
| `plan` | `essential`, `premium` or `elite` |
| `name` | Optional; passed to Razorpay Checkout by the browser, not sent to the Orders API |
| `email` | Optional but recommended; stored in order notes so the webhook can attach the plan if the buyer closes the tab |

The server calls Razorpay's Orders API (`POST https://api.razorpay.com/v1/orders`) with the plan price in paise, currency `INR`, description `kernscan <Plan> (monthly)` and notes `{plan, email?}`.

**Success `200`**

```json
{
  "key_id": "rzp_live_...",
  "order_id": "order_...",
  "amount": 39900,
  "currency": "INR",
  "plan": "premium",
  "planName": "Premium",
  "description": "kernscan Premium (monthly)"
}
```

Send `key_id`, `order_id`, `amount`, `currency`, `name`, `email` and `description` to Razorpay Checkout in the browser, with `notes: { plan, email }`.

### Idempotency

Send an `Idempotency-Key` header (or the body carries a usable key). Repeated identical requests within the 24-hour idempotency window return the original order instead of creating another Razorpay order. This protects against double clicks and network retries.

## `POST` — verify a payment

```http
POST /api/checkout
Content-Type: application/json
Idempotency-Key: 5b1c...

{ "action": "verify", "order_id": "order_...", "plan": "premium", "email": "you@example.com" }
```

The server loads the order from Razorpay (`GET /v1/orders/:id`) and:

1. Requires `status === "paid"`.
2. Determines the plan from the order's notes when present (the plan created with the order); otherwise falls back to the submitted `plan`.
3. Requires the amount paid to cover that plan's price in full. Paying for Essential cannot unlock Elite.
4. Takes the email from the order payment, the first payment entry, the notes, or the request body, then validates it.
5. Calls `setPlan(email, plan)` to attach the plan to that email and returns the plan.

**Success `200`**

```json
{ "ok": true, "plan": "premium" }
```

The same plan attachment also happens asynchronously from the [Razorpay webhook](/api/webhook), so a buyer who closes the tab before the client-side verify still gets the plan once the payment is captured.

## Errors

All validation and provider failures return `400` with `{ "error": "..." }`:

| Error | Cause |
| --- | --- |
| `Unknown plan.` | Plan is missing or not a known plan id |
| `That plan does not need checkout.` | `free`, or a plan with no price |
| `Missing order id.` / `Missing plan.` | `verify` without the required fields |
| `Checkout is not configured yet.` | Razorpay keys are missing on the deployment |
| `Could not reach the payment provider.` | Network error or 8-second timeout |
| `Payments are temporarily unavailable. Please try again in a minute.` | Circuit breaker open after repeated provider failures |
| `Payment provider rejected the credentials. The Razorpay keys need to be checked.` | Razorpay answered 401/403 |
| `Could not create the payment order.` / `Could not load that order.` | Other non-2xx provider responses |
| `The payment provider returned an unexpected response.` | Order response had no `id` |
| `That order is not paid yet.` | Payment not captured |
| `That payment does not cover this plan.` | Paid amount is below the plan price |
| `No email on that order.` / email validation message | No usable address to attach the plan to |
| `Unknown action: ...` | Unsupported `action` |
| `Malformed request.` | Invalid JSON body |

Other statuses:

| Status | Meaning |
| --- | --- |
| `429` | More than 20 attempts in 10 minutes from one IP (`Retry-After` header) |
| `405` | Method other than `POST` (`Allow: POST`) |
| `403` | Cross-origin request |
| `500` | `{ "error": "Something went wrong." }` |

## Environment

| Variable | Purpose |
| --- | --- |
| `VERCEL_RAZORPAY_KEY_ID` | Razorpay key id returned to Checkout |
| `VERCEL_RAZORPAY_KEY_SECRET` | Basic-auth secret for the Razorpay API |
| `VERCEL_RAZORPAY_WEBHOOK_SECRET` | Used by the webhook, not this endpoint |
