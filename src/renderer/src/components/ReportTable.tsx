import React, { useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  useAppStore,
  selectFilteredResults,
  selectHeaderCheckboxState,
  selectBrokenResults,
  selectWarningResults,
  getCurrentResults,
  type ColumnKey,
  CHECKBOX_COLUMN_WIDTH,
} from '../store/useAppStore'
import { isBroken, isWarning, LinkCheckStep } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import { useRowGrouping, type GroupedResult } from '../hooks/useRowGrouping'
import { useExpandedGroups } from '../hooks/useExpandedGroups'
import {
  DIRECT_CHECKS_GROUP_KEY,
  getResultKey,
} from '../utils/results'
import { formatCheckedAt, formatCheckedAtTime, formatResponseTime, formatSnRange } from '../utils/format'
import { StatusBadge } from './StatusBadge'
import { TableHeader } from './TableHeader'
import { FilterBar } from './FilterBar'
import { TriStateCheckbox } from './TriStateCheckbox'
import { ExternalLinkCell } from './ExternalLinkCell'
import { CopyActionButton } from './CopyActionButton'
import { getCheckboxColumnStyle, getColumnStyle } from './columnWidths'
import styles from './ReportTable.module.css'

const ROW_HEIGHT = 40

/** Sum of every column width, used as the row min-width so header and body
 *  share the same horizontal extent and scroll in lockstep. */
function computeTableWidth(widths: Record<ColumnKey, number>): number {
  return (
    CHECKBOX_COLUMN_WIDTH +
    (Object.keys(widths) as ColumnKey[]).reduce((sum, key) => sum + widths[key], 0)
  )
}

type TableDisplayRow =
  | { type: 'group'; group: GroupedResult }
  | { type: 'child'; groupKey: string; groupTitle: string; result: LinkCheckResult }

