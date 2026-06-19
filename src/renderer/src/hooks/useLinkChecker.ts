import { useEffect, useRef } from 'react'
import { useAppStore } from '../store/useAppStore'
import { isBroken } from '../../../shared/types'
import type { LinkCheckResult, ProgressUpdate, StepUpdate } from '../../../shared/types'
import { toError } from '../utils/errors'
import { formatDuration } from '../utils/format'
import '../electron.d.ts'

/**
 * Orchestrates the link check and site crawl workflows.
 * - Manages subscriptions to IPC progress/result events
 * - Dispatches results to the Zustand store based on operation type
 *
 * Note: the store's setProcessing actions are called here,
 * not inside the store itself — the store owns state, this hook owns the workflow.
 *
 * Store access uses per-field selectors so this hook only re-subscribes to the
 * slices it renders against. Inside async callbacks we read the latest values
 * via `useAppStore.getState()` to avoid stale-closure bugs.
 */
export function useLinkChecker() {
  const mode = useAppStore((s) => s.mode)
  const isProcessing = useAppStore((s) => s.isProcessing)
  const isPaused = useAppStore((s) => s.isPaused)
  const isCancelling = useAppStore((s) => s.isCancelling)
  const urlCheckResults = useAppStore((s) => s.urlCheckResults)
  const crawlResults = useAppStore((s) => s.crawlResults)
  const setProcessing = useAppStore((s) => s.setProcessing)
  const setCancelling = useAppStore((s) => s.setCancelling)
  const setPaused = useAppStore((s) => s.setPaused)
  const updateProgress = useAppStore((s) => s.updateProgress)
  const updateUrlCheckProgress = useAppStore((s) => s.updateUrlCheckProgress)
  const updateCrawlProgress = useAppStore((s) => s.updateCrawlProgress)
  const addUrlCheckResult = useAppStore((s) => s.addUrlCheckResult)
  const addCrawlResult = useAppStore((s) => s.addCrawlResult)
  const updateStepProgress = useAppStore((s) => s.updateStepProgress)
  const addToast = useAppStore((s) => s.addToast)
  const unsubscribeRefs = useRef<Array<() => void>>([])

  function cleanup() {
    unsubscribeRefs.current.forEach((fn: () => void) => fn())
    unsubscribeRefs.current = []
  }

  useEffect(() => {
    return cleanup
  }, [])

  useEffect(() => {
    window.electronAPI
      .getPaused()
      .then((paused) => setPaused(paused))
      .catch((error) => console.warn('Failed to load paused state:', error))
  }, [setPaused])

  function subscribeToEvents() {
    const currentMode = useAppStore.getState().mode
    const unsubProgress = window.electronAPI.onProgress((data: ProgressUpdate) => {
      updateProgress(data)
      // Route progress to the appropriate operation-specific progress state
      if (currentMode === 'check') {
        updateUrlCheckProgress(data)
      } else {
        updateCrawlProgress(data)
      }
    })
    const unsubResult = window.electronAPI.onResult((result: LinkCheckResult) => {
      // Route results to the appropriate result array based on current mode
      if (currentMode === 'check') {
        addUrlCheckResult(result)
      } else {
        addCrawlResult(result)
      }
    })
    const unsubStepUpdate = window.electronAPI.onStepUpdate((step: StepUpdate) => {
      // Update step progress for real-time updates
      updateStepProgress(step)
    })
    unsubscribeRefs.current = [unsubProgress, unsubResult, unsubStepUpdate]
  }

  async function startCheck(urlsOverride?: string[]) {
    const state = useAppStore.getState()
    const urlsToCheck = urlsOverride ?? state.urls
    if (urlsToCheck.length === 0) {
      throw new Error('No URLs to check.')
    }
    if (state.isProcessing) {
      throw new Error('A check is already in progress.')
    }

    cleanup()
    setProcessing(true)
    setCancelling(false)
    subscribeToEvents()

    try {
      await window.electronAPI.setPaused(state.isPaused)
      await window.electronAPI.checkUrls(urlsToCheck)
    } catch (error) {
      console.error('Check URLs error:', error)
      throw toError(error, 'Failed to start URL check.')
    } finally {
      setProcessing(false)
      setCancelling(false)
      cleanup()
    }
  }

  async function startCrawl(domain: string) {
    if (!domain.trim()) {
      throw new Error('Please enter a website URL to crawl.')
    }
    if (useAppStore.getState().isProcessing) {
      throw new Error('A check is already in progress.')
    }

    cleanup()
    setProcessing(true)
    setCancelling(false)
    subscribeToEvents()

    const startedAt = Date.now()
    let cancelled = false

    try {
      await window.electronAPI.setPaused(useAppStore.getState().isPaused)
      await window.electronAPI.crawlSite(domain.trim())
    } catch (error) {
      console.error('Crawl site error:', error)
      throw toError(error, 'Failed to start website crawl.')
    } finally {
      const endState = useAppStore.getState()
      cancelled = endState.isCancelling
      const results = endState.crawlResults
      setProcessing(false)
      setCancelling(false)
      cleanup()
      // Only announce a finished crawl if any results were collected.
      if (results.length > 0) {
        announceCrawlComplete({
          cancelled,
          results,
          domain: domain.trim(),
          elapsedMs: Date.now() - startedAt,
        })
      }
    }
  }

  function announceCrawlComplete({
    cancelled,
    results,
    domain,
    elapsedMs,
  }: {
    cancelled: boolean
    results: LinkCheckResult[]
    domain: string
    elapsedMs: number
  }) {
    const total = results.length
    const broken = results.filter((r) => isBroken(r.errorCategory)).length

    if (cancelled) {
      addToast({
        variant: 'warning',
        title: 'Crawl cancelled',
        message: `${total} link${total === 1 ? '' : 's'} checked before cancel`,
        detail: domain,
      })
      return
    }

    addToast({
      variant: 'success',
      title: 'Crawl complete',
      message: `${total} link${total === 1 ? '' : 's'} checked · ${broken} broken`,
      detail: `${domain} · ${formatDuration(elapsedMs)}`,
    })
  }

  function cancelCheck() {
    if (!useAppStore.getState().isProcessing) return
    // Signal cancellation visually but do NOT call setProcessing(false) or cleanup() here.
    // The finally blocks in startCheck/startCrawl are the sole cleanup path, which prevents
    // a race where the user starts a new operation before the old one's finally runs and
    // that finally block kills the new operation's listeners.
    setCancelling(true)
    window.electronAPI.cancelCheck()
  }

  async function togglePause() {
    const next = !useAppStore.getState().isPaused
    setPaused(next)
    try {
      const persisted = await window.electronAPI.setPaused(next)
      setPaused(persisted)
    } catch (error) {
      console.error('Failed to set paused state:', error)
      setPaused(!next)
    }
  }

  // Get the appropriate results based on current mode
  const currentResults = mode === 'check' ? urlCheckResults : crawlResults

  return {
    startCheck,
    startCrawl,
    cancelCheck,
    togglePause,
    isPaused,
    isCancelling,
    brokenCount: currentResults.filter((r) => isBroken(r.errorCategory)).length,
  }
}
