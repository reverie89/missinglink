import React, { useState, useEffect } from 'react'
import { useAppStore, type AppMode } from '../store/useAppStore'
import { useLinkChecker } from '../hooks/useLinkChecker'
import { useExport } from '../hooks/useExport'
import { processUrls, validateUrl } from '../../../shared/urlValidator'
import styles from './TopBar.module.css'

export function TopBar() {
  const { 
    urls, 
    addUrls, 
    removeUrl, 
    clearAll, 
    isProcessing, 
    isCheckingUrls, 
    isCrawlingWebsite, 
    progress, 
    urlCheckProgress, 
    crawlProgress, 
    mode, 
    setMode, 
    crawlDomain, 
    setCrawlDomain, 
    urlCheckResults, 
    crawlResults,
    selectedResult,
  } = useAppStore()
  const { startCheck, startCrawl, cancelCheck, togglePause, isPaused, isCancelling } = useLinkChecker()
  const { exportResults, exportStatus } = useExport()
  const [urlInput, setUrlInput] = useState('')
  const [checkStartError, setCheckStartError] = useState<string | null>(null)
  const [crawlStartError, setCrawlStartError] = useState<string | null>(null)
  const isScreenshotModalOpen = Boolean(selectedResult?.screenshotPath)

  // Handle Escape key to abort crawling
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.defaultPrevented) return
      if (!isProcessing || isCancelling || isScreenshotModalOpen) return
      event.preventDefault()
      cancelCheck()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isProcessing, isCancelling, isScreenshotModalOpen, cancelCheck])

  function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message.trim()) return error.message
    const message = String(error ?? '').trim()
    return message || fallback
  }

  function getPendingUrlLines(): string[] {
    return urlInput.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
  }

  function handleUrlInputSubmit(e: any) {
    e.preventDefault()
    const lines = getPendingUrlLines()
    const { valid } = processUrls(lines)
    if (valid.length > 0) {
      addUrls(valid)
      setUrlInput('')
      setCheckStartError(null)
    }
  }

  function handleModeSwitch(newMode: AppMode) {
    // Remove processing restriction to allow mode switching during operations
    setMode(newMode)
    setCheckStartError(null)
    setCrawlStartError(null)
  }

  function handleStartCrawl(e: any) {
    e.preventDefault()
    const raw = crawlDomain.trim()
    if (!raw) return
    const result = validateUrl(raw)
    if (!result.valid) {
      setCrawlStartError(result.reason)
      return
    }
    // Update the input to show the normalised URL
    setCrawlDomain(result.url)
    setCrawlStartError(null)
    void startCrawl(result.url).catch((error) => {
      setCrawlStartError(getErrorMessage(error, 'Failed to start website crawl.'))
    })
  }

  function handleStartCheck() {
    const pendingLines = getPendingUrlLines()
    const { valid, invalid } = processUrls(pendingLines)
    const urlsToCheck = [...new Set([...urls, ...valid])]

    if (valid.length > 0) {
      addUrls(valid)
      setUrlInput('')
    }

    if (urlsToCheck.length === 0) {
      if (pendingLines.length > 0 || invalid.length > 0) {
        setCheckStartError('No valid URLs found. Add at least one valid http/https URL.')
      } else {
        setCheckStartError('Add at least one URL before starting.')
      }
      return
    }

    setCheckStartError(null)
    void startCheck(urlsToCheck).catch((error) => {
      setCheckStartError(getErrorMessage(error, 'Failed to start URL check.'))
    })
  }

  function handleCancelOperation() {
    cancelCheck()
  }

  function handlePauseResume() {
    togglePause()
  }

  const isCrawl = mode === 'crawl'

  // Calculate progress for both operations
  const urlCheckPct = urlCheckProgress
    ? Math.round((urlCheckProgress.checked / Math.max(urlCheckProgress.total, 1)) * 100)
    : 0

  const crawlPct = crawlProgress
    ? Math.round((crawlProgress.checked / Math.max(crawlProgress.total, 1)) * 100)
    : 0

  // Use appropriate progress based on current mode
  const currentProgress = isCrawl ? crawlProgress : urlCheckProgress
  const pct = currentProgress
    ? Math.round((currentProgress.checked / Math.max(currentProgress.total, 1)) * 100)
    : 0

  return (
    <div className={styles.topBar}>
      {/* Row 1: Mode toggle + Export */}
      <div className={styles.row1}>
        <div className={styles.modeToggle} role="group" aria-label="Mode">
          <button
            className={`${styles.modeBtn} ${isCrawl ? styles.modeBtnActive : ''}`}
            onClick={() => handleModeSwitch('crawl')}
            disabled={isProcessing}
          >
            Check Website
          </button>
          <button
            className={`${styles.modeBtn} ${!isCrawl ? styles.modeBtnActive : ''}`}
            onClick={() => handleModeSwitch('check')}
            disabled={isProcessing}
          >
            Check URLs
          </button>
        </div>
        <div className={styles.actions}>
          <button
            className={styles.exportBtn}
            onClick={exportResults}
            disabled={exportStatus === 'processing'}
          >
            {exportStatus === 'processing' ? 'Exporting…' :
             exportStatus === 'completed' ? 'Exported!' : 'Export'}
          </button>
        </div>
      </div>

      {/* Crawl mode input */}
      {isCrawl && (
        <>
          <form className={styles.crawlForm} onSubmit={handleStartCrawl}>
            <input
              className={styles.crawlInput}
              type="text"
              placeholder="Enter domain to crawl (e.g. example.com)"
              value={crawlDomain}
              onChange={(e) => {
                setCrawlDomain(e.target.value)
                if (crawlStartError) setCrawlStartError(null)
              }}
              disabled={isProcessing}
              spellCheck={false}
            />
            {!isProcessing ? (
              <button
                type="submit"
                className={styles.checkBtn}
                disabled={!crawlDomain.trim()}
              >
                Start Crawl
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.pauseBtn}
                  onClick={handlePauseResume}
                  disabled={isCancelling}
                >
                  {isPaused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  className={styles.cancelBtn}
                  onClick={handleCancelOperation}
                  disabled={isCancelling}
                >
                  {isCancelling ? 'Cancelling…' : 'Cancel'}
                </button>
              </>
            )}
            <button
              className={styles.clearBtn}
              onClick={clearAll}
              disabled={isProcessing || (!crawlDomain.trim() && crawlResults.length === 0)}
            >
              Clear
            </button>
          </form>
          {crawlStartError && (
            <p className={styles.inlineError} role="alert">
              {crawlStartError}
            </p>
          )}
        </>
      )}

      {/* Check mode: URL textarea input */}
      {!isCrawl && (
        <>
          <div className={styles.row2}>
            <form className={styles.urlForm} onSubmit={handleUrlInputSubmit}>
              <textarea
                className={styles.urlInput}
                placeholder="Paste URLs here (one per line)"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value)
                  if (checkStartError) setCheckStartError(null)
                }}
                rows={2}
                autoFocus
              />
              <button type="submit" className={styles.addBtn} disabled={!urlInput.trim()}>
                Add
              </button>
            </form>
          </div>

          {urls.length > 0 && (
            <ul className={styles.urlList}>
              {urls.map((url) => (
                <li key={url} className={styles.urlListItem}>
                  <span className={styles.urlListUrl}>{url}</span>
                  <button
                    className={styles.removeUrlBtn}
                    onClick={() => removeUrl(url)}
                    disabled={isProcessing}
                    aria-label={`Remove ${url}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className={styles.controls}>
            <span className={styles.urlCount}>{urls.length} URL{urls.length !== 1 ? 's' : ''}</span>
            <button className={styles.clearBtn} onClick={clearAll} disabled={isProcessing || urls.length === 0}>
              Clear
            </button>
            {!isProcessing ? (
              <button
                className={styles.checkBtn}
                onClick={handleStartCheck}
                disabled={urls.length === 0 && !urlInput.trim()}
              >
                Check Links
              </button>
            ) : (
              <>
                <button
                  className={styles.pauseBtn}
                  onClick={handlePauseResume}
                  disabled={isCancelling}
                >
                  {isPaused ? 'Resume' : 'Pause'}
                </button>
                <button
                  className={styles.cancelBtn}
                  onClick={handleCancelOperation}
                  disabled={isCancelling}
                >
                  {isCancelling ? 'Cancelling…' : 'Cancel'}
                </button>
              </>
            )}
          </div>
          {checkStartError && (
            <p className={styles.inlineError} role="alert">
              {checkStartError}
            </p>
          )}
        </>
      )}

      {/* Progress */}
      {(isProcessing || (progress && progress.checked > 0)) && (
        <div className={styles.progressRow}>
          <div className={styles.progressBar}>
            <div className={styles.progressFill} style={{ width: `${pct}%` }} />
          </div>
          <span className={styles.progressText}>
            {isCrawl && progress?.pagesCrawled != null && (
              <>{progress.pagesCrawled} pages crawled{' · '}</>
            )}
            {progress?.checked ?? 0}/{progress?.total ?? 1} links checked
            {' · '}
            <span className={styles.brokenCount}>{progress?.brokenCount ?? 0} broken</span>
            {progress && progress.warningCount > 0 && (
              <>{' · '}<span className={styles.warningCount}>{progress.warningCount} warnings</span></>
            )}
          </span>
        </div>
      )}
    </div>
  )
}
