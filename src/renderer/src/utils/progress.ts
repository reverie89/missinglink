import type { ProgressUpdate } from '../../../shared/types'

/**
 * Percentage of a check operation that has completed, as a rounded integer 0–100.
 * Replaces the triplicated `Math.round((checked / Math.max(total, 1)) * 100)`
 * formula that was inlined in TopBar.
 */
export function progressPct(progress: ProgressUpdate | null): number {
  if (!progress) return 0
  return Math.round((progress.checked / Math.max(progress.total, 1)) * 100)
}
