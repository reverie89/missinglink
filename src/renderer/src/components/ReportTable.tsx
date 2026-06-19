import React, { useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useAppStore, type ColumnKey, CHECKBOX_COLUMN_WIDTH } from '../store/useAppStore'
import {
  selectFilteredResults,
  selectBrokenResults,
  selectWarningResults,
  selectCurrentResults,
} from '../selectors/results'
import type { LinkCheckResult } from '../../../shared/types'
import { useRowGrouping, type GroupedResult } from '../hooks/useRowGrouping'
import { useExpandedGroups } from '../hooks/useExpandedGroups'
import { getResultKey } from '../utils/results'
import { TableHeader } from './TableHeader'
import { FilterBar } from './FilterBar'
import { GroupRow } from './GroupRow'
import { ResultRow } from './ResultRow'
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
  const totalCount = useAppStore((s) => selectCurrentResults(s).length)
  const hasScreenshots = useAppStore((s) => selectCurrentResults(s).some((r) => r.screenshotPath != null))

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
                  onOpenDetails={(result) => selectResult(getResultKey(result))}
                  style={rowStyle}
                />
              )
            })}
          </div>
        </div>
      </div>

      <div className={styles.footer}>
        <span>{groupedResults.length} pages checked</span>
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
