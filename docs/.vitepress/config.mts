import { defineConfig } from "vitepress";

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
      { text: "What is kernscan?", link: "/guide/what-is-kernscan" },
      { text: "How a scan works", link: "/guide/how-it-works" },
      { text: "Accounts & sign-in", link: "/guide/accounts" },
    ],
  },
  {
    text: "Scanning",
    items: [
      { text: "Website scans", link: "/guide/website-scans" },
      { text: "Codebase scans", link: "/guide/codebase-scans" },
      { text: "Scores & grades", link: "/checks#scores-grades" },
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
    text: "Reference",
    items: [
      { text: "Plans & limits", link: "/plans" },
      { text: "Checks reference", link: "/checks" },
      { text: "Codebase scans", link: "/guide/codebase-scans" },
    ],
  },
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
      { text: "Plans & limits", link: "/plans" },
      { text: "Checks reference", link: "/checks" },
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
    // One dark terminal palette for code blocks in both themes.
    theme: "github-dark",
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
  ],
  themeConfig: {
    logo: "/brand/kernscan-mark.svg",
    siteTitle: "kernscan docs",
    nav: [
      { text: "Guide", link: "/guide/what-is-kernscan", activeMatch: "/guide/" },
      { text: "CLI", link: "/cli/", activeMatch: "/cli/" },
      { text: "API", link: "/api/", activeMatch: "/api/" },
      { text: "Plans", link: "/plans" },
      {
        text: "More",
        items: [
          { text: "Checks reference", link: "/checks" },
          { text: "Security & privacy", link: "/security" },
          { text: "Changelog", link: "/changelog" },
          { text: "FAQ", link: "/faq" },
          { text: "Open kernscan.in ↗", link: "https://kernscan.in" },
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
