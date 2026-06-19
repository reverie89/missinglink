import { describe, expect, it } from 'vitest'
import { ErrorCategory, type LinkCheckResult, type StepUpdate, LinkCheckStep } from '../../../shared/types'
import {
  applyStepToResults,
  createPartialResultFromStep,
  DIRECT_CHECKS_GROUP_KEY,
  DIRECT_CHECKS_LABEL,
  getResultKey,
  isDirectCheck,
  mergeResult,
  upsertResult,
  withDefaultCompleteStep,
} from './results'

const base = (over: Partial<LinkCheckResult> = {}): LinkCheckResult => ({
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
  ...over,
})

describe('getResultKey', () => {
  it('builds a url:checkedAt key from a result', () => {
    expect(getResultKey(base({ url: 'u', checkedAt: 'c' }))).toBe('u:c')
  })

  it('builds the same key from explicit args', () => {
    expect(getResultKey('u', 'c')).toBe('u:c')
  })
})

describe('mergeResult', () => {
  it('incoming fields win, errorDetails falls back to existing', () => {
    const existing = base({ statusText: 'Old' })
    const incoming = base({ statusText: 'New', errorDetails: undefined }) as LinkCheckResult
    const merged = mergeResult(existing, incoming)
    expect(merged.statusText).toBe('New')
    expect(merged.errorDetails).toBe(existing.errorDetails)
  })
})

describe('upsertResult', () => {
  it('appends when no match', () => {
    const out = upsertResult([base()], base({ url: 'other', checkedAt: 'x' }))
    expect(out).toHaveLength(2)
  })

  it('merges into the matching row by url + checkedAt', () => {
    const out = upsertResult([base()], base({ statusText: 'Updated' }))
    expect(out).toHaveLength(1)
    expect(out[0].statusText).toBe('Updated')
  })
})

describe('applyStepToResults', () => {
  it('returns the array unchanged when the step has no checkedAt', () => {
    const results = [base()]
    const step: StepUpdate = { url: 'u', step: LinkCheckStep.HTTP_REQUEST }
    expect(applyStepToResults(results, step)).toBe(results)
  })

  it('patches the matching row', () => {
    const step: StepUpdate = {
      url: base().url,
      checkedAt: base().checkedAt,
      step: LinkCheckStep.HTTP_COMPLETE,
      status: 404,
      statusText: 'Not Found',
    }
    const out = applyStepToResults([base()], step)
    expect(out[0].status).toBe(404)
    expect(out[0].currentStep).toBe(LinkCheckStep.HTTP_COMPLETE)
  })

  it('inserts a partial when no row matches yet', () => {
    const step: StepUpdate = {
      url: 'https://new.example.com',
      checkedAt: '2026-02-02T00:00:00.000Z',
      step: LinkCheckStep.HTTP_REQUEST,
    }
    const out = applyStepToResults([base()], step)
    expect(out).toHaveLength(2)
    expect(out[1].url).toBe('https://new.example.com')
  })
})

describe('createPartialResultFromStep', () => {
  it('defaults pending values from a bare request step', () => {
    const partial = createPartialResultFromStep({
      url: 'u',
      checkedAt: 'c',
      step: LinkCheckStep.HTTP_REQUEST,
    })
    expect(partial.status).toBeNull()
    expect(partial.statusText).toBe('Processing')
    expect(partial.errorCategory).toBe(ErrorCategory.OK)
    expect(partial.errorDetails.specificError).toBe('In progress')
  })
})

describe('withDefaultCompleteStep', () => {
  it('defaults currentStep to COMPLETE', () => {
    expect(withDefaultCompleteStep(base()).currentStep).toBe(LinkCheckStep.COMPLETE)
  })

  it('preserves an explicit currentStep', () => {
    expect(withDefaultCompleteStep(base({ currentStep: LinkCheckStep.HTTP_COMPLETE })).currentStep).toBe(
      LinkCheckStep.HTTP_COMPLETE,
    )
  })
})

describe('direct-checks helpers', () => {
  it('flags empty/whitespace pages as direct checks', () => {
    expect(isDirectCheck(undefined)).toBe(true)
    expect(isDirectCheck('')).toBe(true)
    expect(isDirectCheck('   ')).toBe(true)
    expect(isDirectCheck('https://page.example')).toBe(false)
  })

  it('exports stable sentinel key + label', () => {
    expect(DIRECT_CHECKS_GROUP_KEY).toBe('__direct_url_checks__')
    expect(DIRECT_CHECKS_LABEL).toBe('Direct URL Checks')
  })
})
