import type React from 'react'
import { type ColumnKey } from '../store/useAppStore'
import type { GroupedResult } from '../hooks/useRowGrouping'
import { DIRECT_CHECKS_GROUP_KEY } from '../utils/results'
import { formatCheckedAt, formatCheckedAtTime, formatSnRange } from '../utils/format'
import { TriStateCheckbox } from './TriStateCheckbox'
import { ExternalLinkCell } from './ExternalLinkCell'
import { CopyActionButton } from './CopyActionButton'
import { getCheckboxColumnStyle, getColumnStyle } from './columnWidths'
import styles from './ReportTable.module.css'

export interface GroupRowProps {
  group: GroupedResult
  style: React.CSSProperties
  isExpanded: boolean
  showFoundOn: boolean
  columnWidths: Record<ColumnKey, number>
  onToggleExpand: () => void
  onToggleCheck: (checked: boolean) => void
}

/**
 * A collapsible row representing one crawled page (or the "Direct URL checks"
 * bucket). Aggregates the per-link status counts and a tri-state checkbox that
 * selects every child link. Shares the ReportTable CSS module so header, group
 * and child rows all use the same cell widths.
 */
export function GroupRow({
  group,
  style,
  isExpanded,
  showFoundOn,
  columnWidths,
  onToggleExpand,
  onToggleCheck,
}: GroupRowProps) {
  const rowClassName = [
    styles.row,
    styles.groupRow,
    group.checkboxState === 'checked' ? styles.groupRowChecked : '',
    group.checkboxState === 'indeterminate' ? styles.groupRowPartial : '',
  ]
    .filter(Boolean)
    .join(' ')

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
        title={formatCheckedAt(group.latestCheckedAt)}
      >
        {formatCheckedAtTime(group.latestCheckedAt)}
      </div>
    </div>
  )
}
