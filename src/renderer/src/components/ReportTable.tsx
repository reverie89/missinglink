import React, { useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useAppStore, selectFilteredResults, selectHeaderCheckboxState, selectBrokenResults, selectWarningResults, getCurrentResults, type ShowFilter } from '../store/useAppStore'
import { ErrorCategory, isBroken, isWarning, LinkCheckStep } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import styles from './ReportTable.module.css'

const ROW_HEIGHT = 40

function StatusBadge({ result }: { result: LinkCheckResult }) {
  const { errorCategory, status } = result
  const isPending = !status && errorCategory === ErrorCategory.OK

  if (isPending) {
    return <span className={styles.badgePending}>… Processing</span>
  }

  if (isBroken(errorCategory)) {
    const label = status != null ? String(status) : errorCategory.replace('_', ' ')
    return <span className={styles.badgeBroken}>✕ {label}</span>
  }

  if (isWarning(errorCategory)) {
    const label = status != null ? String(status) : 'Blocked'
    return <span className={styles.badgeWarning}>⚠ {label}</span>
  }

  if (errorCategory === ErrorCategory.REDIRECT) {
    return <span className={styles.badgeRedirect}>→ {status}</span>
  }

  return <span className={styles.badgeOk}>✓ {status ?? 'OK'}</span>
}

function SortIndicator({ col, activeCol, dir }: { col: string; activeCol: string | null; dir: 'asc' | 'desc' }) {
  if (activeCol !== col) return <span className={styles.sortInactive}>⇅</span>
  return <span className={styles.sortActive}>{dir === 'asc' ? '▲' : '▼'}</span>
}

function HeaderCheckbox() {
  const headerCheckboxState = useAppStore(selectHeaderCheckboxState)
  const toggleAllRows = useAppStore((s) => s.toggleAllRows)

  const handleHeaderCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    toggleAllRows()
  }

  return (
    <input
      type="checkbox"
      className={styles.checkboxInput}
      checked={headerCheckboxState === 'checked'}
      ref={(input) => {
        if (input) {
          input.indeterminate = headerCheckboxState === 'indeterminate'
        }
      }}
      onChange={handleHeaderCheckboxChange}
      aria-label="Select all rows"
    />
  )
}

