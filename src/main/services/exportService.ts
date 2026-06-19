import fs from 'fs'
import path from 'path'
import type { LinkCheckResult } from '../../shared/types'
import { isBroken, isWarning } from '../../shared/types'

function csvEscape(value: string | number | null | undefined): string {
  const str = value == null ? '' : String(value)
  // Wrap in quotes if the field contains comma, quote, or newline
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"'
  }
  return str
}

function categoryLabel(result: LinkCheckResult): string {
  if (isBroken(result.errorCategory)) return 'Broken'
  if (isWarning(result.errorCategory)) return 'Warning'
  return 'OK'
}

function screenshotFilename(result: LinkCheckResult): string {
  if (!result.screenshotPath) return ''
  return path.basename(result.screenshotPath)
}

export async function exportToCsv(
  results: LinkCheckResult[],
  outputPath: string,
): Promise<void> {
  const headers = [
    'S/N',
    'Crawled URL',
    'Checked URL',
    'Status Code',
    'Category',
    'Response Time (ms)',
    'Response Status Code',
    'Suggested Action',
    'Target Element HTML',
    'Screenshot File',
    'Checked At',
  ]

  const rows: string[] = [headers.map(csvEscape).join(',')]

  for (const r of results) {
    const row = [
      r.sn ?? '',
      r.foundOnPage ?? '',
      r.url,
      r.status ?? '',
      categoryLabel(r),
      r.responseTime ?? '',
      r.errorDetails.specificError,
      r.errorDetails.suggestedAction,
      r.targetElementHtml ?? '',
      screenshotFilename(r),
      r.checkedAt,
    ]
    rows.push(row.map(csvEscape).join(','))
  }

  // UTF-8 BOM for Excel compatibility on Windows
  const bom = '\uFEFF'
  fs.writeFileSync(outputPath, bom + rows.join('\r\n'), 'utf8')
}
