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
  fetchWithRetry,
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
    // status/statusText/errorCategory/errorDetails all come from `overrides`
    // (the constraint above requires the last three; status is optional and
    // omitted when absent). Declaring them as `undefined` first would be dead
    // code — the spread overwrites them unconditionally.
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

  const fail = (
    category: ErrorCategory,
    statusText: string,
    rawError: string,
    responseTime: number | null,
  ): LinkCheckResult => {
    const errorDetails = buildErrorDetails(category, rawError)
    emitCompleteStep(url, checkedAt, onStepUpdate, { statusText, errorCategory: category, errorDetails })
    return { url, status: null, statusText, responseTime, errorCategory: category, errorDetails, checkedAt }
  }

  // Emit HTTP request started step (once — the retry ladder runs inside fetchWithRetry).
  if (onStepUpdate) {
    onStepUpdate({ url, checkedAt, step: LinkCheckStep.HTTP_REQUEST })
  }

  const outcome = await fetchWithRetry({ url, signal, headers: getRandomProfile().headers })

  // Network-level failure: classify + emit the terminal step.
  if (!outcome.ok) {
    return fail(outcome.category, outcome.statusText, outcome.rawError, outcome.responseTime)
  }

  const { response, finalUrl } = outcome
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
  if (status >= 500) {
    await delay(RETRY_DELAY_MS, signal)
    // Re-fetch once after the backoff; classify whatever comes back.
    const retry = await fetchWithRetry({ url, signal, headers: getRandomProfile().headers })
    if (!retry.ok) return fail(retry.category, retry.statusText, retry.rawError, retry.responseTime)
    const retryResponse = retry.response
    const retryStatus = retryResponse.status
    const retryStatusText = retryResponse.statusText || String(retryStatus)
    const retryTime = Date.now() - start
    const category = classifyStatus(retryStatus, retry.finalUrl !== url)
    return {
      url,
      finalUrl: retry.finalUrl !== url ? retry.finalUrl : undefined,
      status: retryStatus,
      statusText: retryStatusText,
      responseTime: retryTime,
      errorCategory: category,
      errorDetails: buildErrorDetails(category, `${retryStatus} ${retryStatusText}`),
      checkedAt,
    }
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
