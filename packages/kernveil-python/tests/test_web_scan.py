import pytest

from kernveil import ai_configured, ai_review
from kernveil.web_scan import is_blocked_address, normalize_host, parse_allow_header, to_preview

ENV = {"KERNVEIL_AI_URL": "https://ai.example/v1", "KERNVEIL_AI_KEY": "k", "KERNVEIL_AI_MODEL": "m"}


def test_normalize_host_strips_scheme_path_port_and_userinfo():
    assert normalize_host("https://Example.COM/path?x=1") == "example.com"
    assert normalize_host("example.com:8080") == "example.com"
    assert normalize_host("user@example.com") == "example.com"
    assert normalize_host("example.com.") == "example.com"


@pytest.mark.parametrize("bad", ["", "not a domain", "http://", "foo.example", "foo.invalid", "-bad-.com"])
def test_normalize_host_rejects(bad):
    with pytest.raises(ValueError):
        normalize_host(bad)


@pytest.mark.parametrize(
    "ip",
    ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "0.0.0.0", "::1", "fe80::1", "::ffff:10.0.0.1", "2002:0a00:0001::1"],
)
def test_private_addresses_are_blocked(ip):
    assert is_blocked_address(ip)


@pytest.mark.parametrize("ip", ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"])
def test_public_addresses_pass(ip):
    assert not is_blocked_address(ip)


def test_parse_allow_header():
    assert parse_allow_header("GET, POST,  OPTIONS") == ["GET", "POST", "OPTIONS"]
    assert parse_allow_header("") == []


def test_to_preview_keeps_only_problems():
    result = {
        "host": "example.com",
        "depth": "standard",
        "score": 70,
        "grade": "C",
        "totals": {"fail": 1, "warn": 1, "pass": 1, "unknown": 0},
        "checks": [
            {"rule": "https", "title": "HTTPS enforced", "status": "pass", "summary": "ok"},
            {"rule": "spf", "title": "SPF", "status": "fail", "summary": "missing"},
            {"rule": "caa", "title": "CAA", "status": "warn", "summary": "none"},
        ],
    }
    preview = to_preview(result)
    assert [c["rule"] for c in preview["checks"]] == ["spf", "caa"]


def test_ai_is_off_without_configuration():
    assert not ai_configured({})
    review = ai_review({"checks": []}, env={})
    assert review["configured"] is False


def test_ai_review_sends_only_finding_lines():
    calls = []

    def fake_post(url, payload, headers):
        calls.append({"url": url, "payload": payload})
        return {"choices": [{"message": {"content": "Looks fine."}}]}

    report = {"checks": [{"title": "Dangerous code patterns", "findings": [{"file": "a.js", "line": 3, "message": "eval()", "evidence": "use a parser"}]}]}
    review = ai_review(report, env=ENV, post=fake_post)
    assert review["text"] == "Looks fine."
    assert calls[0]["url"] == "https://ai.example/v1/chat/completions"
    assert "a.js:3" in calls[0]["payload"]["messages"][0]["content"]


def test_ai_review_reports_errors_without_raising():
    def failing_post(*_args, **_kwargs):
        raise OSError("provider down")

    report = {"checks": [{"title": "x", "findings": [{"file": "a", "line": 1, "message": "m", "evidence": "e"}]}]}
    review = ai_review(report, env=ENV, post=failing_post)
    assert review["configured"] is True
    assert "provider down" in review["error"]
