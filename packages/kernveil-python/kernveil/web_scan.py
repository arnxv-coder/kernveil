"""Kernveil - website scan.

Interrogates a live domain over DNS and HTTP and returns a graded report.
Only public addresses are contacted (the SSRF guard refuses private,
loopback, link-local and cloud-metadata ranges), and nothing about the
visitor is stored.

Every check reports one of: pass, warn, fail, unknown. A check that could
not be completed says why - nothing is guessed.
"""

from __future__ import annotations

import base64
import concurrent.futures
import http.client
import ipaddress
import json
import random
import re
import socket
import ssl
import string
import time
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = "Kernveil/0.1 (+https://kernveil.vercel.app)"
TIMEOUT = 8
MAX_BODY = 256 * 1024

TYPE_CODES = {"A": 1, "AAAA": 28, "MX": 15, "TXT": 16, "CAA": 257, "DS": 43, "NS": 2}

DKIM_SELECTORS = ["default", "google", "selector1", "selector2", "k1", "mail", "s1"]

STANDARD_PATHS = [".env", ".git/config", "backup.sql", "wp-config.php.bak", ".DS_Store"]
PREMIUM_PATHS = [".env.local", ".env.production", ".aws/credentials", "config.json", "secrets.json"]
DEEP_PATHS = [".ssh/id_rsa", "id_rsa", "database.sql", "dump.sql", "backup.zip", "phpinfo.php", "server-status", ".svn/entries"]

SUBDOMAIN_NAMES = ["admin", "dev", "staging", "test", "api", "mail", "vpn", "git", "internal", "jira", "jenkins", "db"]

CHECKS = [
    {"id": "https", "title": "HTTPS enforced", "tier": "standard"},
    {"id": "certificate", "title": "TLS certificate", "tier": "standard"},
    {"id": "headers", "title": "Security headers", "tier": "standard"},
    {"id": "spf", "title": "SPF", "tier": "standard"},
    {"id": "dkim", "title": "DKIM", "tier": "standard"},
    {"id": "dmarc", "title": "DMARC", "tier": "standard"},
    {"id": "dnssec", "title": "DNSSEC", "tier": "standard"},
    {"id": "caa", "title": "CAA", "tier": "standard"},
    {"id": "mx", "title": "Mail routing (MX)", "tier": "standard"},
    {"id": "security-txt", "title": "security.txt", "tier": "standard"},
    {"id": "exposed-files", "title": "Exposed sensitive files", "tier": "standard"},
    {"id": "cors-policy", "title": "Cross-origin policy", "tier": "premium"},
    {"id": "cookie-security", "title": "Cookie security", "tier": "premium"},
    {"id": "csp-quality", "title": "Content security policy quality", "tier": "premium"},
    {"id": "http-methods", "title": "HTTP methods & stack disclosure", "tier": "deep"},
    {"id": "redirect-chain", "title": "Redirect chain", "tier": "deep"},
    {"id": "subdomains", "title": "Subdomain exposure", "tier": "deep"},
]

WEIGHTS = {
    "https": 15, "certificate": 15, "headers": 12, "spf": 6, "dkim": 6, "dmarc": 8,
    "dnssec": 6, "caa": 4, "mx": 3, "security-txt": 3, "exposed-files": 14,
    "cors-policy": 8, "cookie-security": 7, "csp-quality": 5,
    "http-methods": 4, "redirect-chain": 4, "subdomains": 4,
}

