import { ErrorCategory, LinkCheckStep } from '../../../shared/types'
import type { LinkCheckResult, StepUpdate } from '../../../shared/types'

/**
 * Stable identity key for a result, used for React keys, checkbox state, and
 * step-progress indexing. Previously duplicated in useAppStore and ReportTable.
 */
export function getResultKey(result: Pick<LinkCheckResult, 'url' | 'checkedAt'>): string
export function getResultKey(url: string, checkedAt: string): string
export function getResultKey(
  resultOrUrl: Pick<LinkCheckResult, 'url' | 'checkedAt'> | string,
  maybeCheckedAt?: string,
): string {
  if (typeof resultOrUrl === 'string') {
    return `${resultOrUrl}:${maybeCheckedAt ?? ''}`
  }
  return `${resultOrUrl.url}:${resultOrUrl.checkedAt}`
}

/** Sentinel group key for results that have no `foundOnPage` (direct URL checks). */
export const DIRECT_CHECKS_GROUP_KEY = '__direct_url_checks__'

/** Human label for the direct-checks group. */
export const DIRECT_CHECKS_LABEL = 'Direct URL Checks'

/** True when `page` is empty/whitespace (i.e. this result was a direct URL check). */
export function isDirectCheck(page: string | undefined | null): boolean {
  return !page || page.trim().length === 0
}

// ── Pure result reducers ────────────────────────────────────────────────────
// These manipulate LinkCheckResult arrays with no Zustand dependency, so they
// live here rather than inside the store. The store calls them from its actions.

const PENDING_ERROR_DETAILS = {
  specificError: 'In progress',
  description: 'Link is currently being checked.',
  suggestedAction: 'Wait for the check to finish.',
  isRetryable: false,
}

/** Merge an incoming result into an existing one (incoming fields win; errorDetails falls back). */
export function mergeResult(existing: LinkCheckResult, incoming: LinkCheckResult): LinkCheckResult {
  return {
    ...existing,
    ...incoming,
    errorDetails: incoming.errorDetails ?? existing.errorDetails,
  }
}

/** Upsert a result into an array by its identity key. */
export function upsertResult(results: LinkCheckResult[], incoming: LinkCheckResult): LinkCheckResult[] {
  const idx = results.findIndex(
    (result) => result.url === incoming.url && result.checkedAt === incoming.checkedAt,
  )

  if (idx === -1) {
    return [...results, incoming]
  }

  const next = [...results]
  next[idx] = mergeResult(next[idx], incoming)
  return next
}

/** Build a partial LinkCheckResult from a step update (used when a step arrives before the result). */
export function createPartialResultFromStep(step: StepUpdate): LinkCheckResult {
  return {
    sn: step.sn,
    url: step.url,
    status: step.status ?? null,
    statusText: step.statusText ?? 'Processing',
    responseTime: step.responseTime ?? null,
    errorCategory: step.errorCategory ?? ErrorCategory.OK,
    errorDetails: step.errorDetails ?? PENDING_ERROR_DETAILS,
    screenshotPath: step.screenshotPath,
    screenshotAnnotationError: step.screenshotAnnotationError,
    screenshotCaptureError: step.screenshotCaptureError,
    targetElementHtml: step.targetElementHtml,
    checkedAt: step.checkedAt!,
    foundOnPage: step.foundOnPage,
    currentStep: step.step,
  }
}

/** Apply a step update to a results array, patching the matching row (or inserting a partial). */
export function applyStepToResults(results: LinkCheckResult[], step: StepUpdate): LinkCheckResult[] {
  if (!step.checkedAt) return results

  const idx = results.findIndex(
    (result) => getResultKey(result) === getResultKey(step.url, step.checkedAt!),
  )

  if (idx === -1) {
    return [...results, createPartialResultFromStep(step)]
  }

  const current = results[idx]
  const patched: LinkCheckResult = {
    ...current,
    sn: step.sn ?? current.sn,
    foundOnPage: step.foundOnPage ?? current.foundOnPage,
    currentStep: step.step,
    status: step.status ?? current.status,
    statusText: step.statusText ?? current.statusText,
    responseTime: step.responseTime ?? current.responseTime,
    errorCategory: step.errorCategory ?? current.errorCategory,
    errorDetails: step.errorDetails ?? current.errorDetails,
    screenshotPath: step.screenshotPath ?? current.screenshotPath,
    screenshotAnnotationError: step.screenshotAnnotationError ?? current.screenshotAnnotationError,
    screenshotCaptureError: step.screenshotCaptureError ?? current.screenshotCaptureError,
    targetElementHtml: step.targetElementHtml ?? current.targetElementHtml,
  }

  const next = [...results]
  next[idx] = patched
  return next
}

/** Default a result's currentStep to COMPLETE if unset (used when inserting final results). */
export function withDefaultCompleteStep(result: LinkCheckResult): LinkCheckResult {
  return { ...result, currentStep: result.currentStep ?? LinkCheckStep.COMPLETE }
}

