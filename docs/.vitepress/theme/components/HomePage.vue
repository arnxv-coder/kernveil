<script setup>
import { ref, computed, onBeforeUnmount } from "vue";
import AgentPrompt from "./AgentPrompt.vue";

const tabs = [
  {
    id: "node",
    label: "Node.js",
    kicker: "npm · Node 18+",
    title: "One command, no install",
    blurb:
      "The Node package has zero runtime dependencies and runs website scans locally. Codebase scans ask the server for one weekly quota slot, then scan your files on your machine.",
    steps: [
      { label: "Scan a website", code: "npx kernscan example.com --deep" },
      {
        label: "Scan a codebase (sign in once)",
        code: "npx kernscan login\nnpx kernscan scan ./my-app deep",
      },
    ],
    href: "/cli/node",
    link: "Node package docs",
  },
  {
    id: "python",
    label: "Python",
    kicker: "PyPI · Python 3.10+",
    title: "The same checks in Python",
    blurb:
      "Install the Python package for the same website and codebase checks, or call scan() and code_scan() from your own scripts. python -m kernscan works too.",
    steps: [
      { label: "Install", code: "pip install kernscan" },
      { label: "Scan a website", code: "kernscan example.com --deep" },
      {
        label: "Scan a codebase (sign in once)",
        code: "kernscan login\nkernscan scan ./my-app deep",
      },
    ],
    href: "/cli/python",
    link: "Python package docs",
  },
  {
    id: "api",
    label: "HTTP API",
    kicker: "REST · JSON",
    title: "Build it into your own stack",
    blurb:
      "The same endpoints power kernscan.in and both CLIs. Start a scan with one POST, verify an email to receive the full report, and read account quota with a session token.",
    steps: [
      {
        label: "Start a premium scan",
        code: "curl -s https://kernscan.in/api/scan \\\n  -H 'content-type: application/json' \\\n  -d '{\"host\":\"example.com\",\"depth\":\"premium\"}'",
      },
      {
        label: "Check a domain from the shell",
        code: "kernscan example.com --json",
      },
    ],
    href: "/api/",
    link: "HTTP API reference",
  },
];

const activeId = ref("node");
const activeTab = computed(() => tabs.find((tab) => tab.id === activeId.value) || tabs[0]);
const copied = ref(false);
const status = ref("");
let copyTimer = 0;

async function copyActive() {
  const text = activeTab.value.steps.map((step) => step.code).join("\n");
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) throw new Error("Copy failed");
    }
    copied.value = true;
    status.value = `${activeTab.value.label} quickstart copied`;
  } catch {
    copied.value = false;
    status.value = "Could not copy automatically. Select the commands and copy them.";
  }
  window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => {
    copied.value = false;
    status.value = "";
  }, 2200);
}

function selectTab(id) {
  activeId.value = id;
  copied.value = false;
}

function onTabKey(event, index) {
  const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  const count = tabs.length;
  let next = index;
  if (event.key === "ArrowRight") next = (index + 1) % count;
  if (event.key === "ArrowLeft") next = (index - 1 + count) % count;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = count - 1;
  selectTab(tabs[next].id);
  const buttons = event.currentTarget.parentElement.querySelectorAll("[role=tab]");
  if (buttons[next]) buttons[next].focus();
}

onBeforeUnmount(() => window.clearTimeout(copyTimer));

const tasks = [
  {
    num: "01",
    title: "Scan a website",
    desc: "Run free standard checks, read the gated preview, then unlock the full report with an email code.",
    href: "/guide/website-scans",
    link: "Website scans",
    icon: "globe",
  },
  {
    num: "02",
    title: "Scan a codebase",
    desc: "Find leaked credentials, dangerous patterns, dependency advisories and infrastructure mistakes before you push.",
    href: "/guide/codebase-scans",
    link: "Codebase scans",
    icon: "code",
  },
  {
    num: "03",
    title: "Use the CLI",
    desc: "Install the Node or Python package, sign in once, and add --ci to fail builds when findings appear.",
    href: "/cli/",
    link: "Command line",
    icon: "terminal",
  },
  {
    num: "04",
    title: "Build with the API",
    desc: "Call the same scan, verification, account and quota endpoints that power the web app and CLIs.",
    href: "/api/",
    link: "HTTP API",
    icon: "api",
  },
];

