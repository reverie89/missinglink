import { useEffect, useRef } from 'react'
import { useAppStore } from '../store/useAppStore'
import { isBroken } from '../../../shared/types'
import type { LinkCheckResult, ProgressUpdate } from '../../../shared/types'
import '../electron.d.ts'

/**
 * Orchestrates the link check and site crawl workflows.
 * - Manages subscriptions to IPC progress/result events
 * - Dispatches results to the Zustand store
 *
 * Note: the store's setProcessing actions are called here,
 * not inside the store itself — the store owns state, this hook owns the workflow.
 */
export function useLinkChecker() {
  const { urls, setProcessing, updateProgress, addResult, isProcessing, results } = useAppStore()
  const unsubscribeRefs = useRef<Array<() => void>>([])

  function cleanup() {
    unsubscribeRefs.current.forEach((fn) => fn())
    unsubscribeRefs.current = []
  }

  useEffect(() => {
    return cleanup
  }, [])

  function subscribeToEvents() {
    const unsubProgress = window.electronAPI.onProgress((data: ProgressUpdate) => {
      updateProgress(data)
    })
    const unsubResult = window.electronAPI.onResult((result: LinkCheckResult) => {
      addResult(result)
    })
    unsubscribeRefs.current = [unsubProgress, unsubResult]
  }

  async function startCheck() {
    if (isProcessing || urls.length === 0) return

    cleanup()
    setProcessing(true)
    subscribeToEvents()

    try {
      await window.electronAPI.checkUrls(urls)
    } finally {
      setProcessing(false)
      cleanup()
    }
  }

  async function startCrawl(domain: string) {
    if (isProcessing || !domain.trim()) return

    cleanup()
    setProcessing(true)
    subscribeToEvents()

    try {
      await window.electronAPI.crawlSite(domain.trim())
    } finally {
      setProcessing(false)
      cleanup()
    }
  }

  function cancelCheck() {
    window.electronAPI.cancelCheck()
    setProcessing(false)
    cleanup()
  }

  return {
    startCheck,
    startCrawl,
    cancelCheck,
    brokenCount: results.filter((r) => isBroken(r.errorCategory)).length,
  }
}
