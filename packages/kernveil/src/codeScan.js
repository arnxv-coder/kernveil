/* ============================================================
   Kernveil - codebase scan (standard tier)

   Runs entirely on your machine: files are read, never uploaded.

   The checks follow OWASP Top 10:2025 (A02 Security Misconfiguration,
   A03 Software Supply Chain Failures, A04 Cryptographic Failures,
   A05 Injection) and the OWASP Secrets Management guidance: match known
   credential formats first, then fall back to entropy for the rest,
   and never print a full secret in the report.

   Tiers: standard (this file) walks the working tree surface only.
   premium and deep (dependency audit, git history, infra files) come
   with the plan-gated tiers.
   ============================================================ */

import fs from "node:fs";
import path from "node:path";

const MAX_FILES = 5000;
const MAX_BYTES = 1024 * 1024;

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".nuxt", "out",
  "coverage", "vendor", ".cache", ".vercel", ".turbo", "target", "bin", "obj",
]);

const SKIP_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz",
  ".tar", ".woff", ".woff2", ".ttf", ".otf", ".mp4", ".mp3", ".mov", ".lockb",
]);

// Known credential formats. Ordered from most to least specific.
const FORMAT_PATTERNS = [
  { id: "private-key", label: "Private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { id: "aws-access-key", label: "AWS access key id", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "github-token", label: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { id: "github-pat", label: "GitHub fine-grained token", re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { id: "google-api-key", label: "Google API key", re: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
  { id: "stripe-live", label: "Stripe live secret key", re: /\bsk_live_[0-9A-Za-z]{24,}\b/ },
  { id: "slack-token", label: "Slack token", re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { id: "openai-key", label: "OpenAI-style API key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { id: "anthropic-key", label: "Anthropic API key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
];

// Generic `key = "value"` assignments, kept only when the value has enough
// entropy and does not look like a placeholder.
const ASSIGN_RE =
  /(?:api[_-]?key|apikey|secret|token|password|passwd|pwd|access[_-]?key|private[_-]?key|client[_-]?secret)\s*[:=]\s*['"`]([^'"`\s]{12,})['"`]/i;

const PLACEHOLDER = /^(?:your|xxx|changeme|placeholder|example|dummy|test|sample|<|\$\{|process\.env|os\.environ|redacted|todo)/i;

function shannon(s) {
  const freq = new Map();
  for (const ch of s) freq.set(ch, (freq.get(ch) || 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function isPlaceholder(value) {
  if (PLACEHOLDER.test(value)) return true;
  if (/^(.)\1+$/.test(value)) return true;
  return false;
}

function mask(value) {
  if (value.length <= 8) return "****";
  return value.slice(0, 4) + "*".repeat(Math.min(12, value.length - 4));
}

function walk(root) {
  const files = [];
  const queue = [root];
  while (queue.length && files.length < MAX_FILES) {
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) queue.push(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SKIP_EXT.has(ext)) continue;
        try {
          if (fs.statSync(full).size > MAX_BYTES) continue;
        } catch {
          continue;
        }
        files.push(full);
        if (files.length >= MAX_FILES) break;
      }
    }
  }
  return files;
}

function readTextable(file) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return null;
  }
  if (buf.subarray(0, 8192).includes(0)) return null; // binary
  return buf.toString("utf8");
}

function scanFile(file, rel) {
  const text = readTextable(file);
  if (text === null) return [];
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 4000) continue;
    for (const p of FORMAT_PATTERNS) {
      const m = line.match(p.re);
      if (m) {
        findings.push({
          rule: "secrets-in-files",
          severity: "high",
          file: rel,
          line: i + 1,
          message: p.label + " committed in a file",
          evidence: mask(m[0]),
        });
      }
    }
    const a = line.match(ASSIGN_RE);
    if (a) {
      const value = a[1];
      if (!isPlaceholder(value) && shannon(value) >= 3.2) {
        findings.push({
          rule: "generic-credentials",
          severity: "medium",
          file: rel,
          line: i + 1,
          message: "Credential-looking assignment with a high-entropy value",
          evidence: mask(value),
        });
      }
    }
  }
  return findings;
}

function envFindings(root, files, rels) {
  const findings = [];
  const gitignorePath = path.join(root, ".gitignore");
  let ignoresEnv = false;
  try {
    const gi = fs.readFileSync(gitignorePath, "utf8");
    ignoresEnv = /^\s*\.env(\b|$)/m.test(gi) || /^\s*\*\.env/m.test(gi);
  } catch {
    // no .gitignore at all
  }
  for (const rel of rels) {
    const base = path.basename(rel);
    if (!/^\.env(\.|$)/.test(base) || base === ".env.example" || base.endsWith(".sample")) continue;
    findings.push({
      rule: "env-files",
      severity: ignoresEnv ? "medium" : "high",
      file: rel,
      line: 1,
      message: ignoresEnv
        ? "Environment file present - keep it out of commits and shared folders"
        : "Environment file present and not covered by .gitignore",
      evidence: base,
    });
  }
  if (rels.some((r) => /^\.env(\.|$)/.test(path.basename(r))) && !ignoresEnv) {
    findings.push({
      rule: "gitignore-gaps",
      severity: "low",
      file: ".gitignore",
      line: 1,
      message: "Add .env to .gitignore so local secrets can never be committed by accident",
      evidence: ignoresEnv ? "" : "missing .env rule",
    });
  }
  return findings;
}

function configFindings(rels) {
  const findings = [];
  for (const rel of rels) {
    const base = path.basename(rel);
    if (base === ".npmrc" || base === ".netrc" || base === "id_rsa" || base === "id_ed25519" || base === ".pgpass") {
      findings.push({
        rule: "config-files",
        severity: "medium",
        file: rel,
        line: 1,
        message: "Credential-bearing config file inside the project",
        evidence: base,
      });
    }
  }
  return findings;
}

const RULES = [
  { id: "secrets-in-files", title: "Known credential formats", weight: 20 },
  { id: "generic-credentials", title: "Generic credential assignments", weight: 12 },
  { id: "env-files", title: "Environment files", weight: 16 },
  { id: "config-files", title: "Credential config files", weight: 10 },
  { id: "gitignore-gaps", title: "Version-control hygiene", weight: 6 },
];

export function codeScan(root) {
  const abs = path.resolve(root);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error("Not a directory: " + root);
  }
  const files = walk(abs);
  const rels = files.map((f) => path.relative(abs, f).split(path.sep).join("/"));

  const all = [];
  files.forEach((file, idx) => all.push(...scanFile(file, rels[idx])));
  all.push(...envFindings(abs, files, rels));
  all.push(...configFindings(rels));

  const checks = RULES.map((rule) => {
    const hits = all.filter((f) => f.rule === rule.id);
    return {
      id: rule.id,
      title: rule.title,
      status: hits.length ? "warn" : "pass",
      findings: hits.slice(0, 20),
      count: hits.length,
    };
  });

  let score = 100;
  for (const f of all) score -= f.severity === "high" ? 18 : f.severity === "medium" ? 8 : 3;
  score = Math.max(0, Math.min(100, score));
  const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";

  return {
    target: path.basename(abs),
    depth: "standard",
    filesScanned: files.length,
    score,
    grade,
    totals: {
      high: all.filter((f) => f.severity === "high").length,
      medium: all.filter((f) => f.severity === "medium").length,
      low: all.filter((f) => f.severity === "low").length,
    },
    checks,
  };
}
