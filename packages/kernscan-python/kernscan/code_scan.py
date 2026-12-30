"""kernscan - codebase scan.

Runs entirely on your machine: files are read, never uploaded.

Checks follow OWASP Top 10:2025 (A02 Security Misconfiguration,
A03 Software Supply Chain Failures, A04 Cryptographic Failures,
A05 Injection) and the OWASP Secrets Management guidance: match known
credential formats first, then fall back to entropy, and never print a
full secret in the report.

Tiers: standard walks the working tree surface. premium adds the
dependency audit, dangerous code patterns and secret files tracked by
git. deep adds the git history, infra files and a wide entropy sweep.
"""

from __future__ import annotations

import base64
import fnmatch
import json
import math
import os
import re
import subprocess
from datetime import date, datetime, timezone
from pathlib import Path

MAX_FILES = 5000
MAX_BYTES = 1024 * 1024

SKIP_DIRS = {
    "node_modules", ".git", "dist", "build", ".next", ".nuxt", "out",
    "coverage", "vendor", ".cache", ".vercel", ".turbo", "target", "bin", "obj",
    "__pycache__", ".venv", "venv", ".pytest_cache", ".mypy_cache", ".ruff_cache",
    "site-packages", "egg-info", ".wrangler",
}

SKIP_EXT = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz",
    ".tar", ".woff", ".woff2", ".ttf", ".otf", ".mp4", ".mp3", ".mov", ".lockb",
    ".pyc", ".so", ".dll", ".exe", ".bin", ".sqlite", ".db",
}

