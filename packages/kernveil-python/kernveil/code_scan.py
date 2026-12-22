"""Kernveil - codebase scan.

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
import json
import math
import os
import re
import subprocess
from pathlib import Path

MAX_FILES = 5000
MAX_BYTES = 1024 * 1024

SKIP_DIRS = {
    "node_modules", ".git", "dist", "build", ".next", ".nuxt", "out",
    "coverage", "vendor", ".cache", ".vercel", ".turbo", "target", "bin", "obj",
    "__pycache__", ".venv", "venv", ".pytest_cache", ".mypy_cache", ".ruff_cache",
    "site-packages", "egg-info",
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
    {"id": "tracked-secrets", "title": "Secret files tracked by git", "weight": 16, "tier": "premium"},
    {"id": "git-history", "title": "Leaked secrets in git history", "weight": 18, "tier": "deep"},
    {"id": "entropy-sweep", "title": "Wide entropy sweep", "weight": 12, "tier": "deep"},
    {"id": "infra", "title": "Infrastructure files", "weight": 10, "tier": "deep"},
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
            "message": "Environment file " + ("is gitignored - keep it out of the repo" if covered else "is NOT gitignored"),
            "evidence": ".gitignore" if covered else "add .env to .gitignore",
        })
    if env_files and not covered:
        findings.append({
            "rule": "gitignore-gaps", "severity": "medium", "file": ".gitignore", "line": 1,
            "message": "Missing .env rule while .env files exist", "evidence": "add .env",
        })
    return findings


def _config_findings(rels: list[str]) -> list[dict]:
    findings: list[dict] = []
    for rel in rels:
        base = os.path.basename(rel)
        if base in CONFIG_FILES:
            findings.append({
                "rule": "config-files", "severity": "high", "file": rel, "line": 1,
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
            return {**base, "status": "unknown", "count": 1, "findings": [{"rule": "dependencies", "severity": "low", "file": name, "line": 1, "message": "Dependency manifest detected, but this ecosystem is not audited by the built-in npm check", "evidence": "This ecosystem was not marked as passing"}]}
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
        findings.append({"rule": "dependencies", "severity": "low", "file": unsupported[0], "line": 1, "message": "Unsupported dependency ecosystem(s) were not audited: " + ", ".join(unsupported), "evidence": "Only root npm dependencies are audited by this Python check"})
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
        if re.match(r"^\.env(\.|$)", base) and not re.search(r"\.(example|sample)$", base):
            findings.append({"rule": "tracked-secrets", "severity": "high", "file": rel, "line": 1, "message": "Environment file is tracked by git", "evidence": "git rm --cached " + rel})
        elif re.search(r"\.(pem|key|p12|pfx)$", base) or base in ("id_rsa", "id_ed25519"):
            findings.append({"rule": "tracked-secrets", "severity": "high", "file": rel, "line": 1, "message": "Key material is tracked by git", "evidence": "git rm --cached " + rel})
    return findings[:20]


def _git_history_check(root: Path, ignore=lambda rel: False) -> dict:
    base = {"id": "git-history", "title": "Leaked secrets in git history", "findings": [], "count": 0}
    if not _has_git(root):
        return {**base, "status": "pass"}
    log = _git(root, ["log", "-p", "--all", "--max-count=300", "--diff-filter=AM", "--no-color"], 24 * 1024 * 1024)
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


def _load_ignore(root: Path):
    """Matcher for .kernveilignore: one glob per line, # comments."""
    f = root / ".kernveilignore"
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
    if depth == "deep":
        all_findings.extend(_entropy_sweep(files, rels))
        all_findings.extend(_infra_findings(files, rels))

    extra = []
    if depth != "standard":
        extra.append(_dependency_check(abs_root, rels, include_dev=depth == "deep"))
    if depth == "deep":
        extra.append(_git_history_check(abs_root, ignore))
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
    {"id": "deep", "title": "History, infra and entropy", "checks": ["git-history", "entropy-sweep", "infra"]},
]
