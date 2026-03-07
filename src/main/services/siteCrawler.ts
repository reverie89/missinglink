import Bottleneck from 'bottleneck'
import {
  ErrorCategory,
  LinkCheckStep,
  isBroken,
  isWarning,
  type ErrorDetails,
  type LinkCheckResult,
  type ProgressUpdate,
  type StepUpdate,
} from '../../shared/types'
import { getRandomProfile } from '../utils/browserProfiles'

const REQUEST_TIMEOUT_MS = 15_000
const RETRY_DELAY_MS = 1_000
const MAX_CRAWL_PAGES = 2000
const GLOBAL_CONCURRENCY = 10
const PER_DOMAIN_CONCURRENCY = 2
const PER_DOMAIN_MIN_TIME = 500

interface CrawlCheckOptions {
  onProgress: (update: ProgressUpdate) => void
  onResult: (result: LinkCheckResult) => void | Promise<void>
  onStepUpdate?: (step: StepUpdate) => void | Promise<void>
  waitForResume?: () => Promise<void>
  signal: AbortSignal
}

// ── Utilities ────────────────────────────────────────────────────────────────

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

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

function buildErrorDetails(category: ErrorCategory, rawError: string): ErrorDetails {
  const map: Record<ErrorCategory, Omit<ErrorDetails, 'specificError' | 'isRetryable'>> = {
    [ErrorCategory.OK]: { description: 'The link is accessible.', suggestedAction: 'No action needed.' },
    [ErrorCategory.REDIRECT]: { description: 'The link redirects successfully to a working page.', suggestedAction: 'Consider updating to the final URL to avoid the redirect.' },
    [ErrorCategory.NOT_FOUND]: { description: 'The page does not exist on the server.', suggestedAction: 'Remove or update this link.' },
    [ErrorCategory.SERVER_ERROR]: { description: 'The server encountered an error while processing the request.', suggestedAction: 'Check again later; contact the site owner if persistent.' },
    [ErrorCategory.NETWORK_ERROR]: { description: 'Could not establish a connection (DNS failure, refused, or SSL error).', suggestedAction: 'Verify the domain is correct and the site is online.' },
    [ErrorCategory.TIMEOUT]: { description: 'The server did not respond within the time limit.', suggestedAction: 'Check again later; the site may be temporarily slow.' },
    [ErrorCategory.REDIRECT_LOOP]: { description: 'The URL creates an infinite redirect chain.', suggestedAction: 'Remove this link; the redirect configuration is broken.' },
    [ErrorCategory.BLOCKED]: { description: 'Access is restricted (authentication required or rate-limited).', suggestedAction: 'The link may work for authenticated users; verify manually.' },
    [ErrorCategory.INVALID_URL]: { description: 'The URL is malformed and cannot be requested.', suggestedAction: 'Fix the URL format.' },
  }
  const entry = map[category]
  const isRetryable = [ErrorCategory.SERVER_ERROR, ErrorCategory.TIMEOUT, ErrorCategory.NETWORK_ERROR].includes(category)
  return { specificError: rawError, description: entry.description, suggestedAction: entry.suggestedAction, isRetryable }
}

// ── Fetch helpers ─────────────────────────────────────────────────────────────

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
  })
}

interface PageFetchResult {
  status: number | null
  statusText: string
  finalUrl: string
  responseTime: number
  html: string | null  // only for text/html responses
  errorCategory?: ErrorCategory
  rawError?: string
}

