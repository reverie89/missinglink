import { useAppStore, selectHeaderCheckboxState } from '../store/useAppStore'
import { SortIndicator } from './StatusBadge'
import { TriStateCheckbox } from './TriStateCheckbox'
import styles from './ReportTable.module.css'

interface TableHeaderProps {
  showFoundOn: boolean
  sortColumn: string | null
  sortDirection: 'asc' | 'desc'
  onToggleSort: (col: string) => void
}

/**
 * The sortable column header row of the results table. Extracted from
 * ReportTable so the 8-column header markup + sort wiring lives in one place.
 */
export function TableHeader({
  showFoundOn,
  sortColumn,
  sortDirection,
  onToggleSort,
}: TableHeaderProps) {
  const headerCheckboxState = useAppStore(selectHeaderCheckboxState)
  const toggleAllRows = useAppStore((s) => s.toggleAllRows)

  return (
    <div className={styles.header}>
      <div className={`${styles.headerCell} ${styles.cellCheckbox}`}>
        <TriStateCheckbox
          state={headerCheckboxState}
          onChange={() => toggleAllRows()}
          ariaLabel="Select all visible links"
        />
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellSn}`}
        onClick={() => onToggleSort('sn')}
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
          onClick={() => onToggleSort('foundOn')}
          title="Sort by page URL"
        >
          Page <SortIndicator col="foundOn" activeCol={sortColumn} dir={sortDirection} />
        </div>
      )}
      <div
        className={`${styles.headerCell} ${styles.cellUrl}`}
        onClick={() => onToggleSort('url')}
        title="Sort by checked URL"
      >
        Link URL <SortIndicator col="url" activeCol={sortColumn} dir={sortDirection} />
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellStatus}`}
        onClick={() => onToggleSort('status')}
        title="Sort by status"
      >
        Status <SortIndicator col="status" activeCol={sortColumn} dir={sortDirection} />
      </div>
      <div
        className={`${styles.headerCell} ${styles.cellTime}`}
        onClick={() => onToggleSort('time')}
        title="Sort by response time"
      >
        Time <SortIndicator col="time" activeCol={sortColumn} dir={sortDirection} />
      </div>
      <div className={`${styles.headerCell} ${styles.cellScreenshot}`}>Screenshot</div>
      <div
        className={`${styles.headerCell} ${styles.cellTimestamp}`}
        onClick={() => onToggleSort('checkedAt')}
        title="Sort by check time"
      >
        Checked At <SortIndicator col="checkedAt" activeCol={sortColumn} dir={sortDirection} />
      </div>
    </div>
  )
}
