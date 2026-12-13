import { describe, expect, it } from "vitest";
import { buildReportHtml, buildReportSubject, buildReportText } from "../api/_lib/reportEmail.js";

function makeReport(overrides = {}) {
  return {
    host: "example.com",
    scannedAt: "2026-01-02T03:04:05.000Z",
    score: 81,
    grade: "B",
    totals: { pass: 5, warn: 0, fail: 2, unknown: 0 },
    checks: [
      {
        title: "HTTPS <enforcement>",
        status: "fail",
        summary: "Plain HTTP is served & not redirected",
        evidence: [{ key: "header", value: "<script>alert(1)</script>" }],
        fix: "Redirect <all> HTTP traffic",
      },
      { title: "Security headers", status: "pass", summary: "All present", evidence: [] },
    ],
    ...overrides,
  };
}

describe("report email", () => {
  it("escapes untrusted values in the HTML report", () => {
    const html = buildReportHtml(makeReport());
    expect(html).toContain("HTTPS &lt;enforcement&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("Redirect &lt;all&gt; HTTP traffic");
  });

  it("includes the host, score and every check in the text alternative", () => {
    const text = buildReportText(makeReport());
    expect(text).toContain("Domain:  example.com");
    expect(text).toContain("Grade:   B (81/100)");
    expect(text).toContain("[FAILING] HTTPS <enforcement>");
    expect(text).toContain("[PASS] Security headers");
    expect(text).toContain("FIX: Redirect <all> HTTP traffic");
  });

  it("writes an honest subject for each outcome", () => {
    expect(buildReportSubject(makeReport())).toBe("Security report for example.com - 2 issues found");
    expect(
      buildReportSubject(makeReport({ totals: { pass: 6, warn: 0, fail: 1, unknown: 0 } }))
    ).toBe("Security report for example.com - 1 issue found");
    expect(
      buildReportSubject(makeReport({ totals: { pass: 5, warn: 2, fail: 0, unknown: 0 } }))
    ).toBe("Security report for example.com - 2 items to improve");
    expect(
      buildReportSubject(makeReport({ totals: { pass: 5, warn: 1, fail: 0, unknown: 0 } }))
    ).toBe("Security report for example.com - 1 item to improve");
    expect(
      buildReportSubject(makeReport({ totals: { pass: 7, warn: 0, fail: 0, unknown: 0 } }))
    ).toBe("Security report for example.com - nothing urgent");
  });
});
