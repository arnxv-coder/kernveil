"""kernscan - the command line.

    kernscan <domain> [--deep] [--json] [--ci]
    kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
    kernscan login [email] [password]
    kernscan logout
    kernscan whoami
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from .ai import ai_review
from .code_scan import code_scan
from .web_scan import scan

USAGE = """kernscan - curated website and codebase security checks

  kernscan <domain> [--premium|--deep] [--json] [--ci]
  kernscan scan <directory> [standard|premium|deep] [--ai] [--json] [--ci]
  kernscan login [email] [password]
  kernscan logout
  kernscan whoami

  --premium add CORS, cookie, CSP-quality and extended-path checks to a website scan
  --deep    add scoped web checks and deeper codebase checks, including Cloudflare config
  --ai      deep codebase scans only: ask a model to triage findings
            (needs KERNSCAN_AI_URL, KERNSCAN_AI_KEY, KERNSCAN_AI_MODEL)
  --json    print the raw report
  --ci      exit 1 when a check fails

Codebase scans need a free kernscan account (run `kernscan login`) and use one
advanced scan from your plan's weekly allowance (free 2, Essential 7,
Premium 25, Elite 50). Set KERNSCAN_API_URL to target another API host.
"""

MARK = {"pass": "PASS", "warn": "WARN", "fail": "FAIL", "unknown": "UNKN"}


def _print_web(report: dict) -> None:
    print(f"kernscan - {report['host']} ({report['depth']})")
    print()
    for c in report["checks"]:
        print(f"[{MARK.get(c['status'], '?'):<4}] {c['title']}")
        print(f"        {c['summary']}")
        if c["status"] in ("warn", "fail") and c.get("evidence"):
            print(f"        evidence: {c['evidence']}")
        if c["status"] in ("warn", "fail") and c.get("fix"):
            print(f"        fix: {c['fix']}")
    t = report["totals"]
    print()
    print(f"Score {report['score']}/100 ({report['grade']}) - {t['fail']} fail, {t['warn']} warn, {t['pass']} pass, {t['unknown']} unknown")


def _print_code(report: dict) -> None:
    print(f"kernscan - {report['target']} (codebase, {report['depth']}, {report['filesScanned']} files)")
    print()
    for c in report["checks"]:
        print(f"[{MARK.get(c['status'], '?'):<4}] {c['title']}")
        if c.get("summary"):
            print(f"        {c['summary']}")
        for f in c["findings"]:
            print(f"        {f['file']}:{f['line']} {f['message']} ({f['evidence']})")
    t = report["totals"]
    print()
    print(f"Score {report['score']}/100 ({report['grade']}) - {t['high']} high, {t['medium']} medium, {t['low']} low")


def _web(argv: list[str]) -> int:
    domain = argv[0]
    deep = "--deep" in argv or "deep" in argv[1:]
    premium = "--premium" in argv or "premium" in argv[1:]
    as_json = "--json" in argv
    ci = "--ci" in argv
    try:
        report = scan(domain, depth="deep" if deep else "premium" if premium else "standard")
    except ValueError as err:
        print(str(err), file=sys.stderr)
        return 2
    if as_json:
        print(json.dumps(report, indent=2))
    else:
        _print_web(report)
    if ci and any(c["status"] == "fail" for c in report["checks"]):
        return 1
    return 0


def _codebase(argv: list[str]) -> int:
    directory = argv[0]
    tier = next((a for a in argv[1:] if a in ("standard", "premium", "deep")), "standard")
    as_json = "--json" in argv
    ci = "--ci" in argv
    want_ai = "--ai" in argv and tier == "deep"
    try:
        from .auth import consume_codebase_quota

        quota = consume_codebase_quota()
    except RuntimeError as err:
        print(str(err), file=sys.stderr)
        return 1
    try:
        report = code_scan(directory, depth=tier)
    except (NotADirectoryError, OSError) as err:
        print(str(err), file=sys.stderr)
        return 2
    if want_ai:
        review = ai_review(report)
        report = {**report, "ai": review}
    if as_json:
        print(json.dumps(report, indent=2))
    else:
        _print_code(report)
        print(f"Advanced scans: {quota.get('used')}/{quota.get('limit')} this week ({quota.get('plan')})")
        if want_ai:
            print()
            ai = report.get("ai") or {}
            if ai.get("text"):
                print("AI review:")
                print(ai["text"])
            else:
                print("AI review: " + str(ai.get("error")))
    if ci and (report["totals"]["high"] > 0 or not report["coverage"]["complete"]):
        return 1
    return 0


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help", "help"):
        print(USAGE)
        return 0
    if args[0] == "login":
        from .auth import login as _login
        from getpass import getpass
        email = args[1] if len(args) > 1 else input("Email: ").strip()
        password = args[2] if len(args) > 2 else getpass("Password: ")
        try:
            user = _login(email, password)
        except Exception as err:
            print(str(err), file=sys.stderr)
            return 1
        print(f"Signed in as {user.get('email')}{(' (' + user.get('name') + ')') if user.get('name') else ''}.")
        return 0
    if args[0] == "logout":
        from .auth import logout as _logout
        _logout()
        print("Signed out.")
        return 0
    if args[0] == "whoami":
        from .auth import whoami as _whoami
        try:
            cfg, me, quota = _whoami()
        except Exception as err:
            print(str(err), file=sys.stderr)
            return 1
        user = me.get("user") or {}
        print(f"Signed in as {user.get('email')} ({user.get('name') or 'no name'})")
        if quota:
            print(f"Plan: {quota.get('user', {}).get('plan')}")
            print(f"Advanced scans: {quota.get('used')}/{quota.get('limit')} this week")
        return 0
    if args[0] == "scan":
        if len(args) < 2:
            print(USAGE)
            return 2
        if Path(args[1]).is_dir():
            return _codebase(args[1:])
        return _web(args[1:])
    if args[0].startswith("-"):
        print(USAGE)
        return 2
    return _web(args)


if __name__ == "__main__":
    raise SystemExit(main())
