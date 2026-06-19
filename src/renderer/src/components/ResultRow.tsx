import type React from 'react'
import { useAppStore, type ColumnKey } from '../store/useAppStore'
import { isBroken, isWarning, LinkCheckStep } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import { getResultKey } from '../utils/results'
import { formatCheckedAt, formatCheckedAtTime, formatResponseTime } from '../utils/format'
import { StatusBadge } from './StatusBadge'
import { TriStateCheckbox } from './TriStateCheckbox'
import { ExternalLinkCell } from './ExternalLinkCell'
import { getCheckboxColumnStyle, getColumnStyle } from './columnWidths'
import styles from './ReportTable.module.css'

export interface ResultRowProps {
  result: LinkCheckResult
  style: React.CSSProperties
  showFoundOn: boolean
  groupTitle: string
  columnWidths: Record<ColumnKey, number>
  onOpenScreenshot: (result: LinkCheckResult) => void
}

/**
 * A single link result row, rendered as a child under its {@link GroupRow}.
 * Owns its own checkbox subscription (per-field selector) so only the row that
 * changed re-renders when a checkbox toggles. Shares the ReportTable CSS module.
 */
export function ResultRow({
  result,
  style,
  showFoundOn,
  groupTitle,
  columnWidths,
  onOpenScreenshot,
}: ResultRowProps) {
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
