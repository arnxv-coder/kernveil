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
  depth: "standard" | "deep";
  scannedAt: string;
  dnsOk: boolean;
  addresses?: string[];
  checks: Check[];
  score: number | null;
  grade: string;
  totals: ScanTotals;
}

export interface ScanOptions {
  depth?: "standard" | "deep";
}

export interface CheckInfo {
  id: string;
  title: string;
  tier: "standard" | "deep";
}

export declare const STANDARD_CHECK_IDS: readonly string[];
export declare const DEEP_CHECK_IDS: readonly string[];
export declare const CHECKS: readonly CheckInfo[];

/**
 * Scans one host and returns the graded report.
 * @throws when the host is malformed or resolves to a private address
 */
export declare function scan(host: string, options?: ScanOptions): Promise<ScanResult>;
export declare function scanHost(host: string, options?: ScanOptions): Promise<ScanResult>;
export declare function toPreview(result: ScanResult): {
  host: string;
  resolvable: boolean;
  score: number | null;
  grade: string;
  totals: ScanTotals;
  issues: number;
  depth: "standard" | "deep";
};
export declare function normalizeHost(input: unknown): string;
export declare function isBlockedAddress(ip: string): boolean;
export declare function parseAllowHeader(value: unknown): string[];
export declare function readCapped(res: Response, maxBytes?: number): Promise<string>;

export default scan;
