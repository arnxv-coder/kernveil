---
title: Reading a scan
description: "Understand kernscan results: preview versus full report, grades, pass/warn/fail/unknown statuses, evidence, fixes and the order to fix findings."
---

# Reading a scan

A kernscan result is designed to answer three questions: what was found, why it matters, and what to fix first. This page explains how to read each part of the output.

<div class="ks-meta">
  <span>WEBSITE &amp; CODEBASE RESULTS</span>
  <span>EVIDENCE AND FIX ON EVERY CHECK</span>
  <span>SCORE MAPS TO WHAT FAILED</span>
</div>

## Preview or full report?

Website scans have two levels of output:

- **Preview**: returned immediately for every scan, and all you get before verifying an email. It includes the host, depth, score, grade, totals per status and the issues the scanner found. For Standard scans without a verified email, the preview also shows the first few findings.
- **Full report**: sent by email after you verify an address with a one-time code. The API returns it directly when the email is verified. It includes every check with its evidence and a concrete fix, plus the saved report page.

Standard scans run 11 checks. Premium adds 3 more and Deep adds 3 on top of that (17 total). The [checks reference](/checks) lists every rule.

## Score and grades

Each check carries a weight. A passing check contributes no penalty. A failed or warned check contributes its weight, scaled by the check's severity. The website score is:

```text
penalty = sum of weights for checks that did not pass
maxWeight = 100 + sum of all check weights
score = max(0, round(100 - (penalty / maxWeight) * 100))
```

Grades follow the score:

| Score | Grade | Meaning |
| --- | --- | --- |
| 90 to 100 | A | Strong posture. Fix any remaining warnings when convenient. |
| 75 to 89 | B | Good baseline with a few meaningful gaps. |
| 60 to 74 | C | Several issues. Worth scheduling fixes soon. |
| 40 to 59 | D | Important weaknesses. Fix before launching or after an incident. |
| Below 40 | F | Critical gaps. Treat the quick wins as urgent. |

Codebase scans use the same idea with a simpler formula: start at 100 and subtract a penalty per finding (high 18, medium 8, low 3), capped at each check's weight. Codebase grade bands differ slightly: A 90+, B 80+, C 70+, D 60+, and F below 60. See [Scores and grades](/checks#scores-grades) for the exact weights.

::: tip Unknown is not a pass
A check marked `unknown` means the scanner could not collect enough evidence (for example, a DNS or TLS timeout, or no certificate found in public certificate-transparency logs). It is never counted as a pass. Timeouts are shown as `unknown`, not guessed.
:::

## Statuses and severity

Every check has a status and a severity:

| Status | What it means | What to do |
| --- | --- | --- |
| `pass` | The control is present and correctly configured. | Nothing. Keep it that way. |
| `warn` | The control exists but is weak or incomplete. | Fix when you can. It still lowers the score. |
| `fail` | The control is missing or clearly wrong. | Fix first. |
| `unknown` | There was not enough evidence to decide. | Re-check later or verify manually. |

Severity (`critical`, `high`, `medium`, `low`) tells you the impact if the issue is exploited. Fix **critical** and **high** findings first, then **medium**, then **low**. For codebase scans, the JSON output counts findings by severity in `totals`.

## Anatomy of a check

Each check in a full report contains:

- `rule`: a stable identifier such as `security-headers` or `code-patterns`.
- `title`: a short human-readable name.
- `status`: `pass`, `warn`, `fail` or `unknown`.
- `severity`: how serious the issue is when it applies.
- `summary`: one sentence describing what was observed.
- `evidence`: the observed values, such as a header value, certificate expiry date, DNS record or file path with a masked secret.
- `fix`: the concrete change that resolves the finding, or `null` when there is nothing to fix.

Secrets found in codebase scans are masked in evidence. Full secret values are never printed, stored or sent to an AI provider.

## How to prioritise fixes

1. **Fix failed critical and high checks.** They affect the most and often have small fixes, such as adding HSTS or a `Content-Security-Policy` header.
2. **Fix warnings with clear evidence.** A permissive CORS policy or a weak cookie attribute is quick to tighten.
3. **Re-scan after changes.** Scores move when a check changes status. Keep the previous report for comparison.
4. **Review unknown checks manually.** A timeout or a CT-log gap can hide a real issue. Confirm on the server if it matters.
5. **For codebases, rotate before you clean.** If a live credential was committed, revoke and rotate it first. Removing it from the latest commit is not enough if it also sits in git history.

## Where reports are stored

Verified website reports are saved to the signed-in account and listed in the [dashboard](https://kernscan.in/dashboard). The last 10 scans appear there. The API returns the list under `scans` for `GET /api/auth?action=me`.

Codebase scans are different: source files never leave your machine, and the full result exists only in your terminal or CI output unless your pipeline stores the `--json` output itself. kernscan stores only the quota usage for `codebase:<your email>`.

## Next steps

- [Checks reference](/checks): every website and codebase rule with weights.
- [Website scans](/guide/website-scans): when to use Premium or Deep.
- [Codebase scans](/guide/codebase-scans): tiers, ignores and AI triage.
- [Troubleshooting](/guide/troubleshooting): what to do when a check errors.
