import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { codeScan } from "../src/codeScan.js";

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kernscan-code-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

test("flags a known credential format and masks it", () => {
  const dir = fixture({ "src/config.js": 'const k = "AKIAIOSFODNN7EXAMPLE";' });
  const result = codeScan(dir);
  const check = result.checks.find((c) => c.id === "secrets-in-files");
  assert.equal(check.status, "warn");
  assert.equal(check.findings[0].file, "src/config.js");
  assert.equal(check.findings[0].line, 1);
  assert.ok(!check.findings[0].evidence.includes("IOSFODNN7EXAMPLE"), "secret is masked");
});

test("flags an un-ignored .env file and the missing .gitignore rule", () => {
  const dir = fixture({ ".env": "API_KEY=abc123\n", "package.json": "{}" });
  const result = codeScan(dir);
  const env = result.checks.find((c) => c.id === "env-files");
  const ignore = result.checks.find((c) => c.id === "gitignore-gaps");
  assert.equal(env.findings[0].severity, "high");
  assert.equal(ignore.status, "warn");
});

test("a gitignored .env is still reported, but as medium", () => {
  const dir = fixture({ ".env": "API_KEY=abc123\n", ".gitignore": ".env\nnode_modules\n" });
  const result = codeScan(dir);
  const env = result.checks.find((c) => c.id === "env-files");
  assert.equal(env.findings[0].severity, "medium");
  assert.equal(result.checks.find((c) => c.id === "gitignore-gaps").status, "pass");
});

test("generic high-entropy assignment is flagged, placeholder is not", () => {
  const dir = fixture({
    "a.js": 'const apiKey = "Zx9Qm2Lp7Rt4Vw8Nb3Kd";',
    "b.js": 'const apiKey = "your-api-key-here";',
  });
  const result = codeScan(dir);
  const generic = result.checks.find((c) => c.id === "generic-credentials");
  assert.equal(generic.findings.length, 1);
  assert.equal(generic.findings[0].file, "a.js");
});

test("a clean project scores A with no findings", () => {
  const dir = fixture({ "src/main.js": "export const add = (a, b) => a + b;\n", "README.md": "# hi\n" });
  const result = codeScan(dir);
  assert.equal(result.score, 100);
  assert.equal(result.grade, "A");
  assert.equal(result.totals.high, 0);
  assert.ok(result.checks.every((c) => c.status === "pass"));
});

test("skips node_modules and binary files", () => {
  const dir = fixture({
    "node_modules/pkg/index.js": 'const k = "AKIAIOSFODNN7EXAMPLE";',
    "logo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]),
    "app.js": "console.log(1);\n",
  });
  const result = codeScan(dir);
  assert.equal(result.filesScanned, 1);
  assert.equal(result.totals.high, 0);
});

test(".kernscanignore excludes matching paths and counts them", () => {
  const dir = fixture({
    "keep.js": "export const ok = 1;\n",
    ".env.local": "API_KEY=abc123\n",
    ".kernscanignore": ".env.local\n",
  });
  const result = codeScan(dir);
  assert.equal(result.ignoredFiles, 1);
  assert.equal(result.checks.find((c) => c.id === "env-files").status, "pass");
});

test("a kernscan-ignore comment suppresses that line only", () => {
  const dir = fixture({
    "probe.js": 'const a = "http://example.com/"; // kernscan-ignore: intentional probe\nconst b = "http://example.com/";\n',
  });
  const result = codeScan(dir, { depth: "premium" });
  const patterns = result.checks.find((c) => c.id === "code-patterns");
  assert.equal(patterns.findings.length, 1);
  assert.equal(patterns.findings[0].line, 2);
});

test("requirements.txt entries must be pinned (versions-locked, audit 9.2)", () => {
  const dir = fixture({ "requirements.txt": "flask\nrequests==2.31.0\n" });
  const result = codeScan(dir, { depth: "premium" });
  const check = result.checks.find((c) => c.id === "versions-locked");
  assert.equal(check.status, "warn");
  assert.equal(check.findings.length, 1);
  assert.equal(check.findings[0].message.includes("flask"), true);
});

test("pinned requirements.txt passes versions-locked", () => {
  const dir = fixture({ "requirements.txt": "flask==3.0.0\n" });
  const result = codeScan(dir, { depth: "premium" });
  const check = result.checks.find((c) => c.id === "versions-locked");
  assert.equal(check.status, "pass");
  assert.equal(check.findings.length, 0);
});

test("duplicate version copy file is flagged (duplicate-versions, audit 11.3)", () => {
  const dir = fixture({ "api_backup.js": "export const x = 1;\n" });
  const result = codeScan(dir, { depth: "premium" });
  const check = result.checks.find((c) => c.id === "duplicate-versions");
  assert.equal(check.status, "warn");
  assert.equal(check.findings[0].file, "api_backup.js");
});

test("setInterval in JS is flagged as wasteful polling (wasteful-polling, audit 11.1)", () => {
  const dir = fixture({ "poll.js": "setInterval(() => {}, 1000);\n" });
  const result = codeScan(dir, { depth: "premium" });
  const check = result.checks.find((c) => c.id === "wasteful-polling");
  assert.equal(check.status, "warn");
  assert.equal(check.findings[0].line, 1);
  assert.equal(check.findings[0].file, "poll.js");
});

test("versions-locked, duplicate-versions and wasteful-polling are premium-tier only", () => {
  const dir = fixture({
    "poll.js": "setInterval(() => {}, 1000);\n",
    "api_backup.js": "export const x = 1;\n",
  });
  const result = codeScan(dir);
  for (const id of ["versions-locked", "duplicate-versions", "wasteful-polling"]) {
    assert.ok(!result.checks.some((c) => c.id === id), id + " must be premium tier");
  }
});
