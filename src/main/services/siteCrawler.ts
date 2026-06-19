import {
  ErrorCategory,
  LinkCheckStep,
  isBroken,
  isWarning,
  type LinkCheckResult,
  type ProgressUpdate,
  type StepUpdate,
} from '../../shared/types'
import { getRandomProfile } from '../utils/browserProfiles'
import {
  buildErrorDetails,
  classifyStatus,
  createRateLimiters,
  extractDomain,
  fetchWithRetry,
  MAX_CRAWL_PAGES,
  MAX_SUBSITEMAPS,
  type RateLimiters,
} from './httpShared'

interface CrawlCheckOptions {
  onProgress: (update: ProgressUpdate) => void
  onResult: (result: LinkCheckResult) => void | Promise<void>
  onStepUpdate?: (step: StepUpdate) => void | Promise<void>
  waitForResume?: () => Promise<void>
  signal: AbortSignal
}

// ── Crawl-only utilities ────────────────────────────────────────────────────

function normaliseUrl(url: string): string {
  try {
    const u = new URL(url)
    // Strip fragment and trailing slash (except root)
    u.hash = ''
    if (u.pathname !== '/' && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.slice(0, -1)
    }
    return u.href
  } catch {
    return url
  }
}

function extractLinks(html: string, baseUrl: string): string[] {
  const links = new Set<string>()
  const regex = /href=["']([^"'#\s][^"'\s]*?)["']/gi
  let match: RegExpExecArray | null
  while ((match = regex.exec(html)) !== null) {
    try {
      const resolved = new URL(match[1], baseUrl).href
      if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
        links.add(normaliseUrl(resolved))
      }
    } catch {
      // skip malformed URLs
    }
  }
  return [...links]
}

function parseSitemapUrls(xml: string): string[] {
  const urls: string[] = []
  const regex = /<loc>\s*([^<\s]+)\s*<\/loc>/gi
  let match: RegExpExecArray | null
  while ((match = regex.exec(xml)) !== null) {
    const u = match[1].trim()
    if (u.startsWith('http://') || u.startsWith('https://')) {
      urls.push(u)
    }
  }
  return urls
}

function isSitemapIndex(xml: string): boolean {
  return xml.includes('<sitemapindex')
}

// ── Fetch helpers ───────────────────────────────────────────────────────────

interface PageFetchResult {
  status: number | null
  statusText: string
  finalUrl: string
  responseTime: number
  html: string | null  // only for text/html responses
  errorCategory?: ErrorCategory
  rawError?: string
}

async function fetchPage(url: string, signal: AbortSignal): Promise<PageFetchResult> {
  const outcome = await fetchWithRetry({ url, signal, headers: getRandomProfile().headers })

  if (!outcome.ok) {
    return {
      status: null,
      statusText: outcome.statusText,
      finalUrl: url,
      responseTime: outcome.responseTime,
      html: null,
      errorCategory: outcome.category,
      rawError: outcome.rawError,
    }
  }

  const { response, finalUrl, responseTime } = outcome
  const { status } = response
  const statusText = response.statusText || String(status)
  const contentType = response.headers.get('content-type') ?? ''

  let html: string | null = null
  if (status >= 200 && status < 300 && contentType.includes('text/html')) {
    html = await response.text()
  }

  return { status, statusText, finalUrl, responseTime, html }
}

function pageResultToLinkResult(
  url: string,
  fetched: PageFetchResult,
  checkedAt: string,
  foundOnPage?: string,
): LinkCheckResult {
  // Network-level errors
  if (fetched.errorCategory) {
    return {
      url,
      status: fetched.status,
      statusText: fetched.statusText,
      responseTime: null,
      errorCategory: fetched.errorCategory,
      errorDetails: buildErrorDetails(fetched.errorCategory, fetched.rawError ?? ''),
      checkedAt,
      foundOnPage,
    }
  }

  const { status, statusText, finalUrl, responseTime } = fetched
  const isRedirected = finalUrl !== url
  const category = classifyStatus(status, isRedirected)
  return {
    url,
    finalUrl: isRedirected ? finalUrl : undefined,
    status,
    statusText,
    responseTime,
    errorCategory: category,
    errorDetails: buildErrorDetails(category, `${status} ${statusText}`),
    checkedAt,
    foundOnPage,
  }
}

