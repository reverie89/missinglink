import {
  ErrorCategory,
  isBroken,
  isWarning,
  type ErrorDetails,
  type LinkCheckResult,
  type ProgressUpdate,
  type StepUpdate,
  LinkCheckStep,
} from '../../shared/types'
import { getRandomProfile } from '../utils/browserProfiles'
import {
  buildErrorDetails,
  classifyStatus,
  createRateLimiters,
  delay,
  extractDomain,
  MAX_RETRIES,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAY_MS,
  type RateLimiters,
} from './httpShared'

interface CheckOptions {
  onProgress: (update: ProgressUpdate) => void
  onResult: (result: LinkCheckResult) => void | Promise<void>
  onStepUpdate?: (step: StepUpdate) => void | Promise<void>
  waitForResume?: () => Promise<void>
  signal: AbortSignal
}

/** Emit a HTTP_COMPLETE step carrying the outcome of an attempt. */
function emitCompleteStep(
  url: string,
  checkedAt: string,
  onStepUpdate: ((step: StepUpdate) => void | Promise<void>) | undefined,
  overrides: Partial<StepUpdate> & { statusText: string; errorCategory: ErrorCategory; errorDetails: ErrorDetails },
): void {
  if (!onStepUpdate) return
  onStepUpdate({
    url,
    checkedAt,
    step: LinkCheckStep.HTTP_COMPLETE,
    status: undefined,
    statusText: undefined,
    errorCategory: undefined,
    errorDetails: undefined,
    ...overrides,
  })
}

async function checkSingleUrl(
  url: string,
  signal: AbortSignal,
  onStepUpdate?: (step: StepUpdate) => void | Promise<void>,
): Promise<LinkCheckResult> {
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
        if (retryCount < MAX_RETRIES) {
          await delay(RETRY_DELAY_MS, signal)
          return attempt(retryCount + 1)
        }
        const category = ErrorCategory.TIMEOUT
        emitCompleteStep(url, checkedAt, onStepUpdate, {
          statusText: 'Timeout',
          errorCategory: category,
          errorDetails: buildErrorDetails(category, 'Request timed out'),
        })
        return { url, status: null, statusText: 'Timeout', responseTime: null, errorCategory: category, errorDetails: buildErrorDetails(category, 'Request timed out'), checkedAt }
      }

      if (errMsg.includes('ERR_TOO_MANY_REDIRECTS') || errMsg.includes('redirect')) {
        const category = ErrorCategory.REDIRECT_LOOP
        emitCompleteStep(url, checkedAt, onStepUpdate, {
          statusText: 'Redirect Loop',
          errorCategory: category,
          errorDetails: buildErrorDetails(category, errMsg),
        })
        return { url, status: null, statusText: 'Redirect Loop', responseTime: null, errorCategory: category, errorDetails: buildErrorDetails(category, errMsg), checkedAt }
      }

      // Network-level errors: DNS, ECONNREFUSED, SSL, etc.
      if (retryCount === 0) {
        await delay(RETRY_DELAY_MS, signal)
        return attempt(retryCount + 1)
      }

      const category = ErrorCategory.NETWORK_ERROR
      emitCompleteStep(url, checkedAt, onStepUpdate, {
        statusText: 'Network Error',
        errorCategory: category,
        errorDetails: buildErrorDetails(category, errMsg),
      })
      return { url, status: null, statusText: 'Network Error', responseTime: null, errorCategory: category, errorDetails: buildErrorDetails(category, errMsg), checkedAt }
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
      })
    }

    const isRedirected = finalUrl !== url
    // 5xx is retryable; everything else classifies directly.
    if (status >= 500 && retryCount === 0) {
      await delay(RETRY_DELAY_MS, signal)
      return attempt(retryCount + 1)
    }

    const category = classifyStatus(status, isRedirected)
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

  return attempt(0)
}

export async function checkLinks(urls: string[], options: CheckOptions): Promise<void> {
  const { onProgress, onResult, signal, waitForResume } = options
  const limiters: RateLimiters = createRateLimiters(signal)

  let checked = 0
  let brokenCount = 0
  let warningCount = 0
  const total = urls.length

  const tasks = urls.map((url) => {
    const domain = extractDomain(url)
    const limiter = limiters.forDomain(domain)

    return limiter.schedule(async () => {
      if (signal.aborted) return
      if (waitForResume) await waitForResume()
      if (signal.aborted) return

      const result = await checkSingleUrl(url, signal, options.onStepUpdate)
      if (signal.aborted) return

      checked++
      if (isBroken(result.errorCategory)) brokenCount++
      else if (isWarning(result.errorCategory)) warningCount++

      if (waitForResume) await waitForResume()
      if (signal.aborted) return
      await onResult(result)
      if (signal.aborted) return
      if (waitForResume) await waitForResume()
      if (signal.aborted) return
      onProgress({ checked, total, brokenCount, warningCount, currentUrl: url })
    })
  })

  try {
    await Promise.allSettled(tasks)
  } finally {
    await limiters.stop()
  }
}
