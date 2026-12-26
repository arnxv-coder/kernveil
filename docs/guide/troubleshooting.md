---
title: Troubleshooting
description: "Fix common kernscan issues: blocked domains, email codes not arriving, rate limits and quotas, CLI sign-in, payments, and scanner timeouts or unknown checks."
---

# Troubleshooting

Most errors are deliberate guard rails with a clear next step. Find the message or symptom below.

<div class="ks-meta">
  <span>SCANNER</span>
  <span>CLI &amp; ACCOUNT</span>
  <span>EMAIL &amp; PAYMENTS</span>
</div>

## Website scanner

| Symptom or message | Why it happens | What to do |
| --- | --- | --- |
| "Enter a domain to scan." | The host field was empty. | Enter a hostname like `example.com`, without `https://` or a path. |
| "That does not look like a domain." / "That domain cannot be resolved publicly." | The host is malformed, a reserved example name, or has no public DNS records. | Check the spelling and try again. `localhost`, private hostnames and `.example`, `.test`, `.invalid` are refused on purpose. |
| "That domain resolves to a private address and cannot be scanned." | Every/any resolved address is private, loopback, link-local, carrier-grade NAT, metadata or another reserved range. | kernscan will not scan internal networks. Use a public hostname for this check, or test internally with your own tooling. |
| Scan returns `resolvable: false` | DNS has no public A or AAAA records. | Confirm the domain exists and its nameservers answer. New domains can take time to propagate. |
| "The scanner is busy right now. Try again in a moment." | The instance reached its in-flight limit (4 concurrent scans) or the request was rate-limited. | Wait for `Retry-After` seconds and retry once. |
| "Too many scans from this network..." | Per-IP rate limit. Standard allows 30 per hour; Premium and Deep get smaller allowances. | Wait for the window to pass. For bulk or recurring scans, use an account or run the CLI locally. |
| "Advanced scan limit reached..." with `DEEP_QUOTA` | You used all advanced website scans for this plan in the current week (2 free, 7 Essential, 25 Premium, 50 Elite). | Wait for the sliding 7-day window, or upgrade your plan. Standard scans stay free. |
| A check shows `unknown` | Timeout, DNS/TLS lookup failure, or no certificate found in public CT logs. | Re-scan later, or check the control manually. `unknown` is never counted as a pass. |
| Score seems low despite HTTPS being on | Each failed or warned check subtracts its weight; missing SPF, DMARC, CAA or headers add up. | Open the full report. Fix failed checks with the highest severity first. |

Advanced website allowance and codebase CLI allowance are separate buckets. Using all your codebase scans does not reduce your Premium/Deep website scans, and the reverse. See [plans and limits](/plans).

## Email verification and reports

| Symptom | Why it happens | What to do |
| --- | --- | --- |
| The 6-digit code never arrives | Delivery delay, spam filtering, or the mail provider is not configured. | Check spam/promotions, wait a minute, then request a new code from the result screen. If the API returns 503, report delivery is temporarily off. |
| "A code was just sent to that address..." | 60-second cooldown between code requests for the same address. | Wait for the cooldown to finish. |
| "Too many verification emails from this network..." | Per-IP or per-address rate limit. | Wait before trying again. Do not send repeated requests. |
| Code rejected | Codes expire after 10 minutes and allow 5 attempts. | Request a fresh code. Make sure the address matches the one the scan was started with. |
| Preview is fine but no full report appears | Full reports require a verified email, and are sent once after verification. | Enter the code on the result page or pass `email` and `code` with the scan request. |
| The full report email is not in the inbox | Check spam. The sending domain must be verified with the mail provider. | Add the sender to your allow list or contact support with the scan host and approximate time. |

Never share your one-time code. kernscan staff will not ask for it.

## CLI and account

| Symptom | Why it happens | What to do |
| --- | --- | --- |
| `Not signed in. Run: kernscan login` | Codebase scans need a saved session token. | Run `kernscan login`, or check with `kernscan whoami`. |
| `Email or password is incorrect.` | Wrong credentials, or the account has only ever used email-code sign-in on the website and has no password yet. | Use the website to sign in with a code first if needed, or reset/set a password from the account flow. |
| Quota message before any scanning starts | The CLI checks `/api/quota?action=consume` before reading files and does not scan when you are over the limit. | Wait for the sliding window to free a slot, or upgrade. Run `kernscan whoami` to see used/limit. |
| Scan stops because of file limits | The codebase walker reads up to 5,000 files and 1 MiB per file. Coverage is marked incomplete. | Exclude generated, vendored or fixture folders with `.kernscanignore`, then scan again. |
| `npm` or `npx` is blocked on Windows | PowerShell execution policy can block `npm.ps1`. | Use `npm.cmd` and `npx.cmd`, or run the CLI from Git Bash/WSL. |
| `kernscan` is not recognised after `pip install` | The scripts folder is not on PATH. | Run `python -m kernscan ...` instead. |
| Whoami says quota unavailable | The server could not be reached or the service is temporarily unavailable. | Check `https://kernscan.in/api/health` and retry. Your saved sign-in is still valid. |
| Sign-in worked but scans fail on a custom API host | `KERNSCAN_API_URL` points at a different deployment without the same account. | Unset it to use `https://kernscan.in`, or sign in against the host you set. |

The CLI stores credentials in `~/.kernscan` (Node) or `~/.kernscan.json` (Python), mode `0600`. `kernscan logout` removes the local file and ends the server session. See [login and quota](/cli/account).

## Payments and plans

| Symptom | Why it happens | What to do |
| --- | --- | --- |
| "Checkout is not configured yet." | Razorpay keys are not set on the deployment. | This is an operator issue. Contact support; do not retry the payment. |
| "That plan does not need checkout." | Free is the default and cannot be purchased. | Scan with the free allowance, or choose Essential, Premium or Elite. |
| "That payment does not cover this plan." | The verified payment amount was below the plan price. | Payment verification refuses underpaid orders. Contact support with the payment id. |
| Paid but the plan still shows Free | The payment was captured but verification or webhook processing has not completed. | Refresh the dashboard after a minute. If it persists, contact support with the payment id and email. |
| Subscription cancelled but plan not downgraded | Cancellation webhooks downgrade only subscriptions that carry kernscan plan metadata. | Contact support so the plan can be corrected manually. |

Plan changes attach to the email entered at checkout, not to a username. Use the same email as your kernscan account. See [plans and limits](/plans).

## AI review

| Symptom | Why it happens | What to do |
| --- | --- | --- |
| "AI review is off. Configure a provider..." | No provider credentials were found. | Set `KERNSCAN_AI_URL`, `KERNSCAN_AI_KEY`, `KERNSCAN_AI_MODEL` or the Cloudflare variables described in [AI triage](/guide/ai-triage). |
| Cloudflare request rejected | Account id is not 32 hex characters, the token lacks Workers AI permission, or the model name is wrong. | Re-copy the account id and token, and leave the model unset to use `@cf/openai/gpt-oss-20b`. |
| Review says findings were omitted | The review is capped at 3 provider calls and 15 findings per call. | Review remaining high findings manually, or run a focused scan on the folders that matter. |
| A batch failed validation | The provider returned text that did not match the required schema. | The deterministic scan is still valid. Retry once; if it repeats, try another model. |

AI output is advisory and never changes scores or factual findings.

## Still stuck?

- Check the [FAQ](/faq) and the [API error reference](/api/errors).
- Check service status at [kernscan.in/api/health](https://kernscan.in/api/health).
- When contacting support, include the host or command, approximate time, and any request id from the response. Never send passwords, tokens, full secrets or one-time codes.
