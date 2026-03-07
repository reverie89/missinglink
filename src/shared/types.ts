// Shared types between main process, preload, and renderer

export enum ErrorCategory {
  OK            = 'OK',           // 2xx — link works
  REDIRECT      = 'REDIRECT',     // 3xx followed to 2xx final — link works
  NOT_FOUND     = 'NOT_FOUND',    // 404, 410 — BROKEN
  SERVER_ERROR  = 'SERVER_ERROR', // 5xx — BROKEN
  NETWORK_ERROR = 'NETWORK_ERROR',// DNS failure, connection refused, SSL error — BROKEN
  TIMEOUT       = 'TIMEOUT',      // no response within timeout — BROKEN
  REDIRECT_LOOP = 'REDIRECT_LOOP',// too many redirects — BROKEN
  BLOCKED       = 'BLOCKED',      // 401, 403, 429 — WARNING (protected, not broken)
  INVALID_URL   = 'INVALID_URL',  // malformed URL — BROKEN
}

export enum LinkCheckStep {
  STARTED = 'STARTED',
  HTTP_REQUEST = 'HTTP_REQUEST',
  HTTP_COMPLETE = 'HTTP_COMPLETE',
  SCREENSHOT_START = 'SCREENSHOT_START',
  SCREENSHOT_COMPLETE = 'SCREENSHOT_COMPLETE',
  COMPLETE = 'COMPLETE',
}

export interface ErrorDetails {
  specificError: string;    // e.g. "404 Not Found", "ECONNREFUSED", "ERR_CERT_AUTHORITY_INVALID"
  description: string;      // human-readable explanation
  suggestedAction: string;  // e.g. "Update or remove this link"
  isRetryable: boolean;
}

export interface LinkCheckResult {
  sn?: number;               // sequential result number, set by the main process
  url: string;
  finalUrl?: string;         // resolved URL after following redirects
  status: number | null;     // HTTP status code; null for network errors
  statusText: string;
  responseTime: number | null; // ms; null for network errors
  errorCategory: ErrorCategory;
  errorDetails: ErrorDetails;
  screenshotPath?: string;            // set only for broken links
  screenshotAnnotationError?: string; // set when annotation drawing failed
  screenshotCaptureError?: string;    // set when screenshot capture fails completely
  targetElementHtml?: string;         // HTML code of the target element for display
  checkedAt: string;         // ISO 8601 timestamp
  foundOnPage?: string;      // set in crawl mode: the page where this link was discovered
  currentStep?: LinkCheckStep; // current step in the checking process
  stepStartTime?: number;    // timestamp when current step started
}

export interface ProgressUpdate {
  checked: number;
  total: number;
  brokenCount: number;
  warningCount: number;
  currentUrl: string;
  // Crawl mode extras (undefined in check mode)
  pagesCrawled?: number;
  pagesDiscovered?: number;
}

export interface StepUpdate {
  url: string;
  checkedAt?: string;
  foundOnPage?: string;
  sn?: number;
  step: LinkCheckStep;
  responseTime?: number;
  status?: number;
  statusText?: string;
  errorCategory?: ErrorCategory;
  errorDetails?: ErrorDetails;
  screenshotPath?: string;
  screenshotAnnotationError?: string;
  screenshotCaptureError?: string;
  targetElementHtml?: string;
}

export const BROKEN_CATEGORIES = new Set<ErrorCategory>([
  ErrorCategory.NOT_FOUND,
  ErrorCategory.SERVER_ERROR,
  ErrorCategory.NETWORK_ERROR,
  ErrorCategory.TIMEOUT,
  ErrorCategory.REDIRECT_LOOP,
  ErrorCategory.INVALID_URL,
])

export const WARNING_CATEGORIES = new Set<ErrorCategory>([
  ErrorCategory.BLOCKED,
])

export function isBroken(category: ErrorCategory): boolean {
  return BROKEN_CATEGORIES.has(category)
}

export function isWarning(category: ErrorCategory): boolean {
  return WARNING_CATEGORIES.has(category)
}

export function isOk(category: ErrorCategory): boolean {
  return category === ErrorCategory.OK || category === ErrorCategory.REDIRECT
}
