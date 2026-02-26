import { parse } from 'csv-parse'
import fs from 'fs'

// Common column header names that likely contain URLs
const URL_HEADERS = ['url', 'link', 'href', 'address', 'uri', 'page', 'website', 'source']

function detectUrlColumn(headers: string[]): number {
  const lower = headers.map((h) => h.toLowerCase().trim())

  // Exact match first
  for (const name of URL_HEADERS) {
    const idx = lower.indexOf(name)
    if (idx !== -1) return idx
  }

  // Partial match fallback
  for (const name of URL_HEADERS) {
    const idx = lower.findIndex((h) => h.includes(name))
    if (idx !== -1) return idx
  }

  // If only one column, assume it contains URLs
  if (headers.length === 1) return 0

  return -1
}

/**
 * Parse a CSV file and extract URLs from the URL column.
 * Returns raw string values — validation is handled by urlValidator.ts.
 */
export async function parseCsvFile(filePath: string): Promise<{
  urls: string[]
  error?: string
}> {
  return new Promise((resolve) => {
    const urls: string[] = []
    let urlColumnIndex = -1
    let headersChecked = false

    const parser = parse({
      skip_empty_lines: true,
      trim: true,
      bom: true, // handle BOM for Windows CSV exports
    })

    parser.on('readable', () => {
      let record: string[]
      while ((record = parser.read()) !== null) {
        if (!headersChecked) {
          headersChecked = true
          urlColumnIndex = detectUrlColumn(record)

          if (urlColumnIndex === -1) {
            // No header row matched — treat row 1 as data, column 0 as URL column
            urlColumnIndex = 0
            const firstVal = record[0]?.trim()
            if (firstVal) urls.push(firstVal)
          }
          // else: this was the header row, skip it
          continue
        }

        const val = record[urlColumnIndex]?.trim()
        if (val) urls.push(val)
      }
    })

    parser.on('error', (err) => {
      resolve({ urls, error: `CSV parse error: ${err.message}` })
    })

    parser.on('end', () => {
      resolve({ urls })
    })

    try {
      const stream = fs.createReadStream(filePath, { encoding: 'utf-8' })
      stream.pipe(parser)
      stream.on('error', (err) => {
        resolve({ urls, error: `File read error: ${err.message}` })
      })
    } catch (err) {
      resolve({ urls, error: `Could not open file: ${(err as Error).message}` })
    }
  })
}
