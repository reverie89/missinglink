/**
 * Shared HTTP helpers used by both linkChecker.ts and siteCrawler.ts.
 *
 * Keeping these in one place prevents drift between the two check engines:
 * error details, domain extraction, rate-limiting setup, status-code
 * classification, retry delays, and abort/error helpers all live here.
 */
import Bottleneck from 'bottleneck'
import {
  ErrorCategory,
  type ErrorDetails,
} from '../../shared/types'

// ── Concurrency / timing config (single source of truth) ────────────────────

export const REQUEST_TIMEOUT_MS = 15_000
export const RETRY_DELAY_MS = 1_000
export const MAX_RETRIES = 2
export const GLOBAL_CONCURRENCY = 10
export const PER_DOMAIN_CONCURRENCY = 2
export const PER_DOMAIN_MIN_TIME = 500 // ms between requests to same domain

// Crawl-specific limits
export const MAX_CRAWL_PAGES = 2000      // hard cap on pages fetched during a BFS crawl
export const MAX_SUBSITEMAPS = 50        // recursion cap when processing sitemap-index files

// ── Error / abort helpers ────────────────────────────────────────────────────

/** Create a standard AbortError so callers can distinguish cancellation from real errors. */
export function createAbortError(message = 'Operation aborted'): Error {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}

/** Coerce an unknown thrown value into a human-readable message string. */
export function toErrorMessage(err: unknown, fallback = ''): string {
  if (err instanceof Error && err.message.trim()) return err.message
  const message = String(err ?? '').trim()
  return message || fallback
}

// ── URL helpers ──────────────────────────────────────────────────────────────

/** Extract the hostname from a URL, falling back to the raw string on parse failure. */
export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

// ── Async helpers ────────────────────────────────────────────────────────────

/** Promise-based delay that rejects with an AbortError if `signal` aborts. */
export function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError())
      return
    }
    const t = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        reject(createAbortError())
      },
      { once: true },
    )
  })
}

// ── Error-details factory ────────────────────────────────────────────────────

const ERROR_DETAILS: Record<ErrorCategory, Omit<ErrorDetails, 'specificError' | 'isRetryable'>> = {
  [ErrorCategory.OK]: {
    description: 'The link is accessible.',
    suggestedAction: 'No action needed.',
  },
  [ErrorCategory.REDIRECT]: {
    description: 'The link redirects successfully to a working page.',
    suggestedAction: 'Consider updating to the final URL to avoid the redirect.',
  },
  [ErrorCategory.NOT_FOUND]: {
    description: 'The page does not exist on the server.',
    suggestedAction: 'Remove or update this link.',
  },
  [ErrorCategory.SERVER_ERROR]: {
    description: 'The server encountered an error while processing the request.',
    suggestedAction: 'Check again later; contact the site owner if persistent.',
  },
  [ErrorCategory.NETWORK_ERROR]: {
    description: 'Could not establish a connection (DNS failure, refused, or SSL error).',
    suggestedAction: 'Verify the domain is correct and the site is online.',
  },
  [ErrorCategory.TIMEOUT]: {
    description: 'The server did not respond within the time limit.',
    suggestedAction: 'Check again later; the site may be temporarily slow.',
  },
  [ErrorCategory.REDIRECT_LOOP]: {
    description: 'The URL creates an infinite redirect chain.',
    suggestedAction: 'Remove this link; the redirect configuration is broken.',
  },
  [ErrorCategory.BLOCKED]: {
    description: 'Access is restricted (authentication required or rate-limited).',
    suggestedAction: 'The link may work for authenticated users; verify manually.',
  },
  [ErrorCategory.INVALID_URL]: {
    description: 'The URL is malformed and cannot be requested.',
    suggestedAction: 'Fix the URL format.',
  },
}

const RETRYABLE_CATEGORIES: ReadonlySet<ErrorCategory> = new Set([
  ErrorCategory.SERVER_ERROR,
  ErrorCategory.TIMEOUT,
  ErrorCategory.NETWORK_ERROR,
])

/** Build a full ErrorDetails object (description + suggestedAction + retryable flag) for a category. */
export function buildErrorDetails(category: ErrorCategory, rawError: string): ErrorDetails {
  const entry = ERROR_DETAILS[category]
  return {
    specificError: rawError,
    description: entry.description,
    suggestedAction: entry.suggestedAction,
    isRetryable: RETRYABLE_CATEGORIES.has(category),
  }
}

// ── Status-code classification ───────────────────────────────────────────────

export interface StatusClassification {
  category: ErrorCategory
  isRedirected: boolean
}

/**
 * Classify an HTTP status code into an ErrorCategory.
 * Used by both the single-URL checker and the site crawler.
 */
export function classifyStatus(status: number | null, isRedirected: boolean): ErrorCategory {
  if (status == null) return ErrorCategory.NETWORK_ERROR
  if (status >= 200 && status < 300) {
    return isRedirected ? ErrorCategory.REDIRECT : ErrorCategory.OK
  }
  if (status === 401 || status === 403 || status === 429) {
    return ErrorCategory.BLOCKED
  }
  if (status >= 400 && status < 500) {
    return ErrorCategory.NOT_FOUND
  }
  if (status >= 500) {
    return ErrorCategory.SERVER_ERROR
  }
  // 3xx that wasn't followed to a 2xx
  return isRedirected ? ErrorCategory.REDIRECT : ErrorCategory.OK
}

// ── Rate limiting ────────────────────────────────────────────────────────────

export interface RateLimiters {
  /** The global concurrency limiter that all per-domain limiters chain from. */
  global: Bottleneck
  /** Returns (and lazily creates) a per-domain child limiter. */
  forDomain: (domain: string) => Bottleneck
  /** Tear down all limiters; resolves once stopped. */
  stop: () => Promise<void>
}

/**
 * Create a rate-limiter tree: one global limiter capping overall concurrency,
 * with per-domain child limiters enforcing per-domain concurrency + min-time.
 * The returned `stop()` drops all queued jobs (used on abort/completion).
 */
export function createRateLimiters(signal: AbortSignal): RateLimiters {
  const globalLimiter = new Bottleneck({ maxConcurrent: GLOBAL_CONCURRENCY })
  const domainLimiters = new Map<string, Bottleneck>()

  const forDomain = (domain: string): Bottleneck => {
    let child = domainLimiters.get(domain)
    if (!child) {
      child = globalLimiter.chain(
        new Bottleneck({
          maxConcurrent: PER_DOMAIN_CONCURRENCY,
          minTime: PER_DOMAIN_MIN_TIME,
        }),
      )
      domainLimiters.set(domain, child)
    }
    return child
  }

  const stop = (): Promise<void> =>
    globalLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })

  // Abort wiring: drop queued jobs the moment the operation is cancelled.
  signal.addEventListener('abort', () => { void stop() }, { once: true })

  return { global: globalLimiter, forDomain, stop }
}