function ResultRow({
  result,
  style,
  showFoundOn,
  onOpenScreenshot,
}: {
  result: LinkCheckResult
  style: React.CSSProperties
  showFoundOn: boolean
  onOpenScreenshot: (result: LinkCheckResult) => void
}) {
  const rowClass = isBroken(result.errorCategory)
    ? styles.rowBroken
    : isWarning(result.errorCategory)
    ? styles.rowWarning
    : styles.rowOk
  
  const checkedRows = useAppStore((s) => s.checkedRows)
  const toggleRowCheck = useAppStore((s) => s.toggleRowCheck)
  const isRowChecked = checkedRows.has(`${result.url}:${result.checkedAt}`)
  
  const rowClassName = `${styles.row} ${rowClass} ${isRowChecked ? styles.rowChecked : ''}`
  const needsScreenshot = isBroken(result.errorCategory) || isWarning(result.errorCategory)
  const screenshotPending =
    needsScreenshot &&
    !result.screenshotPath &&
    result.currentStep !== LinkCheckStep.COMPLETE
  const screenshotFailed =
    needsScreenshot &&
    !result.screenshotPath &&
    result.currentStep === LinkCheckStep.COMPLETE

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation()
    toggleRowCheck(result.url, Number(result.checkedAt))
  }

  const crawledUrl = result.foundOnPage

  return (
    <div className={rowClassName} style={style}>
      {/* Checkbox column - leftmost */}
      <div className={`${styles.cell} ${styles.cellCheckbox}`}>
        <input
          type="checkbox"
          className={styles.checkboxInput}
          checked={isRowChecked}
          onChange={handleCheckboxChange}
          aria-label={`Mark ${result.url} as checked`}
        />
      </div>

      <div className={`${styles.cell} ${styles.cellSn}`}>{result.sn ?? '—'}</div>

      {/* Crawled URL column is shown in both modes for consistent layout. */}
      {showFoundOn && (
        <div className={`${styles.cell} ${styles.cellFoundOn}`} title={crawledUrl}>
          {crawledUrl ? (
            <button
              className={styles.linkBtn}
              onClick={(e) => {
                e.stopPropagation()
                window.electronAPI.openExternal(crawledUrl)
              }}
              title={`Open ${crawledUrl}`}
            >
              {crawledUrl}
            </button>
          ) : '—'}
        </div>
      )}

      {/* Found URL = the broken link (always shown) */}
      <div className={`${styles.cell} ${styles.cellUrl}`} title={result.url}>
        <button
          className={styles.linkBtn}
          onClick={(e) => {
            e.stopPropagation()
            window.electronAPI.openExternal(result.url)
          }}
          title={`Open ${result.url}`}
        >
          {result.url}
        </button>
      </div>

      <div className={`${styles.cell} ${styles.cellStatus}`}>
        <div className={styles.statusContainer}>
          <StatusBadge result={result} />
        </div>
      </div>
      <div className={`${styles.cell} ${styles.cellTime}`}>
        {result.responseTime != null ? `${result.responseTime}ms` : '—'}
      </div>
      <div className={`${styles.cell} ${styles.cellScreenshot}`}>
        {result.screenshotPath ? (
          <button
              className={styles.screenshotBtn}
              onClick={(e) => {
                e.stopPropagation()
                onOpenScreenshot(result)
              }}
              title="View screenshot"
              aria-label="View screenshot"
          >
            View
          </button>
        ) : screenshotPending ? 'Pending…' : screenshotFailed ? (
          <span className={styles.screenshotFailed} title={result.screenshotCaptureError ?? 'Screenshot capture failed'}>
            Failed
          </span>
        ) : needsScreenshot ? 'N/A' : '—'}
      </div>
      <div className={`${styles.cell} ${styles.cellTimestamp}`} title={new Date(result.checkedAt).toLocaleString()}>
        {new Date(result.checkedAt).toLocaleTimeString()}
      </div>
    </div>
  )
}

