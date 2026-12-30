import json
import os
import shutil
import subprocess

import pytest

from kernscan import code_scan


def git(directory, *args, env=None):
    subprocess.run(["git", "-C", str(directory), *args], check=True, capture_output=True, env=env)


GIT_ENV = {
    **os.environ,
    "GIT_AUTHOR_NAME": "test",
    "GIT_AUTHOR_EMAIL": "test@example.com",
    "GIT_COMMITTER_NAME": "test",
    "GIT_COMMITTER_EMAIL": "test@example.com",
}

needs_git = pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")


def check(report, check_id):
    return next((c for c in report["checks"] if c["id"] == check_id), None)


def test_format_secret_is_found_and_masked(tmp_path):
    (tmp_path / "a.js").write_text("const k = 'AKIAABCDEFGHIJKLMNOP';\n")
    report = code_scan(tmp_path)
    secrets = check(report, "secrets-in-files")
    assert secrets["status"] == "warn"
    assert "AKIA" in secrets["findings"][0]["evidence"]
    assert "AKIAABCDEFGHIJKLMNOP" not in secrets["findings"][0]["evidence"]


def test_env_file_not_gitignored_is_high(tmp_path):
    (tmp_path / ".env").write_text("API_KEY=dummy\n")
    report = code_scan(tmp_path)
    assert check(report, "env-files")["findings"][0]["severity"] == "high"
    assert check(report, "gitignore-gaps")["status"] == "warn"


def test_gitignored_env_is_medium(tmp_path):
    (tmp_path / ".env").write_text("API_KEY=dummy\n")
    (tmp_path / ".gitignore").write_text(".env\n")
    report = code_scan(tmp_path)
    assert check(report, "env-files")["findings"][0]["severity"] == "medium"
    assert check(report, "gitignore-gaps")["status"] == "pass"


def test_entropy_versus_placeholder(tmp_path):
    (tmp_path / "conf.py").write_text('api_key = "Zx9Qv2Lm8Kp4Rt7Wn"\nsecret = "your-secret-here"\n')
    findings = check(code_scan(tmp_path), "generic-credentials")["findings"]
    assert len(findings) == 1
    assert "high-entropy" in findings[0]["message"]


def test_clean_project_grades_a(tmp_path):
    (tmp_path / "app.py").write_text("print('hello')\n")
    report = code_scan(tmp_path)
    assert report["grade"] == "A"
    assert report["totals"]["high"] == 0


def test_node_modules_and_binaries_are_skipped(tmp_path):
    nm = tmp_path / "node_modules" / "pkg"
    nm.mkdir(parents=True)
    (nm / "index.js").write_text("const k = 'AKIAABCDEFGHIJKLMNOP';\n")
    (tmp_path / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)
    report = code_scan(tmp_path)
    assert report["filesScanned"] == 0


def test_premium_adds_code_patterns(tmp_path):
    (tmp_path / "app.js").write_text("const v = eval(input);\n")
    assert check(code_scan(tmp_path), "code-patterns") is None
    patterns = check(code_scan(tmp_path, depth="premium"), "code-patterns")
    assert patterns["status"] == "warn"
    assert "eval" in patterns["findings"][0]["message"]


@needs_git
def test_premium_flags_tracked_env(tmp_path):
    (tmp_path / ".env").write_text("API_KEY=dummy\n")
    git(tmp_path, "init", "-q")
    git(tmp_path, "add", ".env")
    tracked = check(code_scan(tmp_path, depth="premium"), "tracked-secrets")
    assert tracked["status"] == "warn"


@needs_git
def test_deep_finds_deleted_secret_in_history(tmp_path):
    git(tmp_path, "init", "-q")
    f = tmp_path / "config.js"
    f.write_text("const key = 'AKIAABCDEFGHIJKLMNOP';\n")
    git(tmp_path, "add", "config.js")
    git(tmp_path, "commit", "-qm", "add", env=GIT_ENV)
    f.write_text("// removed\n")
    git(tmp_path, "commit", "-qam", "remove", env=GIT_ENV)
    history = check(code_scan(tmp_path, depth="deep"), "git-history")
    assert history["status"] == "warn"
    assert "AWS" in history["findings"][0]["message"]


def test_deep_decodes_base64_secret(tmp_path):
    import base64

    hidden = base64.b64encode(b"-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA7bq8x3Fz9mN0pQrS1tUv2wXyZ4aBcDeFgHiJkLmNoP").decode()
    (tmp_path / "blob.txt").write_text('const blob = "' + hidden + '";\n')
    sweep = check(code_scan(tmp_path, depth="deep"), "entropy-sweep")
    assert sweep["status"] == "warn"
    assert "Base64-encoded" in sweep["findings"][0]["message"]