function buildHttpCompleteStep(
  url: string,
  checkedAt: string,
  fetched: PageFetchResult,
  foundOnPage?: string,
): StepUpdate {
  if (fetched.errorCategory) {
    return {
      url,
      checkedAt,
      foundOnPage,
      step: LinkCheckStep.HTTP_COMPLETE,
      status: fetched.status ?? undefined,
      statusText: fetched.statusText,
      errorCategory: fetched.errorCategory,
      errorDetails: buildErrorDetails(fetched.errorCategory, fetched.rawError ?? ''),
    }
  }

  return {
    url,
    checkedAt,
    foundOnPage,
    step: LinkCheckStep.HTTP_COMPLETE,
    responseTime: fetched.responseTime,
    status: fetched.status ?? undefined,
    statusText: fetched.statusText,
  }
}

// ── Sitemap discovery ───────────────────────────────────────────────────────

async function discoverSitemapUrls(hostname: string, signal: AbortSignal): Promise<string[]> {
  const candidates = new Set<string>()

  // Check robots.txt for Sitemap: directives
  try {
    const robotsFetch = await fetchPage(`https://${hostname}/robots.txt`, signal)
    if (robotsFetch.html) {
      for (const line of robotsFetch.html.split('\n')) {
        const m = line.match(/^Sitemap:\s*(.+)/i)
        if (m) candidates.add(m[1].trim())
      }
    }
  } catch { /* ignore */ }

  // Always try common sitemap paths
  candidates.add(`https://${hostname}/sitemap.xml`)
  candidates.add(`https://${hostname}/sitemap_index.xml`)

  const discovered: string[] = []
  const processedSitemaps = new Set<string>()

  async function processSitemap(url: string): Promise<void> {
    if (processedSitemaps.has(url)) return
    processedSitemaps.add(url)
    if (signal.aborted) return

    try {
      const result = await fetchPage(url, signal)
      if (!result.html) return

      if (isSitemapIndex(result.html)) {
        // Recursively process sub-sitemaps (first level only)
        const subSitemaps = parseSitemapUrls(result.html)
        for (const sub of subSitemaps.slice(0, MAX_SUBSITEMAPS)) {
          await processSitemap(sub)
        }
      } else {
        const urls = parseSitemapUrls(result.html)
        discovered.push(...urls)
      }
    } catch { /* ignore */ }
  }

  for (const url of candidates) {
    if (signal.aborted) break
    await processSitemap(url)
  }

  // Filter to same hostname only
  return [...new Set(discovered)].filter((u) => {
    try {
      return new URL(u).hostname === hostname
    } catch {
      return false
    }
  })
}

// ── Main crawl function ─────────────────────────────────────────────────────

