import { useEffect, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { selectSelectedResult } from '../selectors/results'
import { formatHtmlCode } from '../utils/htmlUtils'
import { formatCheckedAt, formatResponseTime } from '../utils/format'
import { useDismissOnEscape } from '../hooks/useDismissOnEscape'
import { CopyActionButton } from './CopyActionButton'
import { StatusBadge } from './StatusBadge'
import styles from './ScreenshotModal.module.css'

export function ScreenshotModal() {
  // Live row derived from selectedResultKey so the modal reacts to step updates
  // (e.g. a screenshot finishing while the modal is open) without sync wiring.
  const selectedResult = useAppStore(selectSelectedResult)
  const selectResult = useAppStore((s) => s.selectResult)
  const [dataUrl, setDataUrl] = useState('')
  const isOpen = Boolean(selectedResult)

  useDismissOnEscape(isOpen, () => selectResult(null))

  // Load screenshot as base64 data URL via IPC to avoid file:// cross-origin
  // restriction when the renderer is served from http://localhost in dev mode.
  // Depends on the live screenshotPath so it re-fires when capture completes.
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

  if (!selectedResult) return null
  const foundOnValue = selectedResult.foundOnPage || 'Direct URL check'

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
          <div className={styles.statusBadge}>
            <StatusBadge result={selectedResult} />
          </div>
          <div className={styles.headerActions}>
            <CopyActionButton
              value={selectedResult.url}
              label="Copy URL"
              className={styles.copyBtn}
              testIdPrefix="screenshot-url-copy"
            />
            <button
              className={styles.closeBtn}
              onClick={() => selectResult(null)}
              aria-label="Close"
              type="button"
            >
              ✕
            </button>
          </div>
        </div>

        {selectedResult.screenshotAnnotationError && (
          <div className={styles.annotationWarning}>
            Annotation failed: {selectedResult.screenshotAnnotationError}
          </div>
        )}

        {/* Center Panel: Screenshot */}
        <div className={styles.imageWrapper}>
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={`Screenshot of ${selectedResult.url}`}
              className={styles.screenshot}
            />
          ) : selectedResult.screenshotCaptureError ? (
            <div className={styles.captureFailed} title={selectedResult.screenshotCaptureError}>
              Screenshot capture failed
            </div>
          ) : selectedResult.screenshotPath ? (
            <div className={styles.loading}>Loading…</div>
          ) : (
            <div className={styles.loading}>Capturing screenshot…</div>
          )}
        </div>

        {/* Target Element (rendered after the image; arrives with the screenshot step) */}
        {selectedResult.targetElementHtml && (
          <div className={styles.targetElementPanel}>
            <div className={styles.panelHeader}>Target Element</div>
            <div className={styles.elementCode}>
              <pre className={styles.codeContent}>
                {formatHtmlCode(selectedResult.targetElementHtml)}
              </pre>
            </div>
          </div>
        )}

        {/* Bottom Panel: Metadata */}
        <div className={styles.metadataPanel}>
          <div className={styles.panelHeader}>Metadata</div>
          <div className={styles.metadataContent}>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Error:</span>
              <span className={styles.metaValue}>
                {selectedResult.errorDetails.specificError}
              </span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Response Time:</span>
              <span className={styles.metaValue}>
                {formatResponseTime(selectedResult.responseTime, 'N/A')}
              </span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Found On:</span>
              <div className={`${styles.metaValue} ${styles.metaValueWithCopy}`}>
                <span className={styles.metaValueText}>{foundOnValue}</span>
                <CopyActionButton
                  value={foundOnValue}
                  label="Copy Found On"
                  className={styles.metaCopyBtn}
                  testIdPrefix="screenshot-found-on-copy"
                />
              </div>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Checked At:</span>
              <span className={styles.metaValue}>
                {formatCheckedAt(selectedResult.checkedAt)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