def test_unknown_depth_falls_back_to_standard(tmp_path):
    assert code_scan(tmp_path, depth="nonsense")["depth"] == "standard"


def test_kernscanignore_excludes_files(tmp_path):
    (tmp_path / ".kernscanignore").write_text("# fixtures\ntests/\n")
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "a.js").write_text("const k = 'AKIAABCDEFGHIJKLMNOP';\n")
    (tmp_path / "app.js").write_text("print(1)\n")
    report = code_scan(tmp_path)
    assert report["ignoredFiles"] == 1
    assert report["filesScanned"] == 2  # app.js + .kernscanignore


def test_missing_directory_raises(tmp_path):
    with pytest.raises(NotADirectoryError):
        code_scan(tmp_path / "nope")


def test_json_report_is_serialisable(tmp_path):
    (tmp_path / ".env").write_text("X=1\n")
    json.dumps(code_scan(tmp_path, depth="deep"))  # must not raise


def test_deep_parses_jsonc_workers_config_and_checks_policy(tmp_path):
    (tmp_path / "wrangler.jsonc").write_text('''{
      // node compatibility is not default for this date
      "compatibility_date": "2026-01-01",
      "vars": { "API_TOKEN": "k9Qv2Lm8Xp4Rt7Zc1Wb6Ny3", },
      "observability": { "enabled": false, "traces": { "enabled": false, }, },
    }''')
    (tmp_path / "worker.ts").write_text("\n".join([
        "import { randomUUID } from 'node:crypto';",
        "interface Env { TOKEN: string }",
        "const { waitUntil } = ctx;",
        "ctx.passThroughOnException();",
    ]))
    check_result = check(code_scan(tmp_path, depth="deep"), "cloudflare")
    assert check_result["status"] == "warn"
    messages = " | ".join(item["message"] for item in check_result["findings"])
    assert "Node.js compatibility" in messages
    assert "looks like a secret" in messages
    assert "observability logs" in messages
    assert "trace observability" in messages
    assert "hand-written Env" in messages
    assert "passThroughOnException" in messages
    assert "Destructuring waitUntil" in messages
    assert "k9Qv2Lm8Xp4Rt7Zc1Wb6Ny3" not in json.dumps(check_result)


def test_deep_toml_config_handles_current_node_compatibility(tmp_path):
    (tmp_path / "wrangler.toml").write_text("\n".join([
        'compatibility_date = "2026-09-01"',
        'compatibility_flags = ["nodejs_compat"]',
        "[observability]", "enabled = true", "[observability.traces]", "enabled = true",
    ]))
    (tmp_path / "worker.js").write_text("import 'node:crypto';\n")
    result = check(code_scan(tmp_path, depth="deep"), "cloudflare")
    assert result["status"] == "warn"  # TOML recommendation only
    assert any("TOML" in item["message"] for item in result["findings"])
    assert not any("Node.js compatibility" in item["message"] or "observability" in item["message"] for item in result["findings"])


def test_deep_flags_credential_like_worker_vars_but_not_public_urls(tmp_path):
    (tmp_path / "wrangler.jsonc").write_text(json.dumps({
        "compatibility_date": "2026-12-01",
        "observability": {"enabled": True, "traces": {"enabled": True}},
        "vars": {
            "PUBLIC_URL": "https://demo.example/store",
            "SUPPORT_EMAIL": "support-team@demo.example",
            "DATABASE_URL": "postgres://app:supersecret@db.example/app",
            "STRIPE_SECRET": "_".join(["sk", "live", "abcdefghijklmnopqrstuvwx1234567890"]),
        },
    }))
    result = check(code_scan(tmp_path, depth="deep"), "cloudflare")
    messages = " | ".join(item["message"] for item in result["findings"])
    assert "DATABASE_URL" in messages
    assert "STRIPE_SECRET" in messages
    assert "PUBLIC_URL" not in messages
    assert "SUPPORT_EMAIL" not in messages
    dumped = json.dumps(result)
    assert "supersecret" not in dumped
    assert "sk_live_abcdef" not in dumped


def test_deep_flags_missing_and_stale_compatibility_dates(tmp_path):
    config = tmp_path / "wrangler.json"
    config.write_text('{"compatibility_date":"2000-01-01"}')
    result = check(code_scan(tmp_path, depth="deep"), "cloudflare")
    assert any("more than one year old" in item["message"] for item in result["findings"])
    config.write_text("{}")
    result = check(code_scan(tmp_path, depth="deep"), "cloudflare")
    assert any("missing compatibility_date" in item["message"] for item in result["findings"])


def test_kernscan_ignore_suppresses_code_pattern_findings(tmp_path):
    (tmp_path / "worker.js").write_text("eval(input); // kernscan-ignore\n")
    patterns = check(code_scan(tmp_path, depth="premium"), "code-patterns")
    assert patterns["status"] == "pass"


