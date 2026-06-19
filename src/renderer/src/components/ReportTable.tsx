import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  useAppStore,
  selectFilteredResults,
  selectHeaderCheckboxState,
  selectBrokenResults,
  selectWarningResults,
  getCurrentResults,
  type ShowFilter,
} from '../store/useAppStore'
import { ErrorCategory, isBroken, isWarning, LinkCheckStep } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import { CopyActionButton } from './CopyActionButton'
import styles from './ReportTable.module.css'

const ROW_HEIGHT = 40
const DIRECT_CHECKS_GROUP_KEY = '__direct_url_checks__'
const DIRECT_CHECKS_LABEL = 'Direct URL Checks'

type CheckboxState = 'checked' | 'unchecked' | 'indeterminate'

type GroupedResult = {
  key: string
  title: string
  pageUrl: string | null
  results: LinkCheckResult[]
  brokenCount: number
  warningCount: number
  okCount: number
  latestCheckedAt: number
  checkboxState: CheckboxState
}

type TableDisplayRow =
  | { type: 'group'; group: GroupedResult }
  | { type: 'child'; groupKey: string; groupTitle: string; result: LinkCheckResult }

const getResultKey = (result: Pick<LinkCheckResult, 'url' | 'checkedAt'>): string => `${result.url}:${result.checkedAt}`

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
      onChange={() => toggleAllRows()}
      aria-label="Select all visible links"
    />
  )
}

function GroupRow({
  group,
  style,
  isExpanded,
  showFoundOn,
  onToggleExpand,
  onToggleCheck,
}: {
  group: GroupedResult
  style: React.CSSProperties
  isExpanded: boolean
  showFoundOn: boolean
  onToggleExpand: () => void
  onToggleCheck: (checked: boolean) => void
}) {
  const rowClassName = [
    styles.row,
    styles.groupRow,
    group.checkboxState === 'checked' ? styles.groupRowChecked : '',
    group.checkboxState === 'indeterminate' ? styles.groupRowPartial : '',
  ]
    .filter(Boolean)
    .join(' ')

  const checkedAtDate = group.latestCheckedAt > 0 ? new Date(group.latestCheckedAt) : null

  return (
    <div
      className={rowClassName}
      style={style}
      onClick={onToggleExpand}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggleExpand()
        }
      }}
    >
      <div className={`${styles.cell} ${styles.cellCheckbox}`}>
        <input
          type="checkbox"
          className={styles.checkboxInput}
          checked={group.checkboxState === 'checked'}
          ref={(input) => {
            if (input) {
              input.indeterminate = group.checkboxState === 'indeterminate'
            }
          }}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onToggleCheck(e.target.checked)}
          aria-label={`Select all links under ${group.title}`}
        />
      </div>

      <div className={`${styles.cell} ${styles.cellSn}`}>—</div>
      <div className={`${styles.cell} ${styles.cellCount}`}>{group.results.length}</div>

      {showFoundOn && (
        <div className={`${styles.cell} ${styles.cellFoundOn} ${styles.groupPageCell}`} title={group.title}>
          <button
            type="button"
            className={styles.expandBtn}
            onClick={(e) => {
              e.stopPropagation()
              onToggleExpand()
            }}
            aria-label={isExpanded ? `Collapse ${group.title}` : `Expand ${group.title}`}
          >
            {isExpanded ? '▼' : '▶'}
          </button>
          <div className={styles.pageCellContent}>
            {group.pageUrl ? (
              <button
                className={styles.linkBtn}
                onClick={(e) => {
                  e.stopPropagation()
                  window.electronAPI.openExternal(group.pageUrl)
                }}
                title={`Open ${group.pageUrl}`}
              >
                {group.title}
              </button>
            ) : (
              <span className={styles.groupLabel}>{group.title}</span>
            )}
            {group.key !== DIRECT_CHECKS_GROUP_KEY && (
              <CopyActionButton
                value={group.title}
                label={group.pageUrl ? 'Copy Page URL' : 'Copy Page'}
                className={styles.tableCopyBtn}
                stopPropagation
              />
            )}
          </div>
        </div>
      )}

      <div className={`${styles.cell} ${styles.cellUrl}`}></div>

      <div className={`${styles.cell} ${styles.cellStatus}`}>
        <div className={styles.groupStatusSummary}>
          <span className={styles.groupStatOk}>{group.okCount} OK</span>
          <span className={styles.groupStatWarning}>{group.warningCount} WARN</span>
          <span className={styles.groupStatBroken}>{group.brokenCount} ERR</span>
        </div>
      </div>

      <div className={`${styles.cell} ${styles.cellTime}`}>—</div>
      <div className={`${styles.cell} ${styles.cellScreenshot}`}>—</div>
      <div
        className={`${styles.cell} ${styles.cellTimestamp}`}
        title={checkedAtDate ? checkedAtDate.toLocaleString() : 'No check time'}
      >
        {checkedAtDate ? checkedAtDate.toLocaleTimeString() : '—'}
      </div>
    </div>
  )
}