# Known credential formats, most specific first.
FORMAT_PATTERNS = [
    ("private-key", "Private key block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----")),
    ("aws-access-key", "AWS access key id", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("github-token", "GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b")),
    ("github-pat", "GitHub fine-grained token", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{22,}\b")),
    ("google-api-key", "Google API key", re.compile(r"\bAIza[0-9A-Za-z\-_]{35}\b")),
    ("stripe-live", "Stripe live secret key", re.compile(r"\bsk_live_[0-9A-Za-z]{24,}\b")),
    ("slack-token", "Slack token", re.compile(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b")),
    ("openai-key", "OpenAI-style API key", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b")),
    ("anthropic-key", "Anthropic API key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}\b")),
]

ASSIGN_RE = re.compile(
    r"(?:api[_-]?key|apikey|secret|token|password|passwd|pwd|access[_-]?key|private[_-]?key|client[_-]?secret)"
    r"\s*[:=]\s*['\"`]([^'\"`\s]{12,})['\"`]",
    re.IGNORECASE,
)

PLACEHOLDER = re.compile(
    r"^(?:your|xxx|changeme|placeholder|example|dummy|test|sample|<|\$\{|process\.env|os\.environ|redacted|todo)",
    re.IGNORECASE,
)

# Dangerous code patterns (A02, A04, A05). The worst match on a line wins.
CODE_PATTERNS = [
    ("eval", "high", re.compile(r"\beval\s*\("), "eval() executes arbitrary strings", "Parse the data (JSON.parse) or use a lookup table."),
    ("new-function", "high", re.compile(r"\bnew Function\s*\("), "new Function() is eval in disguise", "Use a real function or a parser."),
    ("tls-bypass", "high", re.compile(r"rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*[\"']?0|verify\s*:\s*false|verify\s*=\s*False|CERT_NONE"), "TLS certificate verification disabled", "Never disable verification outside a test."),
    ("sql-concat", "high", re.compile(r"\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\b[^;'\"`]{0,80}[\"'`]\s*\+", re.IGNORECASE), "SQL built by string concatenation", "Use parameterised queries."),
    ("shell-exec", "high", re.compile(r"\b(?:exec|execSync|os\.system|subprocess\.\w+)\s*\([^)]*(?:`|\$\{|\)\s*\+|shell\s*=\s*True)"), "Shell command built from a string", "Use an argument list and shell=False."),
    ("weak-hash", "medium", re.compile(r"createHash\s*\(\s*[\"'](?:md5|sha1)[\"']|hashlib\.(?:md5|sha1)\s*\(", re.IGNORECASE), "Weak hash (md5/sha1)", "Use sha256+; for passwords scrypt/argon2/bcrypt."),
    ("insecure-random", "medium", re.compile(r"(?:token|secret|password|nonce|salt|key)\w*\s*[:=][^;\n]{0,40}(?:Math\.random\(\)|random\.random\(\))", re.IGNORECASE), "Insecure random used for a security value", "Use secrets.token_bytes / crypto.randomBytes."),
    ("cors-open", "medium", re.compile(r"origin\s*:\s*(?:true|[\"']\*[\"'])|allow_origins\s*=\s*\[\s*[\"']\*[\"']"), "CORS allows any origin", "Allow only your own origins."),
    ("react-html", "medium", re.compile(r"dangerouslySetInnerHTML"), "Raw HTML injected into React", "Render text, or sanitise with a tested library."),
    ("open-redirect", "medium", re.compile(r"redirect\s*\(\s*(?:req|request)\.(?:query|params|body)"), "Redirect target taken from the request", "Allow-list the destination paths."),
    ("deserialize", "high", re.compile(r"\b(?:pickle\.loads?|yaml\.load\s*\(|unserialize\s*\(|vm\.runIn)"), "Unsafe deserialisation", "Use yaml.safe_load, JSON, or a schema-validated parser."),
    ("jwt-misuse", "high", re.compile(r"jwt\.decode\s*\(|algorithms?\s*:\s*\[\s*[\"']none[\"']]|jwt\.verify\s*\([^)]*verify\s*:\s*false|verify_signature[\"']?\s*:\s*False"), "JWT handled without verification", "Always verify the signature and pin the algorithm."),
    ("weak-cipher", "medium", re.compile(r"[\"'](?:aes-\d+-ecb|des-ede3?|rc4)[\"']|createCipheriv\s*\([^)]*ecb|MODE_ECB", re.IGNORECASE), "Weak cipher or ECB mode", "Use AES-256-GCM with a random IV."),
    ("static-iv", "medium", re.compile(r"createCipheriv\s*\([^)]*,\s*[\"'][^\"']{8,}[\"']\s*\)"), "Static IV in encryption", "Generate a random IV per message and store it with the ciphertext."),
    ("path-traversal", "high", re.compile(r"(?:readFile|createReadStream|sendFile|readFileSync|open)\s*\([^)]*(?:req|request)\.(?:query|params|body)"), "File path taken from the request", "Resolve inside a fixed root and reject paths that escape it."),
    ("proto-pollution", "medium", re.compile(r"(?:Object\.assign|merge|extend|update)\s*\([^,)]+,\s*(?:req|request)\.body"), "User input merged into an object", "Pick known fields or use a null-prototype object."),
    ("debug-on", "low", re.compile(r"debug\s*[:=]\s*true|app\.run\([^)]*debug\s*=\s*True", re.IGNORECASE), "Debug mode enabled", "Turn it off outside local development."),
    ("log-secret", "medium", re.compile(r"(?:console\.(?:log|error)|print|logger\.\w+)\s*\([^)]*(?:password|secret|token|api[_-]?key)", re.IGNORECASE), "Possible secret written to logs", "Log an id or a masked value instead."),
    ("credential-url", "high", re.compile(r"https?://[^/\s:@\"']+:[^/\s@\"']+@"), "Credentials embedded in a URL", "Move the credential to an environment variable."),
    ("innerhtml", "medium", re.compile(r"\.innerHTML\s*="), "innerHTML assignment", "Use textContent or a sanitiser."),
    ("plain-http", "low", re.compile(r"\bhttp://(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|www\.w3\.org|schemas\.xmlsoap\.org|www\.sitemaps\.org|ns\.adobe\.com|schemas\.android\.com|purl\.org)"), "Plain HTTP URL", "Use https:// so traffic cannot be read or changed in transit."),
]

# Patterns matched against the line with string literals removed, so a log
# line that merely mentions "token" is not a finding.
STRIP_STRINGS = {"log-secret"}

RULES = [
    {"id": "secrets-in-files", "title": "Known credential formats", "weight": 20},
    {"id": "generic-credentials", "title": "Generic credential assignments", "weight": 12},
    {"id": "env-files", "title": "Environment files", "weight": 16},
    {"id": "config-files", "title": "Credential config files", "weight": 10},
    {"id": "gitignore-gaps", "title": "Version-control hygiene", "weight": 6},
    {"id": "code-patterns", "title": "Dangerous code patterns", "weight": 14, "tier": "premium"},
    {"id": "dependencies", "title": "Dependency vulnerabilities", "weight": 14, "tier": "premium"},
    {"id": "versions-locked", "title": "Versions are locked", "weight": 12, "tier": "premium"},
    {"id": "duplicate-versions", "title": "No duplicate versions", "weight": 12, "tier": "premium"},
    {"id": "wasteful-polling", "title": "No wasteful polling", "weight": 12, "tier": "premium"},
    {"id": "tracked-secrets", "title": "Secret files tracked by git", "weight": 16, "tier": "premium"},
    {"id": "git-history", "title": "Leaked secrets in git history", "weight": 18, "tier": "deep"},
    {"id": "entropy-sweep", "title": "Wide entropy sweep", "weight": 12, "tier": "deep"},
    {"id": "infra", "title": "Infrastructure files", "weight": 10, "tier": "deep"},
    {"id": "cloudflare", "title": "Cloudflare Workers configuration", "weight": 12, "tier": "deep"},
]

CONFIG_FILES = {".npmrc", ".netrc", "id_rsa", "id_ed25519", ".pgpass"}


def _shannon(value: str) -> float:
    if not value:
        return 0.0
    counts: dict[str, int] = {}
    for ch in value:
        counts[ch] = counts.get(ch, 0) + 1
    h = 0.0
    for n in counts.values():
        p = n / len(value)
        h -= p * math.log2(p)
    return h


def _is_placeholder(value: str) -> bool:
    if PLACEHOLDER.match(value):
        return True
    return len(set(value)) == 1


def _mask(value: str) -> str:
    if len(value) <= 8:
        return "****"
    return value[:4] + "*" * min(12, len(value) - 4)


def _walk(root: Path) -> tuple[list[Path], bool]:
    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.endswith(".egg-info")]
        for name in filenames:
            if len(files) >= MAX_FILES:
                return files, True
            p = Path(dirpath) / name
            if p.suffix.lower() in SKIP_EXT or p.is_symlink():
                continue
            try:
                if p.stat().st_size > MAX_BYTES:
                    continue
            except OSError:
                continue
            files.append(p)
    return files, False


def _read_textable(file: Path) -> str | None:
    try:
        with open(file, "rb") as fh:
            data = fh.read(MAX_BYTES)
    except OSError:
        return None
    if b"\x00" in data[:8000]:
        return None
    return data.decode("utf-8", errors="ignore")


def _scan_file(file: Path, rel: str) -> list[dict]:
    findings: list[dict] = []
    text = _read_textable(file)
    if text is None:
        return findings
    for line_no, line in enumerate(text.splitlines(), 1):
        if len(line) > 4000:
            continue
        if "kernscan-ignore" in line:
            continue
        for _pid, label, rx in FORMAT_PATTERNS:
            m = rx.search(line)
            if m:
                findings.append({
                    "rule": "secrets-in-files", "severity": "high", "file": rel, "line": line_no,
                    "message": label + " committed in a file", "evidence": _mask(m.group(0)),
                })
        m = ASSIGN_RE.search(line)
        if m and _shannon(m.group(1)) >= 3.2 and not _is_placeholder(m.group(1)):
            findings.append({
                "rule": "generic-credentials", "severity": "medium", "file": rel, "line": line_no,
                "message": "Credential-looking assignment with a high-entropy value", "evidence": _mask(m.group(1)),
            })
    return findings


def _gitignore_covers_env(root: Path) -> bool:
    gi = root / ".gitignore"
    if not gi.is_file():
        return False
    try:
        text = gi.read_text(errors="ignore")
    except OSError:
        return False
    return bool(re.search(r"^\s*\.env(\.\*)?\s*$|^\s*\.env\b", text, re.MULTILINE))


def _env_findings(root: Path, rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    covered = _gitignore_covers_env(root)
    env_files = [r for r in rels if re.match(r"^\.env(\.|$)", os.path.basename(r)) and not re.search(r"\.(example|sample)$", os.path.basename(r))]
    for rel in env_files:
        findings.append({
            "rule": "env-files", "severity": "medium" if covered else "high", "file": rel, "line": 1,
            "message": "Environment file present - keep it out of commits and shared folders" if covered else "Environment file present and not covered by .gitignore",
            "evidence": ".gitignore" if covered else "add .env to .gitignore",
        })
    if env_files and not covered:
        findings.append({
            "rule": "gitignore-gaps", "severity": "low", "file": ".gitignore", "line": 1,
            "message": "Missing .env rule while .env files exist", "evidence": "add .env",
        })
    return findings


def _config_findings(rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    for rel in rels:
        base = os.path.basename(rel)
        if base in CONFIG_FILES:
            findings.append({
                "rule": "config-files", "severity": "medium", "file": rel, "line": 1,
                "message": "Credential config file in the project", "evidence": "remove it or keep it outside the repo",
            })
    return findings


def _git(root: Path, args: list[str], max_buffer: int = 16 * 1024 * 1024) -> str:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        capture_output=True, text=True, errors="ignore", timeout=60,
    ).stdout


def _has_git(root: Path) -> bool:
    try:
        out = subprocess.run(["git", "-C", str(root), "rev-parse", "--is-inside-work-tree"], capture_output=True, text=True, errors="ignore", timeout=30)
        return out.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _pattern_findings(files: list[Path], rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    for file, rel in zip(files, rels):
        text = _read_textable(file)
        if text is None:
            continue
        for line_no, line in enumerate(text.splitlines(), 1):
            if len(line) > 4000:
                continue
            if "kernscan-ignore" in line:
                continue
            for pid, severity, rx, message, fix in CODE_PATTERNS:
                probe = re.sub(r'"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\'|`(?:[^`\\]|\\.)*`', "", line) if pid in STRIP_STRINGS else line
                if rx.search(probe):
                    findings.append({"rule": "code-patterns", "severity": severity, "file": rel, "line": line_no, "message": message, "evidence": fix})
                    break
    return findings


def _dependency_check(root: Path, rels: list[str], include_dev: bool = False) -> dict:
    base = {"id": "dependencies", "title": "Dependency vulnerabilities", "findings": [], "count": 0}
    unsupported_names = {"requirements.txt", "requirements-dev.txt", "Pipfile", "Pipfile.lock", "pyproject.toml", "poetry.lock", "uv.lock", "Cargo.toml", "Cargo.lock", "go.mod", "go.sum", "Gemfile", "Gemfile.lock", "composer.json", "composer.lock", "pom.xml"}
    unsupported = [
        rel for rel in rels
        if Path(rel).name in unsupported_names
        or (Path(rel).name.lower().startswith("requirements") and Path(rel).name.lower().endswith(".txt"))
    ]
    lock_files = [rel for rel in rels if Path(rel).name == "package-lock.json"]
    has_manifest = any(Path(rel).name == "package.json" for rel in rels)
    if not has_manifest and not unsupported and not lock_files:
        return {**base, "status": "pass"}
    if not lock_files:
        if unsupported:
            name = unsupported[0]
            return {**base, "status": "unknown", "count": 1, "findings": [{"rule": "dependencies", "severity": "low", "file": name, "line": 1, "message": "Dependency manifest detected, but this ecosystem is not audited by the built-in npm audit check", "evidence": "This ecosystem was not marked as passing"}]}
        return {**base, "status": "unknown", "count": 1, "findings": [{"rule": "dependencies", "severity": "low", "file": "package.json", "line": 1, "message": "No package-lock.json - dependency versions are not pinned", "evidence": "run npm install to create one"}]}

    findings = []
    count = 0
    audit_failed = False
    args = ["npm", "audit", "--json"] + ([] if include_dev else ["--omit=dev"])
    for rel in lock_files:
        lock_dir = Path(rel).parent
        cwd = root / lock_dir if str(lock_dir) != "." else root
        try:
            proc = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=90, shell=(os.name == "nt"))
            report = json.loads(proc.stdout)
        except (OSError, subprocess.SubprocessError, TypeError, ValueError):
            audit_failed = True
            findings.append({"rule": "dependencies", "severity": "low", "file": rel, "line": 1, "message": "npm audit could not run (offline, unsupported lockfile version, or registry unavailable)", "evidence": "retry with a supported npm version and registry access"})
            continue
        vulns = report.get("metadata", {}).get("vulnerabilities", {})
        count += sum(vulns.get(key, 0) for key in (("low", "moderate", "high", "critical") if include_dev else ("moderate", "high", "critical")))
        for name, info in (report.get("vulnerabilities") or {}).items():
            sev = (info or {}).get("severity")
            if sev not in (("low", "moderate", "high", "critical") if include_dev else ("moderate", "high", "critical")):
                continue
            via = (info.get("via") or [{}])[0]
            title = via.get("title") if isinstance(via, dict) else "known vulnerability"
            findings.append({
                "rule": "dependencies", "severity": "high" if sev in ("high", "critical") else "medium" if sev == "moderate" else "low",
                "file": rel, "line": 1,
                "message": f"{name}: {title}" + (" (fix available)" if info.get("fixAvailable") else ""),
                "evidence": sev,
            })
    if unsupported:
        findings.append({"rule": "dependencies", "severity": "low", "file": unsupported[0], "line": 1, "message": "Unsupported dependency ecosystem(s) were not audited: " + ", ".join(unsupported), "evidence": "Only npm lockfiles are audited by this built-in check"})
    status = "warn" if any(item["severity"] != "low" for item in findings) else "unknown" if audit_failed or unsupported else "warn" if findings else "pass"
    return {"id": "dependencies", "title": "Dependency vulnerabilities", "status": status, "findings": findings[:20], "count": count}


def _tracked_secrets(root: Path) -> list[dict]:
    if not _has_git(root):
        return []
    findings: list[dict] = []
    for rel in _git(root, ["ls-files"]).splitlines():
        if not rel.strip():
            continue
        base = os.path.basename(rel)
        if (re.match(r"^\.env(\.|$)", base) and not re.search(r"\.(example|sample)$", base)) or (base.startswith(".dev.vars") and not re.search(r"\.(example|sample)$", base)):
            findings.append({"rule": "tracked-secrets", "severity": "high", "file": rel, "line": 1, "message": "Environment file is tracked by git", "evidence": "git rm --cached " + rel})
        elif re.search(r"\.(pem|key|p12|pfx)$", base) or base in ("id_rsa", "id_ed25519"):
            findings.append({"rule": "tracked-secrets", "severity": "high", "file": rel, "line": 1, "message": "Key material is tracked by git", "evidence": "git rm --cached " + rel})
    return findings[:20]


def _git_history_check(root: Path, ignore=lambda rel: False) -> dict:
    base = {"id": "git-history", "title": "Leaked secrets in git history", "findings": [], "count": 0}
    if not _has_git(root):
        return {**base, "status": "pass"}
    try:
        result = subprocess.run(
            ["git", "-C", str(root), "log", "-p", "--all", "--max-count=300", "--diff-filter=AM", "--no-color"],
            capture_output=True, text=True, errors="ignore", timeout=60,
        )
        if result.returncode != 0:
            raise subprocess.CalledProcessError(result.returncode, result.args)
        log = result.stdout
    except (OSError, subprocess.SubprocessError):
        return {**base, "status": "unknown", "findings": [{"rule": "git-history", "severity": "low", "file": ".git", "line": 1, "message": "Git history could not be read; history coverage is unknown", "evidence": "retry in a complete, readable clone"}], "count": 1}
    findings: list[dict] = []
    commit = ""
    current_file = ""
    for line in log.splitlines():
        m = re.match(r"^commit ([0-9a-f]{7,40})", line)
        if m:
            commit = m.group(1)[:7]
            continue
        hdr = re.match(r"^(?:--- a/|\+\+\+ b/)(.+)$", line)
        if hdr:
            current_file = hdr.group(1)
            continue
        if current_file and ignore(current_file):
            continue
        added = line.startswith("+") and not line.startswith("+++")
        removed = line.startswith("-") and not line.startswith("---")
        if not added and not removed:
            continue
        for _pid, label, rx in FORMAT_PATTERNS:
            m = rx.search(line)
            if m:
                findings.append({"rule": "git-history", "severity": "high", "file": "commit " + commit, "line": 1, "message": label + " in git history", "evidence": _mask(m.group(0))})
                break
        assign = ASSIGN_RE.search(line)
        if assign and _shannon(assign.group(1)) >= 3.2 and not _is_placeholder(assign.group(1)):
            findings.append({"rule": "git-history", "severity": "medium", "file": "commit " + commit, "line": 1, "message": "Credential-like assignment in git history", "evidence": _mask(assign.group(1))})
        if len(findings) >= 20:
            break
    return {"id": "git-history", "title": "Leaked secrets in git history", "status": "warn" if findings else "pass", "findings": findings[:20], "count": len(findings)}


ENTROPY_SKIP_FILE = re.compile(r"(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.min\.js|\.map)$")


def _entropy_sweep(files: list[Path], rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    token_re = re.compile(r"[A-Za-z0-9+/_=-]{32,}")
    for file, rel in zip(files, rels):
        if len(findings) >= 15:
            break
        if ENTROPY_SKIP_FILE.search(rel):
            continue
        text = _read_textable(file)
        if text is None:
            continue
        for line_no, line in enumerate(text.splitlines(), 1):
            if len(findings) >= 15:
                break
            if len(line) > 2000:
                continue
            if "kernscan-ignore" in line:
                continue
            if re.search(r"integrity|sha(?:1|256|512)|checksum|data:image|sourceMappingURL", line, re.IGNORECASE):
                continue
            for token in token_re.findall(line):
                if len(findings) >= 15:
                    break
                if any(rx.search(token) for _pid, _label, rx in FORMAT_PATTERNS):
                    continue
                if re.fullmatch(r"[0-9a-fA-F]+", token) and len(token) in (32, 40, 64):
                    continue  # plain hashes
                if _shannon(token) < 4.5:
                    continue
                try:
                    decoded = base64.b64decode(token, validate=False).decode("utf-8", errors="ignore")
                except (ValueError, TypeError):
                    decoded = ""
                hidden = next((label for _pid, label, rx in FORMAT_PATTERNS if rx.search(decoded)), None)
                if hidden:
                    findings.append({"rule": "entropy-sweep", "severity": "high", "file": rel, "line": line_no, "message": "Base64-encoded " + hidden, "evidence": _mask(token)})
                elif re.search(r"(?:key|secret|token|pass|auth)", line, re.IGNORECASE):
                    findings.append({"rule": "entropy-sweep", "severity": "medium", "file": rel, "line": line_no, "message": "High-entropy value near a credential name", "evidence": _mask(token)})
                else:
                    findings.append({"rule": "entropy-sweep", "severity": "low", "file": rel, "line": line_no, "message": "High-entropy string - review if it is a secret", "evidence": _mask(token)})
    return findings


def _infra_findings(files: list[Path], rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    for file, rel in zip(files, rels):
        base = os.path.basename(rel)
        text = _read_textable(file)
        if text is None:
            continue
        if base == "package.json":
            try:
                pkg = json.loads(text)
            except ValueError:
                pkg = {}
            for hook, script in (pkg.get("scripts") or {}).items():
                if hook not in ("preinstall", "install", "postinstall", "prepare") or not script:
                    continue
                dangerous = bool(re.search(r"(?:curl|wget|node\s+-e|powershell|bash\s+-c|\|\s*(?:sh|bash))", script, re.IGNORECASE))
                findings.append({"rule": "infra", "severity": "high" if dangerous else "low", "file": rel, "line": 1, "message": f"Package runs code on install ({hook})", "evidence": "fetches or runs code - review before installing" if dangerous else "review the script"})
        if re.match(r"^Dockerfile", base, re.IGNORECASE):
            if not re.search(r"^\s*USER\s+(?!root)\S+", text, re.MULTILINE):
                findings.append({"rule": "infra", "severity": "medium", "file": rel, "line": 1, "message": "Container has no non-root USER", "evidence": "add USER app"})
            if re.search(r"^\s*FROM\s+\S+:latest", text, re.MULTILINE):
                findings.append({"rule": "infra", "severity": "low", "file": rel, "line": 1, "message": "FROM uses the mutable :latest tag", "evidence": "pin a digest or version"})
        if re.search(r"\.github[\\/]workflows[\\/].+\.ya?ml$", rel):
            if "pull_request_target" in text:
                findings.append({"rule": "infra", "severity": "high", "file": rel, "line": 1, "message": "pull_request_target runs with repository secrets on untrusted code", "evidence": "use pull_request"})
            if re.search(r"permissions:\s*write-all", text):
                findings.append({"rule": "infra", "severity": "medium", "file": rel, "line": 1, "message": "Workflow has write-all permissions", "evidence": "scope permissions per job"})
            if re.search(r"uses:\s*[^\s@]+@(?:main|master)\b", text):
                findings.append({"rule": "infra", "severity": "low", "file": rel, "line": 1, "message": "Action runs from a moving branch", "evidence": "pin a tag or commit"})
            if re.search(r"secrets:\s*inherit", text):
                findings.append({"rule": "infra", "severity": "medium", "file": rel, "line": 1, "message": "Job inherits every secret", "evidence": "pass only the secrets used"})
    return findings


def _strip_jsonc_comments(source: str) -> str:
    output = []
    in_string = False
    escaped = False
    i = 0
    while i < len(source):
        ch = source[i]
        if in_string:
            output.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            i += 1
        elif ch == '"':
            in_string = True
            output.append(ch)
            i += 1
        elif source.startswith("//", i):
            end = source.find("\n", i)
            if end < 0:
                break
            output.append("\n")
            i = end + 1
        elif source.startswith("/*", i):
            end = source.find("*/", i + 2)
            if end < 0:
                raise ValueError("unterminated JSONC comment")
            output.append(" ")
            i = end + 2
        else:
            output.append(ch)
            i += 1

    source = "".join(output)
    output = []
    in_string = False
    escaped = False
    i = 0
    while i < len(source):
        ch = source[i]
        if in_string:
            output.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
        elif ch == '"':
            in_string = True
            output.append(ch)
        elif ch == ",":
            following = i + 1
            while following < len(source) and source[following].isspace():
                following += 1
            if following >= len(source) or source[following] not in "]}":
                output.append(ch)
        else:
            output.append(ch)
        i += 1
    return "".join(output)


def _parse_toml_worker_config(text: str) -> dict:
    config: dict = {"vars": {}}
    section = ""
    for raw in text.splitlines():
        line = re.sub(r"\s+#.*$", "", raw).strip()
        if not line or line.startswith("#"):
            continue
        table = re.fullmatch(r"\[([^\]]+)\]", line)
        if table:
            section = table.group(1).strip()
            continue
        assignment = re.match(r"^([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$", line)
        if not assignment:
            continue
        key, raw_value = assignment.groups()
        value = raw_value
        if len(value) >= 2 and value[0] in "\"'" and value[-1] == value[0]:
            value = value[1:-1]
        if not section:
            config[key] = value
        if section == "vars" or re.fullmatch(r"env\.[^.]+\.vars", section):
            config["vars"][key] = value
        if section == "observability":
            config.setdefault("observability", {})[key] = value.lower() == "true"
        if section == "observability.traces":
            config.setdefault("observability", {}).setdefault("traces", {})[key] = value.lower() == "true"
    return config


def _worker_config(text: str, suffix: str) -> dict:
    text = text.lstrip("\ufeff")  # Windows editors may save a UTF-8 BOM
    if suffix.lower() == ".toml":
        return _parse_toml_worker_config(text)
    return json.loads(_strip_jsonc_comments(text))


def _is_secret_worker_var(name: str, value) -> bool:
    if not isinstance(value, str):
        return False
    v = value.strip()
    if len(v) < 8 or _is_placeholder(v):
        return False
    if re.fullmatch(r"(?:true|false|yes|no|on|off|none|null|undefined)", v, re.IGNORECASE):
        return False
    # A URL with embedded credentials is a secret; a plain URL is public config.
    if re.match(r"^[a-z][a-z0-9+.-]*://[^/\s:@]+:[^/\s@]+@", v, re.IGNORECASE):
        return True
    if re.match(r"^[a-z][a-z0-9+.-]*://", v, re.IGNORECASE):
        return False
    if re.search(r"(?:secret|token|password|passwd|api[_-]?key|access[_-]?key|credential|private[_-]?key|client[_-]?secret|auth[_-]?key)", name, re.IGNORECASE):
        return True
    if len(v) < 20 or not re.fullmatch(r"[A-Za-z0-9+/=_.-]+", v):
        return False
    if not re.search(r"[0-9]", v) and not (re.search(r"[A-Z]", v) and re.search(r"[a-z]", v)):
        return False
    return _shannon(v) >= 3.5


def _is_ignored_by_gitignore(root: Path, rel: str) -> bool:
    try:
        lines = (root / ".gitignore").read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return False
    base = Path(rel).name
    ignored = False
    for raw in lines:
        rule = raw.strip()
        if not rule or rule.startswith("#"):
            continue
        negate = rule.startswith("!")
        if negate:
            rule = rule[1:]
        rule = rule.lstrip("/")
        candidate = rel if "/" in rule else base
        if fnmatch.fnmatchcase(candidate, rule):
            ignored = not negate
    return ignored


def _cloudflare_check(root: Path, files: list[Path], rels: list[str]) -> dict:
    by_name = {Path(rel).name: (rel, file) for file, rel in zip(files, rels)}
    config_names = ("wrangler.jsonc", "wrangler.json", "wrangler.toml")
    configs = [by_name[name] for name in config_names if name in by_name]
    typed_config = by_name.get("cloudflare.config.ts")
    has_dev_vars = any(Path(rel).name.startswith(".dev.vars") for rel in rels)
    relevant = []
    for file, rel in zip(files, rels):
        text = _read_textable(file)
        if text is not None:
            relevant.append((file, rel, text))
    has_worker_patterns = any(re.search(r"\b(?:ctx\s*\.\s*passThroughOnException\s*\(|\bctx\b|\bwaitUntil\b|\bnode:)", text) for _file, _rel, text in relevant)
    if not configs and typed_config is None and not has_worker_patterns and not has_dev_vars:
        return {"id": "cloudflare", "title": "Cloudflare Workers configuration", "status": "pass", "findings": [], "count": 0, "summary": "No Cloudflare Workers configuration or runtime patterns were detected."}

    findings: list[dict] = []

    def add(severity: str, file: str, message: str, evidence: str) -> None:
        findings.append({"rule": "cloudflare", "severity": severity, "file": file, "line": 1, "message": message, "evidence": evidence})

    if "wrangler.toml" in by_name:
        add("low", "wrangler.toml", "Wrangler uses TOML; JSONC is easier for tooling and supports comments.", "wrangler.jsonc is the preferred config format")

    config: dict = {}
    config_file = configs[0][0] if configs else typed_config[0] if typed_config else "cloudflare.config.ts"
    config_parsed = False
    if configs:
        try:
            rel, file = configs[0]
            config = _worker_config(file.read_text(encoding="utf-8", errors="ignore"), Path(rel).suffix)
            config_parsed = True
        except (OSError, ValueError, TypeError):
            add("low", config_file, "Worker config could not be parsed, so configuration checks are incomplete.", "fix JSONC/JSON/TOML syntax")

    if config_parsed:
        date_text = config.get("compatibility_date", "")
        parsed_date = None
        if isinstance(date_text, str):
            try:
                parsed_date = date.fromisoformat(date_text)
                if parsed_date.isoformat() != date_text:
                    parsed_date = None
            except ValueError:
                pass
        if not date_text:
            add("medium", config_file, "Worker config is missing compatibility_date.", "set an explicit YYYY-MM-DD date")
        elif parsed_date is None:
            add("medium", config_file, "Worker compatibility_date is not a valid YYYY-MM-DD date.", str(date_text)[:40])
        elif (datetime.now(timezone.utc).date() - parsed_date).days > 365:
            add("low", config_file, "Worker compatibility_date is more than one year old.", date_text)

        node_import = any(re.search(r"(?:\bfrom\s*|\bimport\s*\(|\brequire\s*\()\s*['\"]node:|\bimport\s*['\"]node:", text) for _file, _rel, text in relevant)
        flags = config.get("compatibility_flags", [])
        if isinstance(flags, str):
            flags = re.findall(r"['\"]([^'\"]+)['\"]", flags)
        date_enables_node_compat = isinstance(date_text, str) and date_text >= "2026-08-04"
        if node_import and "nodejs_compat" not in flags and not date_enables_node_compat:
            add("medium", config_file, "Code imports node: APIs but Node.js compatibility is not enabled.", "add nodejs_compat to compatibility_flags")

        vars_values = dict(config.get("vars") or {}) if isinstance(config.get("vars"), dict) else {}
        envs = config.get("env") or {}
        if isinstance(envs, dict):
            for env in envs.values():
                if isinstance(env, dict) and isinstance(env.get("vars"), dict):
                    vars_values.update(env["vars"])
        for name, value in vars_values.items():
            if _is_secret_worker_var(str(name), value):
                add("high", config_file, f"Worker vars entry {name} looks like a secret; vars are plain text config.", "move the value to a Wrangler secret; value omitted")

        observability = config.get("observability") or {}
        if not isinstance(observability, dict):
            observability = {}
        if observability.get("enabled") is not True:
            add("low", config_file, "Worker observability logs are not enabled.", "set observability.enabled = true")
        traces = observability.get("traces") or {}
        if not isinstance(traces, dict) or traces.get("enabled") is not True:
            add("low", config_file, "Worker trace observability is not enabled.", "set observability.traces.enabled = true")
    elif not configs and typed_config:
        add("low", typed_config[0], "cloudflare.config.ts is present; runtime configuration checks are not parsed by this scanner.", "review compatibility, vars and observability manually")

    dev_vars = [rel for rel in rels if Path(rel).name.startswith(".dev.vars") and not re.search(r"\.(?:example|sample)$", rel, re.IGNORECASE)]
    for rel in dev_vars:
        if not _is_ignored_by_gitignore(root, rel):
            add("high", rel, "Local .dev.vars file is not covered by .gitignore.", "add .dev.vars* to .gitignore")
    if _has_git(root):
        try:
            tracked = _git(root, ["ls-files"]).splitlines()
            for rel in tracked:
                if Path(rel).name.startswith(".dev.vars") and not re.search(r"\.(?:example|sample)$", rel, re.IGNORECASE):
                    add("high", rel, "Local .dev.vars file is tracked by git.", "remove it from the index and rotate any exposed secrets")
        except (OSError, subprocess.SubprocessError):
            add("low", ".git", "Could not inspect tracked .dev.vars files.", "git ls-files failed")

    generated_types = any(Path(rel).name == "worker-configuration.d.ts" for rel in rels)
    handwritten_env = any(Path(rel).suffix in (".ts", ".tsx") and re.search(r"\b(?:interface\s+Env\b|type\s+Env\s*=)", text) for _file, rel, text in relevant)
    if handwritten_env and not generated_types:
        add("low", "TypeScript", "A hand-written Env type exists without worker-configuration.d.ts.", "generate binding types with wrangler types")

    for _file, rel, text in relevant:
        if re.search(r"\bctx\s*\.\s*passThroughOnException\s*\(", text):
            add("low", rel, "ctx.passThroughOnException() can hide Worker failures by forwarding to the origin.", "return an explicit error response and log the failure")
        if re.search(r"\b(?:const|let|var)\s*\{[^}]*\bwaitUntil\b[^}]*\}\s*=\s*ctx\b", text):
            add("low", rel, "Destructuring waitUntil from ctx loses its receiver.", "call ctx.waitUntil(...) directly")

    status = "warn" if any(item["severity"] in ("high", "medium") for item in findings) else "unknown" if configs and not config_parsed else "warn" if findings else "pass"
    return {"id": "cloudflare", "title": "Cloudflare Workers configuration", "status": status, "findings": findings, "count": len(findings)}


def _load_ignore(root: Path):
    """Matcher for .kernscanignore: one glob per line, # comments."""
    f = root / ".kernscanignore"
    if not f.is_file():
        return lambda rel: False
    rules = []
    for line in f.read_text(errors="ignore").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        dir_only = line.endswith("/")
        if dir_only:
            line = line[:-1]
        rx = re.escape(line).replace(r"\*\*", "\x00").replace(r"\*", "[^/]*").replace("\x00", ".*")
        rules.append(re.compile("^" + rx + ("/" if dir_only else "(?:/|$)")))
    return lambda rel: any(r.search(rel) for r in rules)


def _version_lock_findings(abs_root: Path, rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    for rel in rels:
        if Path(rel).name != "requirements.txt":
            continue
        text = _read_textable(abs_root / rel)
        if text is None:
            continue
        for i, line in enumerate(text.splitlines(), start=1):
            raw = line.strip()
            if not raw or raw.startswith("#") or "kernscan-ignore" in raw:
                continue
            if "==" not in raw:
                findings.append({
                    "rule": "versions-locked",
                    "severity": "medium",
                    "file": rel,
                    "line": i,
                    "message": "requirements.txt entry is not pinned: " + raw,
                    "evidence": "pin it, e.g. pkg==1.2.3",
                })
    return findings


def _duplicate_version_findings(rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    dup_re = re.compile(r"(_backup|_old|_v\d)$")
    for rel in rels:
        base = Path(rel).name
        if "." in base:
            base = base.rsplit(".", 1)[0]
        if dup_re.search(base):
            findings.append({
                "rule": "duplicate-versions",
                "severity": "low",
                "file": rel,
                "line": 1,
                "message": "Possible duplicate version copy: " + Path(rel).name,
                "evidence": "keep the copy that is actually used",
            })
    return findings


def _polling_findings(files: list[Path], rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    js_exts = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}
    interval_re = re.compile(r"\bsetInterval\s*\(")
    for idx, file in enumerate(files):
        if file.suffix not in js_exts:
            continue
        text = _read_textable(file)
        if text is None:
            continue
        for i, line in enumerate(text.splitlines(), start=1):
            if len(line) > 4000 or "kernscan-ignore" in line:
                continue
            if interval_re.search(line):
                findings.append({
                    "rule": "wasteful-polling",
                    "severity": "medium",
                    "file": rels[idx],
                    "line": i,
                    "message": "setInterval polling detected - pause when the screen is hidden and clean up on unmount",
                    "evidence": line.strip()[:60],
                })
    return findings[:20]


def code_scan(root: str | Path, depth: str = "standard") -> dict:
    """Scan a directory for leaked secrets and dangerous patterns.

    depth: "standard" | "premium" | "deep"
    """
    depth = depth if depth in ("premium", "deep") else "standard"
    abs_root = Path(root).resolve()
    if not abs_root.is_dir():
        raise NotADirectoryError("Not a directory: " + str(root))
    ignore = _load_ignore(abs_root)
    walked, truncated = _walk(abs_root)
    files = [f for f in walked if not ignore(f.relative_to(abs_root).as_posix())]
    ignored_files = len(walked) - len(files)
    rels = [f.relative_to(abs_root).as_posix() for f in files]

    all_findings: list[dict] = []
    for file, rel in zip(files, rels):
        all_findings.extend(_scan_file(file, rel))
    all_findings.extend(_env_findings(abs_root, rels))
    all_findings.extend(_config_findings(rels))

    if depth != "standard":
        all_findings.extend(_pattern_findings(files, rels))
        all_findings.extend(_tracked_secrets(abs_root))
        all_findings.extend(_version_lock_findings(abs_root, rels))
        all_findings.extend(_duplicate_version_findings(rels))
        all_findings.extend(_polling_findings(files, rels))
    if depth == "deep":
        all_findings.extend(_entropy_sweep(files, rels))
        all_findings.extend(_infra_findings(files, rels))

    extra = []
    if depth != "standard":
        extra.append(_dependency_check(abs_root, rels, include_dev=depth == "deep"))
    if depth == "deep":
        extra.append(_git_history_check(abs_root, ignore))
        extra.append(_cloudflare_check(abs_root, files, rels))
    extra_ids = {c["id"] for c in extra}

    active = [
        r for r in RULES
        if r["id"] not in extra_ids
        and ("tier" not in r or (r["tier"] == "premium" and depth != "standard") or (r["tier"] == "deep" and depth == "deep"))
    ]
    checks = []
    for rule in active:
        hits = [f for f in all_findings if f["rule"] == rule["id"]]
        checks.append({"id": rule["id"], "title": rule["title"], "status": "warn" if hits else "pass", "findings": hits[:20], "count": len(hits)})
    for c in extra:
        checks.append(c)
        for f in c["findings"]:
            all_findings.append({**f, "rule": c["id"]})

    checks.append({
        "id": "scan-coverage", "title": "Scan coverage",
        "status": "unknown" if truncated else "pass", "findings": [], "count": 0,
        "summary": f"The {MAX_FILES:,}-file limit was reached; unvisited files may contain additional findings." if truncated else f"All {len(files):,} eligible files were inspected.",
    })

    score = 100
    for check in checks:
        hits = [f for f in all_findings if f["rule"] == check["id"]]
        penalty = sum(18 if f["severity"] == "high" else 8 if f["severity"] == "medium" else 3 for f in hits)
        weight = next((r["weight"] for r in RULES if r["id"] == check["id"]), 12)
        score -= min(weight, penalty)
    score = max(0, min(100, score))
    grade = "A" if score >= 90 else "B" if score >= 80 else "C" if score >= 70 else "D" if score >= 60 else "F"

    return {
        "target": abs_root.name,
        "depth": depth,
        "filesScanned": len(files),
        "ignoredFiles": ignored_files,
        "coverage": {"complete": not truncated, "fileLimit": MAX_FILES},
        "score": score,
        "grade": grade,
        "totals": {
            "high": sum(1 for f in all_findings if f["severity"] == "high"),
            "medium": sum(1 for f in all_findings if f["severity"] == "medium"),
            "low": sum(1 for f in all_findings if f["severity"] == "low"),
        },
        "checks": checks,
    }


CODE_TIERS = [
    {"id": "standard", "title": "Working tree surface", "checks": ["secrets-in-files", "generic-credentials", "env-files", "config-files", "gitignore-gaps"]},
    {"id": "premium", "title": "Code patterns, dependencies, tracked secrets", "checks": ["code-patterns", "dependencies", "tracked-secrets"]},
    {"id": "deep", "title": "History, infra, entropy and Cloudflare", "checks": ["git-history", "entropy-sweep", "infra", "cloudflare"]},
]
