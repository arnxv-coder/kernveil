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

STANDARD_PATHS = [
    ".env", ".git/config", "backup.zip", "database.sql", "config.json",
    "wp-config.php", "phpinfo.php", "server-status", ".DS_Store", "dump.sql",
    "secrets.json", "id_rsa",
]
DEEP_PATHS = [
    ".env.local", ".env.production", ".aws/credentials", ".ssh/id_rsa",
    ".svn/entries", "backup.tar.gz", "db.sqlite", "appsettings.json",
]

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
    {"id": "http-methods", "title": "HTTP methods & stack disclosure", "tier": "deep"},
    {"id": "redirect-chain", "title": "Redirect chain", "tier": "deep"},
    {"id": "subdomains", "title": "Subdomain exposure", "tier": "deep"},
]

WEIGHTS = {
    "https": 15, "certificate": 15, "headers": 12, "spf": 6, "dkim": 6, "dmarc": 8,
    "dnssec": 6, "caa": 4, "mx": 3, "security-txt": 3, "exposed-files": 14,
    "http-methods": 4, "redirect-chain": 4, "subdomains": 4,
}

FIXES = {
    "https": "Redirect all HTTP traffic to HTTPS and send HSTS.",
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
    return {k.lower(): v for k, v in (headers or {}).items()}


def _fetch(url: str, method: str = "GET", timeout: int = TIMEOUT, max_bytes: int = MAX_BODY) -> tuple[int, dict[str, str], bytes]:
    """One request, no redirects followed. Returns (status, headers, body)."""
    req = urllib.request.Request(url, method=method, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})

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


def _check_https(host: str, cache: dict) -> dict:
    try:
        status, headers, _ = _fetch("http://" + host + "/", timeout=6)  # kernveil-ignore: cleartext probe
    except Exception:
        status, headers = None, {}
    if status in (301, 302, 303, 307, 308) and (headers.get("location") or "").startswith("https://"):
        hsts = headers.get("strict-transport-security")
        home = _home_page(host, cache)
        hsts = hsts or (home[1].get("strict-transport-security") if home else None)
        if hsts:
            return _check("https", "HTTPS enforced", "pass", "HTTP redirects to HTTPS and HSTS is sent.", hsts[:140])
        return _check("https", "HTTPS enforced", "warn", "HTTP redirects to HTTPS but HSTS is missing.", headers.get("location", "")[:140])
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
    (re.compile(rb"^DB_|^APP_KEY=|^APP_SECRET=", re.MULTILINE), ".env"),
    (re.compile(rb"\[core\]"), ".git/config"),
    (re.compile(rb"<web-app"), "server-status"),
    (re.compile(rb"CREATE TABLE|INSERT INTO|-- MySQL dump", re.IGNORECASE), "SQL dump"),
    (re.compile(rb"-----BEGIN "), "private key"),
    (re.compile(rb"^\x50\x4b\x03\x04", re.MULTILINE), "zip archive"),
    (re.compile(rb"<\?php"), "PHP source"),
    (re.compile(rb"SQLite format 3"), "SQLite database"),
]


def _check_exposed_files(host: str, depth: str) -> dict:
    paths = STANDARD_PATHS + (DEEP_PATHS if depth == "deep" else [])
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
    chain = [url]
    for _ in range(5):
        try:
            status, headers, _body = _fetch(url, timeout=6)
        except Exception as err:
            return _check("redirect-chain", "Redirect chain", "unknown", "A hop could not be reached.", str(err)[:140])
        location = headers.get("location")
        if status not in (301, 302, 303, 307, 308) or not location:
            break
        url = urllib.parse.urljoin(url, location)
        chain.append(url)
    final = chain[-1]
    if any(hop.startswith("http://") for hop in chain[1:]) and final.startswith("https://"):  # kernveil-ignore: plain-HTTP detection
        return _check("redirect-chain", "Redirect chain", "warn", "The chain dips through plain HTTP.", " -> ".join(chain)[:200])
    if not final.startswith("https://"):
        return _check("redirect-chain", "Redirect chain", "fail", "The chain ends on plain HTTP.", " -> ".join(chain)[:200])
    if len(chain) > 3:
        return _check("redirect-chain", "Redirect chain", "warn", "Long redirect chain.", " -> ".join(chain)[:200])
    return _check("redirect-chain", "Redirect chain", "pass", "The redirect chain is short and ends on HTTPS.", " -> ".join(chain)[:200])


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
    """Scan a domain. depth: "standard" | "deep".

    Raises ValueError with a visitor-facing message for bad or private hosts.
    """
    depth = "deep" if depth == "deep" else "standard"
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
