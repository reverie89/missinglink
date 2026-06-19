import { ErrorCategory, isBroken, isWarning } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import styles from './ReportTable.module.css'

/** Status badge shown in a result row. Extracted from ReportTable for reuse. */
export function StatusBadge({ result }: { result: LinkCheckResult }) {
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

/** Sort indicator arrow shown in a column header. */
export function SortIndicator({
  col,
  activeCol,
  dir,
}: {
  col: string
  activeCol: string | null
  dir: 'asc' | 'desc'
}) {
  if (activeCol !== col) return <span className={styles.sortInactive}>⇅</span>
  return <span className={styles.sortActive}>{dir === 'asc' ? '▲' : '▼'}</span>
}
