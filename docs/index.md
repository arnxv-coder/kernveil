---
layout: home

hero:
  name: "kernscan docs"
  text: "See what your site exposes."
  tagline: "Website and codebase security scans in plain language: what was found, what it means, and what to fix first. Use it on kernscan.in, from your terminal, or through the API."
  image:
    src: /brand/kernscan-mark.svg
    alt: "kernscan mark"
  actions:
    - theme: brand
      text: Get started
      link: /guide/what-is-kernscan
    - theme: alt
      text: CLI quick start
      link: /cli/
    - theme: alt
      text: Open kernscan.in
      link: https://kernscan.in

features:
  - title: Website scans
    details: HTTPS enforcement, TLS certificate, security headers, SPF/DKIM/DMARC, DNSSEC, CAA, MX, security.txt and exposed files. Premium and Deep add CORS, cookies, CSP quality, redirect chain, HTTP methods and scoped subdomain discovery.
  - title: Codebase scans
    details: Scan a folder on your machine for leaked credentials, gitignore gaps, dangerous patterns, dependency advisories, git history, infrastructure files and Cloudflare Workers configuration. Source files never leave your machine; the CLI only asks the server for a quota slot before scanning. Optional AI triage sends finding metadata, never full source excerpts.
  - title: Node and Python CLIs
    details: One command to scan a website, one command to scan a repository. Install from npm or PyPI, sign in once, and use your plan's weekly advanced-scan allowance for codebase scans.
  - title: HTTP API
    details: The same endpoints power the website, the CLIs and your own automation. Scan a host, verify an email to unlock a full report, check account status, read weekly quota and verify payments.
  - title: Honest results
    details: Every check reports pass, warn, fail or unknown with evidence and a concrete fix. The score maps directly to what failed. The scanner never claims to be a penetration test.
  - title: Private by default
    details: Website scans use public DNS, TLS and HTTP responses. SSRF guards block private and loopback addresses. Report emails are only sent to an address that entered a valid one-time code.
---

<div class="ks-quick">
  <div class="container">
    <div class="ks-quick-card">
      <div class="ks-quick-copy">
        <p class="ks-quick-eyebrow">Quick start</p>
        <h2 class="ks-quick-title">Scan a site, or a codebase, from your terminal.</h2>
        <p>No account is needed for a local website scan. Website Premium/Deep scans in the web app and codebase scans from the CLI use your weekly plan allowance.</p>
        <div class="ks-quick-links">
          <a href="/cli/node">Node package docs &rarr;</a>
          <a href="/cli/python">Python package docs &rarr;</a>
          <a href="/api/">HTTP API &rarr;</a>
        </div>
      </div>
      <div class="ks-quick-term" aria-label="Quick start commands">
        <div class="ks-term-block">
          <span class="ks-term-num">01</span>
          <div class="ks-term-body">
            <span class="ks-term-label">Scan a website with npx</span>
            <code class="ks-term-cmd"><span class="p">$</span> npx kernscan example.com --deep</code>
          </div>
        </div>
        <div class="ks-term-block">
          <span class="ks-term-num">02</span>
          <div class="ks-term-body">
            <span class="ks-term-label">Install the Python package</span>
            <code class="ks-term-cmd"><span class="p">$</span> pip install kernscan</code>
          </div>
        </div>
        <div class="ks-term-block">
          <span class="ks-term-num">03</span>
          <div class="ks-term-body">
            <span class="ks-term-label">Sign in and scan a repository</span>
            <code class="ks-term-cmd"><span class="p">$</span> kernscan login
<span class="p">$</span> kernscan scan ./my-app deep</code>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
