import { useMemo } from 'react'
import { isBroken, isWarning } from '../../../shared/types'
import type { LinkCheckResult } from '../../../shared/types'
import {
  DIRECT_CHECKS_GROUP_KEY,
  DIRECT_CHECKS_LABEL,
  getResultKey,
  isDirectCheck,
} from '../utils/results'

export type CheckboxState = 'checked' | 'unchecked' | 'indeterminate'

export interface GroupedResult {
  key: string
  title: string
  pageUrl: string | null
  results: LinkCheckResult[]
  brokenCount: number
  warningCount: number
  okCount: number
  latestCheckedAt: number
  checkboxState: CheckboxState
}

/**
 * Group a flat list of results by their `foundOnPage` (collapsing empty/whitespace
 * pages into a single "Direct URL Checks" group), and compute per-group counts,
 * latest-check timestamp, and tri-state checkbox state over `checkedRows`.
 *
 * Extracted from ReportTable so the grouping logic is testable in isolation
 * and the table component is left with rendering concerns only.
 */
export function useRowGrouping(
  filteredResults: LinkCheckResult[],
  checkedRows: Set<string>,
): GroupedResult[] {
  return useMemo<GroupedResult[]>(() => {
    const groups = new Map<
      string,
      { title: string; pageUrl: string | null; results: LinkCheckResult[] }
    >()

    filteredResults.forEach((result) => {
      const page = result.foundOnPage?.trim()
      const key = isDirectCheck(page) ? DIRECT_CHECKS_GROUP_KEY : page!
      const title = isDirectCheck(page) ? DIRECT_CHECKS_LABEL : page!
      const existing = groups.get(key)

      if (existing) {
        existing.results.push(result)
      } else {
        groups.set(key, {
          title,
          pageUrl: isDirectCheck(page) ? null : page!,
          results: [result],
        })
      }
    })

    return Array.from(groups.entries()).map(([key, value]) => {
      let broken = 0
      let warning = 0
      let selected = 0
      let latestCheckedAt = 0

      value.results.forEach((result) => {
        if (isBroken(result.errorCategory)) broken += 1
        if (isWarning(result.errorCategory)) warning += 1
        if (checkedRows.has(getResultKey(result))) selected += 1

        const checkedAtMs = new Date(result.checkedAt).getTime()
        if (checkedAtMs > latestCheckedAt) {
          latestCheckedAt = checkedAtMs
        }
      })

      const checkboxState: CheckboxState =
        selected === 0
          ? 'unchecked'
          : selected === value.results.length
            ? 'checked'
            : 'indeterminate'

      return {
        key,
        title: value.title,
        pageUrl: value.pageUrl,
        results: value.results,
        brokenCount: broken,
        warningCount: warning,
        okCount: value.results.length - broken - warning,
        latestCheckedAt,
        checkboxState,
      }
    })
  }, [checkedRows, filteredResults])
}
