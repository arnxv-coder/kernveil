import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitepress";
import { buildMarkdownExports } from "../scripts/export-md.mjs";

const DOCS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Dev-server middleware so "Copy page" and /llms.txt work while running
// `npm run dev`. The production build ships real files via export-md.mjs.
function markdownExportPlugin() {
  let cache = null;
  return {
    name: "kernscan-markdown-export",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url || "").split("?")[0]);
        if (!url.endsWith(".md") && url !== "/llms.txt" && url !== "/llms-full.txt") {
          return next();
        }
        if (!cache) cache = buildMarkdownExports(DOCS_ROOT);
        const rel = url.replace(/^\/+/, "");
        const content = cache.get(rel);
        if (!content) return next();
        res.statusCode = 200;
        res.setHeader("content-type", url.endsWith(".txt") ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8");
        res.end(content);
      });
    },
  };
}

const REFERENCE_SIDEBAR = [
  {
    text: "Reference",
    items: [
      { text: "Checks reference", link: "/checks" },
      { text: "Plans & limits", link: "/plans" },
      { text: "Security & privacy", link: "/security" },
      { text: "FAQ", link: "/faq" },
      { text: "Changelog", link: "/changelog" },
    ],
  },
];

const GUIDE_SIDEBAR = [
  {
    text: "Introduction",
    items: [
      { text: "All guides", link: "/guide/" },
      { text: "What is kernscan?", link: "/guide/what-is-kernscan" },
      { text: "Quickstart", link: "/guide/quickstart" },
      { text: "How a scan works", link: "/guide/how-it-works" },
    ],
  },
  {
    text: "Website scans",
    items: [
      { text: "Website scans", link: "/guide/website-scans" },
      { text: "Reading a scan", link: "/guide/reading-a-scan" },
    ],
  },
  {
    text: "Codebase scans",
    items: [
      { text: "Codebase scans", link: "/guide/codebase-scans" },
      { text: "AI triage", link: "/guide/ai-triage" },
      { text: "CI & automation", link: "/guide/ci-and-automation" },
    ],
  },
  {
    text: "Account",
    items: [
      { text: "Accounts & sign-in", link: "/guide/accounts" },
      { text: "Troubleshooting", link: "/guide/troubleshooting" },
    ],
  },
  {
    text: "Use it from",
    items: [
      { text: "Command line", link: "/cli/" },
      { text: "HTTP API", link: "/api/" },
    ],
  },
  ...REFERENCE_SIDEBAR,
];

const CLI_SIDEBAR = [
  {
    text: "Command line",
    items: [
      { text: "Overview", link: "/cli/" },
      { text: "Node package (npm)", link: "/cli/node" },
      { text: "Python package (PyPI)", link: "/cli/python" },
      { text: "Login & quota", link: "/cli/account" },
    ],
  },
  {
    text: "Guides",
    items: [
      { text: "Quickstart", link: "/guide/quickstart" },
      { text: "AI triage", link: "/guide/ai-triage" },
      { text: "CI & automation", link: "/guide/ci-and-automation" },
    ],
  },
  ...REFERENCE_SIDEBAR,
];

const API_SIDEBAR = [
  {
    text: "HTTP API",
    items: [
      { text: "Overview", link: "/api/" },
      { text: "POST /api/scan", link: "/api/scan" },
      { text: "POST /api/verify", link: "/api/verify" },
      { text: "Accounts — /api/auth", link: "/api/auth" },
      { text: "Quota — /api/quota", link: "/api/quota" },
      { text: "Checkout — /api/checkout", link: "/api/checkout" },
      { text: "Webhook — /api/razorpay-webhook", link: "/api/webhook" },
      { text: "Health — /api/health", link: "/api/health" },
      { text: "Errors & rate limits", link: "/api/errors" },
    ],
  },
  {
    text: "Reference",
    items: [
      { text: "Checks reference", link: "/checks" },
      { text: "Plans & limits", link: "/plans" },
      { text: "Security & privacy", link: "/security" },
    ],
  },
];

export default defineConfig({
  lang: "en-US",
  title: "kernscan docs",
  description:
    "Documentation for kernscan: website and codebase security scans, the Node and Python CLI packages, the HTTP API, plans, checks and troubleshooting.",
  cleanUrls: true,
  appearance: "dark",
  markdown: {
    theme: "github-dark",
  },
  vite: {
    plugins: [markdownExportPlugin()],
  },
  sitemap: {
    hostname: "https://docs.kernscan.in",
  },
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: "/brand/kernscan-mark.svg" }],
    ["link", { rel: "apple-touch-icon", href: "/apple-touch-icon.png" }],
    ["meta", { name: "theme-color", content: "#0a0a0b" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: "kernscan docs" }],
    ["meta", { property: "og:image", content: "https://docs.kernscan.in/og.png" }],
    ["meta", { property: "og:image:width", content: "1200" }],
    ["meta", { property: "og:image:height", content: "630" }],
    [
      "meta",
      {
        property: "og:image:alt",
        content: "kernscan documentation — website and codebase security scans",
      },
    ],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ["link", { rel: "alternate", type: "text/markdown", href: "/llms.txt", title: "llms.txt" }],
  ],
  themeConfig: {
    logo: "/brand/kernscan-mark.svg",
    siteTitle: "kernscan docs",
    nav: [
      { text: "Guide", link: "/guide/", activeMatch: "/guide/" },
      { text: "CLI", link: "/cli/", activeMatch: "/cli/" },
      { text: "API", link: "/api/", activeMatch: "/api/" },
      {
        text: "Reference",
        activeMatch: "/(checks|plans|security|faq|changelog)",
        items: [
          { text: "Checks reference", link: "/checks" },
          { text: "Plans & limits", link: "/plans" },
          { text: "Security & privacy", link: "/security" },
          { text: "Changelog", link: "/changelog" },
          { text: "FAQ", link: "/faq" },
        ],
      },
      {
        text: "AI-ready",
        items: [
          { text: "llms.txt", link: "/llms.txt" },
          { text: "llms-full.txt", link: "/llms-full.txt" },
          { text: "Quickstart", link: "/guide/quickstart" },
        ],
      },
    ],
    sidebar: {
      "/guide/": GUIDE_SIDEBAR,
      "/cli/": CLI_SIDEBAR,
      "/api/": API_SIDEBAR,
      "/checks": REFERENCE_SIDEBAR,
      "/plans": REFERENCE_SIDEBAR,
      "/security": REFERENCE_SIDEBAR,
      "/faq": REFERENCE_SIDEBAR,
      "/changelog": REFERENCE_SIDEBAR,
    },
    search: {
      provider: "local",
    },
    outline: {
      level: [2, 3],
      label: "On this page",
    },
    docFooter: {
      prev: "Previous page",
      next: "Next page",
    },
    editLink: {
      pattern: "https://github.com/arnxv-coder/kernveil/edit/main/docs/:path",
      text: "Edit this page on GitHub",
    },
    lastUpdated: {
      text: "Last updated",
      formatOptions: { dateStyle: "medium", timeStyle: "short" },
    },
    footer: {
      message:
        "kernscan is a security scanner, not a penetration test. Only scan domains and codebases you are authorised to test.",
      copyright: "© 2026 kernscan",
    },
    socialLinks: [
      { icon: "github", link: "https://github.com/arnxv-coder/kernveil" },
    ],
  },
});