@needs_git
def test_dev_vars_are_reported_when_tracked(tmp_path):
    (tmp_path / ".dev.vars").write_text("API_TOKEN=local-value\n")
    (tmp_path / ".gitignore").write_text(".dev.vars*\n!.dev.vars.example\n")
    git(tmp_path, "init", "-q")
    git(tmp_path, "add", "-f", ".dev.vars")
    tracked = check(code_scan(tmp_path, depth="premium"), "tracked-secrets")
    assert any(".dev.vars" in item["file"] for item in tracked["findings"])
    cloudflare = check(code_scan(tmp_path, depth="deep"), "cloudflare")
    assert any("tracked by git" in item["message"] for item in cloudflare["findings"])
    assert not any("not covered by .gitignore" in item["message"] for item in cloudflare["findings"])


def test_python_web_cli_accepts_positional_deep(monkeypatch, capsys):
    from kernscan import cli

    calls = []
    report = {"host": "example.com", "depth": "deep", "checks": [], "totals": {"fail": 0, "warn": 0, "pass": 0, "unknown": 0}, "score": 100, "grade": "A"}
    monkeypatch.setattr(cli, "scan", lambda host, depth: calls.append((host, depth)) or report)
    assert cli._web(["example.com", "deep", "--json"]) == 0
    assert calls == [("example.com", "deep")]
    assert '"depth": "deep"' in capsys.readouterr().out


def test_python_ci_only_fails_on_high_findings_or_incomplete_coverage(monkeypatch, capsys):
    from kernscan import auth, cli

    report = {
        "target": "fixture", "depth": "premium", "filesScanned": 1, "ignoredFiles": 0,
        "coverage": {"complete": True, "fileLimit": 5000},
        "score": 92, "grade": "A", "totals": {"high": 0, "medium": 1, "low": 0},
        "checks": [{"id": "code-patterns", "findings": [{"severity": "medium"}]}],
    }
    monkeypatch.setattr(auth, "consume_codebase_quota", lambda: {"plan": "free", "used": 1, "limit": 2})
    monkeypatch.setattr(cli, "code_scan", lambda *_args, **_kwargs: report)
    assert cli._codebase([".", "premium", "--ci", "--json"]) == 0
    assert capsys.readouterr().out
    report["totals"]["high"] = 1
    assert cli._codebase([".", "premium", "--ci", "--json"]) == 1


def test_codebase_scan_requires_account_and_does_not_scan_when_quota_fails(monkeypatch, capsys):
    from kernscan import auth, cli

    called = []

    def deny():
        raise RuntimeError("Codebase scans need a kernscan account. Run: kernscan login")

    monkeypatch.setattr(auth, "consume_codebase_quota", deny)
    monkeypatch.setattr(cli, "code_scan", lambda *_args, **_kwargs: called.append(True))
    assert cli._codebase([".", "standard"]) == 1
    captured = capsys.readouterr()
    assert "Codebase scans need a kernscan account" in captured.err
    assert called == []




def test_versions_locked_flags_unpinned_requirements(tmp_path):
    (tmp_path / "requirements.txt").write_text("flask\nrequests==2.31.0\n")
    report = code_scan(tmp_path, depth="premium")
    vl = check(report, "versions-locked")
    assert vl is not None
    assert vl["status"] == "warn"
    assert len(vl["findings"]) == 1


def test_versions_locked_passes_when_pinned(tmp_path):
    (tmp_path / "requirements.txt").write_text("flask==3.0.0\n")
    report = code_scan(tmp_path, depth="premium")
    vl = check(report, "versions-locked")
    assert vl["status"] == "pass"


def test_duplicate_version_copy_flagged(tmp_path):
    (tmp_path / "api_backup.js").write_text("export const x = 1;\n")
    report = code_scan(tmp_path, depth="premium")
    dv = check(report, "duplicate-versions")
    assert dv is not None
    assert dv["status"] == "warn"
    assert dv["findings"][0]["file"] == "api_backup.js"


def test_setinterval_flagged(tmp_path):
    (tmp_path / "poll.js").write_text("setInterval(() => {}, 1000);\n")
    report = code_scan(tmp_path, depth="premium")
    pw = check(report, "wasteful-polling")
    assert pw is not None
    assert pw["status"] == "warn"


def test_new_audit_checks_are_premium_tier_only(tmp_path):
    (tmp_path / "poll.js").write_text("setInterval(() => {}, 1000);\n")
    (tmp_path / "api_backup.js").write_text("export const x = 1;\n")
    report = code_scan(tmp_path)
    for cid in ("versions-locked", "duplicate-versions", "wasteful-polling"):
        assert check(report, cid) is None