async function fetchPage(url: string, signal: AbortSignal, retryCount = 0): Promise<PageFetchResult> {
  const start = Date.now()
  const profile = getRandomProfile()

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: profile.headers,
      redirect: 'follow',
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    })
    const finalUrl = response.url || url
    const responseTime = Date.now() - start
    const { status } = response
    const statusText = response.statusText || String(status)
    const contentType = response.headers.get('content-type') ?? ''

    let html: string | null = null
    if (status >= 200 && status < 300 && contentType.includes('text/html')) {
      html = await response.text()
    }

    return { status, statusText, finalUrl, responseTime, html }
  } catch (err: unknown) {
    if (signal.aborted) throw err

    const errName = (err as Error).name
    const errMsg = (err as Error).message
    const responseTime = Date.now() - start

    if (errName === 'TimeoutError' || errName === 'AbortError') {
      if (retryCount < 2) {
        await delay(RETRY_DELAY_MS, signal)
        return fetchPage(url, signal, retryCount + 1)
      }
      return { status: null, statusText: 'Timeout', finalUrl: url, responseTime, html: null, errorCategory: ErrorCategory.TIMEOUT, rawError: 'Request timed out' }
    }
    if (errMsg.includes('ERR_TOO_MANY_REDIRECTS') || errMsg.includes('redirect')) {
      return { status: null, statusText: 'Redirect Loop', finalUrl: url, responseTime, html: null, errorCategory: ErrorCategory.REDIRECT_LOOP, rawError: errMsg }
    }

    if (retryCount === 0) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
      return fetchPage(url, signal, retryCount + 1)
    }

    return { status: null, statusText: 'Network Error', finalUrl: url, responseTime, html: null, errorCategory: ErrorCategory.NETWORK_ERROR, rawError: errMsg }
  }
}

function pageResultToLinkResult(
  url: string,
  fetched: PageFetchResult,
  checkedAt: string,
  foundOnPage?: string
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

  if (status! >= 200 && status! < 300) {
    const category = isRedirected ? ErrorCategory.REDIRECT : ErrorCategory.OK
    return { url, finalUrl: isRedirected ? finalUrl : undefined, status, statusText, responseTime, errorCategory: category, errorDetails: buildErrorDetails(category, `${status} ${statusText}`), checkedAt, foundOnPage }
  }
  if (status === 401 || status === 403 || status === 429) {
    return { url, finalUrl: isRedirected ? finalUrl : undefined, status, statusText, responseTime, errorCategory: ErrorCategory.BLOCKED, errorDetails: buildErrorDetails(ErrorCategory.BLOCKED, `${status} ${statusText}`), checkedAt, foundOnPage }
  }
  if (status! >= 400 && status! < 500) {
    return { url, finalUrl: isRedirected ? finalUrl : undefined, status, statusText, responseTime, errorCategory: ErrorCategory.NOT_FOUND, errorDetails: buildErrorDetails(ErrorCategory.NOT_FOUND, `${status} ${statusText}`), checkedAt, foundOnPage }
  }
  if (status! >= 500) {
    return { url, finalUrl: isRedirected ? finalUrl : undefined, status, statusText, responseTime, errorCategory: ErrorCategory.SERVER_ERROR, errorDetails: buildErrorDetails(ErrorCategory.SERVER_ERROR, `${status} ${statusText}`), checkedAt, foundOnPage }
  }

  const category = isRedirected ? ErrorCategory.REDIRECT : ErrorCategory.OK
  return { url, finalUrl: isRedirected ? finalUrl : undefined, status, statusText, responseTime, errorCategory: category, errorDetails: buildErrorDetails(category, `${status} ${statusText}`), checkedAt, foundOnPage }
}

function buildHttpCompleteStep(
  url: string,
  checkedAt: string,
  fetched: PageFetchResult,
  foundOnPage?: string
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

// ── Sitemap discovery ─────────────────────────────────────────────────────────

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
        for (const sub of subSitemaps.slice(0, 50)) {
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

// ── Main crawl function ───────────────────────────────────────────────────────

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

  // Rate limiting
  const globalLimiter = new Bottleneck({ maxConcurrent: GLOBAL_CONCURRENCY })
  const onAbort = () => {
    void globalLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
  }
  signal.addEventListener('abort', onAbort, { once: true })
  const domainLimiters = new Map<string, Bottleneck>()

  const getDomainLimiter = (domain: string): Bottleneck => {
    if (!domainLimiters.has(domain)) {
      const child = globalLimiter.chain(
        new Bottleneck({ maxConcurrent: PER_DOMAIN_CONCURRENCY, minTime: PER_DOMAIN_MIN_TIME })
      )
      domainLimiters.set(domain, child)
    }
    return domainLimiters.get(domain)!
  }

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
    const total = checked_urls.size + externalQueue.length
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

      const fetched = await getDomainLimiter(startHostname).schedule(async () => {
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
      return getDomainLimiter(domain).schedule(async () => {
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
    signal.removeEventListener('abort', onAbort)
    await globalLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
  }
}
