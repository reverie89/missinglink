import React, { useState, useEffect } from 'react'
import type { FormEvent } from 'react'
import { useAppStore, type AppMode } from '../store/useAppStore'
import { useLinkChecker } from '../hooks/useLinkChecker'
import { useExport } from '../hooks/useExport'
import { processUrls, validateUrl } from '../../../shared/urlValidator'
import { toErrorMessage } from '../utils/errors'
import { stageProgressPct } from '../utils/progress'
import { selectLinkStageCounts } from '../selectors/results'
import { OperationControls } from './OperationControls'
import styles from './TopBar.module.css'

export function TopBar() {
  // Per-field selectors — avoids subscribing the whole component to every store change.
  const urls = useAppStore((s) => s.urls)
  const addUrls = useAppStore((s) => s.addUrls)
  const removeUrl = useAppStore((s) => s.removeUrl)
  const clearAll = useAppStore((s) => s.clearAll)
  const isProcessing = useAppStore((s) => s.isProcessing)
  const progress = useAppStore((s) => s.progress)
  const mode = useAppStore((s) => s.mode)
  const setMode = useAppStore((s) => s.setMode)
  const crawlDomain = useAppStore((s) => s.crawlDomain)
  const setCrawlDomain = useAppStore((s) => s.setCrawlDomain)
  const crawlResults = useAppStore((s) => s.crawlResults)
  const selectedResultKey = useAppStore((s) => s.selectedResultKey)
  // Per-stage counts derived from the result array — single source of truth shared
  // with the table, so the progress text can never drift out of sync with the rows.
  // Restricted to links (crawled pages are shown in the separate "pages crawled"
  // segment), so `checking N/total` counts links only.
  const stages = useAppStore(selectLinkStageCounts)

  const { startCheck, startCrawl, cancelCheck, togglePause, isPaused, isCancelling } = useLinkChecker()
  const { exportResults, exportStatus } = useExport()
  const [urlInput, setUrlInput] = useState('')
  const [checkStartError, setCheckStartError] = useState<string | null>(null)
  const [crawlStartError, setCrawlStartError] = useState<string | null>(null)
  const isDetailsModalOpen = selectedResultKey !== null

  // Handle Escape key to abort crawling
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.defaultPrevented) return
      if (!isProcessing || isCancelling || isDetailsModalOpen) return
      event.preventDefault()
      cancelCheck()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isProcessing, isCancelling, isDetailsModalOpen, cancelCheck])

  function getPendingUrlLines(): string[] {
    return urlInput.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
  }

  function handleUrlInputSubmit(e: FormEvent<HTMLFormElement>) {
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

  function handleStartCrawl(e: FormEvent<HTMLFormElement>) {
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
      setCrawlStartError(toErrorMessage(error, 'Failed to start website crawl.'))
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
      setCheckStartError(toErrorMessage(error, 'Failed to start URL check.'))
    })
  }

  function handleCancelOperation() {
    cancelCheck()
  }

  function handlePauseResume() {
    togglePause()
  }

  const isCrawl = mode === 'crawl'

  // Progress-bar fill = completed rows / discovered links. Both come from the
  // shared result array (stages) + the main-process `total`, so it can't
  // disagree with the per-stage counters shown next to it.
  const discovered = progress?.total ?? stages.total
  const pct = stageProgressPct(stages.completed, discovered)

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
            className={`btn btn--success ${styles.exportBtn}`}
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
                className={`btn btn--accent btn--lg ${styles.checkBtn}`}
                disabled={!crawlDomain.trim()}
              >
                Start Crawl
              </button>
            ) : (
              <OperationControls
                onTogglePause={handlePauseResume}
                onCancel={handleCancelOperation}
                isPaused={isPaused}
                isCancelling={isCancelling}
              />
            )}
            <button
              className={`btn btn--neutral ${styles.clearBtn}`}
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
              <button type="submit" className={`btn btn--neutral ${styles.addBtn}`} disabled={!urlInput.trim()}>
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
            <button className={`btn btn--neutral ${styles.clearBtn}`} onClick={clearAll} disabled={isProcessing || urls.length === 0}>
              Clear
            </button>
            {!isProcessing ? (
              <button
                className={`btn btn--accent btn--lg ${styles.checkBtn}`}
                onClick={handleStartCheck}
                disabled={urls.length === 0 && !urlInput.trim()}
              >
                Check Links
              </button>
            ) : (
              <OperationControls
                onTogglePause={handlePauseResume}
                onCancel={handleCancelOperation}
                isPaused={isPaused}
                isCancelling={isCancelling}
              />
            )}
          </div>
          {checkStartError && (
            <p className={styles.inlineError} role="alert">
              {checkStartError}
            </p>
          )}
        </>
      )}

      {/* Progress — per-stage counts all derive from the same result array as
          the table, so the bar and counters can never drift out of sync. */}
      {(isProcessing || stages.total > 0) && (
        <div className={styles.progressRow}>
          <div className={styles.progressBar}>
            <div className={styles.progressFill} style={{ width: `${pct}%` }} />
          </div>
          <span className={styles.progressText}>
            {isCrawl && progress?.pagesCrawled != null && (
              <>{progress.pagesCrawled} pages crawled{' · '}</>
            )}
            checking {stages.checking}/{discovered} links
            {' · '}{stages.completed} completed
          </span>
        </div>
      )}
    </div>
  )
}
