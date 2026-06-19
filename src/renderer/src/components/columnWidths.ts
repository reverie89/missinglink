import {
  CHECKBOX_COLUMN_WIDTH,
  type ColumnKey,
} from '../store/useAppStore'
import type { CSSProperties } from 'react'
import styles from './ReportTable.module.css'

/**
 * Minimum width (px) a column can be dragged down to.
 * Kept generous enough that content remains legible.
 */
export const MIN_COLUMN_WIDTH = 40

/**
 * Maps a {@link ColumnKey} to the CSS-module class name shared by every
 * cell (header + body rows) of that column. Widths are applied separately
 * via inline styles so a single source of truth drives alignment across
 * all row renderers.
 */
export const COLUMN_CELL_CLASS: Record<ColumnKey, string> = {
  sn: styles.cellSn,
  count: styles.cellCount,
  foundOn: styles.cellFoundOn,
  url: styles.cellUrl,
  status: styles.cellStatus,
  time: styles.cellTime,
  screenshot: styles.cellScreenshot,
  timestamp: styles.cellTimestamp,
}

/** Inline style for a single column cell, given the current width map. */
export function getColumnStyle(
  widths: Record<ColumnKey, number>,
  key: ColumnKey,
): CSSProperties {
  return { width: widths[key], flexShrink: 0, minWidth: 0 }
}

/** Inline style for the (non-resizable) checkbox column. */
export function getCheckboxColumnStyle(): CSSProperties {
  return { width: CHECKBOX_COLUMN_WIDTH, flexShrink: 0 }
}
