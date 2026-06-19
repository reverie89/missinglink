import { create } from 'zustand'
import type { LinkCheckResult, ProgressUpdate, StepUpdate } from '../../../shared/types'
import { ErrorCategory, isBroken, isWarning, LinkCheckStep } from '../../../shared/types'
import {
  applyStepToResults,
  getResultKey,
  upsertResult,
  withDefaultCompleteStep,
} from '../utils/results'

export type ExportStatus = 'idle' | 'processing' | 'completed' | 'error'
export type ShowFilter = 'all' | 'broken' | 'warnings' | 'ok'
export type AppMode = 'check' | 'crawl'
export type SortDirection = 'asc' | 'desc'
export type OperationType = 'urlCheck' | 'crawl'

/** Resizable table column keys. The checkbox column is intentionally excluded. */
export type ColumnKey =
  | 'sn'
  | 'count'
  | 'foundOn'
  | 'url'
  | 'status'
  | 'time'
  | 'screenshot'
  | 'timestamp'

/** Default pixel widths, matching the original CSS values. */
export const DEFAULT_COLUMN_WIDTHS: Record<ColumnKey, number> = {
  sn: 76,
  count: 60,
  foundOn: 200,
  url: 400,
  status: 120,
  time: 80,
  screenshot: 90,
  timestamp: 110,
}

/** Fixed (non-resizable) checkbox column width. */
export const CHECKBOX_COLUMN_WIDTH = 36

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

export interface AppState {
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

  // Column width state (session-only, not persisted)
  columnWidths: Record<ColumnKey, number>
  setColumnWidth: (col: ColumnKey, width: number) => void
  resetColumnWidths: () => void

  // Checkbox state (UI-only row selection, not exported)
  checkedRows: Set<string>
  toggleRowCheck: (url: string, checkedAt: string) => void
  setRowsChecked: (rows: Array<{ url: string; checkedAt: string }>, checked: boolean) => void
  selectAllRows: () => void
  unselectAllRows: () => void
  toggleAllRows: () => void

  // Actions
  setMode: (mode: AppMode) => void
  setCrawlDomain: (domain: string) => void
  addUrls: (urls: string[]) => void
  removeUrl: (url: string) => void
  clearAll: () => Promise<void>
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
  columnWidths: { ...DEFAULT_COLUMN_WIDTHS },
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
      urlCheckResults: upsertResult(state.urlCheckResults, withDefaultCompleteStep(r)),
    })),
  addCrawlResult: (r) =>
    set((state) => ({
      crawlResults: upsertResult(state.crawlResults, withDefaultCompleteStep(r)),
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

  setColumnWidth: (col, width) =>
    set((state) => ({
      columnWidths: { ...state.columnWidths, [col]: width },
    })),

  resetColumnWidths: () => set({ columnWidths: { ...DEFAULT_COLUMN_WIDTHS } }),

  toggleRowCheck: (url, checkedAt) =>
    set((state) => {
      const key = getResultKey(url, checkedAt)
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
        const key = getResultKey(url, checkedAt)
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
      const filteredResults = selectFilteredResults(state)
      const filteredKeys = filteredResults.map((r) => getResultKey(r))

      const newSet = new Set(state.checkedRows)
      filteredKeys.forEach((key) => newSet.add(key))
      return { checkedRows: newSet }
    }),

  unselectAllRows: () =>
    set((state) => {
      const filteredResults = selectFilteredResults(state)
      const filteredKeys = filteredResults.map((r) => getResultKey(r))

      const newSet = new Set(state.checkedRows)
      filteredKeys.forEach((key) => newSet.delete(key))
      return { checkedRows: newSet }
    }),

  toggleAllRows: () =>
    set((state) => {
      const filteredResults = selectFilteredResults(state)
      const filteredKeys = filteredResults.map((r) => getResultKey(r))

      // Check if all filtered rows are currently selected
      const allSelected = filteredKeys.every((key) => state.checkedRows.has(key))

      const newSet = new Set(state.checkedRows)
      if (allSelected) {
        // If all are selected, unselect all filtered rows
        filteredKeys.forEach((key) => newSet.delete(key))
      } else {
        // If not all are selected, select all filtered rows
        filteredKeys.forEach((key) => newSet.add(key))
      }
      return { checkedRows: newSet }
    }),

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

// ── Derived selectors (imported from selectors/results.ts) ──────────────────
// Re-exported here so existing imports (`from '../store/useAppStore'`) keep
// working. New code should import selectors from '../selectors/results'.

import {
  getCurrentResults,
  selectResultsForExport,
  selectBrokenResults,
  selectWarningResults,
  selectOkResults,
  selectFilteredResults,
  selectHeaderCheckboxState,
} from '../selectors/results'

export {
  getCurrentResults,
  selectResultsForExport,
  selectBrokenResults,
  selectWarningResults,
  selectOkResults,
  selectFilteredResults,
  selectHeaderCheckboxState,
}

// Used by selectors/results.ts for classification — keep the single source of
// truth here (re-exported for the selector module's convenience).
export { isBroken, isWarning, ErrorCategory, LinkCheckStep }
