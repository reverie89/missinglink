import { useEffect, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import styles from './ScreenshotModal.module.css'

export function ScreenshotModal() {
  const selectedResult = useAppStore((s) => s.selectedResult)
  const selectResult = useAppStore((s) => s.selectResult)
  const [dataUrl, setDataUrl] = useState('')
  const [imageSize, setImageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 })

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
      setImageSize({ width: 0, height: 0 })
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

  const highlight = selectedResult.screenshotHighlight
  const highlightStyle =
    highlight && imageSize.width > 0 && imageSize.height > 0
      ? {
          left: `${(highlight.x / imageSize.width) * 100}%`,
          top: `${(highlight.y / imageSize.height) * 100}%`,
          width: `${(highlight.width / imageSize.width) * 100}%`,
          height: `${(highlight.height / imageSize.height) * 100}%`,
        }
      : undefined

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
        <div className={styles.imageWrapper}>
          {dataUrl ? (
            <div className={styles.imageStage}>
              <img
                src={dataUrl}
                alt={`Screenshot of ${selectedResult.url}`}
                className={styles.screenshot}
                onLoad={(e) =>
                  setImageSize({
                    width: e.currentTarget.naturalWidth,
                    height: e.currentTarget.naturalHeight,
                  })
                }
              />
              {highlightStyle && (
                <div className={styles.highlightBox} style={highlightStyle}>
                  <div className={styles.highlightLabel}>Broken Link</div>
                </div>
              )}
            </div>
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
