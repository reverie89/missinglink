import { useEffect } from 'react'
import { useAppStore } from '../store/useAppStore'
import { selectResultsForExport } from '../selectors/results'

/** How long the "Exported!" success state shows before resetting to idle. */
const EXPORT_IDLE_RESET_MS = 3_000

export function useExport() {
  // Per-field selectors so this hook only re-renders when these slices change.
  const exportStatus = useAppStore((s) => s.exportStatus)
  const exportError = useAppStore((s) => s.exportError)
  const setExportStatus = useAppStore((s) => s.setExportStatus)

  useEffect(() => {
    return window.electronAPI.onExportStatus((status, message) => {
      if (status === 'completed') {
        setExportStatus('completed')
        setTimeout(() => setExportStatus('idle'), EXPORT_IDLE_RESET_MS)
      } else if (status === 'canceled') {
        setExportStatus('idle')
      } else {
        setExportStatus('error', message)
      }
    })
  }, [setExportStatus])

  async function exportResults() {
    const results = selectResultsForExport(useAppStore.getState())
    if (results.length === 0 || exportStatus === 'processing') return

    setExportStatus('processing')

    try {
      await window.electronAPI.exportResults(results, '')
    } catch (err) {
      setExportStatus('error', (err as Error).message)
    }
  }

  return { exportResults, exportStatus, exportError }
}

