# kernveil

Curated website security checks as a dependency-free Node package. One call
interrogates a live domain and returns a graded report:

- **HTTPS enforcement** - cleartext upgrade and HSTS
- **TLS certificate** - validity and expiry, from public certificate logs
- **Security headers** - CSP, clickjacking, MIME sniffing, referrer policy
- **SPF, DKIM, DMARC** - email authentication from live DNS
- **DNSSEC and CAA**
- **Mail routing (MX)**
- **security.txt**
- **Exposed sensitive files** - `.env`, `.git/config`, backups and friends, with
  catch-all detection so SPAs are not wrongly reported

`--deep` adds **HTTP methods & stack disclosure**, the **redirect chain**, and
**subdomain exposure**.

A check that could not be completed reports `unknown` and says why. Nothing is
guessed.

## Install

```sh
npm install kernveil
```

Or run the CLI without installing:

```sh
npx kernveil example.com
npx kernveil example.com --deep
```

## Library

```js
import { scan, CHECKS } from "kernveil";

const result = await scan("example.com", { depth: "standard" });

console.log(result.score, result.grade); // 82 "B"
for (const check of result.checks) {
  console.log(check.status, check.title, check.summary);
}
```

The result shape:

```js
{
  host, depth, scannedAt, dnsOk, addresses,
  checks: [{ rule, title, status, summary, evidence, weight, fix }],
  score, grade, totals: { fail, warn, pass, unknown }
}
```

`CHECKS` lists the curated set: `{ id, title, tier: "standard" | "deep" }`.

## CLI

```
kernveil <domain> [--deep] [--json] [--ci]
```

`--json` prints the raw result, `--ci` exits 1 when any check fails (handy in
CI pipelines).

## Honest limits

- The scanner refuses private, loopback, link-local and cloud-metadata
  addresses, so it cannot probe your internal network. DNS-rebinding between
  resolution and request is a documented residual risk.
- TLS details come from certificate transparency logs and an HTTPS handshake,
  not a raw socket - no cipher or chain detail.
- DKIM only reads common selectors; a custom selector reads as `unknown`.
- Exposed-file detection cannot tell identical content served at two real
  paths apart; a catch-all host reports `unknown`.

## License

MIT. The engine is shared with the Kernveil app at
[kernveil.vercel.app](https://kernveil.vercel.app).
