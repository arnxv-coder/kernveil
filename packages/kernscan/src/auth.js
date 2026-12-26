import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const API_BASE = (process.env.KERNSCAN_API_URL || "https://kernscan.in").replace(/\/+$/, "");
const USER_AGENT = "kernscan-node/0.3.1";

export function configPath() {
  return path.join(os.homedir(), ".kernscan");
}

export function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8"));
  } catch {
    return null;
  }
}

export function writeConfig(config) {
  const file = configPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch { /* windows */ }
}

export function clearConfig() {
  try { fs.unlinkSync(configPath()); } catch { /* not present */ }
}

export async function apiRequest(pathname, { method = "GET", body, token } = {}) {
  const headers = { "Content-Type": "application/json", "User-Agent": USER_AGENT };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data && data.code;
    err.data = data;
    throw err;
  }
  return data || {};
}

export async function login(email, password) {
  const data = await apiRequest("/api/auth?action=login", {
    method: "POST",
    body: { email, password },
  });
  if (!data.token) throw new Error("Sign-in succeeded but no session token was returned.");
  writeConfig({ token: data.token, email: data.user && data.user.email, name: data.user && data.user.name });
  return data.user;
}

export async function logout() {
  const cfg = readConfig();
  if (cfg && cfg.token) {
    try { await apiRequest("/api/auth?action=logout", { method: "POST", token: cfg.token }); } catch { /* best effort */ }
  }
  clearConfig();
}

export async function whoami() {
  const cfg = readConfig();
  if (!cfg || !cfg.token) throw new Error("Not signed in. Run: kernscan login");
  const me = await apiRequest("/api/auth?action=me", { token: cfg.token });
  let quota = null;
  try { quota = await apiRequest("/api/quota?action=status", { token: cfg.token }); } catch { /* optional */ }
  return { config: cfg, me, quota };
}

export async function consumeCodebaseQuota() {
  const cfg = readConfig();
  if (!cfg || !cfg.token) throw new Error("Codebase scans need a kernscan account. Run: kernscan login");
  return apiRequest("/api/quota?action=consume", { method: "POST", token: cfg.token, body: { kind: "codebase" } });
}
