import { create } from 'zustand'
import type { LinkCheckResult, ProgressUpdate, StepUpdate } from '../../../shared/types'
import { ErrorCategory, isBroken, isWarning, LinkCheckStep } from '../../../shared/types'

export type ExportStatus = 'idle' | 'processing' | 'completed' | 'error'
export type ShowFilter = 'all' | 'broken' | 'warnings' | 'ok'
export type AppMode = 'check' | 'crawl'
export type SortDirection = 'asc' | 'desc'
export type OperationType = 'urlCheck' | 'crawl'

export type ToastVariant = 'success' | 'warning' | 'error'

export interface Toast {
  id: string
  variant: ToastVariant
  title: string
  message?: string
  detail?: string
  createdAt: number
}

export type ToastInput = Omit<Toast, 'id' | 'createdAt'>

interface AppState {
  // Mode
  mode: AppMode
  crawlDomain: string

  // URL input (check mode)
  urls: string[]

  // Check/crawl state - updated for parallel operations
  isProcessing: boolean
  isCancelling: boolean
  isPaused: boolean
  isCheckingUrls: boolean
  isCrawlingWebsite: boolean
  progress: ProgressUpdate | null
  urlCheckProgress: ProgressUpdate | null
  crawlProgress: ProgressUpdate | null
  stepProgress: Record<string, StepUpdate>

  // Separate result arrays for each operation type
  urlCheckResults: LinkCheckResult[]
  crawlResults: LinkCheckResult[]

  // UI state
  selectedResult: LinkCheckResult | null
  showFilter: ShowFilter
  searchQuery: string
  exportStatus: ExportStatus
  exportError: string | null

  // Toast notifications
  toasts: Toast[]

  // Sort state
  sortColumn: string | null
  sortDirection: SortDirection

  // Checkbox state (UI-only row selection, not exported)
  checkedRows: Set<string>
  toggleRowCheck: (url: string, checkedAt: string) => void
  setRowsChecked: (rows: Array<{ url: string; checkedAt: string }>, checked: boolean) => void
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
  clearUrlCheckResults: () => void
  clearCrawlResults: () => void
  setProcessing: (val: boolean) => void
  setCancelling: (val: boolean) => void
  setPaused: (val: boolean) => void
  setIsCheckingUrls: (val: boolean) => void
  setIsCrawlingWebsite: (val: boolean) => void
  updateProgress: (p: ProgressUpdate) => void
  updateUrlCheckProgress: (p: ProgressUpdate) => void
  updateCrawlProgress: (p: ProgressUpdate) => void
  updateStepProgress: (step: StepUpdate) => void
  addUrlCheckResult: (r: LinkCheckResult) => void
  addCrawlResult: (r: LinkCheckResult) => void
  selectResult: (r: LinkCheckResult | null) => void
  setShowFilter: (f: ShowFilter) => void
  setSearchQuery: (q: string) => void
  setExportStatus: (s: ExportStatus, error?: string) => void
  toggleSort: (col: string) => void

  // Toast actions
  addToast: (toast: ToastInput) => string
  dismissToast: (id: string) => void
}

const PENDING_ERROR_DETAILS = {
  specificError: 'In progress',
  description: 'Link is currently being checked.',
  suggestedAction: 'Wait for the check to finish.',
  isRetryable: false,
}

const getResultKey = (url: string, checkedAt: string): string => `${url}:${checkedAt}`

const mergeResult = (existing: LinkCheckResult, incoming: LinkCheckResult): LinkCheckResult => ({
  ...existing,
  ...incoming,
  errorDetails: incoming.errorDetails ?? existing.errorDetails,
})

const upsertResult = (results: LinkCheckResult[], incoming: LinkCheckResult): LinkCheckResult[] => {
  const idx = results.findIndex(
    (result) => result.url === incoming.url && result.checkedAt === incoming.checkedAt
  )

  if (idx === -1) {
    return [...results, incoming]
  }

  const next = [...results]
  next[idx] = mergeResult(next[idx], incoming)
  return next
}

const createPartialResultFromStep = (step: StepUpdate): LinkCheckResult => ({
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
})