FIXES = {
    "https": "Redirect HTTP to HTTPS and set HSTS with a max-age of at least one year. Add includeSubDomains only after verifying every subdomain supports HTTPS; treat preload as an explicit opt-in.",
    "certificate": "Renew the certificate and serve the full chain.",
    "headers": "Add Content-Security-Policy, X-Frame-Options and X-Content-Type-Options.",
    "spf": "Publish one SPF record ending in -all.",
    "dkim": "Enable DKIM for your mail provider.",
    "dmarc": "Publish a DMARC record starting with p=none, then tighten.",
    "dnssec": "Enable DNSSEC at your registrar.",
    "caa": "Add a CAA record allowing only your certificate authority.",
    "mx": "Add MX records if the domain receives mail.",
    "security-txt": "Publish /.well-known/security.txt with a Contact field.",
    "exposed-files": "Remove the file from the web root or block it at the server.",
    "cors-policy": "Allow only required origins. Do not reflect arbitrary Origin values when credentials are allowed.",
    "cookie-security": "Use Secure on cookies, HttpOnly on session cookies, and an appropriate SameSite policy; inspect authentication routes too.",
    "csp-quality": "Use a restrictive Content-Security-Policy and avoid wildcard script sources or unsafe-inline/unsafe-eval where feasible.",
    "http-methods": "Disable OPTIONS/TRACE on the edge and hide stack headers.",
    "redirect-chain": "Redirect straight to the final HTTPS URL.",
    "subdomains": "Retire unused subdomains or put them behind auth.",
}


# ---------------------------------------------------------------- helpers

def normalize_host(raw: str) -> str:
    """Strip scheme, path, port and userinfo; validate; return the hostname."""
    if not raw or not isinstance(raw, str):
        raise ValueError("Enter a domain to scan.")
    value = raw.strip().lower()
    value = re.sub(r"^[a-z][a-z0-9+.-]*://", "", value)
    value = re.split(r"[/?#]", value)[0]
    value = value.rsplit("@", 1)[-1]
    value = re.sub(r":\d+$", "", value)
    value = value.strip(".")
    if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}", value):
        raise ValueError("That does not look like a domain.")
    if value.rsplit(".", 1)[1] in ("example", "test", "invalid", "localhost"):
        raise ValueError("That domain cannot be resolved publicly.")
    return value


def is_blocked_address(ip: str) -> bool:
    """True for anything that is not a public unicast address."""
    addr = ipaddress.ip_address(ip.split("%")[0])
    if addr.version == 6:
        if addr.ipv4_mapped is not None:
            return is_blocked_address(str(addr.ipv4_mapped))
        if addr.sixtofour is not None:
            return is_blocked_address(str(addr.sixtofour))
    return not addr.is_global


def resolve_public(host: str) -> list[str]:
    """Resolve a hostname; refuse if any answer is non-public."""
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except socket.gaierror as err:
        raise ValueError("That domain cannot be resolved publicly.") from err
    addresses = sorted({info[4][0] for info in infos})
    if not addresses:
        raise ValueError("That domain cannot be resolved publicly.")
    if any(is_blocked_address(a) for a in addresses):
        raise ValueError("That domain resolves to a private address and cannot be scanned.")
    return addresses


def parse_allow_header(value: str) -> list[str]:
    return [m.strip().upper() for m in re.split(r"[,\s]+", value or "") if m.strip()]


def _check(rule: str, title: str, status: str, summary: str, evidence: str | None = None, fix: str | None = None) -> dict:
    return {
        "rule": rule, "title": title, "status": status, "summary": summary,
        "evidence": evidence, "weight": WEIGHTS.get(rule, 1), "fix": fix if status in ("warn", "fail") else None,
    }


def _lower_headers(headers) -> dict[str, str]:
    result = {}
    for key, value in (headers or {}).items():
        lowered = key.lower()
        if lowered == "set-cookie" and lowered in result:
            result[lowered] += ", " + value
        else:
            result[lowered] = value
    return result


def _fetch(url: str, method: str = "GET", timeout: int = TIMEOUT, max_bytes: int = MAX_BODY, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], bytes]:
    """One request, no redirects followed. Returns (status, headers, body)."""
    req = urllib.request.Request(url, method=method, headers={"User-Agent": USER_AGENT, "Accept": "*/*", **(headers or {})})

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *_args, **_kwargs):
            return None

    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as res:
            return res.status, _lower_headers(res.headers), res.read(max_bytes)
    except urllib.error.HTTPError as err:
        try:
            body = err.read(max_bytes)
        except Exception:
            body = b""
        return err.code, _lower_headers(err.headers), body


