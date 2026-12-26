import io
import json
import sys
import urllib.error
import urllib.request

import pytest

from kernscan import auth


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return json.dumps(self.payload).encode("utf-8")


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "config_path", lambda: tmp_path / ".kernscan.json")
    monkeypatch.setattr(auth, "API_BASE", "https://kernscan.test")
    return tmp_path


def install_urlopen(monkeypatch, responder):
    calls = []

    def fake_urlopen(req, timeout=None):
        if isinstance(req, urllib.request.Request):
            headers = {k.lower(): v for k, v in req.header_items()}
            entry = {
                "url": req.full_url,
                "method": req.get_method(),
                "headers": headers,
                "body": json.loads(req.data.decode("utf-8")) if req.data else None,
            }
        else:  # pragma: no cover - urlopen is always called with a Request here
            entry = {"url": req, "method": "GET", "headers": {}, "body": None}
        calls.append(entry)
        result = responder(entry)
        if isinstance(result, Exception):
            raise result
        return FakeResponse(result)

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    return calls


def test_login_stores_token_and_private_config(isolated, monkeypatch):
    calls = install_urlopen(
        monkeypatch,
        lambda _: {"token": "tok-123", "user": {"email": "a@example.com", "name": "Ada"}},
    )

    user = auth.login("a@example.com", "Password123")

    assert user["email"] == "a@example.com"
    assert json.loads((isolated / ".kernscan.json").read_text(encoding="utf-8")) == {
        "token": "tok-123",
        "email": "a@example.com",
        "name": "Ada",
    }
    if sys.platform != "win32":
        assert (isolated / ".kernscan.json").stat().st_mode & 0o777 == 0o600
    assert calls[0]["url"] == "https://kernscan.test/api/auth?action=login"
    assert calls[0]["method"] == "POST"
    assert calls[0]["headers"]["user-agent"].startswith("kernscan-python/")
    assert "authorization" not in calls[0]["headers"]
    assert calls[0]["body"] == {"email": "a@example.com", "password": "Password123"}


def test_login_rejects_missing_token(isolated, monkeypatch):
    install_urlopen(monkeypatch, lambda _: {"user": {"email": "a@example.com"}})
    with pytest.raises(RuntimeError, match="no session token"):
        auth.login("a@example.com", "Password123")
    assert not (isolated / ".kernscan.json").exists()


def test_whoami_returns_account_and_quota(isolated, monkeypatch):
    auth.write_config({"token": "tok-abc", "email": "a@example.com"})
    calls = install_urlopen(
        monkeypatch,
        lambda entry: (
            {"user": {"email": "a@example.com", "name": "Ada", "plan": {"id": "premium"}}}
            if "action=me" in entry["url"]
            else {"ok": True, "user": {"plan": "premium"}, "limit": 25, "used": 3}
        ),
    )

    cfg, me, quota = auth.whoami()

    assert cfg["token"] == "tok-abc"
    assert me["user"]["email"] == "a@example.com"
    assert quota == {"ok": True, "user": {"plan": "premium"}, "limit": 25, "used": 3}
    assert len(calls) == 2
    assert all(c["headers"]["authorization"] == "Bearer tok-abc" for c in calls)


def test_whoami_tolerates_quota_failure(isolated, monkeypatch):
    auth.write_config({"token": "tok-abc", "email": "a@example.com"})

    def responder(entry):
        if "action=me" in entry["url"]:
            return {"user": {"email": "a@example.com"}}
        return urllib.error.HTTPError(entry["url"], 503, "Unavailable", {}, io.BytesIO(b'{"error":"down"}'))

    install_urlopen(monkeypatch, responder)
    _, me, quota = auth.whoami()
    assert me["user"]["email"] == "a@example.com"
    assert quota is None


def test_consume_codebase_quota_uses_bearer_post(isolated, monkeypatch):
    auth.write_config({"token": "tok-xyz", "email": "a@example.com"})
    calls = install_urlopen(monkeypatch, lambda _: {"ok": True, "plan": "free", "limit": 2, "used": 1})

    quota = auth.consume_codebase_quota()

    assert quota["used"] == 1
    assert calls[0]["url"] == "https://kernscan.test/api/quota?action=consume"
    assert calls[0]["method"] == "POST"
    assert calls[0]["headers"]["authorization"] == "Bearer tok-xyz"
    assert calls[0]["body"] == {"kind": "codebase"}


def test_consume_reports_used_up_allowance(isolated, monkeypatch):
    auth.write_config({"token": "tok-xyz", "email": "a@example.com"})
    body = json.dumps(
        {"ok": False, "code": "DEEP_QUOTA", "error": "Limit reached", "limit": 2, "used": 2, "retryMins": 4320}
    ).encode()

    def responder(entry):
        return urllib.error.HTTPError(entry["url"], 429, "Too Many Requests", {}, io.BytesIO(body))

    install_urlopen(monkeypatch, responder)
    with pytest.raises(RuntimeError, match="Limit reached") as info:
        auth.consume_codebase_quota()
    assert info.value.status == 429
    assert info.value.code == "DEEP_QUOTA"
    assert info.value.data["retryMins"] == 4320


def test_signed_out_commands_fail_with_login_hint(isolated):
    with pytest.raises(RuntimeError, match="Not signed in"):
        auth.whoami()
    with pytest.raises(RuntimeError, match="Codebase scans need a kernscan account"):
        auth.consume_codebase_quota()


def test_logout_clears_config_even_when_network_fails(isolated, monkeypatch):
    auth.write_config({"token": "tok-old", "email": "a@example.com"})
    calls = install_urlopen(monkeypatch, lambda _: {"ok": True})

    auth.logout()

    assert not (isolated / ".kernscan.json").exists()
    assert calls[0]["url"] == "https://kernscan.test/api/auth?action=logout"
    assert calls[0]["method"] == "POST"
    assert calls[0]["headers"]["authorization"] == "Bearer tok-old"

    auth.write_config({"token": "tok-old", "email": "a@example.com"})
    monkeypatch.setattr(
        urllib.request,
        "urlopen",
        lambda req, timeout=None: (_ for _ in ()).throw(urllib.error.URLError("offline")),
    )
    auth.logout()
    assert not (isolated / ".kernscan.json").exists()


def test_network_error_is_wrapped(isolated, monkeypatch):
    auth.write_config({"token": "tok-xyz", "email": "a@example.com"})
    monkeypatch.setattr(
        urllib.request,
        "urlopen",
        lambda req, timeout=None: (_ for _ in ()).throw(urllib.error.URLError("offline")),
    )
    with pytest.raises(RuntimeError, match="offline"):
        auth.whoami()
