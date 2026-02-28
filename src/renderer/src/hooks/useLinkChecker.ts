import { useEffect, useRef } from 'react'
import { useAppStore } from '../store/useAppStore'
import { isBroken } from '../../../shared/types'
import type { LinkCheckResult, ProgressUpdate } from '../../../shared/types'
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
    setProcessing, 
    updateProgress, 
    updateUrlCheckProgress, 
    updateCrawlProgress, 
    addUrlCheckResult, 
    addCrawlResult, 
    urlCheckResults, 
    crawlResults 
  } = useAppStore()
  const unsubscribeRefs = useRef<Array<() => void>>([])

  function cleanup() {
    unsubscribeRefs.current.forEach((fn: () => void) => fn())
    unsubscribeRefs.current = []
  }

  useEffect(() => {
    return cleanup
  }, [])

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
    unsubscribeRefs.current = [unsubProgress, unsubResult]
  }

  async function startCheck() {
    // Prevent starting new operation if already processing
    if (urls.length === 0 || isProcessing) return

    cleanup()
    setProcessing(true)
    subscribeToEvents()

    try {
      await window.electronAPI.checkUrls(urls)
    } catch (error) {
      console.error('Check URLs error:', error)
    } finally {
      setProcessing(false)
      cleanup()
    }
  }

  async function startCrawl(domain: string) {
    // Prevent starting new operation if already processing
    if (!domain.trim() || isProcessing) return

    cleanup()
    setProcessing(true)
    subscribeToEvents()

    try {
      await window.electronAPI.crawlSite(domain.trim())
    } catch (error) {
      console.error('Crawl site error:', error)
    } finally {
      setProcessing(false)
      cleanup()
    }
  }

  function cancelCheck() {
    // Improved cancellation with proper state management
    if (!isProcessing) return
    
    setProcessing(false)
    cleanup()
    window.electronAPI.cancelCheck()
  }

  // Get the appropriate results based on current mode
  const currentResults = mode === 'check' ? urlCheckResults : crawlResults

  return {
    startCheck,
    startCrawl,
    cancelCheck,
    brokenCount: currentResults.filter((r) => isBroken(r.errorCategory)).length,
  }
}
