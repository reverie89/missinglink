import { useEffect } from 'react'
import { useAppStore } from '../store/useAppStore'

export function useExport() {
  const { results, exportStatus, exportError, setExportStatus } = useAppStore()

  useEffect(() => {
    return window.electronAPI.onExportStatus((status, message) => {
      if (status === 'completed') {
        setExportStatus('completed')
        setTimeout(() => setExportStatus('idle'), 3_000)
      } else if (status === 'canceled') {
        setExportStatus('idle')
      } else {
        setExportStatus('error', message)
      }
    })
  }, [setExportStatus])

  async function exportResults() {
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
