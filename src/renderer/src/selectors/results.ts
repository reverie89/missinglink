import { isBroken, isWarning, LinkCheckStep } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import type { AppState } from '../store/useAppStore'
import { getResultKey } from '../utils/results'
import { isLink } from '../utils/url'

/**
 * Derived store selectors. Pure functions of `AppState` — no state mutation,
 * no IPC. Kept separate from the store so the store owns only state + actions
 * (Single Responsibility) and these can be unit-tested in isolation.
 *
 * Note: filtering is intentionally not memoized here; callers that need to
 * avoid recomputation should pass the selector into `useAppStore(s => …)` so
 * Zustand's reference-equality bailout applies.
 */

/** Results for the currently active mode (check → urlCheckResults, crawl → crawlResults). */
export const selectCurrentResults = (state: AppState): LinkCheckResult[] => {
  return state.mode === 'check' ? state.urlCheckResults : state.crawlResults
}

/**
 * The live result row currently shown in the screenshot modal, resolved from
 * `selectedResultKey` against the active results array. Re-derived on every
 * store change so the modal reacts to step updates (e.g. a screenshot
 * finishing) without the store needing to sync a separate snapshot. Returns
 * `null` when nothing is selected or the row no longer exists.
 */
export const selectSelectedResult = (state: AppState): LinkCheckResult | null => {
  if (!state.selectedResultKey) return null
  return (
    selectCurrentResults(state).find(
      (r) => getResultKey(r) === state.selectedResultKey,
    ) ?? null
  )
}

/** Results to export — currently identical to selectCurrentResults. */
export const selectResultsForExport = (state: AppState): LinkCheckResult[] => {
  return selectCurrentResults(state)
}

export const selectBrokenResults = (state: AppState) =>
  selectCurrentResults(state).filter((r) => isBroken(r.errorCategory))

export const selectWarningResults = (state: AppState) =>
  selectCurrentResults(state).filter((r) => isWarning(r.errorCategory))

export const selectOkResults = (state: AppState) =>
  selectCurrentResults(state).filter((r) => !isBroken(r.errorCategory) && !isWarning(r.errorCategory))

/**
 * Per-stage counts over the result array, for the progress text. Counts four
 * buckets: `checking` (HTTP in flight), `screenshots` (screenshot capture
 * underway — throttled to concurrency 1, so it can hold rows for a while), and
 * `completed`. Transient `STARTED` rows (never emitted today) count in none of
 * them, so `checking + screenshots + completed` may be briefly less than
 * `total`. Crucially, a row mid-screenshot is NOT counted as completed.
 * Derived from the same array the table renders, so it can never drift out of
 * sync with the displayed rows.
 */
export interface StageCounts {
  checking: number
  screenshots: number
  completed: number
  total: number
}

export const selectStageCounts = (state: AppState): StageCounts => {
  const results = selectCurrentResults(state)
  let checking = 0
  let screenshots = 0
  let completed = 0
  for (const r of results) {
    switch (r.currentStep) {
      case LinkCheckStep.HTTP_REQUEST:
      case LinkCheckStep.HTTP_COMPLETE:        checking++; break
      case LinkCheckStep.SCREENSHOT_START:
      case LinkCheckStep.SCREENSHOT_COMPLETE:  screenshots++; break
      case LinkCheckStep.COMPLETE:             completed++; break
      default:                                 break // STARTED (never emitted) — not counted
    }
  }
  return { checking, screenshots, completed, total: results.length }
}

/**
 * Same stage bucketing as `selectStageCounts`, but restricted to *links* — i.e.
 * excluding crawled pages. In check mode (no crawl domain) every row is a link,
 * so this matches `selectStageCounts`. In crawl mode, internal-domain rows are
 * crawled pages (already shown in the separate "pages crawled" segment) and are
 * excluded; only discovered external links are counted. The denominator
 * (`total`) therefore reflects links only, so `checking N/total links` reads
 * true. `screenshots` is carried through for parity but isn't surfaced in the
 * status text today.
 */
export const selectLinkStageCounts = (state: AppState): StageCounts => {
  const all = selectCurrentResults(state)
  const results =
    state.mode === 'check'
      ? all
      : all.filter((r) => isLink(r.url, state.crawlDomain))
  let checking = 0
  let screenshots = 0
  let completed = 0
  for (const r of results) {
    switch (r.currentStep) {
      case LinkCheckStep.HTTP_REQUEST:
      case LinkCheckStep.HTTP_COMPLETE:        checking++; break
      case LinkCheckStep.SCREENSHOT_START:
      case LinkCheckStep.SCREENSHOT_COMPLETE:  screenshots++; break
      case LinkCheckStep.COMPLETE:             completed++; break
      default:                                 break
    }
  }
  return { checking, screenshots, completed, total: results.length }
}

export const selectFilteredResults = (state: AppState): LinkCheckResult[] => {
  let base: LinkCheckResult[]
  switch (state.showFilter) {
    case 'broken':   base = selectBrokenResults(state); break
    case 'warnings': base = selectWarningResults(state); break
    case 'ok':       base = selectOkResults(state); break
    default:         base = selectCurrentResults(state)
  }

  if (state.searchQuery.trim()) {
    const q = state.searchQuery.toLowerCase()
    base = base.filter(
      (r) =>
        r.url.toLowerCase().includes(q) ||
        r.errorDetails.specificError.toLowerCase().includes(q) ||
        (r.status !== null && String(r.status).includes(q)),
    )
  }

  // Apply sorting - if no explicit sort column, sort by checkedAt descending (newest first)
  if (state.sortColumn) {
    const col = state.sortColumn
    const dir = state.sortDirection === 'asc' ? 1 : -1
    base = [...base].sort((a, b) => {
      switch (col) {
        case 'sn':        return dir * ((a.sn ?? 0) - (b.sn ?? 0))
        case 'url':       return dir * a.url.localeCompare(b.url)
        case 'foundOn':   return dir * (a.foundOnPage ?? '').localeCompare(b.foundOnPage ?? '')
        case 'status':    return dir * ((a.status ?? 0) - (b.status ?? 0))
        case 'time':      return dir * ((a.responseTime ?? 0) - (b.responseTime ?? 0))
        case 'checkedAt': return dir * (new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime())
        default:          return 0
      }
    })
  } else {
    // Default sorting: newest results first (checkedAt descending)
    base = [...base].sort((a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime())
  }

  return base
}

/** Tri-state of the header checkbox over the currently filtered rows. */
export const selectHeaderCheckboxState = (
  state: AppState,
): 'checked' | 'unchecked' | 'indeterminate' => {
  const filteredResults = selectFilteredResults(state)
  const filteredKeys = filteredResults.map((r) => `${r.url}:${r.checkedAt}`)

  if (filteredKeys.length === 0) {
    return 'unchecked'
  }

  const allSelected = filteredKeys.every((key) => state.checkedRows.has(key))
  const someSelected = filteredKeys.some((key) => state.checkedRows.has(key))

  if (allSelected) {
    return 'checked'
  } else if (someSelected) {
    return 'indeterminate'
  } else {
    return 'unchecked'
  }
}
