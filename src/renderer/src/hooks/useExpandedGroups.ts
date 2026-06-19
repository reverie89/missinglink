import { useEffect, useMemo, useState } from 'react'

/**
 * Tracks which row-groups are expanded in the results table, plus expand/collapse
 * helpers. Also prunes keys for groups that no longer exist (e.g. after filtering
 * removes every row in a group).
 *
 * Extracted from ReportTable so the table component doesn't own this state machine.
 */
export function useExpandedGroups(validKeys: string[]) {
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())

  // Drop expanded keys whose group no longer exists (filtered out, cleared, etc.).
  useEffect(() => {
    const validKeySet = new Set(validKeys)
    setExpandedGroups((prev) => {
      let changed = false
      const next = new Set<string>()
      prev.forEach((key) => {
        if (validKeySet.has(key)) {
          next.add(key)
        } else {
          changed = true
        }
      })
      return changed ? next : prev
    })
  }, [validKeys])

  const toggleGroup = useMemo(
    () => (key: string) => {
      setExpandedGroups((prev) => {
        const next = new Set(prev)
        if (next.has(key)) {
          next.delete(key)
        } else {
          next.add(key)
        }
        return next
      })
    },
    [],
  )

  const expandAll = useMemo(
    () => () => setExpandedGroups(new Set(validKeys)),
    [validKeys],
  )

  const collapseAll = useMemo(() => () => setExpandedGroups(new Set()), [])

  return { expandedGroups, toggleGroup, expandAll, collapseAll }
}
