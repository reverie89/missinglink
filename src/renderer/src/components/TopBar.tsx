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

  function handleUrlInputSubmit(e: any) {
    e.preventDefault()
    const lines = urlInput.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
    const { valid } = processUrls(lines)
    if (valid.length > 0) {
      addUrls(valid)
      setUrlInput('')
    }
  }

  function handleModeSwitch(newMode: AppMode) {
    // Remove processing restriction to allow mode switching during operations
    setMode(newMode)
  }

  function handleStartCrawl(e: any) {
    e.preventDefault()
    const raw = crawlDomain.trim()
    if (!raw) return
    const result = validateUrl(raw)
    if (!result.valid) return
    // Update the input to show the normalised URL
    setCrawlDomain(result.url)
    startCrawl(result.url)
  }

  function handleStartCheck() {
    if (urls.length === 0) return
    startCheck()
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
        <form className={styles.crawlForm} onSubmit={handleStartCrawl}>
          <input
            className={styles.crawlInput}
            type="text"
            placeholder="Enter domain to crawl (e.g. example.com)"
            value={crawlDomain}
            onChange={(e) => setCrawlDomain(e.target.value)}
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
                onChange={(e) => setUrlInput(e.target.value)}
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
                onClick={startCheck}
                disabled={urls.length === 0}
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
