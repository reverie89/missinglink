import { describe, expect, it } from 'vitest'
import {
  formatCheckedAt,
  formatCheckedAtTime,
  formatDuration,
  formatResponseTime,
  formatSnRange,
} from './format'

describe('formatDuration', () => {
  it('renders seconds only under a minute', () => {
    expect(formatDuration(0)).toBe('0s')
    expect(formatDuration(999)).toBe('1s')
    expect(formatDuration(59_499)).toBe('59s') // rounds to 59s
  })

  it('renders minutes + seconds at a minute or more', () => {
    expect(formatDuration(60_000)).toBe('1m 0s')
    expect(formatDuration(125_000)).toBe('2m 5s')
  })
})

describe('formatResponseTime', () => {
  it('renders milliseconds with the ms suffix', () => {
    expect(formatResponseTime(210)).toBe('210ms')
  })

  it('returns the fallback for null/undefined', () => {
    expect(formatResponseTime(null)).toBe('—')
    expect(formatResponseTime(undefined, 'N/A')).toBe('N/A')
  })
})

describe('formatCheckedAt / formatCheckedAtTime', () => {
  const iso = '2026-03-08T00:00:00.000Z'
  it('returns a full locale string and a time-only string', () => {
    expect(typeof formatCheckedAt(iso)).toBe('string')
    expect(formatCheckedAt(iso)).not.toBe('')
    expect(typeof formatCheckedAtTime(iso)).toBe('string')
    expect(formatCheckedAtTime(iso)).not.toBe('')
  })
})

describe('formatSnRange', () => {
  const rs = (sns: Array<number | null | undefined>) => sns.map((sn) => ({ sn }))

  it('compresses a contiguous run into "start - end"', () => {
    const sns = Array.from({ length: 87 }, (_, i) => i + 1) // 1..87
    expect(formatSnRange(rs(sns))).toBe('1 - 87')
  })

  it('renders a single value without a range', () => {
    expect(formatSnRange(rs([88]))).toBe('88')
  })

  it('renders multiple segments joined by ", "', () => {
    expect(formatSnRange(rs([1, 2, 3, 4, 5, 7, 9, 10, 11]))).toBe('1 - 5, 7, 9 - 11')
  })

  it('normalizes unordered input', () => {
    expect(formatSnRange(rs([10, 1, 2, 3]))).toBe('1 - 3, 10')
  })

  it('deduplicates repeated SNs', () => {
    expect(formatSnRange(rs([1, 1, 2, 2, 3, 3]))).toBe('1 - 3')
  })

  it('treats a two-value run as a range', () => {
    expect(formatSnRange(rs([1, 2]))).toBe('1 - 2')
  })

  it('returns "—" when the list is empty', () => {
    expect(formatSnRange([])).toBe('—')
  })

  it('returns "—" when no results carry a defined SN', () => {
    expect(formatSnRange(rs([null, undefined]))).toBe('—')
  })

  it('skips results without a defined SN', () => {
    expect(formatSnRange(rs([undefined, 5, null, 6]))).toBe('5 - 6')
  })
})

describe('stageProgressPct', () => {
  it('computes rounded percentage from completed over discovered', async () => {
    const { stageProgressPct } = await import('./progress')
    expect(stageProgressPct(18, 300)).toBe(6)
    expect(stageProgressPct(150, 300)).toBe(50)
    expect(stageProgressPct(300, 300)).toBe(100)
  })

  it('handles discovered of 0 without dividing by zero', async () => {
    const { stageProgressPct } = await import('./progress')
    expect(stageProgressPct(0, 0)).toBe(0)
  })
})
