import Bottleneck from 'bottleneck'
import {
  ErrorCategory,
  isBroken,
  isWarning,
  type ErrorDetails,
  type LinkCheckResult,
  type ProgressUpdate,
  LinkCheckStep,
} from '../../shared/types'
import { getRandomProfile } from '../utils/browserProfiles'

const REQUEST_TIMEOUT_MS = 15_000
const MAX_REDIRECTS = 10
const RETRY_DELAY_MS = 1_000
const GLOBAL_CONCURRENCY = 10
const PER_DOMAIN_CONCURRENCY = 2
const PER_DOMAIN_MIN_TIME = 500 // ms between requests to same domain

interface CheckOptions {
  onProgress: (update: ProgressUpdate) => void
  onResult: (result: LinkCheckResult) => void | Promise<void>
  onStepUpdate: (step: import('../../shared/types').StepUpdate) => void | Promise<void>
  waitForResume?: () => Promise<void>
  signal: AbortSignal
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

function buildErrorDetails(category: ErrorCategory, rawError: string): ErrorDetails {
  const map: Record<ErrorCategory, Omit<ErrorDetails, 'specificError' | 'isRetryable'>> = {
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

  const entry = map[category]
  const isRetryable = [ErrorCategory.SERVER_ERROR, ErrorCategory.TIMEOUT, ErrorCategory.NETWORK_ERROR].includes(
    category
  )

  return {
    specificError: rawError,
    description: entry.description,
    suggestedAction: entry.suggestedAction,
    isRetryable,
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
  })
}

async function checkSingleUrl(url: string, signal: AbortSignal, onStepUpdate?: (step: import('../../shared/types').StepUpdate) => void | Promise<void>): Promise<LinkCheckResult> {
  const start = Date.now()
  const checkedAt = new Date().toISOString()

  const attempt = async (retryCount: number): Promise<LinkCheckResult> => {
    let response: Response
    let finalUrl = url

    // Emit HTTP request started step
    if (onStepUpdate) {
      onStepUpdate({
        url,
        checkedAt,
        step: LinkCheckStep.HTTP_REQUEST,
        status: undefined,
        statusText: undefined,
        errorCategory: undefined,
        errorDetails: undefined,
      })
    }

    try {
      response = await fetch(url, {
        method: 'GET',
        headers: getRandomProfile().headers,
        redirect: 'follow',
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      })
      finalUrl = response.url || url
    } catch (err: unknown) {
      if (signal.aborted) throw err // propagate cancellation

      const errName = (err as Error).name
      const errMsg = (err as Error).message

      if (errName === 'TimeoutError' || errName === 'AbortError') {
        if (retryCount < 2) {
          await delay(RETRY_DELAY_MS, signal)
          return attempt(retryCount + 1)
        }
        const category = ErrorCategory.TIMEOUT
        // Emit HTTP complete step with timeout error
        if (onStepUpdate) {
          onStepUpdate({
            url,
            checkedAt,
            step: LinkCheckStep.HTTP_COMPLETE,
            status: undefined,
            statusText: 'Timeout',
            errorCategory: category,
            errorDetails: buildErrorDetails(category, 'Request timed out'),
          })
        }
        return {
          url,
          status: null,
          statusText: 'Timeout',
          responseTime: null,
          errorCategory: category,
          errorDetails: buildErrorDetails(category, 'Request timed out'),
          checkedAt,
        }
      }

      if (errMsg.includes('ERR_TOO_MANY_REDIRECTS') || errMsg.includes('redirect')) {
        const category = ErrorCategory.REDIRECT_LOOP
        // Emit HTTP complete step with redirect loop error
        if (onStepUpdate) {
          onStepUpdate({
            url,
            checkedAt,
            step: LinkCheckStep.HTTP_COMPLETE,
            status: undefined,
            statusText: 'Redirect Loop',
            errorCategory: category,
            errorDetails: buildErrorDetails(category, errMsg),
          })
        }
        return {
          url,
          status: null,
          statusText: 'Redirect Loop',
          responseTime: null,
          errorCategory: category,
          errorDetails: buildErrorDetails(category, errMsg),
          checkedAt,
        }
      }

      // Network-level errors: DNS, ECONNREFUSED, SSL, etc.
      if (retryCount === 0) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
        return attempt(retryCount + 1)
      }

      const category = ErrorCategory.NETWORK_ERROR
      // Emit HTTP complete step with network error
      if (onStepUpdate) {
        onStepUpdate({
          url,
          checkedAt,
          step: LinkCheckStep.HTTP_COMPLETE,
          status: undefined,
          statusText: 'Network Error',
          errorCategory: category,
          errorDetails: buildErrorDetails(category, errMsg),
        })
      }
      return {
        url,
        status: null,
        statusText: 'Network Error',
        responseTime: null,
        errorCategory: category,
        errorDetails: buildErrorDetails(category, errMsg),
        checkedAt,
      }
    }

    const responseTime = Date.now() - start
    const { status } = response
    const statusText = response.statusText || String(status)

    // Emit HTTP complete step with successful response
    if (onStepUpdate) {
      onStepUpdate({
        url,
        checkedAt,
        step: LinkCheckStep.HTTP_COMPLETE,
        responseTime,
        status,
        statusText,
        errorCategory: undefined,
        errorDetails: undefined,
      })
    }

    // Classify by status code
    if (status >= 200 && status < 300) {
      const isRedirected = finalUrl !== url
      const category = isRedirected ? ErrorCategory.REDIRECT : ErrorCategory.OK
      return {
        url,
        finalUrl: isRedirected ? finalUrl : undefined,
        status,
        statusText,
        responseTime,
        errorCategory: category,
        errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
        checkedAt,
      }
    }

    if (status === 401 || status === 403 || status === 429) {
      const category = ErrorCategory.BLOCKED
      return {
        url,
        finalUrl: finalUrl !== url ? finalUrl : undefined,
        status,
        statusText,
        responseTime,
        errorCategory: category,
        errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
        checkedAt,
      }
    }

    if (status === 404 || status === 410) {
      const category = ErrorCategory.NOT_FOUND
      return {
        url,
        finalUrl: finalUrl !== url ? finalUrl : undefined,
        status,
        statusText,
        responseTime,
        errorCategory: category,
        errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
        checkedAt,
      }
    }

    if (status >= 400 && status < 500) {
      const category = ErrorCategory.NOT_FOUND // treat other 4xx as not found
      return {
        url,
        finalUrl: finalUrl !== url ? finalUrl : undefined,
        status,
        statusText,
        responseTime,
        errorCategory: category,
        errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
        checkedAt,
      }
    }

    if (status >= 500) {
      if (retryCount === 0) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
        return attempt(retryCount + 1)
      }
      const category = ErrorCategory.SERVER_ERROR
      return {
        url,
        finalUrl: finalUrl !== url ? finalUrl : undefined,
        status,
        statusText,
        responseTime,
        errorCategory: category,
        errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
        checkedAt,
      }
    }

