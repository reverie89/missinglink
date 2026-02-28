import { create } from 'zustand'
import type { LinkCheckResult, ProgressUpdate } from '../../../shared/types'
import { isBroken, isWarning } from '../../../shared/types'

export type ExportStatus = 'idle' | 'processing' | 'completed' | 'error'
export type ShowFilter = 'all' | 'broken' | 'warnings' | 'ok'
export type AppMode = 'check' | 'crawl'
export type SortDirection = 'asc' | 'desc'

interface AppState {
  // Mode
  mode: AppMode
  crawlDomain: string

  // URL input (check mode)
  urls: string[]

  // Check/crawl state
  isProcessing: boolean
  progress: ProgressUpdate | null

  // Results — failedUrls is NOT stored; it is derived via selectors below
  results: LinkCheckResult[]

  // UI state
  selectedResult: LinkCheckResult | null
  showFilter: ShowFilter
  searchQuery: string
  exportStatus: ExportStatus
  exportError: string | null

  // Sort state
  sortColumn: string | null
  sortDirection: SortDirection

  // Checkbox state (for visual strikethrough, not exported)
  checkedRows: Set<string>
  toggleRowCheck: (url: string, checkedAt: number) => void
  selectAllRows: () => void
  unselectAllRows: () => void
  toggleAllRows: () => void
  getHeaderCheckboxState: () => 'checked' | 'unchecked' | 'indeterminate'

  // Actions
  setMode: (mode: AppMode) => void
  setCrawlDomain: (domain: string) => void
  addUrls: (urls: string[]) => void
  removeUrl: (url: string) => void
  clearAll: () => void
  setProcessing: (val: boolean) => void
  updateProgress: (p: ProgressUpdate) => void
  addResult: (r: LinkCheckResult) => void
  selectResult: (r: LinkCheckResult | null) => void
  setShowFilter: (f: ShowFilter) => void
  setSearchQuery: (q: string) => void
  setExportStatus: (s: ExportStatus, error?: string) => void
  toggleSort: (col: string) => void
}

export const useAppStore = create<AppState>((set) => ({
  mode: 'crawl',
  crawlDomain: '',
  urls: [],
  isProcessing: false,
  progress: null,
  results: [],
  selectedResult: null,
  showFilter: 'all',
  searchQuery: '',
  exportStatus: 'idle',
  exportError: null,
  sortColumn: null,
  sortDirection: 'asc',
  checkedRows: new Set<string>(),

  setMode: (mode) => set({ mode }),

  setCrawlDomain: (domain) => set({ crawlDomain: domain }),

  addUrls: (urls) =>
    set((state) => ({
      urls: [...new Set([...state.urls, ...urls])],
    })),

  removeUrl: (url) =>
    set((state) => ({ urls: state.urls.filter((u) => u !== url) })),

  clearAll: () =>
    set({
      urls: [],
      crawlDomain: '',
      results: [],
      progress: null,
      selectedResult: null,
      exportStatus: 'idle',
      exportError: null,
      sortColumn: null,
      sortDirection: 'asc',
      checkedRows: new Set<string>(),
    }),

  setProcessing: (val) => set({ isProcessing: val }),

  updateProgress: (p) => set({ progress: p }),

  addResult: (r) => set((state) => ({ results: [...state.results, r] })),

  selectResult: (r) => set({ selectedResult: r }),

  setShowFilter: (f) => set({ showFilter: f }),

  setSearchQuery: (q) => set({ searchQuery: q }),

  setExportStatus: (s, error) =>
    set({ exportStatus: s, exportError: error ?? null }),

  toggleSort: (col) =>
    set((state) => ({
      sortColumn: col,
      sortDirection:
        state.sortColumn === col && state.sortDirection === 'asc' ? 'desc' : 'asc',
    })),

  toggleRowCheck: (url, checkedAt) =>
    set((state) => {
      const key = `${url}:${checkedAt}`
      const newSet = new Set(state.checkedRows)
      if (newSet.has(key)) {
        newSet.delete(key)
      } else {
        newSet.add(key)
      }
      return { checkedRows: newSet }
    }),

  selectAllRows: () =>
    set((state) => {
      // Get filtered results to determine which rows are currently visible
      const filteredResults = selectFilteredResults(state)
      const filteredKeys = filteredResults.map(r => `${r.url}:${r.checkedAt}`)
      
      const newSet = new Set(state.checkedRows)
      filteredKeys.forEach(key => newSet.add(key))
      return { checkedRows: newSet }
    }),

  unselectAllRows: () =>
    set((state) => {
      // Get filtered results to determine which rows are currently visible
      const filteredResults = selectFilteredResults(state)
      const filteredKeys = filteredResults.map(r => `${r.url}:${r.checkedAt}`)
      
      const newSet = new Set(state.checkedRows)
      filteredKeys.forEach(key => newSet.delete(key))
      return { checkedRows: newSet }
    }),

  toggleAllRows: () =>
    set((state) => {
      // Get filtered results to determine which rows are currently visible
      const filteredResults = selectFilteredResults(state)
      const filteredKeys = filteredResults.map(r => `${r.url}:${r.checkedAt}`)
      
      // Check if all filtered rows are currently selected
      const allSelected = filteredKeys.every(key => state.checkedRows.has(key))
      
      const newSet = new Set(state.checkedRows)
      if (allSelected) {
        // If all are selected, unselect all filtered rows
        filteredKeys.forEach(key => newSet.delete(key))
      } else {
        // If not all are selected, select all filtered rows
        filteredKeys.forEach(key => newSet.add(key))
      }
      return { checkedRows: newSet }
    }),

  getHeaderCheckboxState: () => {
    // This will be implemented as a selector outside the store
    return 'unchecked'
  },
}))

