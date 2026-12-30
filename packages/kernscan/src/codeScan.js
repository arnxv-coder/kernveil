/* ============================================================
   kernscan - codebase scan (standard tier)

   Runs entirely on your machine: files are read, never uploaded.

   The checks follow OWASP Top 10:2025 (A02 Security Misconfiguration,
   A03 Software Supply Chain Failures, A04 Cryptographic Failures,
   A05 Injection) and the OWASP Secrets Management guidance: match known
   credential formats first, then fall back to entropy for the rest,
   and never print a full secret in the report.

   Tiers: standard walks the working tree surface. premium adds the
   dependency audit, dangerous code patterns and secret files tracked by
   git. deep adds the git history, infra files and a wide entropy sweep.
   ============================================================ */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const MAX_FILES = 5000;
const MAX_BYTES = 1024 * 1024;

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".nuxt", "out",
  "coverage", "vendor", ".cache", ".vercel", ".turbo", "target", "bin", "obj",
  "__pycache__", ".venv", "venv", ".pytest_cache", ".mypy_cache", ".ruff_cache",
  "site-packages", "egg-info", ".wrangler",
]);

const SKIP_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz",
  ".tar", ".woff", ".woff2", ".ttf", ".otf", ".mp4", ".mp3", ".mov", ".lockb",
  ".pyc", ".so", ".dll", ".exe", ".bin", ".sqlite", ".db",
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
  let truncated = false;
  while (queue.length) {
    if (files.length >= MAX_FILES) {
      truncated = true;
      break;
    }
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= MAX_FILES) {
        truncated = true;
        break;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.endsWith(".egg-info")) queue.push(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SKIP_EXT.has(ext)) continue;
        try {
          if (fs.statSync(full).size > MAX_BYTES) continue;
        } catch {
          continue;
        }
        files.push(full);
      }
    }
  }
  return { files, truncated };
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
    if (line.includes("kernscan-ignore")) continue;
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