const applyStepToResults = (results: LinkCheckResult[], step: StepUpdate): LinkCheckResult[] => {
  if (!step.checkedAt) return results

  const key = getResultKey(step.url, step.checkedAt)
  const idx = results.findIndex((result) => getResultKey(result.url, result.checkedAt) === key)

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

export const useAppStore = create<AppState>((set) => ({
  mode: 'crawl',
  crawlDomain: '',
  urls: [],
  isProcessing: false,
  isCancelling: false,
  isPaused: false,
  isCheckingUrls: false,
  isCrawlingWebsite: false,
  progress: null,
  urlCheckProgress: null,
  crawlProgress: null,
  stepProgress: {},
  urlCheckResults: [],
  crawlResults: [],
  selectedResult: null,
  showFilter: 'all',
  searchQuery: '',
  exportStatus: 'idle',
  exportError: null,
  sortColumn: null,
  sortDirection: 'asc',
  checkedRows: new Set<string>(),
  toasts: [],

  setMode: (mode) => set({ mode }),

  setCrawlDomain: (domain) => set({ crawlDomain: domain }),

  addUrls: (urls) =>
    set((state) => ({
      urls: [...new Set([...state.urls, ...urls])],
    })),

  removeUrl: (url) =>
    set((state) => ({ urls: state.urls.filter((u) => u !== url) })),

  clearAll: async () => {
    // Clear all screenshots via IPC
    try {
      await window.electronAPI.clearScreenshots()
    } catch (err) {
      console.warn('Failed to clear screenshots:', err)
    }
    
    // Clear store state
    set({
      urls: [],
      crawlDomain: '',
      urlCheckResults: [],
      crawlResults: [],
      progress: null,
      urlCheckProgress: null,
      crawlProgress: null,
      stepProgress: {},
      selectedResult: null,
      exportStatus: 'idle',
      exportError: null,
      sortColumn: null,
      sortDirection: 'asc',
      checkedRows: new Set<string>(),
    })
  },

  clearUrlCheckResults: () =>
    set({ urlCheckResults: [], stepProgress: {} }),

  clearCrawlResults: () =>
    set({ crawlResults: [], stepProgress: {} }),

  setProcessing: (val) => set({ isProcessing: val }),
  setCancelling: (val) => set({ isCancelling: val }),
  setPaused: (val) => set({ isPaused: val }),
  setIsCheckingUrls: (val) => set({ isCheckingUrls: val }),
  setIsCrawlingWebsite: (val) => set({ isCrawlingWebsite: val }),

  updateProgress: (p) => set({ progress: p }),
  updateUrlCheckProgress: (p) => set({ urlCheckProgress: p }),
  updateCrawlProgress: (p) => set({ crawlProgress: p }),
  updateStepProgress: (step) =>
    set((state) => {
      const stepKey = step.checkedAt ? getResultKey(step.url, step.checkedAt) : step.url
      const stepProgress = { ...state.stepProgress, [stepKey]: step }

      if (state.mode === 'check') {
        return {
          stepProgress,
          urlCheckResults: applyStepToResults(state.urlCheckResults, step),
        }
      }

      return {
        stepProgress,
        crawlResults: applyStepToResults(state.crawlResults, step),
      }
    }),

  addUrlCheckResult: (r) =>
    set((state) => ({
      urlCheckResults: upsertResult(state.urlCheckResults, {
        ...r,
        currentStep: r.currentStep ?? LinkCheckStep.COMPLETE,
      }),
    })),
  addCrawlResult: (r) =>
    set((state) => ({
      crawlResults: upsertResult(state.crawlResults, {
        ...r,
        currentStep: r.currentStep ?? LinkCheckStep.COMPLETE,
      }),
    })),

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
  
  setRowsChecked: (rows, checked) =>
    set((state) => {
      const newSet = new Set(state.checkedRows)
      rows.forEach(({ url, checkedAt }) => {
        const key = `${url}:${checkedAt}`
        if (checked) {
          newSet.add(key)
        } else {
          newSet.delete(key)
        }
      })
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

  addToast: (toast) => {
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id, createdAt: Date.now() }],
    }))
    return id
  },

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}))

// ── Derived selectors (compute from results, never stored separately) ────────

// Helper function to get the current results based on mode
export const getCurrentResults = (state: AppState): LinkCheckResult[] => {
  return state.mode === 'check' ? state.urlCheckResults : state.crawlResults
}

// Selector for export functionality - returns results based on current mode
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
        (r.status !== null && String(r.status).includes(q))
    )
  }

  // Apply sorting - if no explicit sort column, sort by checkedAt descending (newest first)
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
        case 'checkedAt': return dir * (new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime())
        default:        return 0
      }
    })
  } else {
    // Default sorting: newest results first (checkedAt descending)
    base = [...base].sort((a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime())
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
