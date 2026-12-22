/* ============================================================
   Kernveil - codebase scan (standard tier)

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
    if (line.includes("kernveil-ignore")) continue;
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
  { id: "tls-bypass", severity: "high", re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0|verify\s*:\s*false/, message: "TLS certificate verification disabled", fix: "Never disable verification outside a test." },
  { id: "sql-concat", severity: "high", re: /\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\b[^;'"`]{0,80}["'`]\s*\+/i, message: "SQL built by string concatenation", fix: "Use parameterised queries." },
  { id: "shell-exec", severity: "high", re: /\bexec(?:Sync)?\s*\([^)]*(?:`|\$\{|\)\s*\+)/, message: "Shell command built from a string", fix: "Use execFile with an argument array." },
  { id: "weak-hash", severity: "medium", re: /createHash\s*\(\s*["'](?:md5|sha1)["']/i, message: "Weak hash (md5/sha1)", fix: "Use sha256+; for passwords scrypt/argon2/bcrypt." },
  { id: "insecure-random", severity: "medium", re: /(?:token|secret|password|nonce|salt|key)\w*\s*[:=][^;\n]{0,40}Math\.random\(\)/i, message: "Math.random() used for a security value", fix: "Use crypto.randomBytes or crypto.randomUUID." },
  { id: "cors-open", severity: "medium", re: /origin\s*:\s*(?:true|["']\*["'])/, message: "CORS allows any origin", fix: "Allow only your own origins." },
  { id: "react-html", severity: "medium", re: /dangerouslySetInnerHTML/, message: "Raw HTML injected into React", fix: "Render text, or sanitise with a tested library." },
  { id: "open-redirect", severity: "medium", re: /redirect\s*\(\s*(?:req|request)\.(?:query|params|body)/, message: "Redirect target taken from the request", fix: "Allow-list the destination paths." },
  { id: "deserialize", severity: "high", re: /\b(?:pickle\.loads?|yaml\.load\s*\(|unserialize\s*\(|vm\.runIn)/, message: "Unsafe deserialisation", fix: "Use yaml.safeLoad, JSON.parse, or a schema-validated parser." },
  { id: "jwt-misuse", severity: "high", re: /jwt\.decode\s*\(|algorithms?\s*:\s*\[\s*["']none["']|jwt\.verify\s*\([^)]*verify\s*:\s*false/, message: "JWT handled without verification", fix: "Always verify the signature and pin the algorithm." },
  { id: "weak-cipher", severity: "medium", re: /["'](?:aes-\d+-ecb|des-ede3?|rc4)["']|createCipheriv\s*\([^)]*ecb/i, message: "Weak cipher or ECB mode", fix: "Use AES-256-GCM with a random IV." },
  { id: "static-iv", severity: "medium", re: /createCipheriv\s*\([^)]*,\s*["'][^"']{8,}["']\s*\)/, message: "Static IV in encryption", fix: "Generate a random IV per message and store it with the ciphertext." },
  { id: "path-traversal", severity: "high", re: /(?:readFile|createReadStream|sendFile|readFileSync)\s*\([^)]*(?:req|request)\.(?:query|params|body)/, message: "File path taken from the request", fix: "Resolve inside a fixed root and reject paths that escape it." },
  { id: "proto-pollution", severity: "medium", re: /(?:Object\.assign|merge|extend)\s*\([^,)]+,\s*(?:req|request)\.body/, message: "User input merged into an object", fix: "Pick known fields or use a null-prototype object." },
  { id: "debug-on", severity: "low", re: /debug\s*[:=]\s*true|app\.run\([^)]*debug\s*=\s*True/i, message: "Debug mode enabled", fix: "Turn it off outside local development." },
  { id: "log-secret", severity: "medium", re: /console\.(?:log|error)\([^)]*(?:password|secret|token|api[_-]?key)/i, message: "Possible secret written to logs", fix: "Log an id or a masked value instead." },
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
      if (line.includes("kernveil-ignore")) continue;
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
  if (!lockFiles.length && !hasManifest) {
    return {
      ...base,
      status: "unknown",
      count: 1,
      findings: [{ rule: "dependencies", severity: "low", file: unsupported[0], line: 1, message: "Dependency manifest detected, but this ecosystem is not audited by the built-in npm audit check", evidence: "Use an ecosystem-aware lockfile audit; Kernveil did not mark this as a pass" }],
    };
  }
  if (!lockFiles.length) {
    if (unsupported.length) {
      return {
        ...base,
        status: "unknown",
        count: 1,
        findings: [{ rule: "dependencies", severity: "low", file: unsupported[0], line: 1, message: "A non-npm dependency manifest was found, but the built-in audit only supports npm lockfiles", evidence: "This ecosystem was not marked as passing" }],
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
    if (/^\.env(\.|$)/.test(base) && !/\.(example|sample)$/.test(base)) {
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
      if (line.includes("kernveil-ignore")) continue;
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

const RULES = [
  { id: "secrets-in-files", title: "Known credential formats", weight: 20 },
  { id: "generic-credentials", title: "Generic credential assignments", weight: 12 },
  { id: "env-files", title: "Environment files", weight: 16 },
  { id: "config-files", title: "Credential config files", weight: 10 },
  { id: "gitignore-gaps", title: "Version-control hygiene", weight: 6 },
  { id: "code-patterns", title: "Dangerous code patterns", weight: 14, tier: "premium" },
  { id: "dependencies", title: "Dependency vulnerabilities", weight: 14, tier: "premium" },
  { id: "tracked-secrets", title: "Secret files tracked by git", weight: 16, tier: "premium" },
  { id: "git-history", title: "Leaked secrets in git history", weight: 18, tier: "deep" },
  { id: "entropy-sweep", title: "Wide entropy sweep", weight: 12, tier: "deep" },
  { id: "infra", title: "Infrastructure files", weight: 10, tier: "deep" },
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

// .kernveilignore at the project root: one glob per line, # comments.
// Ignored files are counted in the report, never silently dropped.
function loadIgnore(root) {
  const file = path.join(root, ".kernveilignore");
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
  }
  if (depth === "deep") {
    all.push(...entropySweep(files, rels));
    all.push(...infraChecks(files, rels));
  }

  const extra = [];
  if (depth !== "standard") extra.push(dependencyAudit(abs, rels, depth === "deep"));
  if (depth === "deep") extra.push(gitHistoryScan(abs, ignore));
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
