// Exports every documentation page as clean Markdown plus llms.txt and
// llms-full.txt. Run after `vitepress build` (see package.json build script)
// and reuse the same index from the dev server middleware in config.mts.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function stripFrontmatter(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trimStart();
}

function readFrontmatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (!m) continue;
    meta[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return meta;
}

function routeFor(relPath) {
  const noExt = relPath.replace(/\.md$/, "");
  if (noExt === "index") return "/";
  if (noExt.endsWith("/index")) return `/${noExt.slice(0, -"/index".length)}/`;
  return `/${noExt}`;
}

function mdPathFor(route) {
  if (route === "/") return "/index.md";
  if (route.endsWith("/")) return `${route}index.md`;
  return `${route}.md`;
}

function firstHeading(body, fallback) {
  const match = body.match(/^#\s+(.+)$/m);
  if (!match) return fallback;
  return match[1].replace(/[`*_]/g, "").trim();
}

const SECTION_ORDER = [
  ["Start", ["index", "guide/index"]],
  ["Guides", ["guide/"]],
  ["Command line", ["cli/"]],
  ["HTTP API", ["api/"]],
  ["Reference", ["checks", "plans", "security", "faq", "changelog"]],
];

function sectionFor(rel) {
  if (rel === "index") return "Start";
  if (rel.startsWith("guide/")) return "Guides";
  if (rel.startsWith("cli/")) return "Command line";
  if (rel.startsWith("api/")) return "HTTP API";
  return "Reference";
}

export function collectMarkdown(docsRoot) {
  const pages = [];
  const walk = (dir, prefix = "") => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "public" || entry.name === "scripts") {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, prefix ? `${prefix}${entry.name}/` : `${entry.name}/`);
      } else if (entry.name.endsWith(".md")) {
        const rel = `${prefix}${entry.name}`;
        const raw = fs.readFileSync(full, "utf8");
        const meta = readFrontmatter(raw);
        const body = stripFrontmatter(raw).trimEnd();
        pages.push({
          rel,
          route: routeFor(rel),
          title: meta.title || firstHeading(body, rel),
          description: meta.description || "",
          body,
        });
      }
    }
  };
  walk(docsRoot);
  const order = SECTION_ORDER.flatMap(([, keys]) => keys);
  const rank = (rel) => {
    for (let i = 0; i < order.length; i++) {
      const key = order[i];
      if (rel === key || rel === `${key}.md`) return i;
      if (key.endsWith("/") && rel.startsWith(key)) return i;
    }
    return 1000;
  };
  pages.sort((a, b) => rank(a.rel) - rank(b.rel) || a.route.localeCompare(b.route));
  return pages;
}

export function buildMarkdownExports(docsRoot, siteUrl = "https://docs.kernscan.in") {
  const pages = collectMarkdown(docsRoot);
  const files = new Map();

  for (const page of pages) {
    files.set(page.rel.replace(/\.md$/, ".md"), `${page.body}\n`);
  }

  const lines = [
    "# kernscan docs",
    "",
    "> Documentation for kernscan: website and codebase security scans, the Node and Python CLIs, the HTTP API, plans, checks and troubleshooting.",
    "",
    "Every page is also available as raw Markdown at the same path with `.md` appended (for example `/guide/quickstart.md`). This file lists the canonical pages; `llms-full.txt` contains all of them in one document.",
    "",
  ];

  let current = "";
  for (const page of pages) {
    const section = sectionFor(page.rel);
    if (section !== current) {
      if (current) lines.push("");
      lines.push(`## ${section}`, "");
      current = section;
    }
    const desc = page.description ? `: ${page.description}` : "";
    const mdUrl = `${siteUrl}${mdPathFor(page.route)}`;
    lines.push(`- [${page.title}](${siteUrl}${page.route}) ([Markdown](${mdUrl}))${desc}`);
  }
  const llms = `${lines.join("\n")}\n`;
  files.set("llms.txt", llms);

  const full = [
    "# kernscan docs — full text",
    "",
    "> Complete kernscan documentation in one Markdown file. Canonical pages: https://docs.kernscan.in",
    "",
    ...pages.map(
      (page) =>
        `---\n\nSource: ${siteUrl}${page.route}\n\n${page.body}\n`
    ),
  ].join("\n");
  files.set("llms-full.txt", `${full}\n`);

  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const dist = path.join(docsRoot, ".vitepress", "dist");
  if (!fs.existsSync(dist)) {
    console.error("export-md: run `vitepress build` first (missing .vitepress/dist).");
    process.exit(1);
  }
  const files = buildMarkdownExports(docsRoot);
  let pages = 0;
  for (const [rel, content] of files) {
    const target = path.join(dist, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
    if (!rel.startsWith("llms")) pages += 1;
  }
  console.log(`export-md: wrote ${pages} Markdown pages + llms.txt + llms-full.txt into ${path.relative(docsRoot, dist)}`);
}