export async function crawlSite(startUrl: string, options: CrawlCheckOptions): Promise<void> {
  const { onProgress, onResult, onStepUpdate, waitForResume, signal } = options

  let parsedStart: URL
  try {
    parsedStart = new URL(startUrl)
  } catch {
    const result: LinkCheckResult = {
      url: startUrl,
      status: null,
      statusText: 'Invalid URL',
      responseTime: null,
      errorCategory: ErrorCategory.INVALID_URL,
      errorDetails: buildErrorDetails(ErrorCategory.INVALID_URL, 'Cannot parse start URL'),
      checkedAt: new Date().toISOString(),
    }
    onResult(result)
    return
  }

  const startHostname = parsedStart.hostname
  const limiters: RateLimiters = createRateLimiters(signal)

  // Progress state
  let checked = 0
  let brokenCount = 0
  let warningCount = 0
  let pagesCrawled = 0

  // Crawl state
  const crawled = new Set<string>()     // pages whose HTML we've fetched
  const checked_urls = new Set<string>() // URLs we've reported results for
  const crawlQueue: Array<{ url: string; foundOnPage?: string }> = []

  // External links to check after BFS (deduped)
  const externalQueue: Array<{ url: string; foundOnPage: string }> = []

  async function emitResult(result: LinkCheckResult) {
    if (signal.aborted) return
    if (waitForResume) await waitForResume()
    if (signal.aborted) return
    checked++
    if (isBroken(result.errorCategory)) brokenCount++
    else if (isWarning(result.errorCategory)) warningCount++
    await onResult(result)
  }

  function emitProgress(currentUrl: string) {
    if (signal.aborted) return
    // `checked_urls` already holds every distinct URL we've decided to check —
    // internal pages (crawl seeds + discovered) AND external links. Each is
    // added exactly once, so its size is the true discovered total. Do NOT add
    // `externalQueue.length`: those same external links are already in
    // `checked_urls`, so summing the two double-counts them.
    const total = checked_urls.size
    onProgress({
      checked,
      total: Math.max(total, checked),
      brokenCount,
      warningCount,
      currentUrl,
      pagesCrawled,
      pagesDiscovered: crawlQueue.length + crawled.size,
    })
  }

  try {
    // Step 1: Discover sitemap seeds
    const normStart = normaliseUrl(startUrl)
    let sitemapUrls: string[] = []
    if (waitForResume) await waitForResume()
    if (!signal.aborted) {
      sitemapUrls = await discoverSitemapUrls(startHostname, signal)
    }

    if (sitemapUrls.length > 0) {
      // Seed queue with sitemap URLs (already normalised)
      for (const u of sitemapUrls) {
        const norm = normaliseUrl(u)
        if (!checked_urls.has(norm)) {
          checked_urls.add(norm)
          crawlQueue.push({ url: norm })
        }
      }
    } else {
      // No sitemap — start from root
      checked_urls.add(normStart)
      crawlQueue.push({ url: normStart })
    }

    // Step 2: BFS crawl
    while (crawlQueue.length > 0 && !signal.aborted && pagesCrawled < MAX_CRAWL_PAGES) {
      const nextPage = crawlQueue.shift()!
      const { url: pageUrl, foundOnPage } = nextPage
      if (crawled.has(pageUrl)) continue
      if (waitForResume) await waitForResume()
      if (signal.aborted) break
      crawled.add(pageUrl)
      pagesCrawled++
      const checkedAt = new Date().toISOString()

      if (onStepUpdate) {
        await onStepUpdate({
          url: pageUrl,
          checkedAt,
          foundOnPage,
          step: LinkCheckStep.HTTP_REQUEST,
        })
      }

      const fetched = await limiters.forDomain(startHostname).schedule(async () => {
        if (signal.aborted) return null
        return fetchPage(pageUrl, signal)
      })

      if (!fetched || signal.aborted) break

      if (onStepUpdate) {
        await onStepUpdate(buildHttpCompleteStep(pageUrl, checkedAt, fetched, foundOnPage))
      }

      const result = pageResultToLinkResult(pageUrl, fetched, checkedAt, foundOnPage)
      await emitResult(result)
      if (signal.aborted) break
      emitProgress(pageUrl)

      if (!fetched.html) continue

      // Extract links from the page
      const links = extractLinks(fetched.html, fetched.finalUrl || pageUrl)

      for (const link of links) {
        if (checked_urls.has(link)) continue
        checked_urls.add(link)

        try {
          const linkHostname = new URL(link).hostname
          if (linkHostname === startHostname) {
            // Internal — add to crawl queue
            crawlQueue.push({ url: link, foundOnPage: pageUrl })
          } else {
            // External — check status only
            externalQueue.push({ url: link, foundOnPage: pageUrl })
          }
        } catch {
          // skip unparseable URLs
        }
      }
    }

    if (signal.aborted) return

    // Step 3: Check all external links concurrently
    const externalTasks = externalQueue.map(({ url, foundOnPage }) => {
      const domain = extractDomain(url)
      return limiters.forDomain(domain).schedule(async () => {
        if (signal.aborted) return
        const checkedAt = new Date().toISOString()
        if (waitForResume) await waitForResume()
        if (signal.aborted) return

        if (onStepUpdate) {
          await onStepUpdate({
            url,
            checkedAt,
            foundOnPage,
            step: LinkCheckStep.HTTP_REQUEST,
          })
        }

        const fetched = await fetchPage(url, signal)
        if (signal.aborted) return
        if (onStepUpdate) {
          await onStepUpdate(buildHttpCompleteStep(url, checkedAt, fetched, foundOnPage))
        }
        const result = pageResultToLinkResult(url, fetched, checkedAt, foundOnPage)
        await emitResult(result)
        if (signal.aborted) return
        emitProgress(url)
      })
    })

    await Promise.allSettled(externalTasks)
  } finally {
    await limiters.stop()
  }
}
