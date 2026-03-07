import { useEffect, useRef } from 'react'
import { useAppStore } from '../store/useAppStore'
import { isBroken } from '../../../shared/types'
import type { LinkCheckResult, ProgressUpdate, StepUpdate } from '../../../shared/types'
import '../electron.d.ts'

/**
 * Orchestrates the link check and site crawl workflows.
 * - Manages subscriptions to IPC progress/result events
 * - Dispatches results to the Zustand store based on operation type
 *
 * Note: the store's setProcessing actions are called here,
 * not inside the store itself — the store owns state, this hook owns the workflow.
 */
export function useLinkChecker() {
  const {
    urls,
    mode,
    isProcessing,
    isCancelling,
    isPaused,
    setProcessing,
    setCancelling,
    setPaused: setPausedState,
    updateProgress,
    updateUrlCheckProgress,
    updateCrawlProgress,
    addUrlCheckResult,
    addCrawlResult,
    urlCheckResults,
    crawlResults,
    updateStepProgress
  } = useAppStore()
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
      .then((paused) => setPausedState(paused))
      .catch((error) => console.warn('Failed to load paused state:', error))
  }, [setPausedState])

  function subscribeToEvents() {
    const unsubProgress = window.electronAPI.onProgress((data: ProgressUpdate) => {
      updateProgress(data)
      // Route progress to the appropriate operation-specific progress state
      if (mode === 'check') {
        updateUrlCheckProgress(data)
      } else {
        updateCrawlProgress(data)
      }
    })
    const unsubResult = window.electronAPI.onResult((result: LinkCheckResult) => {
      // Route results to the appropriate result array based on current mode
      if (mode === 'check') {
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

  function toError(error: unknown, fallback: string): Error {
    if (error instanceof Error) return error
    const message = String(error ?? '').trim()
    return new Error(message || fallback)
  }

  async function startCheck(urlsOverride?: string[]) {
    const urlsToCheck = urlsOverride ?? urls
    if (urlsToCheck.length === 0) {
      throw new Error('No URLs to check.')
    }
    if (isProcessing) {
      throw new Error('A check is already in progress.')
    }

    cleanup()
    setProcessing(true)
    setCancelling(false)
    subscribeToEvents()

    try {
      await window.electronAPI.setPaused(isPaused)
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
    if (isProcessing) {
      throw new Error('A check is already in progress.')
    }

    cleanup()
    setProcessing(true)
    setCancelling(false)
    subscribeToEvents()

    try {
      await window.electronAPI.setPaused(isPaused)
      await window.electronAPI.crawlSite(domain.trim())
    } catch (error) {
      console.error('Crawl site error:', error)
      throw toError(error, 'Failed to start website crawl.')
    } finally {
      setProcessing(false)
      setCancelling(false)
      cleanup()
    }
  }

  function cancelCheck() {
    if (!isProcessing) return
    // Signal cancellation visually but do NOT call setProcessing(false) or cleanup() here.
    // The finally blocks in startCheck/startCrawl are the sole cleanup path, which prevents
    // a race where the user starts a new operation before the old one's finally runs and
    // that finally block kills the new operation's listeners.
    setCancelling(true)
    window.electronAPI.cancelCheck()
  }

  async function togglePause() {
    const next = !isPaused
    setPausedState(next)
    try {
      const persisted = await window.electronAPI.setPaused(next)
      setPausedState(persisted)
    } catch (error) {
      console.error('Failed to set paused state:', error)
      setPausedState(!next)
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
