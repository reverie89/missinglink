/**
 * Formatting helpers for timestamps, durations, and response times.
 * Single source of truth for the date/duration formatting that was previously
 * inlined across ReportTable, ScreenshotModal, and useLinkChecker.
 */

/**
 * Full locale string for a checkedAt timestamp, e.g. "3/8/2026, 8:00:00 AM".
 * Accepts either an ISO string (per-result `checkedAt`) or a numeric epoch in
 * milliseconds (group `latestCheckedAt`).
 */
export function formatCheckedAt(when: string | number): string {
  return new Date(when).toLocaleString()
}

/** Time-only locale string for a checkedAt timestamp, e.g. "8:00:00 AM". */
export function formatCheckedAtTime(when: string | number): string {
  return new Date(when).toLocaleTimeString()
}

/**
 * Human-readable duration from a millisecond measurement.
 * "< 60s" renders as just seconds; longer values render as "Xm Ys".
 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes <= 0) return `${seconds}s`
  return `${minutes}m ${seconds}s`
}

/** Render a response-time measurement, e.g. "210ms", or a fallback when absent. */
export function formatResponseTime(ms: number | null | undefined, fallback = '—'): string {
  return ms != null ? `${ms}ms` : fallback
}

/**
 * Compress a list of results' serial numbers into a compact range string, e.g.
 * `[1..87]` → "1 - 87", `[88]` → "88", `[1..5, 7, 9..11]` → "1 - 5, 7, 9 - 11".
 * Used for the group row's S/N cell. Returns "—" when no SNs are present.
 */
export function formatSnRange(results: ReadonlyArray<{ sn?: number | null }>): string {
  const sns = Array.from(
    new Set(results.map((r) => r.sn).filter((sn): sn is number => sn != null)),
  ).sort((a, b) => a - b)

  if (sns.length === 0) return '—'

  const segments: string[] = []
  let runStart = sns[0]
  let prev = sns[0]

  for (let i = 1; i < sns.length; i += 1) {
    const current = sns[i]
    if (current === prev + 1) {
      prev = current
      continue
    }
    segments.push(runStart === prev ? `${runStart}` : `${runStart} - ${prev}`)
    runStart = current
    prev = current
  }
  segments.push(runStart === prev ? `${runStart}` : `${runStart} - ${prev}`)

  return segments.join(', ')
}