const explore = [
  {
    title: "Guides",
    links: [
      { text: "What is kernscan?", desc: "What it checks and what it never claims to do.", href: "/guide/what-is-kernscan" },
      { text: "Quickstart", desc: "One website scan and one codebase scan in five minutes.", href: "/guide/quickstart" },
      { text: "How a scan works", desc: "Validation, deadlines, scoring and rate limits.", href: "/guide/how-it-works" },
      { text: "Reading a scan", desc: "Statuses, evidence, fixes and priorities.", href: "/guide/reading-a-scan" },
      { text: "Accounts & sign-in", desc: "Password or one-time email code, sessions and tokens.", href: "/guide/accounts" },
      { text: "AI triage", desc: "Optional second opinion from your own model.", href: "/guide/ai-triage" },
      { text: "Troubleshooting", desc: "Fix the most common scan and sign-in errors.", href: "/guide/troubleshooting" },
    ],
  },
  {
    title: "CLI & automation",
    links: [
      { text: "Command line overview", desc: "Which package to pick and every flag.", href: "/cli/" },
      { text: "Node package", desc: "npm, programmatic API and exports.", href: "/cli/node" },
      { text: "Python package", desc: "PyPI, programmatic API and module entry.", href: "/cli/python" },
      { text: "Login & quota", desc: "How weekly advanced scans are counted.", href: "/cli/account" },
      { text: "CI & automation", desc: "Use --json and --ci in pipelines.", href: "/guide/ci-and-automation" },
    ],
  },
  {
    title: "HTTP API",
    links: [
      { text: "API overview", desc: "Base URL, auth, headers and endpoints.", href: "/api/" },
      { text: "POST /api/scan", desc: "Website scans, previews and reports.", href: "/api/scan" },
      { text: "POST /api/verify", desc: "One-time email code gate.", href: "/api/verify" },
      { text: "Accounts", desc: "Register, login, me and logout.", href: "/api/auth" },
      { text: "Quota & checkout", desc: "Advanced scans and Razorpay payments.", href: "/api/quota" },
      { text: "Errors & rate limits", desc: "Codes, statuses and retry headers.", href: "/api/errors" },
    ],
  },
  {
    title: "Reference",
    links: [
      { text: "Checks reference", desc: "Every website and codebase rule.", href: "/checks" },
      { text: "Plans & limits", desc: "Free, Essential, Premium and Elite.", href: "/plans" },
      { text: "Security & privacy", desc: "What leaves your machine and what does not.", href: "/security" },
      { text: "FAQ", desc: "Short answers to the usual questions.", href: "/faq" },
      { text: "Changelog", desc: "What changed, newest first.", href: "/changelog" },
    ],
  },
];
</script>