def _doh(name: str, rtype: str, timeout: int = 6) -> list[str]:
    """DNS over HTTPS via dns.google. Returns the answer data strings."""
    url = "https://dns.google/resolve?name=" + urllib.parse.quote(name) + "&type=" + urllib.parse.quote(rtype)
    req = urllib.request.Request(url, headers={"Accept": "application/dns-json", "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        data = json.loads(res.read(MAX_BODY))
    code = TYPE_CODES.get(rtype)
    return [str(a.get("data", "")) for a in data.get("Answer", []) if a.get("type") == code]


def _doh_authenticated(name: str, rtype: str = "A") -> bool | None:
    url = "https://dns.google/resolve?name=" + urllib.parse.quote(name) + "&type=" + rtype
    req = urllib.request.Request(url, headers={"Accept": "application/dns-json", "User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=6) as res:
            data = json.loads(res.read(MAX_BODY))
        return bool(data.get("AD"))
    except Exception:
        return None


# ---------------------------------------------------------------- checks

def _home_page(host: str, cache: dict) -> tuple[int, dict[str, str], bytes] | None:
    if "home" not in cache:
        try:
            cache["home"] = _fetch("https://" + host + "/")
        except Exception:
            cache["home"] = None
    return cache["home"]


def _assess_hsts(value: str | None) -> tuple[str, str]:
    if not value:
        return "warn", "Strict-Transport-Security is missing."
    directives = [part.strip() for part in value.split(";")]
    max_age = [part for part in directives if re.match(r"^max-age\s*=", part, re.I)]
    if len(max_age) != 1:
        return "fail", "HSTS must contain exactly one numeric max-age directive."
    match = re.fullmatch(r"max-age\s*=\s*(\d+)", max_age[0], re.I)
    if not match:
        return "fail", "HSTS max-age is malformed."
    age = int(match.group(1))
    if age == 0:
        return "fail", "HSTS max-age=0 disables the policy."
    if age < 31_536_000:
        return "warn", "HSTS expires in less than one year."
    return "pass", "HSTS is enabled for at least one year."


def _check_https(host: str, cache: dict) -> dict:
    try:
        status, headers, _ = _fetch("http://" + host + "/", timeout=6)  # kernveil-ignore: cleartext probe
    except Exception:
        status, headers = None, {}
    if status in (301, 302, 303, 307, 308) and (headers.get("location") or "").startswith("https://"):
        home = _home_page(host, cache)
        hsts = home[1].get("strict-transport-security") if home else None
        hsts_status, hsts_summary = _assess_hsts(hsts)
        if hsts_status == "fail":
            return _check("https", "HTTPS enforced", "fail", "HTTP redirects to HTTPS, but " + hsts_summary.lower(), hsts or "malformed HSTS")
        if hsts_status == "warn":
            return _check("https", "HTTPS enforced", "warn", "HTTP redirects to HTTPS, but " + hsts_summary.lower(), hsts or "HTTP redirect observed")
        return _check("https", "HTTPS enforced", "pass", "HTTP redirects to HTTPS and " + hsts_summary.lower(), hsts[:140])
    if status is None:
        return _check("https", "HTTPS enforced", "unknown", "Could not reach the host over HTTP.", "connection failed")
    return _check("https", "HTTPS enforced", "fail", "The site answers over plain HTTP without redirecting.", "HTTP " + str(status))


def _check_certificate(host: str) -> dict:
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((host, 443), timeout=TIMEOUT) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as tls:
                cert = tls.getpeercert()
        expires = ssl.cert_time_to_seconds(cert.get("notAfter", ""))
        days = int((expires - time.time()) / 86400)
    except ssl.SSLCertVerificationError as err:
        return _check("certificate", "TLS certificate", "fail", "The certificate could not be validated.", str(err.verify_message or err)[:140])
    except Exception as err:
        return _check("certificate", "TLS certificate", "unknown", "Could not complete the TLS handshake.", str(err)[:140])
    subject = dict(x[0] for x in cert.get("subject", ())).get("commonName", host)
    if days < 0:
        return _check("certificate", "TLS certificate", "fail", "The certificate has expired.", subject)
    if days < 14:
        return _check("certificate", "TLS certificate", "warn", f"Certificate expires in {days} days.", subject)
    return _check("certificate", "TLS certificate", "pass", f"Valid certificate, expires in {days} days.", subject)


HEADER_RULES = [
    ("content-security-policy", "Content-Security-Policy"),
    ("x-frame-options", "X-Frame-Options"),
    ("x-content-type-options", "X-Content-Type-Options"),
    ("referrer-policy", "Referrer-Policy"),
]


def _check_headers(host: str, cache: dict) -> dict:
    home = _home_page(host, cache)
    if home is None:
        return _check("headers", "Security headers", "unknown", "Could not load the page over HTTPS.", "connection failed")
    headers = home[1]
    present = [label for key, label in HEADER_RULES if headers.get(key)]
    missing = [label for key, label in HEADER_RULES if not headers.get(key)]
    if not missing:
        return _check("headers", "Security headers", "pass", "All four hardening headers are present.", ", ".join(present))
    if len(missing) == len(HEADER_RULES):
        return _check("headers", "Security headers", "fail", "No security headers are sent.", "missing " + ", ".join(missing))
    return _check("headers", "Security headers", "warn", "Some security headers are missing.", "missing " + ", ".join(missing))


def _check_cors(host: str) -> dict:
    probe_origin = "https://kernveil.invalid"
    try:
        status, headers, _body = _fetch(
            "https://" + host + "/", method="OPTIONS", timeout=6,
            headers={"Origin": probe_origin, "Access-Control-Request-Method": "GET"},
        )
    except Exception as err:
        return _check("cors-policy", "Cross-origin policy", "unknown", "Could not inspect the CORS preflight response.", str(err)[:140])
    allowed = headers.get("access-control-allow-origin", "absent")
    credentials = headers.get("access-control-allow-credentials", "").lower() == "true"
    evidence = f"OPTIONS {status}; allow-origin={allowed}; allow-credentials={credentials}"
    if allowed == probe_origin and credentials:
        return _check("cors-policy", "Cross-origin policy", "fail", "The server reflects an arbitrary Origin and allows credentials.", evidence)
    if allowed == probe_origin:
        return _check("cors-policy", "Cross-origin policy", "warn", "The server reflects an arbitrary Origin; confirm cross-origin access is intentional.", evidence)
    if allowed == "*":
        return _check("cors-policy", "Cross-origin policy", "warn", "Wildcard CORS is enabled; confirm this endpoint serves only public data.", evidence)
    return _check("cors-policy", "Cross-origin policy", "pass", "The homepage did not allow the scanner's arbitrary Origin; other routes were not assessed.", evidence)


def _check_cookie_security(host: str) -> dict:
    try:
        _status, headers, _body = _fetch("https://" + host + "/", timeout=6)
    except Exception as err:
        return _check("cookie-security", "Cookie security", "unknown", "Could not inspect homepage cookie headers.", str(err)[:140])
    raw = headers.get("set-cookie", "")
    if not raw:
        return _check("cookie-security", "Cookie security", "unknown", "No cookie was observed on the homepage; authentication routes were not assessed.", "no Set-Cookie on /")
    # urllib may combine cookies; split only where a new cookie pair follows,
    # preserving the comma inside Expires dates.
    cookies = re.split(r",\s*(?=[^;,\s]+=)", raw)[:12]
    problems = []
    evidence = []
    for cookie in cookies:
        pair, *attributes = cookie.split(";")
        name = pair.split("=", 1)[0].strip()[:80] or "unnamed cookie"
        attrs = [part.strip().lower() for part in attributes]
        session_like = bool(re.search(r"session|auth|token|jwt|sid", name, re.I))
        secure = "secure" in attrs
        httponly = "httponly" in attrs
        samesite = next((item for item in attrs if item.startswith("samesite=")), "")
        issues = []
        if not secure:
            issues.append("Secure missing")
        if session_like and not httponly:
            issues.append("HttpOnly missing")
        if session_like and not samesite:
            issues.append("SameSite missing")
        if samesite == "samesite=none" and not secure:
            issues.append("SameSite=None without Secure")
        evidence.append(name + ": " + (", ".join(issues) if issues else "expected flags observed"))
        if issues:
            problems.append((name, session_like, secure, "SameSite=None without Secure" in issues, issues))
    critical = [item for item in problems if (item[1] and not item[2]) or item[3]]
    if critical:
        return _check("cookie-security", "Cookie security", "fail", "Security-sensitive cookies lack required transport protections.", "; ".join(evidence)[:200])
    if problems:
        return _check("cookie-security", "Cookie security", "warn", "Review observed cookie attributes; only homepage cookies were inspected.", "; ".join(evidence)[:200])
    return _check("cookie-security", "Cookie security", "pass", "Observed homepage cookies include the expected transport and session protections.", "; ".join(evidence)[:200])


def _check_csp_quality(host: str) -> dict:
    try:
        _status, headers, _body = _fetch("https://" + host + "/", timeout=6)
    except Exception as err:
        return _check("csp-quality", "Content security policy quality", "unknown", "Could not inspect CSP quality.", str(err)[:140])
    csp = headers.get("content-security-policy")
    if not csp:
        return _check("csp-quality", "Content security policy quality", "unknown", "No CSP was observed; its absence is already covered by the security-headers check.")
    directives = {}
    for part in csp.split(";"):
        tokens = part.strip().split()
        if tokens:
            directives[tokens[0].lower()] = [value.lower() for value in tokens[1:]]
    script = directives.get("script-src", directives.get("default-src", []))
    risks = []
    if "default-src" not in directives:
        risks.append("default-src absent")
    if any(value in ("*", "'unsafe-inline'", "'unsafe-eval'") for value in script):
        risks.append("script policy contains a wildcard or unsafe source")
    if "'none'" not in directives.get("object-src", []):
        risks.append("object-src is not restricted to 'none'")
    if "frame-ancestors" not in directives and not headers.get("x-frame-options"):
        risks.append("no frame-ancestors or X-Frame-Options observed")
    if risks:
        return _check("csp-quality", "Content security policy quality", "warn", "Review the homepage CSP: " + "; ".join(risks) + ". Other routes were not assessed.", str(len(directives)) + " directives")
    return _check("csp-quality", "Content security policy quality", "pass", "The homepage CSP avoids common high-risk patterns; this heuristic does not prove XSS resistance or cover other routes.", str(len(directives)) + " directives")


def _check_spf(host: str) -> dict:
    try:
        records = [t.strip('"') for t in _doh(host, "TXT") if "v=spf1" in t]
    except Exception as err:
        return _check("spf", "SPF", "unknown", "DNS lookup failed.", str(err)[:140])
    if not records:
        return _check("spf", "SPF", "fail", "No SPF record - anyone can send mail as this domain.")
    if len(records) > 1:
        return _check("spf", "SPF", "warn", "More than one SPF record - receivers may ignore all of them.", str(len(records)) + " records")
    rec = records[0]
    if "-all" in rec:
        return _check("spf", "SPF", "pass", "SPF is published and ends in -all.", rec[:160])
    return _check("spf", "SPF", "warn", "SPF is published but not strict.", rec[:160])


def _check_dkim(host: str) -> dict:
    for selector in DKIM_SELECTORS:
        try:
            records = _doh(selector + "._domainkey." + host, "TXT")
        except Exception:
            continue
        if any("p=" in r for r in records):
            return _check("dkim", "DKIM", "pass", f"DKIM is configured for selector '{selector}'.", selector)
    return _check("dkim", "DKIM", "unknown", "No common DKIM selector answered - a custom selector may be in use.", "tried " + ", ".join(DKIM_SELECTORS[:4]) + "...")


def _check_dmarc(host: str) -> dict:
    try:
        records = [t.strip('"') for t in _doh("_dmarc." + host, "TXT") if t.startswith("v=DMARC1")]
    except Exception as err:
        return _check("dmarc", "DMARC", "unknown", "DNS lookup failed.", str(err)[:140])
    if not records:
        return _check("dmarc", "DMARC", "fail", "No DMARC record - spoofed mail is not reported or blocked.")
    rec = records[0]
    policy = re.search(r"\bp\s*=\s*(\w+)", rec)
    pol = policy.group(1) if policy else "?"
    if pol == "none":
        return _check("dmarc", "DMARC", "warn", "DMARC is in monitoring mode only (p=none).", rec[:160])
    return _check("dmarc", "DMARC", "pass", f"DMARC is enforced (p={pol}).", rec[:160])


def _check_dnssec(host: str) -> dict:
    authenticated = _doh_authenticated(host)
    if authenticated is None:
        return _check("dnssec", "DNSSEC", "unknown", "DNS lookup failed.", "doh error")
    if authenticated:
        return _check("dnssec", "DNSSEC", "pass", "Answers are DNSSEC-authenticated.", "AD flag set")
    return _check("dnssec", "DNSSEC", "warn", "The domain is not DNSSEC-signed.", "AD flag absent")


def _check_caa(host: str) -> dict:
    try:
        records = _doh(host, "CAA")
    except Exception as err:
        return _check("caa", "CAA", "unknown", "DNS lookup failed.", str(err)[:140])
    if not records:
        return _check("caa", "CAA", "warn", "No CAA record - any certificate authority may issue for this domain.")
    return _check("caa", "CAA", "pass", "CAA restricts who may issue certificates.", "; ".join(records)[:160])


def _check_mx(host: str) -> dict:
    try:
        records = _doh(host, "MX")
    except Exception as err:
        return _check("mx", "Mail routing (MX)", "unknown", "DNS lookup failed.", str(err)[:140])
    if not records:
        return _check("mx", "Mail routing (MX)", "warn", "No MX records - the domain does not receive mail.")
    return _check("mx", "Mail routing (MX)", "pass", "Mail is routed.", ", ".join(records)[:160])


def _check_security_txt(host: str) -> dict:
    for path in ("/.well-known/security.txt", "/security.txt"):
        try:
            status, _headers, body = _fetch("https://" + host + path, timeout=6)
        except Exception:
            continue
        if status == 200 and b"contact:" in body.lower():
            return _check("security-txt", "security.txt", "pass", "A security.txt with a Contact field is published.", path)
    return _check("security-txt", "security.txt", "warn", "No security.txt - researchers have no stated contact.", None)


SIGNATURES = [
    (re.compile(rb"^[A-Za-z0-9_]*(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE[_-]?KEY|DB_|APP_KEY)[A-Za-z0-9_]*\s*=\s*\S+", re.IGNORECASE | re.MULTILINE), ".env"),
    (re.compile(rb"\[core\]"), ".git/config"),
    (re.compile(rb"<web-app"), "server-status"),
    (re.compile(rb"CREATE TABLE|INSERT INTO|-- MySQL dump", re.IGNORECASE), "SQL dump"),
    (re.compile(rb"-----BEGIN "), "private key"),
    (re.compile(rb"^\x50\x4b\x03\x04", re.MULTILINE), "zip archive"),
    (re.compile(rb"<\?php"), "PHP source"),
    (re.compile(rb"SQLite format 3"), "SQLite database"),
]


def _check_exposed_files(host: str, depth: str) -> dict:
    paths = STANDARD_PATHS + (PREMIUM_PATHS if depth in ("premium", "deep") else []) + (DEEP_PATHS if depth == "deep" else [])
    # Catch-all detection: a random path that answers like a real page means
    # every 200 below is meaningless.
    probe = "kv-" + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(12))
    catch_all = False
    try:
        status, _headers, body = _fetch("https://" + host + "/" + probe, timeout=6)
        catch_all = status == 200 and len(body) > 0
    except Exception:
        pass
    leaked: list[str] = []
    for path in paths:
        try:
            status, _headers, body = _fetch("https://" + host + "/" + path, timeout=6)
        except Exception:
            continue
        if status != 200 or not body:
            continue
        if any(rx.search(body[:4096]) for rx, _label in SIGNATURES):
            leaked.append(path)
    if leaked:
        return _check("exposed-files", "Exposed sensitive files", "fail", "Sensitive files are publicly served.", ", ".join(leaked))
    if catch_all:
        return _check("exposed-files", "Exposed sensitive files", "unknown", "The host answers every path - a catch-all makes this undecidable.", probe)
    return _check("exposed-files", "Exposed sensitive files", "pass", "None of the probed sensitive paths are served.", str(len(paths)) + " paths")


def _check_http_methods(host: str) -> dict:
    notes = []
    try:
        conn = http.client.HTTPSConnection(host, timeout=TIMEOUT)
        conn.request("OPTIONS", "/", headers={"User-Agent": USER_AGENT})
        res = conn.getresponse()
        allow = parse_allow_header(res.getheader("Allow") or "")
        server = res.getheader("Server") or ""
        powered = res.getheader("X-Powered-By") or ""
        res.read()
        conn.close()
    except Exception as err:
        return _check("http-methods", "HTTP methods & stack disclosure", "unknown", "The OPTIONS probe failed.", str(err)[:140])
    if "TRACE" in allow:
        notes.append("TRACE is allowed")
    if server:
        notes.append("Server: " + server)
    if powered:
        notes.append("X-Powered-By: " + powered)
    if notes:
        return _check("http-methods", "HTTP methods & stack disclosure", "warn", "The edge discloses methods or stack details.", "; ".join(notes)[:160])
    return _check("http-methods", "HTTP methods & stack disclosure", "pass", "No TRACE and no stack headers.", ", ".join(allow) or "no Allow header")


def _check_redirect_chain(host: str) -> dict:
    url = "http://" + host + "/"  # kernveil-ignore: cleartext probe
    chain = []
    out_of_scope = False
    for _ in range(5):
        parts = urllib.parse.urlsplit(url)
        try:
            port = parts.port
        except ValueError:
            out_of_scope = True
            break
        if (parts.scheme not in ("http", "https") or parts.hostname != host or parts.username or parts.password
                or port not in (None, 80, 443)):
            out_of_scope = True
            break
        try:
            resolve_public(host)
        except ValueError:
            chain.append((_safe_url(url), "blocked", None))
            out_of_scope = True
            break
        try:
            status, headers, _body = _fetch(url, timeout=6)
        except Exception:
            chain.append((_safe_url(url), "error", None))
            return _check("redirect-chain", "Redirect chain", "unknown", "A hop could not be reached.", "request failed; URL query data was omitted")
        location = headers.get("location")
        chain.append((_safe_url(url), status, _safe_url(urllib.parse.urljoin(url, location)) if location else None))
        if status not in (301, 302, 303, 307, 308) or not location:
            break
        next_url = urllib.parse.urljoin(url, location)
        next_parts = urllib.parse.urlsplit(next_url)
        try:
            next_port = next_parts.port
        except ValueError:
            out_of_scope = True
            url = next_url
            break
        if (next_parts.scheme not in ("http", "https") or next_parts.hostname != host
                or next_parts.username or next_parts.password or next_port not in (None, 80, 443)):
            out_of_scope = True
            url = next_url
            break
        url = next_url
    evidence = " -> ".join(
        f"{source} [{status}]" + (f" -> {destination}" if destination else "")
        for source, status, destination in chain
    )[:240]
    if out_of_scope:
        return _check("redirect-chain", "Redirect chain", "warn", "The chain leaves the scanned hostname or fails address validation; that destination was not requested.", evidence)
    if not url.startswith("https://"):
        return _check("redirect-chain", "Redirect chain", "fail", "The chain ends on plain HTTP.", evidence)
    if len(chain) > 2 and any(source.startswith("http://") and source != chain[0][0] for source, _status, _dest in chain):  # kernveil-ignore: plain-HTTP detection
        return _check("redirect-chain", "Redirect chain", "warn", "The chain revisits plain HTTP.", evidence)
    if len(chain) > 3:
        return _check("redirect-chain", "Redirect chain", "warn", "Long redirect chain.", evidence)
    return _check("redirect-chain", "Redirect chain", "pass", "The redirect chain is short and ends on HTTPS.", evidence)


def _safe_url(url: str) -> str:
    try:
        parts = urllib.parse.urlsplit(url)
        host = parts.hostname or ""
        netloc = host + (f":{parts.port}" if parts.port else "")
        return urllib.parse.urlunsplit((parts.scheme, netloc, parts.path, "", ""))[:180]
    except (ValueError, TypeError):
        return "unparseable redirect location"


def _check_subdomains(host: str) -> dict:
    found = []
    for name in SUBDOMAIN_NAMES:
        candidate = name + "." + host
        try:
            answers = _doh(candidate, "A")
        except Exception:
            continue
        if answers and not any(is_blocked_address(a) for a in answers if _is_ip(a)):
            found.append(candidate)
    if found:
        return _check("subdomains", "Subdomain exposure", "warn", "Common subdomains resolve publicly.", ", ".join(found)[:200])
    return _check("subdomains", "Subdomain exposure", "pass", "None of the probed subdomains resolve.", str(len(SUBDOMAIN_NAMES)) + " names")


def _is_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------- entry

def scan(raw_host: str, depth: str = "standard") -> dict:
    """Scan a domain. depth: "standard" | "premium" | "deep".

    Raises ValueError with a visitor-facing message for bad or private hosts.
    """
    depth = "deep" if depth == "deep" else "premium" if depth == "premium" else "standard"
    host = normalize_host(raw_host)
    addresses = resolve_public(host)
    cache: dict = {}

    checks: list[dict] = [
        _check_https(host, cache),
        _check_certificate(host),
        _check_headers(host, cache),
        _check_spf(host),
        _check_dkim(host),
        _check_dmarc(host),
        _check_dnssec(host),
        _check_caa(host),
        _check_mx(host),
        _check_security_txt(host),
        _check_exposed_files(host, depth),
    ]
    if depth in ("premium", "deep"):
        checks.extend([_check_cors(host), _check_cookie_security(host), _check_csp_quality(host)])
    if depth == "deep":
        checks.extend([_check_http_methods(host), _check_redirect_chain(host), _check_subdomains(host)])

    earned = 0.0
    possible = 0.0
    for c in checks:
        if c["status"] == "unknown":
            continue
        possible += c["weight"]
        earned += c["weight"] * (1 if c["status"] == "pass" else 0.5 if c["status"] == "warn" else 0)
    score = round(100 * earned / possible) if possible else 0
    grade = "A" if score >= 90 else "B" if score >= 80 else "C" if score >= 70 else "D" if score >= 60 else "F"

    return {
        "host": host,
        "depth": depth,
        "scannedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "dnsOk": True,
        "addresses": addresses,
        "checks": checks,
        "score": score,
        "grade": grade,
        "totals": {
            "fail": sum(1 for c in checks if c["status"] == "fail"),
            "warn": sum(1 for c in checks if c["status"] == "warn"),
            "pass": sum(1 for c in checks if c["status"] == "pass"),
            "unknown": sum(1 for c in checks if c["status"] == "unknown"),
        },
    }


def to_preview(result: dict) -> dict:
    """The teaser shape: score and the failing checks' titles only."""
    return {
        "host": result["host"],
        "depth": result["depth"],
        "score": result["score"],
        "grade": result["grade"],
        "totals": result["totals"],
        "checks": [
            {"rule": c["rule"], "title": c["title"], "status": c["status"], "summary": c["summary"]}
            for c in result["checks"]
            if c["status"] in ("fail", "warn")
        ],
    }
