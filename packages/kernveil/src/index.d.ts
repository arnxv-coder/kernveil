export type CheckStatus = "pass" | "warn" | "fail" | "unknown";

export interface Evidence {
  key: string;
  value: string;
}

export interface Check {
  rule: string;
  title: string;
  status: CheckStatus;
  summary: string;
  evidence: Evidence[];
  weight: number;
  fix: string | null;
}

export interface ScanTotals {
  fail: number;
  warn: number;
  pass: number;
  unknown: number;
}

export interface ScanResult {
  host: string;
  depth: "standard" | "premium" | "deep";
  scannedAt: string;
  dnsOk: boolean;
  addresses?: string[];
  checks: Check[];
  score: number | null;
  grade: string;
  totals: ScanTotals;
}

export interface ScanOptions {
  depth?: "standard" | "premium" | "deep";
}

export interface AiReviewOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  systemPrompt?: string;
  /**
   * Optional code excerpts keyed by finding ref. Excerpts are sent to the model,
   * so callers should pass them only after explicit user consent.
   */
  excerpts?: Map<string, { start_line: number; text: string }> | Record<string, { start_line: number; text: string }>;
}

export interface CodeScanOptions {
  depth?: "standard" | "premium" | "deep";
}

export interface CodeScanFinding {
  rule: string;
  severity: "high" | "medium" | "low";
  file: string;
  line: number;
  message: string;
  evidence: string;
}

export interface CodeScanCheck {
  id: string;
  title: string;
  status: CheckStatus;
  findings: CodeScanFinding[];
  count: number;
  summary?: string;
}

export interface CodeScanResult {
  target: string;
  depth: "standard" | "premium" | "deep";
  filesScanned: number;
  ignoredFiles: number;
  coverage: { complete: boolean; fileLimit: number };
  score: number;
  grade: string;
  totals: { high: number; medium: number; low: number };
  checks: CodeScanCheck[];
}

export interface AiReviewResult {
  configured: boolean;
  error?: string;
  note?: string;
  batches?: Array<Record<string, unknown>>;
  skipped?: Array<{ refs: string[]; reason: string }>;
  coverage?: {
    findings_received: number;
    findings_reviewed: number;
    not_reviewed_refs: string[];
    claims_complete_security_coverage: false;
    omitted_by_cap?: number;
    omitted_by_cap_refs?: string[];
  };
}

export interface CheckInfo {
  id: string;
  title: string;
  tier: "standard" | "premium" | "deep";
}

export declare const STANDARD_CHECK_IDS: readonly string[];
export declare const PREMIUM_CHECK_IDS: readonly string[];
export declare const DEEP_CHECK_IDS: readonly string[];
export declare const CHECKS: readonly CheckInfo[];
export declare const CODE_TIERS: readonly ("standard" | "premium" | "deep")[];

/**
 * Scans one host and returns the graded report.
 * @throws when the host is malformed or resolves to a private address
 */
export declare function scan(host: string, options?: ScanOptions): Promise<ScanResult>;
export declare function scanHost(host: string, options?: ScanOptions): Promise<ScanResult>;
export declare function codeScan(root: string, options?: CodeScanOptions): CodeScanResult;
export declare function toPreview(result: ScanResult): {
  host: string;
  resolvable: boolean;
  score: number | null;
  grade: string;
  totals: ScanTotals;
  issues: number;
  depth: "standard" | "premium" | "deep";
};
export declare function normalizeHost(input: unknown): string;
export declare function isBlockedAddress(ip: string): boolean;
export declare function parseAllowHeader(value: unknown): string[];
export declare function readCapped(res: Response, maxBytes?: number): Promise<string>;
/** Optional AI summary of deterministic deep codebase findings. Scanner output is never changed. */
export declare function aiReview(report: Record<string, unknown>, options?: AiReviewOptions): Promise<AiReviewResult>;

export default scan;
