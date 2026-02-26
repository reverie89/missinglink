import { useState } from 'react'
import { useAppStore, type AppMode } from '../store/useAppStore'
import { useLinkChecker } from '../hooks/useLinkChecker'
import { useExport } from '../hooks/useExport'
import { processUrls, validateUrl } from '../../../shared/urlValidator'
import styles from './TopBar.module.css'

export function TopBar() {
  const { urls, addUrls, removeUrl, clearAll, isProcessing, progress, mode, setMode, crawlDomain, setCrawlDomain } = useAppStore()
  const { startCheck, startCrawl, cancelCheck } = useLinkChecker()
  const { exportResults, exportStatus } = useExport()
  const [urlInput, setUrlInput] = useState('')

  function handleUrlInputSubmit(e: React.FormEvent) {
    e.preventDefault()
    const lines = urlInput.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
    const { valid } = processUrls(lines)
    if (valid.length > 0) {
      addUrls(valid)
      setUrlInput('')
    }
  }

  function handleModeSwitch(newMode: AppMode) {
    if (isProcessing) return
    setMode(newMode)
  }

  function handleStartCrawl(e: React.FormEvent) {
    e.preventDefault()
    const raw = crawlDomain.trim()
    if (!raw) return
    const result = validateUrl(raw)
    if (!result.valid) return
    // Update the input to show the normalised URL
    setCrawlDomain(result.url)
    startCrawl(result.url)
  }

  const pct = progress
    ? Math.round((progress.checked / Math.max(progress.total, 1)) * 100)
    : 0

  const isCrawl = mode === 'crawl'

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
            disabled={exportStatus === 'processing' || isProcessing}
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
            <button type="button" className={styles.cancelBtn} onClick={cancelCheck}>
              Cancel
            </button>
          )}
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
              <button className={styles.cancelBtn} onClick={cancelCheck}>
                Cancel
              </button>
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