// Dangerous code patterns (A02, A04, A05). Matched per line; the worst
// matching rule on a line wins.
const CODE_PATTERNS = [
  { id: "eval", severity: "high", re: /\beval\s*\(/, message: "eval() executes arbitrary strings", fix: "Parse the data (JSON.parse) or use a lookup table." },
  { id: "new-function", severity: "high", re: /\bnew Function\s*\(/, message: "new Function() is eval in disguise", fix: "Use a real function or a parser." },
  { id: "tls-bypass", severity: "high", re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0|verify\s*:\s*false|verify\s*=\s*False|CERT_NONE/, message: "TLS certificate verification disabled", fix: "Never disable verification outside a test." },
  { id: "sql-concat", severity: "high", re: /\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\b[^;'"`]{0,80}["'`]\s*\+/i, message: "SQL built by string concatenation", fix: "Use parameterised queries." },
  { id: "shell-exec", severity: "high", re: /\b(?:exec|execSync|os\.system|subprocess\.\w+)\s*\([^)]*(?:`|\$\{|\)\s*\+|shell\s*=\s*True)/, message: "Shell command built from a string", fix: "Use an argument list and never pass shell=True with input." },
  { id: "weak-hash", severity: "medium", re: /createHash\s*\(\s*["'](?:md5|sha1)["']|hashlib\.(?:md5|sha1)\s*\(/i, message: "Weak hash (md5/sha1)", fix: "Use sha256+; for passwords scrypt/argon2/bcrypt." },
  { id: "insecure-random", severity: "medium", re: /(?:token|secret|password|nonce|salt|key)\w*\s*[:=][^;\n]{0,40}(?:Math\.random\(\)|random\.random\(\))/i, message: "Insecure random used for a security value", fix: "Use crypto.randomBytes / secrets.token_bytes." },
  { id: "cors-open", severity: "medium", re: /origin\s*:\s*(?:true|["']\*["'])|allow_origins\s*=\s*\[\s*["']\*["']/, message: "CORS allows any origin", fix: "Allow only your own origins." },
  { id: "react-html", severity: "medium", re: /dangerouslySetInnerHTML/, message: "Raw HTML injected into React", fix: "Render text, or sanitise with a tested library." },
  { id: "open-redirect", severity: "medium", re: /redirect\s*\(\s*(?:req|request)\.(?:query|params|body)/, message: "Redirect target taken from the request", fix: "Allow-list the destination paths." },
  { id: "deserialize", severity: "high", re: /\b(?:pickle\.loads?|yaml\.load\s*\(|unserialize\s*\(|vm\.runIn)/, message: "Unsafe deserialisation", fix: "Use yaml.safe_load / JSON.parse, or a schema-validated parser." },
  { id: "jwt-misuse", severity: "high", re: /jwt\.decode\s*\(|algorithms?\s*:\s*\[\s*["']none["']]|jwt\.verify\s*\([^)]*verify\s*:\s*false|verify_signature["']?\s*:\s*False/, message: "JWT handled without verification", fix: "Always verify the signature and pin the algorithm." },
  { id: "weak-cipher", severity: "medium", re: /["'](?:aes-\d+-ecb|des-ede3?|rc4)["']|createCipheriv\s*\([^)]*ecb|MODE_ECB/i, message: "Weak cipher or ECB mode", fix: "Use AES-256-GCM with a random IV." },
  { id: "static-iv", severity: "medium", re: /createCipheriv\s*\([^)]*,\s*["'][^"']{8,}["']\s*\)/, message: "Static IV in encryption", fix: "Generate a random IV per message and store it with the ciphertext." },
  { id: "path-traversal", severity: "high", re: /(?:readFile|createReadStream|sendFile|readFileSync|open)\s*\([^)]*(?:req|request)\.(?:query|params|body)/, message: "File path taken from the request", fix: "Resolve inside a fixed root and reject paths that escape it." },
  { id: "proto-pollution", severity: "medium", re: /(?:Object\.assign|merge|extend|update)\s*\([^,)]+,\s*(?:req|request)\.body/, message: "User input merged into an object", fix: "Pick known fields or use a null-prototype object." },
  { id: "debug-on", severity: "low", re: /debug\s*[:=]\s*true|app\.run\([^)]*debug\s*=\s*True/i, message: "Debug mode enabled", fix: "Turn it off outside local development." },
  { id: "log-secret", severity: "medium", re: /(?:console\.(?:log|error)|print|logger\.\w+)\s*\([^)]*(?:password|secret|token|api[_-]?key)/i, message: "Possible secret written to logs", fix: "Log an id or a masked value instead." },
  { id: "credential-url", severity: "high", re: /https?:\/\/[^/\s:@"']+:[^/\s@"']+@/, message: "Credentials embedded in a URL", fix: "Move the credential to an environment variable." },
  { id: "innerhtml", severity: "medium", re: /\.innerHTML\s*=/, message: "innerHTML assignment", fix: "Use textContent or a sanitiser." },
  { id: "plain-http", severity: "low", re: /\bhttp:\/\/(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|www\.w3\.org|schemas\.xmlsoap\.org|www\.sitemaps\.org|ns\.adobe\.com|schemas\.android\.com|purl\.org)/, message: "Plain HTTP URL", fix: "Use https:// so traffic cannot be read or changed in transit." },
];

// Patterns matched against the line with string literals removed, so a log
// line that merely mentions "token" is not a finding.
const STRIP_STRINGS = new Set(["log-secret"]);

function git(root, args, maxBuffer = 16 * 1024 * 1024) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    timeout: 60000,
    maxBuffer,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function hasGit(root) {
  try {
    git(root, ["rev-parse", "--is-inside-work-tree"]);
    return true;
  } catch {
    return false;
  }
}

function patternChecks(files, rels) {
  const findings = [];
  files.forEach((file, idx) => {
    const text = readTextable(file);
    if (text === null) return;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.length > 4000) continue;
      if (line.includes("kernscan-ignore")) continue;
      for (const p of CODE_PATTERNS) {
        const probe = STRIP_STRINGS.has(p.id)
          ? line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, "")
          : line;
        if (p.re.test(probe)) {
          findings.push({
            rule: "code-patterns",
            severity: p.severity,
            file: rels[idx],
            line: i + 1,
            message: p.message,
            evidence: p.fix,
          });
          break;
        }
      }
    }
  });
  return findings;
}

function dependencyAudit(root, rels, includeDev = false) {
  const base = { id: "dependencies", title: "Dependency vulnerabilities", findings: [], count: 0 };
  const hasManifest = rels.some((rel) => path.basename(rel) === "package.json");
  const unsupportedNames = /^(?:requirements(?:\.[^.]+)?\.txt|requirements|Pipfile(?:\.lock)?|pyproject\.toml|poetry\.lock|uv\.lock|Cargo\.(?:toml|lock)|go\.(?:mod|sum)|Gemfile(?:\.lock)?|composer\.(?:json|lock)|pom\.xml)$/i;
  const unsupported = rels.filter((rel) => unsupportedNames.test(path.basename(rel)));
  const lockFiles = rels.filter((rel) => path.basename(rel) === "package-lock.json");
  if (!hasManifest && !unsupported.length && !lockFiles.length) return { ...base, status: "pass" };
  if (!lockFiles.length) {
    if (unsupported.length) {
      return {
        ...base,
        status: "unknown",
        count: 1,
        findings: [{ rule: "dependencies", severity: "low", file: unsupported[0], line: 1, message: "Dependency manifest detected, but this ecosystem is not audited by the built-in npm audit check", evidence: "Use an ecosystem-aware lockfile audit; kernscan did not mark this as a pass" }],
      };
    }
    return { ...base, status: "unknown", findings: [{ rule: "dependencies", severity: "low", file: "package.json", line: 1, message: "No package-lock.json - dependency versions are not pinned", evidence: "run npm install to create one" }], count: 1 };
  }
  const findings = [];
  let count = 0;
  let auditFailed = false;
  for (const rel of lockFiles) {
    const cwd = path.join(root, path.dirname(rel));
    const args = ["audit", "--json", ...(includeDev ? [] : ["--omit=dev"])];
    let raw = "";
    try {
      raw = execFileSync("npm", args, {
        cwd,
        encoding: "utf8",
        timeout: 60000,
        maxBuffer: 16 * 1024 * 1024,
        shell: process.platform === "win32",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch (err) {
      raw = (err && err.stdout) || "";
    }
    let report;
    try {
      report = JSON.parse(raw);
    } catch {
      auditFailed = true;
      findings.push({ rule: "dependencies", severity: "low", file: rel, line: 1, message: "npm audit could not run (offline, unsupported lockfile version, or registry unavailable)", evidence: "retry with a supported npm version and registry access" });
      continue;
    }
    const v = (report.metadata && report.metadata.vulnerabilities) || {};
    count += (includeDev ? (v.low || 0) : 0) + (v.moderate || 0) + (v.high || 0) + (v.critical || 0);
    for (const [name, info] of Object.entries(report.vulnerabilities || {})) {
      if (!info || info.severity === "info" || (info.severity === "low" && !includeDev)) continue;
      findings.push({
        rule: "dependencies",
        severity: info.severity === "critical" || info.severity === "high" ? "high" : info.severity === "moderate" ? "medium" : "low",
        file: rel,
        line: 1,
        message: name + ": " + (info.via && info.via[0] && typeof info.via[0] === "object" ? info.via[0].title : "known vulnerability") + (info.fixAvailable ? " (fix available)" : ""),
        evidence: info.severity,
      });
    }
  }
  if (unsupported.length) {
    findings.push({ rule: "dependencies", severity: "low", file: unsupported[0], line: 1, message: `Unsupported dependency ecosystem(s) were not audited: ${unsupported.map((file) => path.basename(file)).join(", ")}`, evidence: "Only npm lockfiles are audited by this built-in check" });
  }
  return {
    id: "dependencies",
    title: "Dependency vulnerabilities",
    status: findings.some((finding) => finding.severity !== "low") ? "warn" : auditFailed || unsupported.length ? "unknown" : findings.length ? "warn" : "pass",
    findings: findings.slice(0, 20),
    count,
  };
}

function trackedSecrets(root) {
  const findings = [];
  if (!hasGit(root)) return findings;
  let out = "";
  try {
    out = git(root, ["ls-files"]);
  } catch {
    return findings;
  }
  for (const rel of out.split(/\r?\n/)) {
    if (!rel) continue;
    const base = path.basename(rel);
    if ((/^\.env(\.|$)/.test(base) && !/\.(example|sample)$/.test(base)) || (/^\.dev\.vars(?:\.|$)/.test(base) && !/\.(example|sample)$/.test(base))) {
      findings.push({ rule: "tracked-secrets", severity: "high", file: rel, line: 1, message: "Environment file is tracked by git", evidence: "git rm --cached " + rel });
    } else if (/\.(pem|key|p12|pfx)$/.test(base) || base === "id_rsa" || base === "id_ed25519") {
      findings.push({ rule: "tracked-secrets", severity: "high", file: rel, line: 1, message: "Key material is tracked by git", evidence: "git rm --cached " + rel });
    }
  }
  return findings.slice(0, 20);
}

function gitHistoryScan(root, ignore = () => false) {
  const base = { id: "git-history", title: "Leaked secrets in git history", findings: [], count: 0 };
  if (!hasGit(root)) return { ...base, status: "pass", findings: [] };
  let log = "";
  try {
    log = git(root, ["log", "-p", "--all", "--max-count=300", "--diff-filter=AM", "--no-color"], 24 * 1024 * 1024);
  } catch {
    return { ...base, status: "unknown", findings: [{ rule: "git-history", severity: "low", file: ".git", line: 1, message: "History is too large to read in one pass - scan a narrower range", evidence: "git log --all -p" }], count: 1 };
  }
  const findings = [];
  let commit = "";
  let currentFile = "";
  for (const line of log.split(/\r?\n/)) {
    const c = line.match(/^commit ([0-9a-f]{7,40})/);
    if (c) {
      commit = c[1].slice(0, 7);
      continue;
    }
    const minus = line.match(/^--- a\/(.+)$/);
    const plus = line.match(/^\+\+\+ b\/(.+)$/);
    if (minus || plus) {
      currentFile = (minus || plus)[1];
      continue;
    }
    if (currentFile && ignore(currentFile)) continue;
    const added = line.startsWith("+") && !line.startsWith("+++");
    const removed = line.startsWith("-") && !line.startsWith("---");
    if (!added && !removed) continue;
    for (const p of FORMAT_PATTERNS) {
      const m = line.match(p.re);
      if (m) {
        findings.push({ rule: "git-history", severity: "high", file: "commit " + commit, line: 1, message: p.label + " in git history", evidence: mask(m[0]) });
        break;
      }
    }
    const assign = line.match(ASSIGN_RE);
    if (assign && shannon(assign[1]) >= 3.2 && !isPlaceholder(assign[1])) {
      findings.push({ rule: "git-history", severity: "medium", file: "commit " + commit, line: 1, message: "Credential-like assignment in git history", evidence: mask(assign[1]) });
    }
    if (findings.length >= 20) break;
  }
  return { ...base, status: findings.length ? "warn" : "pass", findings, count: findings.length };
}

const ENTROPY_SKIP_FILE = /(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.min\.js|\.map)$/;

// Deep-only: every long token in every file, entropy-filtered, with a
// base64 decode pass so an encoded secret does not hide.
function entropySweep(files, rels) {
  const findings = [];
  files.forEach((file, idx) => {
    const rel = rels[idx];
    if (ENTROPY_SKIP_FILE.test(rel) || findings.length >= 15) return;
    const text = readTextable(file);
    if (text === null) return;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length && findings.length < 15; i++) {
      const line = lines[i];
      if (line.length > 2000) continue;
      if (line.includes("kernscan-ignore")) continue;
      if (/integrity|sha(?:1|256|512)|checksum|data:image|sourceMappingURL/i.test(line)) continue;
      const tokens = line.match(/[A-Za-z0-9+/_=-]{32,}/g) || [];
      for (const token of tokens) {
        if (findings.length >= 15) break;
        if (FORMAT_PATTERNS.some((p) => p.re.test(token))) continue;
        if (/^[0-9a-f]+$/i.test(token) && [32, 40, 64].includes(token.length)) continue; // plain hashes
        if (shannon(token) < 4.5) continue;
        let decoded = "";
        try {
          decoded = Buffer.from(token, "base64").toString("utf8");
        } catch {
          decoded = "";
        }
        const hidden = FORMAT_PATTERNS.find((p) => p.re.test(decoded));
        if (hidden) {
          findings.push({ rule: "entropy-sweep", severity: "high", file: rel, line: i + 1, message: "Base64-encoded " + hidden.label, evidence: mask(token) });
        } else if (/(?:key|secret|token|pass|auth)/i.test(line)) {
          findings.push({ rule: "entropy-sweep", severity: "medium", file: rel, line: i + 1, message: "High-entropy value near a credential name", evidence: mask(token) });
        } else {
          findings.push({ rule: "entropy-sweep", severity: "low", file: rel, line: i + 1, message: "High-entropy string - review if it is a secret", evidence: mask(token) });
        }
      }
    }
  });
  return findings;
}

function infraChecks(files, rels) {  const findings = [];
  files.forEach((file, idx) => {
    const rel = rels[idx];
    const base = path.basename(rel);
    const text = readTextable(file);
    if (text === null) return;
    if (base === "package.json") {
      try {
        const pkg = JSON.parse(text);
        const scripts = pkg.scripts || {};
        for (const hook of ["preinstall", "install", "postinstall", "prepare"]) {
          if (!scripts[hook]) continue;
          const dangerous = /(?:curl|wget|node\s+-e|powershell|bash\s+-c|\|\s*(?:sh|bash))/i.test(scripts[hook]);
          findings.push({
            rule: "infra",
            severity: dangerous ? "high" : "low",
            file: rel,
            line: 1,
            message: "Package runs code on install (" + hook + ")",
            evidence: dangerous ? "fetches or runs code - review before installing" : "review the script",
          });
        }
      } catch {
        // invalid JSON is reported by the runner, not here
      }
    }
    if (/^Dockerfile/i.test(base)) {
      if (!/^\s*USER\s+(?!root)\S+/m.test(text)) {
        findings.push({ rule: "infra", severity: "medium", file: rel, line: 1, message: "Container has no non-root USER", evidence: "add USER app" });
      }
      if (/^\s*FROM\s+\S+:latest/m.test(text)) {
        findings.push({ rule: "infra", severity: "low", file: rel, line: 1, message: "FROM uses the mutable :latest tag", evidence: "pin a digest or version" });
      }
    }
    if (/\.github[\\/]workflows[\\/].+\.ya?ml$/.test(rel)) {
      if (/pull_request_target/.test(text)) {
        findings.push({ rule: "infra", severity: "high", file: rel, line: 1, message: "pull_request_target runs with repository secrets on untrusted code", evidence: "use pull_request" });
      }
      if (/permissions:\s*write-all/.test(text)) {
        findings.push({ rule: "infra", severity: "medium", file: rel, line: 1, message: "Workflow has write-all permissions", evidence: "scope permissions per job" });
      }
      if (/uses:\s*[^\s@]+@(?:main|master)\b/.test(text)) {
        findings.push({ rule: "infra", severity: "low", file: rel, line: 1, message: "Action runs from a moving branch", evidence: "pin a tag or commit" });
      }
      if (/secrets:\s*inherit/.test(text)) {
        findings.push({ rule: "infra", severity: "medium", file: rel, line: 1, message: "Job inherits every secret", evidence: "pass only the secrets used" });
      }
    }
  });
  return findings;
}

function stripJsoncComments(source) {
  let result = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (inString) {
      result += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      result += ch;
    } else if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      result += "\n";
    } else if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i++;
      result += " ";
    } else {
      result += ch;
    }
  }
  let clean = "";
  inString = false;
  escaped = false;
  for (let i = 0; i < result.length; i++) {
    const ch = result[i];
    if (inString) {
      clean += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      clean += ch;
    } else if (ch === ",") {
      let j = i + 1;
      while (/\s/.test(result[j] || "")) j++;
      if (result[j] === "}" || result[j] === "]") continue;
      clean += ch;
    } else clean += ch;
  }
  return clean;
}

function parseTomlWorkerConfig(text) {
  const config = { vars: {} };
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const table = line.match(/^\[([^\]]+)\]$/);
    if (table) {
      section = table[1].trim();
      continue;
    }
    const assignment = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/);
    if (!assignment) continue;
    const [, key, rawValue] = assignment;
    const value = rawValue.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_m, d, s) => d ?? s ?? "");
    if (!section) config[key] = value;
    if (section === "vars" || /^env\.[^.]+\.vars$/.test(section)) config.vars[key] = value;
    if (section === "observability") config.observability = { ...(config.observability || {}), [key]: value === "true" };
    if (section === "observability.traces") {
      config.observability = { ...(config.observability || {}), traces: { ...(config.observability?.traces || {}), [key]: value === "true" } };
    }
  }
  return config;
}

function workerConfig(text, ext) {
  const clean = text.replace(/^\uFEFF/, ""); // Windows editors may save a UTF-8 BOM
  if (ext === ".toml") return parseTomlWorkerConfig(clean);
  return JSON.parse(stripJsoncComments(clean));
}

function isSecretWorkerVar(name, value) {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v.length < 8 || isPlaceholder(v)) return false;
  if (/^(?:true|false|yes|no|on|off|none|null|undefined)$/i.test(v)) return false;
  // A URL with embedded credentials is a secret; a plain URL is public config.
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i.test(v)) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return false;
  const keyLooksSecret = /(?:secret|token|password|passwd|api[_-]?key|access[_-]?key|credential|private[_-]?key|client[_-]?secret|auth[_-]?key)/i.test(name);
  if (keyLooksSecret) return true;
  if (v.length < 20 || !/^[A-Za-z0-9+/=_.-]+$/.test(v)) return false;
  if (!/[0-9]/.test(v) && !(/[A-Z]/.test(v) && /[a-z]/.test(v))) return false;
  return shannon(v) >= 3.5;
}

function isIgnoredByGitignore(root, rel) {
  let source = "";
  try { source = fs.readFileSync(path.join(root, ".gitignore"), "utf8"); } catch { return false; }
  const base = path.basename(rel);
  let ignored = false;
  for (const raw of source.split(/\r?\n/)) {
    let rule = raw.trim();
    if (!rule || rule.startsWith("#")) continue;
    const negate = rule.startsWith("!");
    if (negate) rule = rule.slice(1);
    if (rule.startsWith("/")) rule = rule.slice(1);
    const hasSlash = rule.includes("/");
    const candidate = hasSlash ? rel : base;
    let pattern = "^";
    for (let i = 0; i < rule.length; i++) {
      const ch = rule[i];
      if (ch === "*") pattern += ".*";
      else pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    pattern += "$";
    try {
      if (new RegExp(pattern).test(candidate)) ignored = !negate;
    } catch { /* malformed patterns do not establish ignore coverage */ }
  }
  return ignored;
}

function cloudflareCheck(root, files, rels) {
  const byName = new Map(rels.map((rel, i) => [path.basename(rel), { rel, file: files[i] }]));
  const configNames = ["wrangler.jsonc", "wrangler.json", "wrangler.toml"];
  const configs = configNames.map((name) => byName.get(name)).filter(Boolean);
  const typedConfig = byName.get("cloudflare.config.ts");
  const hasDevVars = rels.some((rel) => path.basename(rel).startsWith(".dev.vars"));
  const relevant = files.map((file, i) => ({ file, rel: rels[i], text: readTextable(file) })).filter((item) => item.text !== null);
  const cloudflareCode = relevant.filter(({ text }) => /\b(?:ctx\s*\.\s*passThroughOnException\s*\(|\bctx\b|\bwaitUntil\b|\bnode:)/.test(text));
  if (!configs.length && !typedConfig && !cloudflareCode.length && !hasDevVars) {
    return { id: "cloudflare", title: "Cloudflare Workers configuration", status: "pass", findings: [], count: 0, summary: "No Cloudflare Workers configuration or runtime patterns were detected." };
  }

  const findings = [];
  const add = (severity, file, message, evidence) => findings.push({ rule: "cloudflare", severity, file, line: 1, message, evidence });
  if (byName.has("wrangler.toml")) add("low", "wrangler.toml", "Wrangler uses TOML; JSONC is easier for tooling and supports comments.", "wrangler.jsonc is the preferred config format");

  let config = {};
  let configFile = configs[0]?.rel || typedConfig?.rel || "cloudflare.config.ts";
  let configParsed = false;
  if (configs.length) {
    try {
      config = workerConfig(fs.readFileSync(configs[0].file, "utf8"), path.extname(configs[0].rel));
      configParsed = true;
    } catch {
      add("low", configs[0].rel, "Worker config could not be parsed, so configuration checks are incomplete.", "fix JSONC/JSON/TOML syntax");
    }
  }

  if (configParsed) {
    const dateText = typeof config.compatibility_date === "string" ? config.compatibility_date : "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? new Date(`${dateText}T00:00:00Z`) : null;
    if (!dateText) add("medium", configFile, "Worker config is missing compatibility_date.", "set an explicit YYYY-MM-DD date");
    else if (!date || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== dateText) add("medium", configFile, "Worker compatibility_date is not a valid YYYY-MM-DD date.", dateText.slice(0, 40));
    else if ((Date.now() - date.getTime()) / 86400000 > 365) add("low", configFile, "Worker compatibility_date is more than one year old.", dateText);

    const nodeImport = relevant.some(({ text }) => /(?:\bfrom\s*|\bimport\s*\(|\brequire\s*\()\s*["']node:|\bimport\s*["']node:/.test(text));
    const flags = Array.isArray(config.compatibility_flags) ? config.compatibility_flags : typeof config.compatibility_flags === "string" ? [...config.compatibility_flags.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]) : [];
    const dateEnablesNodeCompat = date && !Number.isNaN(date.valueOf()) && dateText >= "2026-08-04";
    if (nodeImport && !flags.includes("nodejs_compat") && !dateEnablesNodeCompat) add("medium", configFile, "Code imports node: APIs but Node.js compatibility is not enabled.", "add nodejs_compat to compatibility_flags");

    const vars = { ...(config.vars || {}) };
    for (const env of Object.values(config.env || {})) Object.assign(vars, env?.vars || {});
    for (const [name, value] of Object.entries(vars)) {
      if (isSecretWorkerVar(name, value)) add("high", configFile, `Worker vars entry ${name} looks like a secret; vars are plain text config.`, "move the value to a Wrangler secret; value omitted");
    }

    const observability = config.observability || {};
    if (observability.enabled !== true) add("low", configFile, "Worker observability logs are not enabled.", "set observability.enabled = true");
    if (observability.traces?.enabled !== true) add("low", configFile, "Worker trace observability is not enabled.", "set observability.traces.enabled = true");
  } else if (!configs.length && typedConfig) {
    add("low", typedConfig.rel, "cloudflare.config.ts is present; runtime configuration checks are not parsed by this scanner.", "review compatibility, vars and observability manually");
  }

  const devVars = rels.filter((rel) => path.basename(rel).startsWith(".dev.vars") && !/\.(?:example|sample)$/i.test(rel));
  for (const rel of devVars) if (!isIgnoredByGitignore(root, rel)) add("high", rel, "Local .dev.vars file is not covered by .gitignore.", "add .dev.vars* to .gitignore");
  if (hasGit(root)) {
    try {
      const tracked = git(root, ["ls-files"]).split(/\r?\n/).filter((rel) => path.basename(rel).startsWith(".dev.vars") && !/\.(?:example|sample)$/i.test(rel));
      for (const rel of tracked) add("high", rel, "Local .dev.vars file is tracked by git.", "remove it from the index and rotate any exposed secrets");
    } catch {
      add("low", ".git", "Could not inspect tracked .dev.vars files.", "git ls-files failed");
    }
  }

  const generatedTypes = rels.some((rel) => path.basename(rel) === "worker-configuration.d.ts");
  const handWrittenEnv = relevant.some(({ rel, text }) => /\.(?:ts|tsx)$/.test(rel) && /\b(?:interface\s+Env\b|type\s+Env\s*=)/.test(text));
  if (handWrittenEnv && !generatedTypes) add("low", "TypeScript", "A hand-written Env type exists without worker-configuration.d.ts.", "generate binding types with wrangler types");

  for (const { rel, text } of relevant) {
    if (/\bctx\s*\.\s*passThroughOnException\s*\(/.test(text)) add("low", rel, "ctx.passThroughOnException() can hide Worker failures by forwarding to the origin.", "return an explicit error response and log the failure");
    if (/\b(?:const|let|var)\s*\{[^}]*\bwaitUntil\b[^}]*\}\s*=\s*ctx\b/.test(text)) add("low", rel, "Destructuring waitUntil from ctx loses its receiver.", "call ctx.waitUntil(...) directly");
  }

  const status = findings.some((f) => f.severity === "high" || f.severity === "medium") ? "warn" : configs.length && !configParsed ? "unknown" : findings.length ? "warn" : "pass";
  return { id: "cloudflare", title: "Cloudflare Workers configuration", status, findings, count: findings.length };
}

// Audit checklist (Pre-Launch Security Audit):
// 9.2 versions are locked (requirements.txt pins),
// 11.3 no duplicate or fallback version copies,
// 11.1 no wasteful polling (setInterval).
function versionLockFindings(root, rels) {
  const findings = [];
  for (const rel of rels) {
    if (path.basename(rel) !== "requirements.txt") continue;
    const text = readTextable(path.join(root, rel));
    if (text === null) continue;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw || raw.startsWith("#") || raw.includes("kernscan-ignore")) continue;
      if (!/==/.test(raw)) {
        findings.push({
          rule: "versions-locked",
          severity: "medium",
          file: rel,
          line: i + 1,
          message: "requirements.txt entry is not pinned: " + raw,
          evidence: "pin it, e.g. pkg==1.2.3",
        });
      }
    }
  }
  return findings;
}

function duplicateVersionFindings(rels) {
  const findings = [];
  for (const rel of rels) {
    const base = path.basename(rel).replace(/\.[^.]+$/, "");
    if (/(_backup|_old|_v\d)$/.test(base)) {
      findings.push({
        rule: "duplicate-versions",
        severity: "low",
        file: rel,
        line: 1,
        message: "Possible duplicate version copy: " + base,
        evidence: "keep the copy that is actually used",
      });
    }
  }
  return findings;
}

const AUDIT_JS_EXT = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);

function pollingFindings(files, rels) {
  const findings = [];
  files.forEach((file, idx) => {
    if (!AUDIT_JS_EXT.has(path.extname(file))) return;
    const text = readTextable(file);
    if (text === null) return;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length > 4000) continue;
      if (lines[i].includes("kernscan-ignore")) continue;
      if (/\bsetInterval\s*\(/.test(lines[i])) {
        findings.push({
          rule: "wasteful-polling",
          severity: "medium",
          file: rels[idx],
          line: i + 1,
          message: "setInterval polling detected - pause when the screen is hidden and clean up on unmount",
          evidence: lines[i].trim().slice(0, 60),
        });
      }
    }
  });
  return findings.slice(0, 20);
}

const RULES = [
  { id: "secrets-in-files", title: "Known credential formats", weight: 20 },
  { id: "generic-credentials", title: "Generic credential assignments", weight: 12 },
  { id: "env-files", title: "Environment files", weight: 16 },
  { id: "config-files", title: "Credential config files", weight: 10 },
  { id: "gitignore-gaps", title: "Version-control hygiene", weight: 6 },
  { id: "code-patterns", title: "Dangerous code patterns", weight: 14, tier: "premium" },
  { id: "dependencies", title: "Dependency vulnerabilities", weight: 14, tier: "premium" },
  { id: "versions-locked", title: "Versions are locked", weight: 12, tier: "premium" },
  { id: "duplicate-versions", title: "No duplicate versions", weight: 12, tier: "premium" },
  { id: "wasteful-polling", title: "No wasteful polling", weight: 12, tier: "premium" },
  { id: "tracked-secrets", title: "Secret files tracked by git", weight: 16, tier: "premium" },
  { id: "git-history", title: "Leaked secrets in git history", weight: 18, tier: "deep" },
  { id: "entropy-sweep", title: "Wide entropy sweep", weight: 12, tier: "deep" },
  { id: "infra", title: "Infrastructure files", weight: 10, tier: "deep" },
  { id: "cloudflare", title: "Cloudflare Workers configuration", weight: 12, tier: "deep" },
];

function globToRegExp(pattern) {
  let p = pattern.trim();
  if (!p || p.startsWith("#")) return null;
  const dirOnly = p.endsWith("/");
  if (dirOnly) p = p.slice(0, -1);
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "*") {
      if (p[i + 1] === "*") {
        re += ".*";
        i++;
      } else {
        re += "[^/]*";
      }
    } else if (".+^${}()|[]\\-?".includes(ch)) {
      re += "\\" + ch;
    } else {
      re += ch;
    }
  }
  return new RegExp("^" + re + (dirOnly ? "/" : "(?:/|$)"));
}

// .kernscanignore at the project root: one glob per line, # comments.
// Ignored files are counted in the report, never silently dropped.
function loadIgnore(root) {
  const file = path.join(root, ".kernscanignore");
  if (!fs.existsSync(file)) return () => false;
  const rules = fs.readFileSync(file, "utf8").split(/\r?\n/).map(globToRegExp).filter(Boolean);
  return (rel) => rules.some((rx) => rx.test(rel));
}

export function codeScan(root, options = {}) {
  const depth = options.depth === "deep" ? "deep" : options.depth === "premium" ? "premium" : "standard";
  const abs = path.resolve(root);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error("Not a directory: " + root);
  }
  const ignore = loadIgnore(abs);
  const walkResult = walk(abs);
  const walked = walkResult.files;
  const files = walked.filter((f) => !ignore(path.relative(abs, f).split(path.sep).join("/")));
  const ignoredFiles = walked.length - files.length;
  const rels = files.map((f) => path.relative(abs, f).split(path.sep).join("/"));

  const all = [];
  files.forEach((file, idx) => all.push(...scanFile(file, rels[idx])));
  all.push(...envFindings(abs, files, rels));
  all.push(...configFindings(rels));

  if (depth !== "standard") {
    all.push(...patternChecks(files, rels));
    all.push(...trackedSecrets(abs));
    all.push(...versionLockFindings(abs, rels));
    all.push(...duplicateVersionFindings(rels));
    all.push(...pollingFindings(files, rels));
  }
  if (depth === "deep") {
    all.push(...entropySweep(files, rels));
    all.push(...infraChecks(files, rels));
  }

  const extra = [];
  if (depth !== "standard") extra.push(dependencyAudit(abs, rels, depth === "deep"));
  if (depth === "deep") {
    extra.push(gitHistoryScan(abs, ignore));
    extra.push(cloudflareCheck(abs, files, rels));
  }
  const extraIds = new Set(extra.map((c) => c.id));

  const activeRules = RULES.filter(
    (r) =>
      !extraIds.has(r.id) &&
      (!r.tier || (r.tier === "premium" && depth !== "standard") || (r.tier === "deep" && depth === "deep"))
  );

  const checks = activeRules.map((rule) => {
    const hits = all.filter((f) => f.rule === rule.id);
    return {
      id: rule.id,
      title: rule.title,
      status: hits.length ? "warn" : "pass",
      findings: hits.slice(0, 20),
      count: hits.length,
    };
  });

  for (const c of extra) {
    checks.push(c);
    for (const f of c.findings) all.push({ ...f, rule: c.id });
  }

  checks.push({
    id: "scan-coverage",
    title: "Scan coverage",
    status: walkResult.truncated ? "unknown" : "pass",
    findings: [],
    count: 0,
    summary: walkResult.truncated
      ? `The ${MAX_FILES.toLocaleString()}-file limit was reached; unvisited files may contain additional findings.`
      : `All ${files.length.toLocaleString()} eligible files were inspected.`,
  });

  let score = 100;
  for (const check of checks) {
    const hits = all.filter((f) => f.rule === check.id);
    const penalty = hits.reduce((n, f) => n + (f.severity === "high" ? 18 : f.severity === "medium" ? 8 : 3), 0);
    const weight = (RULES.find((r) => r.id === check.id) || {}).weight || 12;
    score -= Math.min(weight, penalty);
  }
  score = Math.max(0, Math.min(100, score));
  const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";

  return {
    target: path.basename(abs),
    depth,
    filesScanned: files.length,
    ignoredFiles,
    coverage: { complete: !walkResult.truncated, fileLimit: MAX_FILES },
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
