import { isBroken, isWarning } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import type { AppState } from '../store/useAppStore'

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
export const getCurrentResults = (state: AppState): LinkCheckResult[] => {
  return state.mode === 'check' ? state.urlCheckResults : state.crawlResults
}

/** Results to export — currently identical to getCurrentResults. */
export const selectResultsForExport = (state: AppState): LinkCheckResult[] => {
  return getCurrentResults(state)
}

export const selectBrokenResults = (state: AppState) =>
  getCurrentResults(state).filter((r) => isBroken(r.errorCategory))

export const selectWarningResults = (state: AppState) =>
  getCurrentResults(state).filter((r) => isWarning(r.errorCategory))

export const selectOkResults = (state: AppState) =>
  getCurrentResults(state).filter((r) => !isBroken(r.errorCategory) && !isWarning(r.errorCategory))

export const selectFilteredResults = (state: AppState): LinkCheckResult[] => {
  let base: LinkCheckResult[]
  switch (state.showFilter) {
    case 'broken':   base = selectBrokenResults(state); break
    case 'warnings': base = selectWarningResults(state); break
    case 'ok':       base = selectOkResults(state); break
    default:         base = getCurrentResults(state)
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