    // 3xx without following (shouldn't happen with redirect:'follow', but handle defensively)
    const category = ErrorCategory.REDIRECT
    return {
      url,
      finalUrl: finalUrl !== url ? finalUrl : undefined,
      status,
      statusText,
      responseTime,
      errorCategory: category,
      errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
      checkedAt,
    }
  }

  return attempt(0)
}

export async function checkLinks(urls: string[], options: CheckOptions): Promise<void> {
  const { onProgress, onResult, signal, waitForResume } = options

  // Global limiter
  const globalLimiter = new Bottleneck({ maxConcurrent: GLOBAL_CONCURRENCY })
  const onAbort = () => {
    void globalLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
  }
  signal.addEventListener('abort', onAbort, { once: true })

  // Per-domain child limiters
  const domainLimiters = new Map<string, Bottleneck>()

  const getDomainLimiter = (domain: string): Bottleneck => {
    if (!domainLimiters.has(domain)) {
      const child = globalLimiter.chain(
        new Bottleneck({ maxConcurrent: PER_DOMAIN_CONCURRENCY, minTime: PER_DOMAIN_MIN_TIME })
      )
      domainLimiters.set(domain, child)
    }
    return domainLimiters.get(domain)!
  }

  let checked = 0
  let brokenCount = 0
  let warningCount = 0
  const total = urls.length

  const tasks = urls.map((url) => {
    const domain = extractDomain(url)
    const limiter = getDomainLimiter(domain)

    return limiter.schedule(async () => {
      if (signal.aborted) return
      if (waitForResume) await waitForResume()
      if (signal.aborted) return

      const result = await checkSingleUrl(url, signal, options.onStepUpdate)
      if (signal.aborted) return

      checked++
      if (result.errorCategory !== undefined) {
        if (isBroken(result.errorCategory)) brokenCount++
        else if (isWarning(result.errorCategory)) warningCount++
      }

      if (waitForResume) await waitForResume()
      if (signal.aborted) return
      await onResult(result)
      if (signal.aborted) return
      if (waitForResume) await waitForResume()
      if (signal.aborted) return
      onProgress({
        checked,
        total,
        brokenCount,
        warningCount,
        currentUrl: url,
      })
    })
  })

  try {
    await Promise.allSettled(tasks)
  } finally {
    signal.removeEventListener('abort', onAbort)
    // Clean up limiters
    await globalLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
  }
}
