import { describe, expect, it } from 'vitest'
import {
  ErrorCategory,
  LinkCheckStep,
  type LinkCheckResult,
} from '../../../shared/types'
import type { AppState } from '../store/useAppStore'
import { selectLinkStageCounts, selectStageCounts } from './results'

/** Build a LinkCheckResult with sensible defaults, overridden by `over`. */
const row = (over: Partial<LinkCheckResult> = {}): LinkCheckResult => ({
  url: 'https://example.com/a',
  status: 200,
  statusText: 'OK',
  responseTime: 10,
  errorCategory: ErrorCategory.OK,
  errorDetails: {
    specificError: '200 OK',
    description: 'ok',
    suggestedAction: 'none',
    isRetryable: false,
  },
  checkedAt: '2026-01-01T00:00:00.000Z',
  currentStep: LinkCheckStep.COMPLETE,
  ...over,
})

/**
 * Minimal AppState for the stage selectors — they only read `mode`,
 * `crawlDomain`, and the active result array (urlCheckResults in check mode,
 * crawlResults in crawl mode), so we set both and cast the partial to AppState.
 */
const state = (
  mode: AppState['mode'],
  crawlDomain: string,
  results: LinkCheckResult[],
): AppState =>
  ({
    mode,
    crawlDomain,
    urlCheckResults: results,
    crawlResults: results,
  } as unknown as AppState)

describe('selectStageCounts', () => {
  it('counts checking, screenshots, and completed into separate buckets', () => {
    const results = [
      row({ currentStep: LinkCheckStep.HTTP_REQUEST }),
      row({ currentStep: LinkCheckStep.HTTP_COMPLETE }),
      row({ currentStep: LinkCheckStep.SCREENSHOT_START }),
      row({ currentStep: LinkCheckStep.SCREENSHOT_COMPLETE }),
      row({ currentStep: LinkCheckStep.COMPLETE }),
      row({ currentStep: LinkCheckStep.COMPLETE }),
    ]
    expect(selectStageCounts(state('check', '', results))).toEqual({
      checking: 2,
      screenshots: 2,
      completed: 2,
      total: 6,
    })
  })

  it('does NOT count a screenshotting row as completed', () => {
    const results = [
      row({ url: 'https://x.com/', currentStep: LinkCheckStep.SCREENSHOT_START }),
      row({ url: 'https://y.com/', currentStep: LinkCheckStep.COMPLETE }),
    ]
    const counts = selectStageCounts(state('check', '', results))
    expect(counts.screenshots).toBe(1)
    expect(counts.completed).toBe(1)
  })

  it('counts STARTED rows in neither checking nor completed nor screenshots', () => {
    const results = [row({ currentStep: LinkCheckStep.STARTED })]
    const counts = selectStageCounts(state('check', '', results))
    expect(counts.checking).toBe(0)
    expect(counts.screenshots).toBe(0)
    expect(counts.completed).toBe(0)
    expect(counts.total).toBe(1)
  })

  it('returns all-zero counts for an empty result array', () => {
    expect(selectStageCounts(state('check', '', []))).toEqual({
      checking: 0,
      screenshots: 0,
      completed: 0,
      total: 0,
    })
  })
})

describe('selectLinkStageCounts', () => {
  it('matches selectStageCounts in check mode (every row is a link)', () => {
    const results = [
      row({ currentStep: LinkCheckStep.HTTP_REQUEST }),
      row({ currentStep: LinkCheckStep.COMPLETE }),
    ]
    expect(selectLinkStageCounts(state('check', '', results))).toEqual(
      selectStageCounts(state('check', '', results)),
    )
  })

  it('excludes crawled (same-host) pages in crawl mode, counting links only', () => {
    const seed = 'https://example.com/'
    const results = [
      // Pages (same host) — excluded from link counts
      row({ url: 'https://example.com/', currentStep: LinkCheckStep.COMPLETE }),
      row({ url: 'https://example.com/about', currentStep: LinkCheckStep.HTTP_REQUEST }),
      // Links (external) — counted
      row({ url: 'https://other.com/x', currentStep: LinkCheckStep.COMPLETE }),
      row({ url: 'https://other.com/y', currentStep: LinkCheckStep.HTTP_COMPLETE }),
    ]
    expect(selectLinkStageCounts(state('crawl', seed, results))).toEqual({
      checking: 1,
      screenshots: 0,
      completed: 1,
      total: 2,
    })
  })

  it('still excludes a screenshotting link from completed in crawl mode', () => {
    const seed = 'https://example.com/'
    const results = [
      row({ url: 'https://other.com/x', currentStep: LinkCheckStep.SCREENSHOT_START }),
      row({ url: 'https://other.com/y', currentStep: LinkCheckStep.COMPLETE }),
    ]
    const counts = selectLinkStageCounts(state('crawl', seed, results))
    expect(counts.screenshots).toBe(1)
    expect(counts.completed).toBe(1)
    expect(counts.total).toBe(2)
  })
})
