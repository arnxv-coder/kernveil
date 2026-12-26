import json
import os
import urllib.error
import urllib.request
from pathlib import Path

API_BASE = os.environ.get("KERNSCAN_API_URL", "https://kernscan.in").rstrip("/")


def config_path() -> Path:
    return Path.home() / ".kernscan.json"


def read_config():
    try:
        return json.loads(config_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_config(config):
    path = config_path()
    path.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def clear_config():
    try:
        config_path().unlink()
    except OSError:
        pass


def api_request(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(API_BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    req.add_header("User-Agent", "kernscan-python/0.3.1")
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            raw = res.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "replace")
        try:
            payload = json.loads(raw)
            message = payload.get("error") or raw
            code = payload.get("code")
        except ValueError:
            payload = None
            message = raw or str(exc)
            code = None
        err = RuntimeError(message)
        err.status = exc.code
        err.code = code
        err.data = payload
        raise err
    except urllib.error.URLError as exc:
        raise RuntimeError(str(exc.reason)) from exc


def login(email, password):
    data = api_request("/api/auth?action=login", "POST", {"email": email, "password": password})
    if not data.get("token"):
        raise RuntimeError("Sign-in succeeded but no session token was returned.")
    write_config({"token": data["token"], "email": (data.get("user") or {}).get("email"), "name": (data.get("user") or {}).get("name")})
    return data.get("user") or {}


def logout():
    cfg = read_config()
    if cfg and cfg.get("token"):
        try:
            api_request("/api/auth?action=logout", "POST", token=cfg["token"])
        except Exception:
            pass
    clear_config()


def whoami():
    cfg = read_config()
    if not cfg or not cfg.get("token"):
        raise RuntimeError("Not signed in. Run: kernscan login")
    me = api_request("/api/auth?action=me", token=cfg["token"])
    quota = None
    try:
        quota = api_request("/api/quota?action=status", token=cfg["token"])
    except Exception:
        pass
    return cfg, me, quota


def consume_codebase_quota():
    cfg = read_config()
    if not cfg or not cfg.get("token"):
        raise RuntimeError("Codebase scans need a kernscan account. Run: kernscan login")
    return api_request("/api/quota?action=consume", "POST", {"kind": "codebase"}, token=cfg["token"])
