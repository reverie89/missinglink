import { useAppStore, type ColumnKey } from '../store/useAppStore'
import { selectFilteredResults, selectHeaderCheckboxState } from '../selectors/results'
import { getResultKey } from '../utils/results'
import { SortIndicator } from './StatusBadge'
import { TriStateCheckbox } from './TriStateCheckbox'
import { ResizeHandle } from './ResizeHandle'
import { getCheckboxColumnStyle, getColumnStyle } from './columnWidths'
import styles from './ReportTable.module.css'

interface TableHeaderProps {
  showFoundOn: boolean
  sortColumn: string | null
  sortDirection: 'asc' | 'desc'
  onToggleSort: (col: string) => void
}

/**
 * The sortable, resizable column header row of the results table. Extracted
 * from ReportTable so the column header markup + sort/resize wiring lives in
 * one place. Column widths are read from the store and applied inline so the
 * header aligns with body rows regardless of the scroll position.
 */
export function TableHeader({
  showFoundOn,
  sortColumn,
  sortDirection,
  onToggleSort,
}: TableHeaderProps) {
  const headerCheckboxState = useAppStore(selectHeaderCheckboxState)
  // The filtered row keys, passed to `toggleAllRows` so the store doesn't have
  // to re-derive (and import) a selector to decide which rows to flip.
  const filteredKeys = useAppStore((s) => selectFilteredResults(s).map(getResultKey))
  const toggleAllRows = useAppStore((s) => s.toggleAllRows)
  const columnWidths = useAppStore((s) => s.columnWidths)
  const setColumnWidth = useAppStore((s) => s.setColumnWidth)

  const resize = (key: ColumnKey) => (
    <ResizeHandle width={columnWidths[key]} onResize={(w) => setColumnWidth(key, w)} />
  )

  return (
    <div className={styles.header}>
      <div
        className={`${styles.headerCell} ${styles.cellCheckbox}`}
        style={getCheckboxColumnStyle()}
      >
        <TriStateCheckbox
          state={headerCheckboxState}
          onChange={() => toggleAllRows(filteredKeys)}
          ariaLabel="Select all visible links"
        />
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellSn}`}
        style={getColumnStyle(columnWidths, 'sn')}
        onClick={() => onToggleSort('sn')}
        title="Sort by S/N"
      >
        S/N <SortIndicator col="sn" activeCol={sortColumn} dir={sortDirection} />
        {resize('sn')}
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellCount}`}
        style={getColumnStyle(columnWidths, 'count')}
        title="Number of links on this page"
      >
        Count
        {resize('count')}
      </div>
      {showFoundOn && (
        <div
          className={`${styles.headerCell} ${styles.cellFoundOn}`}
          style={getColumnStyle(columnWidths, 'foundOn')}
          onClick={() => onToggleSort('foundOn')}
          title="Sort by page URL"
        >
          Page <SortIndicator col="foundOn" activeCol={sortColumn} dir={sortDirection} />
          {resize('foundOn')}
        </div>
      )}
      <div
        className={`${styles.headerCell} ${styles.cellUrl}`}
        style={getColumnStyle(columnWidths, 'url')}
        onClick={() => onToggleSort('url')}
        title="Sort by checked URL"
      >
        Link URL <SortIndicator col="url" activeCol={sortColumn} dir={sortDirection} />
        {resize('url')}
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellStatus}`}
        style={getColumnStyle(columnWidths, 'status')}
        onClick={() => onToggleSort('status')}
        title="Sort by status"
      >
        Status <SortIndicator col="status" activeCol={sortColumn} dir={sortDirection} />
        {resize('status')}
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellTime}`}
        style={getColumnStyle(columnWidths, 'time')}
        onClick={() => onToggleSort('time')}
        title="Sort by response time"
      >
        Time <SortIndicator col="time" activeCol={sortColumn} dir={sortDirection} />
        {resize('time')}
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellScreenshot}`}
        style={getColumnStyle(columnWidths, 'screenshot')}
      >
        Details
        {resize('screenshot')}
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellTimestamp}`}
        style={getColumnStyle(columnWidths, 'timestamp')}
        onClick={() => onToggleSort('checkedAt')}
        title="Sort by check time"
      >
        Checked At <SortIndicator col="checkedAt" activeCol={sortColumn} dir={sortDirection} />
        {resize('timestamp')}
      </div>
    </div>
  )
}