function ResultRow({
  result,
  style,
  showFoundOn,
  groupTitle,
  onOpenScreenshot,
}: {
  result: LinkCheckResult
  style: React.CSSProperties
  showFoundOn: boolean
  groupTitle: string
  onOpenScreenshot: (result: LinkCheckResult) => void
}) {
  const rowClass = isBroken(result.errorCategory)
    ? styles.rowBroken
    : isWarning(result.errorCategory)
      ? styles.rowWarning
      : styles.rowOk

  const checkedRows = useAppStore((s) => s.checkedRows)
  const toggleRowCheck = useAppStore((s) => s.toggleRowCheck)
  const isRowChecked = checkedRows.has(getResultKey(result))

  const rowClassName = `${styles.row} ${styles.childRow} ${rowClass} ${isRowChecked ? styles.rowChecked : ''}`
  const needsScreenshot = isBroken(result.errorCategory) || isWarning(result.errorCategory)
  const screenshotPending =
    needsScreenshot &&
    !result.screenshotPath &&
    result.currentStep !== LinkCheckStep.COMPLETE &&
    result.currentStep !== LinkCheckStep.SCREENSHOT_COMPLETE
  const screenshotFailed =
    needsScreenshot &&
    !result.screenshotPath &&
    (result.currentStep === LinkCheckStep.COMPLETE ||
      result.currentStep === LinkCheckStep.SCREENSHOT_COMPLETE)

  return (
    <div className={rowClassName} style={style}>
      <div className={`${styles.cell} ${styles.cellCheckbox}`}>
        <input
          type="checkbox"
          className={styles.checkboxInput}
          checked={isRowChecked}
          onChange={() => toggleRowCheck(result.url, result.checkedAt)}
          aria-label={`Mark ${result.url} as checked`}
        />
      </div>

      <div className={`${styles.cell} ${styles.cellSn}`}>{result.sn ?? '—'}</div>
      <div className={`${styles.cell} ${styles.cellCount}`}>—</div>

      {showFoundOn && (
        <div className={`${styles.cell} ${styles.cellFoundOn} ${styles.childFoundOn}`} title={groupTitle}>
          ↳
        </div>
      )}

      <div className={`${styles.cell} ${styles.cellUrl} ${styles.childLinkCell}`} title={result.url}>
        <div className={styles.linkCellContent}>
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
          <CopyActionButton
            value={result.url}
            label="Copy Link URL"
            className={styles.tableCopyBtn}
            stopPropagation
          />
        </div>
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
  const checkedRows = useAppStore((s) => s.checkedRows)
  const setRowsChecked = useAppStore((s) => s.setRowsChecked)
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

  const showFoundOn = true
  const hasScreenshots = useAppStore((s) => getCurrentResults(s).some((r) => r.screenshotPath != null))

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())

  const groupedResults = useMemo<GroupedResult[]>(() => {
    const groups = new Map<string, { title: string; pageUrl: string | null; results: LinkCheckResult[] }>()

    filteredResults.forEach((result) => {
      const page = result.foundOnPage?.trim()
      const key = page && page.length > 0 ? page : DIRECT_CHECKS_GROUP_KEY
      const title = page && page.length > 0 ? page : DIRECT_CHECKS_LABEL
      const existing = groups.get(key)

      if (existing) {
        existing.results.push(result)
      } else {
        groups.set(key, {
          title,
          pageUrl: page && page.length > 0 ? page : null,
          results: [result],
        })
      }
    })

    return Array.from(groups.entries()).map(([key, value]) => {
      let broken = 0
      let warning = 0
      let selected = 0
      let latestCheckedAt = 0

      value.results.forEach((result) => {
        if (isBroken(result.errorCategory)) broken += 1
        if (isWarning(result.errorCategory)) warning += 1
        if (checkedRows.has(getResultKey(result))) selected += 1

        const checkedAtMs = new Date(result.checkedAt).getTime()
        if (checkedAtMs > latestCheckedAt) {
          latestCheckedAt = checkedAtMs
        }
      })

      const checkboxState: CheckboxState =
        selected === 0
          ? 'unchecked'
          : selected === value.results.length
            ? 'checked'
            : 'indeterminate'

      return {
        key,
        title: value.title,
        pageUrl: value.pageUrl,
        results: value.results,
        brokenCount: broken,
        warningCount: warning,
        okCount: value.results.length - broken - warning,
        latestCheckedAt,
        checkboxState,
      }
    })
  }, [checkedRows, filteredResults])

  useEffect(() => {
    const validKeys = new Set(groupedResults.map((group) => group.key))
    setExpandedGroups((prev) => {
      let changed = false
      const next = new Set<string>()
      prev.forEach((key) => {
        if (validKeys.has(key)) {
          next.add(key)
        } else {
          changed = true
        }
      })
      return changed ? next : prev
    })
  }, [groupedResults])

  const displayRows = useMemo<TableDisplayRow[]>(() => {
    const rows: TableDisplayRow[] = []

    groupedResults.forEach((group) => {
      rows.push({ type: 'group', group })
      if (expandedGroups.has(group.key)) {
        group.results.forEach((result) => {
          rows.push({
            type: 'child',
            groupKey: group.key,
            groupTitle: group.title,
            result,
          })
        })
      }
    })

    return rows
  }, [expandedGroups, groupedResults])

  const groupKeys = useMemo(() => groupedResults.map((group) => group.key), [groupedResults])

  const parentRef = useRef<HTMLDivElement>(null)

  const rowVirtualizer = useVirtualizer({
    count: displayRows.length,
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
        <div className={styles.tableActions}>
          <button
            className={styles.tableActionBtn}
            onClick={() => setExpandedGroups(new Set(groupKeys))}
            disabled={groupKeys.length === 0}
          >
            Expand All
          </button>
          <button
            className={styles.tableActionBtn}
            onClick={() => setExpandedGroups(new Set())}
            disabled={expandedGroups.size === 0}
          >
            Collapse All
          </button>
        </div>
      </div>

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
        <div className={`${styles.headerCell} ${styles.cellCount}`} title="Number of links on this page">
          Count
        </div>
        {showFoundOn && (
          <div
            className={`${styles.headerCell} ${styles.cellFoundOn}`}
            onClick={() => toggleSort('foundOn')}
            title="Sort by page URL"
          >
            Page <SortIndicator col="foundOn" activeCol={sortColumn} dir={sortDirection} />
          </div>
        )}
        <div
          className={`${styles.headerCell} ${styles.cellUrl}`}
          onClick={() => toggleSort('url')}
          title="Sort by checked URL"
        >
          Link URL <SortIndicator col="url" activeCol={sortColumn} dir={sortDirection} />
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

      <div ref={parentRef} className={styles.scrollContainer}>
        <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const row = displayRows[virtualRow.index]
            const rowStyle: React.CSSProperties = {
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: ROW_HEIGHT,
              transform: `translateY(${virtualRow.start}px)`,
            }

            if (row.type === 'group') {
              return (
                <GroupRow
                  key={`group:${row.group.key}`}
                  group={row.group}
                  style={rowStyle}
                  showFoundOn={showFoundOn}
                  isExpanded={expandedGroups.has(row.group.key)}
                  onToggleExpand={() => {
                    setExpandedGroups((prev) => {
                      const next = new Set(prev)
                      if (next.has(row.group.key)) {
                        next.delete(row.group.key)
                      } else {
                        next.add(row.group.key)
                      }
                      return next
                    })
                  }}
                  onToggleCheck={(checked) => {
                    setRowsChecked(
                      row.group.results.map((result) => ({ url: result.url, checkedAt: result.checkedAt })),
                      checked,
                    )
                  }}
                />
              )
            }

            return (
              <ResultRow
                key={`child:${row.groupKey}:${getResultKey(row.result)}`}
                result={row.result}
                groupTitle={row.groupTitle}
                showFoundOn={showFoundOn}
                onOpenScreenshot={selectResult}
                style={rowStyle}
              />
            )
          })}
        </div>
      </div>

      <div className={styles.footer}>
        <span>
          {groupedResults.length} pages · {filteredResults.length} links shown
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