<template>
  <main class="ks-home">
    <section class="ks-home-hero">
      <div class="ks-home-wrap ks-hero-grid">
        <div class="ks-hero-copy">
          <p class="ks-eyebrow"><span class="ks-eyebrow-dot" aria-hidden="true"></span>kernscan documentation</p>
          <h1 class="ks-hero-title">
            Scan it.<br />Read it.<br /><span class="ks-accent">Fix it.</span>
          </h1>
          <p class="ks-hero-lead">
            Plain-language guides for website checks, codebase scans, the Node and Python CLIs, and
            the HTTP API behind kernscan.in. Every finding comes with evidence and a concrete fix.
          </p>
          <div class="ks-hero-actions">
            <a class="ks-btn ks-btn-primary" href="https://kernscan.in">
              Scan a website
              <svg aria-hidden="true" viewBox="0 0 16 16" width="15" height="15"><path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>
            </a>
            <a class="ks-btn ks-btn-ghost" href="/guide/quickstart">Quickstart guide</a>
            <a class="ks-btn ks-btn-quiet" href="/cli/">CLI reference</a>
          </div>
          <p class="ks-hero-note mono">11 standard checks free · no account needed · Node &amp; Python packages</p>
        </div>

        <aside class="ks-report" aria-label="Sample kernscan report for example.com">
          <div class="ks-report-bar">
            <span class="ks-report-dots" aria-hidden="true"><i></i><i></i><i></i></span>
            <span class="ks-report-host">example.com</span>
            <span class="ks-report-tag">SAMPLE REPORT</span>
          </div>
          <div class="ks-report-body">
            <div class="ks-report-score">
              <div class="ks-ring" aria-hidden="true">
                <svg viewBox="0 0 76 76">
                  <circle class="ks-ring-track" cx="38" cy="38" r="31" pathLength="100" />
                  <circle class="ks-ring-value" cx="38" cy="38" r="31" pathLength="100" stroke-dasharray="82 100" />
                </svg>
                <span class="ks-ring-num">82</span>
              </div>
              <div>
                <p class="ks-report-kicker mono">PREMIUM SCAN · 14 CHECKS · GRADE B</p>
                <p class="ks-report-verdict">Good baseline. Two issues worth fixing first.</p>
              </div>
            </div>
            <ul class="ks-report-list">
              <li class="is-fail">
                <span class="ks-status-dot" aria-hidden="true"></span>
                <div><strong>Exposed file: /.env</strong><span>Returned 200 OK publicly</span></div>
                <span class="ks-pill">FAIL</span>
              </li>
              <li class="is-warn">
                <span class="ks-status-dot" aria-hidden="true"></span>
                <div><strong>Content-Security-Policy</strong><span>No policy header found</span></div>
                <span class="ks-pill">WARN</span>
              </li>
              <li class="is-pass">
                <span class="ks-status-dot" aria-hidden="true"></span>
                <div><strong>HTTPS &amp; HSTS</strong><span>Enforced, redirects to HTTPS</span></div>
                <span class="ks-pill">PASS</span>
              </li>
            </ul>
          </div>
          <div class="ks-report-foot">
            <code><span class="ks-prompt" aria-hidden="true">$ </span>npx kernscan example.com --premium</code>
            <span class="ks-report-time">3.1s</span>
          </div>
        </aside>
      </div>
    </section>

    <section class="ks-section" aria-labelledby="ks-start-title">
      <div class="ks-home-wrap">
        <div class="ks-section-head">
          <div>
            <p class="ks-eyebrow">Start here</p>
            <h2 id="ks-start-title" class="ks-section-title">What do you want to check?</h2>
          </div>
          <p class="ks-section-sub">Pick a task. Each guide starts with the fastest path and links to the full reference underneath.</p>
        </div>
        <div class="ks-task-grid">
          <a v-for="task in tasks" :key="task.num" class="ks-task-card" :href="task.href">
            <div class="ks-task-top">
              <span class="ks-task-icon" aria-hidden="true">
                <svg v-if="task.icon === 'globe'" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 4 5.4 4 8.5s-1.4 6.1-4 8.5c-2.6-2.4-4-5.4-4-8.5s1.4-6.1 4-8.5Z"/></svg>
                <svg v-else-if="task.icon === 'code'" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5l-3 14"/></svg>
                <svg v-else-if="task.icon === 'terminal'" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m7.5 9 3 3-3 3M12.5 15h4"/></svg>
                <svg v-else viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 4.5H5.5A1.5 1.5 0 0 0 4 6v3M16 4.5h2.5A1.5 1.5 0 0 1 20 6v3M8 19.5H5.5A1.5 1.5 0 0 1 4 18v-3M16 19.5h2.5A1.5 1.5 0 0 0 20 18v-3"/><path d="m9 10-2 2 2 2M15 10l2 2-2 2M13 9l-2 6"/></svg>
              </span>
              <span class="ks-task-num" aria-hidden="true">{{ task.num }}</span>
            </div>
            <h3>{{ task.title }}</h3>
            <p>{{ task.desc }}</p>
            <span class="ks-task-link">{{ task.link }} <span aria-hidden="true">→</span></span>
          </a>
        </div>
      </div>
    </section>

    <section class="ks-section ks-section-tight" aria-labelledby="ks-quick-title">
      <div class="ks-home-wrap">
        <div class="ks-section-head">
          <div>
            <p class="ks-eyebrow">Quickstart</p>
            <h2 id="ks-quick-title" class="ks-section-title">Three ways to run your first scan.</h2>
          </div>
          <p class="ks-section-sub">Website scans from the CLI run locally and need no account. Codebase scans need a signed-in account and use one weekly advanced scan.</p>
        </div>
        <div class="ks-tabs-card">
          <div class="ks-tabs-bar">
            <div class="ks-tabs" role="tablist" aria-label="Quickstart language">
              <button
                v-for="(tab, i) in tabs"
                :key="tab.id"
                type="button"
                role="tab"
                class="ks-tab"
                :class="{ 'is-active': tab.id === activeId }"
                :id="`ks-tab-${tab.id}`"
                :aria-selected="tab.id === activeId"
                :aria-controls="`ks-panel-${tab.id}`"
                :tabindex="tab.id === activeId ? 0 : -1"
                @click="selectTab(tab.id)"
                @keydown="onTabKey($event, i)"
              >
                {{ tab.label }}
              </button>
            </div>
            <button type="button" class="ks-copy-btn" :data-copied="copied" @click="copyActive">
              <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-5a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h2"/></svg>
              {{ copied ? "Copied" : "Copy commands" }}
            </button>
          </div>
          <div class="ks-tabs-body">
            <div class="ks-tab-info">
              <p class="ks-tab-kicker mono">{{ activeTab.kicker }}</p>
              <h3 class="ks-tab-title">{{ activeTab.title }}</h3>
              <p class="ks-tab-blurb">{{ activeTab.blurb }}</p>
              <a class="ks-text-link" :href="activeTab.href">{{ activeTab.link }} <span aria-hidden="true">→</span></a>
            </div>
            <div
              class="ks-tab-panel"
              role="tabpanel"
              :id="`ks-panel-${activeTab.id}`"
              :aria-labelledby="`ks-tab-${activeTab.id}`"
            >
              <div v-for="step in activeTab.steps" :key="step.label" class="ks-step">
                <span class="ks-step-label">{{ step.label }}</span>
                <pre class="ks-step-code"><code><span v-for="(line, li) in step.code.split('\n')" :key="li" class="ks-code-line"><span class="ks-prompt" aria-hidden="true">$ </span>{{ line }}</span></code></pre>
              </div>
            </div>
          </div>
          <span class="sr-only" role="status" aria-live="polite">{{ status }}</span>
        </div>
      </div>
    </section>

    <section class="ks-section ks-section-tight" aria-labelledby="ks-explore-title">
      <div class="ks-home-wrap">
        <div class="ks-section-head">
          <div>
            <p class="ks-eyebrow">Explore</p>
            <h2 id="ks-explore-title" class="ks-section-title">The whole documentation, mapped.</h2>
          </div>
          <p class="ks-section-sub">Use the search bar (<kbd>Ctrl</kbd> <kbd>K</kbd>) or browse by area. Every page is short, example-led and kept current with the code.</p>
        </div>
        <div class="ks-explore-grid">
          <nav v-for="group in explore" :key="group.title" class="ks-explore-col" :aria-label="`${group.title} documentation`">
            <h3 class="ks-explore-title mono">{{ group.title }}</h3>
            <ul class="ks-explore-list">
              <li v-for="link in group.links" :key="link.href">
                <a :href="link.href">
                  <span class="ks-explore-text">{{ link.text }}</span>
                  <span class="ks-explore-desc">{{ link.desc }}</span>
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </section>

    <section class="ks-section ks-section-tight" aria-labelledby="ks-ai-title">
      <div class="ks-home-wrap">
        <div class="ks-ai-panel">
          <div class="ks-ai-copy">
            <p class="ks-eyebrow">AI-ready docs</p>
            <h2 id="ks-ai-title" class="ks-section-title">Point your coding agent at the docs.</h2>
            <p class="ks-ai-lead">
              Every page is available as clean Markdown at the same path with <code>.md</code> on the end,
              and <code>llms.txt</code> lists everything in one file. Use the Copy page button on any guide,
              or hand your agent the prompt below.
            </p>
            <div class="ks-ai-actions">
              <AgentPrompt />
              <a class="ks-btn ks-btn-ghost" href="/llms.txt">Open llms.txt</a>
              <a class="ks-btn ks-btn-quiet" href="/llms-full.txt">llms-full.txt</a>
            </div>
          </div>
          <div class="ks-ai-files" aria-label="Machine-readable endpoints">
            <div class="ks-ai-file">
              <span class="ks-ai-path mono">/llms.txt</span>
              <span class="ks-ai-desc">Index of every page, sized for context windows.</span>
            </div>
            <div class="ks-ai-file">
              <span class="ks-ai-path mono">/llms-full.txt</span>
              <span class="ks-ai-desc">The complete documentation in one Markdown file.</span>
            </div>
            <div class="ks-ai-file">
              <span class="ks-ai-path mono">/guide/quickstart.md</span>
              <span class="ks-ai-desc">Any page as raw Markdown, frontmatter stripped.</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="ks-cta" aria-labelledby="ks-cta-title">
      <div class="ks-home-wrap ks-cta-inner">
        <div>
          <p class="ks-eyebrow">Run a scan</p>
          <h2 id="ks-cta-title" class="ks-section-title">Your website might have a weak spot.</h2>
          <p class="ks-section-sub">Find it first. 11 standard checks are free, with no account needed.</p>
        </div>
        <div class="ks-cta-actions">
          <a class="ks-btn ks-btn-primary" href="https://kernscan.in">
            Open kernscan.in
            <svg aria-hidden="true" viewBox="0 0 16 16" width="15" height="15"><path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>
          </a>
          <a class="ks-btn ks-btn-ghost" href="/cli/">Install the CLI</a>
        </div>
      </div>
    </section>
  </main>
</template>
