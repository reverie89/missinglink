import { useEffect, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import styles from './ScreenshotModal.module.css'

export function ScreenshotModal() {
  const selectedResult = useAppStore((s) => s.selectedResult)
  const selectResult = useAppStore((s) => s.selectResult)
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') selectResult(null)
    }
    if (selectedResult?.screenshotPath) {
      document.addEventListener('keydown', handleKey)
    }
    return () => document.removeEventListener('keydown', handleKey)
  }, [selectedResult, selectResult])

  // Load screenshot as base64 data URL via IPC to avoid file:// cross-origin
  // restriction when the renderer is served from http://localhost in dev mode.
  useEffect(() => {
    let cancelled = false
    if (!selectedResult?.screenshotPath) {
      setDataUrl('')
      return
    }
    window.electronAPI
      .getScreenshot(selectedResult.screenshotPath)
      .then((url) => {
        if (!cancelled) setDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setDataUrl('')
      })

    return () => {
      cancelled = true
    }
  }, [selectedResult?.screenshotPath])

  if (!selectedResult?.screenshotPath) return null

  return (
    <div
      className={styles.overlay}
      onClick={() => selectResult(null)}
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot preview"
    >
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.url} title={selectedResult.url}>
            {selectedResult.url}
          </div>
          <button
            className={styles.closeBtn}
            onClick={() => selectResult(null)}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        {selectedResult.screenshotAnnotationError && (
          <div className={styles.annotationWarning}>
            Annotation failed: {selectedResult.screenshotAnnotationError}
          </div>
        )}
        <div className={styles.imageWrapper}>
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={`Screenshot of ${selectedResult.url}`}
              className={styles.screenshot}
            />
          ) : (
            <div className={styles.loading}>Loading…</div>
          )}
        </div>
        <div className={styles.footer}>
          <span className={styles.meta}>
            Status: {selectedResult.status ?? 'N/A'} ·{' '}
            Error: {selectedResult.errorDetails.specificError}
          </span>
          <span className={styles.path}>{selectedResult.screenshotPath}</span>
        </div>
      </div>
    </div>
  )
}
