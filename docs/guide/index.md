---
title: Guides
description: "Task guides for kernscan: scan a website, read the results, scan a codebase, use the CLI, automate scans in CI, triage findings with AI and fix common problems."
---

# Guides

Short, task-led walkthroughs for using kernscan. Start with what you want to do, then follow the links for exact rules and responses.

<div class="ks-index-grid">
  <a class="ks-index-card" href="/guide/what-is-kernscan">
    <span class="ks-index-eyebrow">Start here</span>
    <strong>What is kernscan?</strong>
    <span>What gets checked, what the results mean, and what kernscan deliberately does not do.</span>
  </a>
  <a class="ks-index-card" href="/guide/quickstart">
    <span class="ks-index-eyebrow">5 minutes</span>
    <strong>Quickstart</strong>
    <span>Scan a website in the browser, from npm or PyPI, or with the HTTP API.</span>
  </a>
  <a class="ks-index-card" href="/guide/how-it-works">
    <span class="ks-index-eyebrow">Website scans</span>
    <strong>How a scan works</strong>
    <span>Target validation, checks and deadlines, scoring, email verification, limits and storage.</span>
  </a>
  <a class="ks-index-card" href="/guide/website-scans">
    <span class="ks-index-eyebrow">Website scans</span>
    <strong>Website scans</strong>
    <span>Standard, Premium and Deep: what each tier checks and when to use it.</span>
  </a>
  <a class="ks-index-card" href="/guide/reading-a-scan">
    <span class="ks-index-eyebrow">Results</span>
    <strong>Reading a scan</strong>
    <span>Preview versus full report, scores and grades, statuses, evidence and fix order.</span>
  </a>
  <a class="ks-index-card" href="/guide/codebase-scans">
    <span class="ks-index-eyebrow">Codebase scans</span>
    <strong>Codebase scans</strong>
    <span>Scan a repository for leaked credentials, dangerous patterns, dependency issues, git history and infrastructure risks.</span>
  </a>
  <a class="ks-index-card" href="/guide/ai-triage">
    <span class="ks-index-eyebrow">Optional</span>
    <strong>AI triage</strong>
    <span>Add an advisory, second-opinion review of findings with OpenAI-compatible endpoints or Cloudflare Workers AI.</span>
  </a>
  <a class="ks-index-card" href="/guide/ci-and-automation">
    <span class="ks-index-eyebrow">Automation</span>
    <strong>CI and automation</strong>
    <span>Use exit codes, JSON output and the API in pipelines without breaking on noisy warnings.</span>
  </a>
  <a class="ks-index-card" href="/guide/accounts">
    <span class="ks-index-eyebrow">Account</span>
    <strong>Accounts and sign-in</strong>
    <span>Password and one-time-code sign-in, saved scans, plans and the weekly advanced-scan allowance.</span>
  </a>
  <a class="ks-index-card" href="/guide/troubleshooting">
    <span class="ks-index-eyebrow">Help</span>
    <strong>Troubleshooting</strong>
    <span>Common errors from the scanner, CLI, payments and email delivery, and what to do next.</span>
  </a>
</div>

## Reference

- [Checks reference](/checks): every rule, what it looks for and how scoring works.
- [Plans and limits](/plans): prices and weekly allowances.
- [CLI reference](/cli/): commands, flags and library usage for Node and Python.
- [API reference](/api/): endpoints, request bodies, responses and errors.
- [Security and privacy](/security): how targets are validated, what data is stored and what leaves the server.