function GroupRow({
  group,
  style,
  isExpanded,
  showFoundOn,
  columnWidths,
  onToggleExpand,
  onToggleCheck,
}: {
  group: GroupedResult
  style: React.CSSProperties
  isExpanded: boolean
  showFoundOn: boolean
  columnWidths: Record<ColumnKey, number>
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
      <div
        className={`${styles.cell} ${styles.cellCheckbox}`}
        style={getCheckboxColumnStyle()}
      >
        <TriStateCheckbox
          state={group.checkboxState}
          onChange={onToggleCheck}
          ariaLabel={`Select all links under ${group.title}`}
          stopPropagation
        />
      </div>

      <div className={`${styles.cell} ${styles.cellSn}`} style={getColumnStyle(columnWidths, 'sn')}>
        {formatSnRange(group.results)}
      </div>
      <div className={`${styles.cell} ${styles.cellCount}`} style={getColumnStyle(columnWidths, 'count')}>
        {group.results.length}
      </div>

      {showFoundOn && (
        <div
          className={`${styles.cell} ${styles.cellFoundOn} ${styles.groupPageCell}`}
          style={getColumnStyle(columnWidths, 'foundOn')}
          title={group.title}
        >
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
              <ExternalLinkCell
                url={group.pageUrl}
                label={group.title}
                copyLabel="Copy Page URL"
                hideCopy={group.key === DIRECT_CHECKS_GROUP_KEY}
                copyClassName={styles.tableCopyBtn}
              />
            ) : (
              <>
                <span className={styles.groupLabel}>{group.title}</span>
                {group.key !== DIRECT_CHECKS_GROUP_KEY && (
                  <CopyActionButton
                    value={group.title}
                    label="Copy Page"
                    className={styles.tableCopyBtn}
                    stopPropagation
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className={`${styles.cell} ${styles.cellUrl}`} style={getColumnStyle(columnWidths, 'url')}></div>

      <div className={`${styles.cell} ${styles.cellStatus}`} style={getColumnStyle(columnWidths, 'status')}>
        <div className={styles.groupStatusSummary}>
          <span className={styles.groupStatOk}>{group.okCount} OK</span>
          <span className={styles.groupStatWarning}>{group.warningCount} WARN</span>
          <span className={styles.groupStatBroken}>{group.brokenCount} ERR</span>
        </div>
      </div>

      <div className={`${styles.cell} ${styles.cellTime}`} style={getColumnStyle(columnWidths, 'time')}>—</div>
      <div className={`${styles.cell} ${styles.cellScreenshot}`} style={getColumnStyle(columnWidths, 'screenshot')}>—</div>
      <div
        className={`${styles.cell} ${styles.cellTimestamp}`}
        style={getColumnStyle(columnWidths, 'timestamp')}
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
  columnWidths,
  onOpenScreenshot,
}: {
  result: LinkCheckResult
  style: React.CSSProperties
  showFoundOn: boolean
  groupTitle: string
  columnWidths: Record<ColumnKey, number>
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
      <div
        className={`${styles.cell} ${styles.cellCheckbox}`}
        style={getCheckboxColumnStyle()}
      >
        <TriStateCheckbox
          state={isRowChecked ? 'checked' : 'unchecked'}
          onChange={() => toggleRowCheck(result.url, result.checkedAt)}
          ariaLabel={`Mark ${result.url} as checked`}
        />
      </div>

      <div className={`${styles.cell} ${styles.cellSn}`} style={getColumnStyle(columnWidths, 'sn')}>
        {result.sn ?? '—'}
      </div>
      <div className={`${styles.cell} ${styles.cellCount}`} style={getColumnStyle(columnWidths, 'count')}>—</div>

      {showFoundOn && (
        <div
          className={`${styles.cell} ${styles.cellFoundOn} ${styles.childFoundOn}`}
          style={getColumnStyle(columnWidths, 'foundOn')}
          title={groupTitle}
        >
          ↳
        </div>
      )}

      <div
        className={`${styles.cell} ${styles.cellUrl} ${styles.childLinkCell}`}
        style={getColumnStyle(columnWidths, 'url')}
        title={result.url}
      >
        <div className={styles.linkCellContent}>
          <ExternalLinkCell
            url={result.url}
            label={result.url}
            copyLabel="Copy Link URL"
            copyClassName={styles.tableCopyBtn}
          />
        </div>
      </div>

      <div className={`${styles.cell} ${styles.cellStatus}`} style={getColumnStyle(columnWidths, 'status')}>
        <div className={styles.statusContainer}>
          <StatusBadge result={result} />
        </div>
      </div>
      <div className={`${styles.cell} ${styles.cellTime}`} style={getColumnStyle(columnWidths, 'time')}>
        {formatResponseTime(result.responseTime)}
      </div>
      <div className={`${styles.cell} ${styles.cellScreenshot}`} style={getColumnStyle(columnWidths, 'screenshot')}>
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
      <div
        className={`${styles.cell} ${styles.cellTimestamp}`}
        style={getColumnStyle(columnWidths, 'timestamp')}
        title={formatCheckedAt(result.checkedAt)}
      >
        {formatCheckedAtTime(result.checkedAt)}
      </div>
    </div>
  )
}

export function ReportTable() {
  const mode = useAppStore((s) => s.mode)
  const checkedRows = useAppStore((s) => s.checkedRows)
  const setRowsChecked = useAppStore((s) => s.setRowsChecked)
  const selectResult = useAppStore((s) => s.selectResult)
  const sortColumn = useAppStore((s) => s.sortColumn)
  const sortDirection = useAppStore((s) => s.sortDirection)
  const toggleSort = useAppStore((s) => s.toggleSort)
  const columnWidths = useAppStore((s) => s.columnWidths)

  const filteredResults = useAppStore(selectFilteredResults)
  const brokenCount = useAppStore((s) => selectBrokenResults(s).length)
  const warningCount = useAppStore((s) => selectWarningResults(s).length)
  const totalCount = useAppStore((s) => getCurrentResults(s).length)
  const hasScreenshots = useAppStore((s) => getCurrentResults(s).some((r) => r.screenshotPath != null))

  const showFoundOn = true
  const groupedResults = useRowGrouping(filteredResults, checkedRows)
  const groupKeys = useMemo(() => groupedResults.map((group) => group.key), [groupedResults])
  const expanded = useExpandedGroups(groupKeys)

  const displayRows = useMemo<TableDisplayRow[]>(() => {
    const rows: TableDisplayRow[] = []

    groupedResults.forEach((group) => {
      rows.push({ type: 'group', group })
      if (expanded.expandedGroups.has(group.key)) {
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
  }, [expanded.expandedGroups, groupedResults])

  const parentRef = useRef<HTMLDivElement>(null)

  const rowVirtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  })

  const tableWidth = useMemo(() => computeTableWidth(columnWidths), [columnWidths])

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
      <FilterBar
        totalCount={totalCount}
        brokenCount={brokenCount}
        warningCount={warningCount}
        groupKeys={groupKeys}
        expanded={expanded}
      />

      <div ref={parentRef} className={styles.scrollContainer}>
        <div style={{ minWidth: tableWidth }}>
          <TableHeader
            showFoundOn={showFoundOn}
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            onToggleSort={toggleSort}
          />

          <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = displayRows[virtualRow.index]
              const rowStyle: React.CSSProperties = {
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                minWidth: tableWidth,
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
                    columnWidths={columnWidths}
                    isExpanded={expanded.expandedGroups.has(row.group.key)}
                    onToggleExpand={() => expanded.toggleGroup(row.group.key)}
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
                  columnWidths={columnWidths}
                  onOpenScreenshot={selectResult}
                  style={rowStyle}
                />
              )
            })}
          </div>
        </div>
      </div>

      <div className={styles.footer}>
        <span>{groupedResults.length} pages</span>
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