export function ReportTable() {
  const mode = useAppStore((s) => s.mode)
  const showFilter = useAppStore((s) => s.showFilter)
  const searchQuery = useAppStore((s) => s.searchQuery)
  const setShowFilter = useAppStore((s) => s.setShowFilter)
  const setSearchQuery = useAppStore((s) => s.setSearchQuery)
  const selectResult = useAppStore((s) => s.selectResult)
  const sortColumn = useAppStore((s) => s.sortColumn)
  const sortDirection = useAppStore((s) => s.sortDirection)
  const toggleSort = useAppStore((s) => s.toggleSort)

  const filteredResults = useAppStore(selectFilteredResults)

  const brokenCount = useAppStore((s) => selectBrokenResults(s).length)
  const warningCount = useAppStore((s) => selectWarningResults(s).length)
  const totalCount = useAppStore((s) => getCurrentResults(s).length)

  // Keep table shape consistent between Check URLs and Crawl Site tabs.
  const showFoundOn = true
  const hasScreenshots = useAppStore((s) => getCurrentResults(s).some((r) => r.screenshotPath != null))

  const parentRef = useRef<HTMLDivElement>(null)

  const rowVirtualizer = useVirtualizer({
    count: filteredResults.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  })

  if (totalCount === 0) {
    return (
      <div className={styles.empty}>
        <p>
          {mode === 'crawl'
            ? <>Enter a domain and click <strong>Start Crawl</strong> to begin.</>
            : <>Add URLs and click <strong>Check Links</strong> to start.</>
          }
        </p>
      </div>
    )
  }

  return (
    <div className={styles.tableContainer}>
      {/* Filter bar */}
      <div className={styles.filterBar}>
        <input
          className={styles.searchInput}
          type="text"
          placeholder="Filter by URL or status…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Filter results"
        />
        <div className={styles.filterButtons} role="group" aria-label="Show filter">
          {(['all', 'broken', 'warnings', 'ok'] as ShowFilter[]).map((f) => (
            <button
              key={f}
              className={`${styles.filterBtn} ${showFilter === f ? styles.filterBtnActive : ''}`}
              onClick={() => setShowFilter(f)}
            >
              {f === 'all' ? `All (${totalCount})` :
               f === 'broken' ? `Broken (${brokenCount})` :
               f === 'warnings' ? `Warnings (${warningCount})` :
               `OK (${totalCount - brokenCount - warningCount})`}
            </button>
          ))}
        </div>
      </div>

      {/* Column headers */}
      <div className={styles.header}>
        <div className={`${styles.headerCell} ${styles.cellCheckbox}`}>
          <HeaderCheckbox />
        </div>
        <div
          className={`${styles.headerCell} ${styles.cellSn}`}
          onClick={() => toggleSort('sn')}
          title="Sort by S/N"
        >
          S/N <SortIndicator col="sn" activeCol={sortColumn} dir={sortDirection} />
        </div>
        {showFoundOn && (
          <div
            className={`${styles.headerCell} ${styles.cellFoundOn}`}
            onClick={() => toggleSort('foundOn')}
            title="The crawled page where the broken link was found"
          >
            Crawled URL <SortIndicator col="foundOn" activeCol={sortColumn} dir={sortDirection} />
          </div>
        )}
        <div
          className={`${styles.headerCell} ${styles.cellUrl}`}
          onClick={() => toggleSort('url')}
          title="The URL that was checked for status"
        >
          Checked URL <SortIndicator col="url" activeCol={sortColumn} dir={sortDirection} />
        </div>
        <div
          className={`${styles.headerCell} ${styles.cellStatus}`}
          onClick={() => toggleSort('status')}
          title="Sort by status"
        >
          Status <SortIndicator col="status" activeCol={sortColumn} dir={sortDirection} />
        </div>
        <div
          className={`${styles.headerCell} ${styles.cellTime}`}
          onClick={() => toggleSort('time')}
          title="Sort by response time"
        >
          Time <SortIndicator col="time" activeCol={sortColumn} dir={sortDirection} />
        </div>
        <div className={`${styles.headerCell} ${styles.cellScreenshot}`}>
          Screenshot
        </div>
        <div
          className={`${styles.headerCell} ${styles.cellTimestamp}`}
          onClick={() => toggleSort('checkedAt')}
          title="Sort by check time"
        >
          Checked At <SortIndicator col="checkedAt" activeCol={sortColumn} dir={sortDirection} />
        </div>
      </div>

      {/* Virtualized rows */}
      <div ref={parentRef} className={styles.scrollContainer}>
        <div
          style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}
        >
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const result = filteredResults[virtualRow.index]
            return (
              <ResultRow
                key={result.url + result.checkedAt}
                result={result}
                showFoundOn={showFoundOn}
                onOpenScreenshot={selectResult}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: ROW_HEIGHT,
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              />
            )
          })}
        </div>
      </div>

      {/* Footer summary */}
      <div className={styles.footer}>
        <span>
          {filteredResults.length} shown
          {filteredResults.length !== totalCount && ` of ${totalCount} total`}
        </span>
        <span className={styles.footerRight}>
          {brokenCount > 0 && <span className={styles.brokenStat}>{brokenCount} broken</span>}
          {warningCount > 0 && <span className={styles.warningStat}>{warningCount} warnings</span>}
          {hasScreenshots && (
            <button
              className={styles.folderBtn}
              onClick={() => window.electronAPI.openScreenshotsFolder()}
              title="Open screenshots folder in file manager"
            >
              📁 Screenshots Folder
            </button>
          )}
        </span>
      </div>
    </div>
  )
}
