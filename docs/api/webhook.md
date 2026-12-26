---
description: POST /api/razorpay-webhook — verify Razorpay signatures and apply payment and subscription events to account plans.
---

# POST /api/razorpay-webhook

Server-to-server endpoint called by Razorpay when a payment is captured or a subscription changes. It verifies the signature over the raw request body, applies the event idempotently, and attaches or removes a plan.

## Configure in Razorpay

1. Razorpay Dashboard → **Settings → Webhooks → Add New Webhook**.
2. URL: `https://kernscan.in/api/razorpay-webhook`.
3. Secret: the value of `VERCEL_RAZORPAY_WEBHOOK_SECRET` on the Vercel project.
4. Events: `payment.captured`, `order.paid`, and all `subscription.*` events.

## Request

```http
POST /api/razorpay-webhook
Content-Type: application/json
x-razorpay-signature: <hex HMAC-SHA256 of the raw body>
x-razorpay-event-id: <event id>
```

- The signature is computed with HMAC-SHA256 over the **raw** request body using the webhook secret and compared in constant time.
- `x-razorpay-event-id` is recorded in the idempotency store for 24 hours, so Razorpay retries of the same event do not apply twice.
- Missing secret → `503` `{ "error": "Webhook is not configured.", "code": "NO_WEBHOOK_SECRET" }`.
- Bad signature → `401` `{ "error": "Invalid signature." }`.

## Events

| Event | Action |
| --- | --- |
| `payment.captured` | Grants the plan in order notes (fetching the order from Razorpay if notes are absent), when currency is `INR` and the captured amount covers the plan price |
| `order.paid` | Same as `payment.captured` |
| `subscription.charged` | Activates or renews the plan. Ignored unless the payment status is `captured` (status from the payload; subscription is fetched when notes lack plan/email) |
| `subscription.cancelled`, `subscription.completed`, `subscription.halted` | Returns the subscriber to `free` — only when the subscription carries kernscan's notes (`plan` + `email`) and a valid paid plan |
| Other `subscription.*` (authenticated, activated, pending, paused, resumed, updated, …) | Acknowledged with `200`, no change |
| Any other event | Acknowledged with `200` `{ "ok": true, "ignored": true }` |

## Responses

| Status | Body | Meaning |
| --- | --- | --- |
| `200` | `{ "ok": true, "applied": true }` | Plan granted or revoked |
| `200` | `{ "ok": true, "applied": false }` | Valid event, nothing to apply (duplicate, unrelated subscription, amount mismatch) |
| `200` | `{ "ok": true, "ignored": true }` | Event type not handled |
| `400` | `{ "error": "Could not read the request body." }` / `{ "error": "Malformed payload." }` | Unreadable or non-object payload |
| `401` | `{ "error": "Invalid signature." }` | Signature mismatch |
| `405` | `{ "error": "Method not allowed." }` | Method other than `POST` |
| `500` | `{ "error": "Could not process the webhook." }` | Unexpected failure; Razorpay will retry |
| `503` | `{ "error": "Webhook is not configured.", "code": "NO_WEBHOOK_SECRET" }` | Secret missing on the deployment |

## Payment checks

For both orders and subscriptions the grant helper requires:

- currency is `INR` (when present),
- a valid paid plan id in the notes,
- a valid, non-disposable email address,
- the amount in paise is at least the plan's price × 100.

Only then is `setPlan(email, plan)` called. Notes are written when the order is created via [`/api/checkout`](/api/checkout), which is why the webhook trusts them.

## Environment

| Variable | Purpose |
| --- | --- |
| `VERCEL_RAZORPAY_WEBHOOK_SECRET` | HMAC secret configured in Razorpay |
| `VERCEL_RAZORPAY_KEY_ID`, `VERCEL_RAZORPAY_KEY_SECRET` | Needed only when a payload lacks notes and the subscription/order must be fetched from Razorpay |