// ── Derived selectors (compute from results, never stored separately) ────────

export const selectBrokenResults = (state: AppState) =>
  state.results.filter((r) => isBroken(r.errorCategory))

export const selectWarningResults = (state: AppState) =>
  state.results.filter((r) => isWarning(r.errorCategory))

export const selectOkResults = (state: AppState) =>
  state.results.filter((r) => !isBroken(r.errorCategory) && !isWarning(r.errorCategory))

export const selectFilteredResults = (state: AppState): LinkCheckResult[] => {
  let base: LinkCheckResult[]
  switch (state.showFilter) {
    case 'broken':   base = selectBrokenResults(state); break
    case 'warnings': base = selectWarningResults(state); break
    case 'ok':       base = selectOkResults(state); break
    default:         base = state.results
  }

  if (state.searchQuery.trim()) {
    const q = state.searchQuery.toLowerCase()
    base = base.filter(
      (r) =>
        r.url.toLowerCase().includes(q) ||
        r.errorDetails.specificError.toLowerCase().includes(q) ||
        (r.status !== null && String(r.status).includes(q))
    )
  }

  if (state.sortColumn) {
    const col = state.sortColumn
    const dir = state.sortDirection === 'asc' ? 1 : -1
    base = [...base].sort((a, b) => {
      switch (col) {
        case 'sn':      return dir * ((a.sn ?? 0) - (b.sn ?? 0))
        case 'url':     return dir * a.url.localeCompare(b.url)
        case 'foundOn': return dir * (a.foundOnPage ?? '').localeCompare(b.foundOnPage ?? '')
        case 'status':  return dir * ((a.status ?? 0) - (b.status ?? 0))
        case 'time':    return dir * ((a.responseTime ?? 0) - (b.responseTime ?? 0))
        default:        return 0
      }
    })
  }

  return base
}

// Header checkbox state selector
export const selectHeaderCheckboxState = (state: AppState): 'checked' | 'unchecked' | 'indeterminate' => {
  // Get filtered results to determine which rows are currently visible
  const filteredResults = selectFilteredResults(state)
  const filteredKeys = filteredResults.map(r => `${r.url}:${r.checkedAt}`)
  
  if (filteredKeys.length === 0) {
    return 'unchecked'
  }
  
  const allSelected = filteredKeys.every(key => state.checkedRows.has(key))
  const someSelected = filteredKeys.some(key => state.checkedRows.has(key))
  
  if (allSelected) {
    return 'checked'
  } else if (someSelected) {
    return 'indeterminate'
  } else {
    return 'unchecked'
  }
}
