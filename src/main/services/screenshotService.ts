import { app, BrowserWindow, Rectangle } from 'electron'
import path from 'path'
import fs from 'fs'
import { Jimp, intToRGBA, rgbaToInt, loadFont, type JimpInstance } from 'jimp'
import { SANS_16_WHITE } from 'jimp/fonts'

const SCREENSHOT_WIDTH = 1280
const SCREENSHOT_HEIGHT = 800
const SCREENSHOT_QUALITY = 85
const SCREENSHOT_TIMEOUT_MS = 15_000
const CLEANUP_AGE_DAYS = 30
const CLIP_PADDING = 80
const TARGET_LOOKUP_RETRIES = 12
const TARGET_LOOKUP_INTERVAL_MS = 300
let resolvedPackagedScreenshotsDir: string | null = null

interface CaptureScreenshotResult {
  outputPath: string
  annotationError?: string
  targetElementHtml?: string
}

const activeScreenshotWindows = new Set<BrowserWindow>()

function createAbortError(): Error {
  const err = new Error('Screenshot capture aborted')
  err.name = 'AbortError'
  return err
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError()
  }
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(createAbortError())
    }

    if (!signal) return
    if (signal.aborted) {
      clearTimeout(timer)
      reject(createAbortError())
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export function getScreenshotsDir(): string {
  if (!app.isPackaged) {
    return path.join(app.getAppPath(), 'screenshots')
  }

  if (resolvedPackagedScreenshotsDir) {
    return resolvedPackagedScreenshotsDir
  }

  const preferredDir = path.join(path.dirname(process.execPath), 'screenshots')
  if (ensureDirectoryWritable(preferredDir)) {
    resolvedPackagedScreenshotsDir = preferredDir
    return preferredDir
  }

  const fallbackDir = path.join(app.getPath('userData'), 'screenshots')
  if (ensureDirectoryWritable(fallbackDir)) {
    console.warn('[screenshotService] EXE screenshots directory is not writable, falling back to userData.', {
      execPath: process.execPath,
      preferredDir,
      fallbackDir,
    })
    resolvedPackagedScreenshotsDir = fallbackDir
    return fallbackDir
  }

  console.warn('[screenshotService] Neither EXE nor userData screenshots directory is writable.', {
    execPath: process.execPath,
    preferredDir,
    fallbackDir,
  })
  resolvedPackagedScreenshotsDir = fallbackDir
  return fallbackDir
}

function ensureDirectoryWritable(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true })
    const probePath = path.join(dirPath, `.write-test-${process.pid}-${Date.now()}`)
    fs.writeFileSync(probePath, 'ok')
    fs.unlinkSync(probePath)
    return true
  } catch {
    return false
  }
}

/**
 * Extracts the HTML of a specific broken link element from a page's HTML content.
 * This is done server-side before any browser operations to prevent data contamination.
 */
async function extractTargetElementHtml(pageUrl: string, targetUrl: string, signal?: AbortSignal): Promise<string | null> {
  try {
    // Fetch the page HTML
    const response = await fetch(pageUrl, { signal })
    const html = await response.text()
    
    // Enhanced URL normalization for better matching
    const normalizeUrl = (url: string, baseUrl: string): string => {
      try {
        const u = new URL(url, baseUrl)
        // Remove hash fragment
        u.hash = ''
        // Remove trailing slash except for root
        if (u.pathname !== '/' && u.pathname.endsWith('/')) {
          u.pathname = u.pathname.slice(0, -1)
        }
        // Normalize query parameters order (simple alphabetical sort)
        if (u.search) {
          const params = new URLSearchParams(u.search)
          const sortedParams = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b))
          u.search = sortedParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
        }
        return u.href.toLowerCase()
      } catch {
        return url.toLowerCase().trim()
      }
    }
    
    // Normalize URLs for comparison
    const normalizedTargetUrl = normalizeUrl(targetUrl, targetUrl)
    const normalizedPageUrl = normalizeUrl(pageUrl, pageUrl)
    
    // Enhanced regex to handle various HTML formatting styles
    // This pattern is more flexible with spacing, quotes, and attributes
    const anchorRegex = /<a\s+([^>]*?)href\s*=\s*["']([^"'#\s][^"']*)["']([^>]*?)>([^<]*(?:<(?!\/a>)[^<]*)*)<\/a>/gi
    let match: RegExpExecArray | null
    let bestMatch: string | null = null
    let bestMatchScore = 0
    
    while ((match = anchorRegex.exec(html)) !== null) {
      const fullElement = match[0]
      const href = match[2]
      
      // Normalize the href from the HTML
      const normalizedHref = normalizeUrl(href, pageUrl)
      
      // Calculate match score based on different criteria
      let matchScore = 0
      
      // Primary exact URL match
      if (normalizedHref === normalizedTargetUrl) {
        matchScore = 100
      }
      // Secondary match against page URL (for relative links)
      else if (normalizedHref === normalizedPageUrl) {
        matchScore = 50
      }
      // Tertiary partial URL match (contains the target path)
      else if (normalizedTargetUrl.includes(normalizedHref) || normalizedHref.includes(normalizedTargetUrl)) {
        matchScore = 25
      }
      
      // If we have a match, check if it's better than previous matches
      if (matchScore > bestMatchScore) {
        bestMatch = fullElement
        bestMatchScore = matchScore
        
        // If we have an exact match, we can stop searching
        if (matchScore === 100) {
          break
        }
      }
    }
    
    return bestMatch
  } catch (err) {
    console.warn('Failed to extract target element HTML:', err)
    return null
  }
}

async function loadWithTimeout(win: BrowserWindow, targetUrl: string, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  await Promise.race([
    win.loadURL(targetUrl).then(() => undefined).catch(() => undefined),
    wait(SCREENSHOT_TIMEOUT_MS, signal),
  ])
  throwIfAborted(signal)
}

function normalizeClip(raw: unknown): Rectangle | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const candidate = raw as { x?: number; y?: number; width?: number; height?: number }
  const x = Math.max(0, Math.floor(candidate.x ?? 0))
  const y = Math.max(0, Math.floor(candidate.y ?? 0))
  const width = Math.max(0, Math.floor(candidate.width ?? 0))
  const height = Math.max(0, Math.floor(candidate.height ?? 0))
  if (!width || !height) return undefined
  return { x, y, width, height }
}

async function annotateHighlight(
  jpegBuffer: Buffer,
  imgX: number,
  imgY: number,
  w: number,
  h: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  throwIfAborted(signal)
  const image = await Jimp.read(jpegBuffer)
  const red = 0xef4444ff   // #ef4444 fully opaque for border
  const redFill = 0xef444426  // ~15% alpha fill
  const redGlow = 0xef444459  // ~35% alpha glow

  // Outer glow rect (10px outset left/right/bottom only; no upward bleed)
  drawFilledRect(image, Math.max(0, imgX - 10), imgY, w + 20, h + 10, redGlow, signal)
  // Inner fill
  drawFilledRect(image, imgX, imgY, w, h, redFill, signal)
  // 4px border
  drawBorderRect(image, imgX, imgY, w, h, red, 4, signal)

  // "Broken Link" label background — anchored to top of highlight box
  const labelY = imgY
  drawFilledRect(image, imgX, labelY - 19, 100, 22, red, signal)

  // Text via built-in jimp font — non-fatal: box/border are the critical annotation
  try {
    const font = await loadFont(SANS_16_WHITE)
    image.print({ font, x: imgX + 4, y: labelY - 20, text: 'Broken Link' })
  } catch {
    // label text optional; box and border are already drawn
  }

  return image.getBuffer('image/jpeg')
}

function drawFilledRect(
  image: JimpInstance,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  signal?: AbortSignal
): void {
  const { width, height } = image.bitmap
  for (let py = y; py < Math.min(y + h, height); py++) {
    if (py % 8 === 0) throwIfAborted(signal)
    for (let px = x; px < Math.min(x + w, width); px++) {
      // Alpha blend onto existing pixel
      const src = intToRGBA(color)
      const dst = intToRGBA(image.getPixelColor(px, py))
      const a = src.a / 255
      const blended = rgbaToInt(
        Math.round(src.r * a + dst.r * (1 - a)),
        Math.round(src.g * a + dst.g * (1 - a)),
        Math.round(src.b * a + dst.b * (1 - a)),
        255,
      )
      image.setPixelColor(blended, px, py)
    }
  }
}

function drawBorderRect(
  image: JimpInstance,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  thickness: number,
  signal?: AbortSignal
): void {
  const { width, height } = image.bitmap
  for (let t = 0; t < thickness; t++) {
    throwIfAborted(signal)
    for (let px = x; px < Math.min(x + w, width); px++) {
      if (y + t < height) image.setPixelColor(color, px, y + t)
      if (y + h - 1 - t >= 0 && y + h - 1 - t < height) image.setPixelColor(color, px, y + h - 1 - t)
    }
    for (let py = y; py < Math.min(y + h, height); py++) {
      if (x + t < width) image.setPixelColor(color, x + t, py)
      if (x + w - 1 - t >= 0 && x + w - 1 - t < width) image.setPixelColor(color, x + w - 1 - t, py)
    }
  }
}

async function writeCapture(
  win: BrowserWindow,
  outputPath: string,
  clip?: Rectangle,
  highlight?: Rectangle,
  signal?: AbortSignal,
): Promise<{ annotationError?: string }> {
  const nativeImg = await win.webContents.capturePage(clip)
  if (signal?.aborted) throw createAbortError()

  // Scan raw BGRA bitmap for the magenta (#FF00FF) and cyan (#00FFFF) markers injected by JS before capture.
  // Must happen before toJPEG() — JPEG DCT compression would corrupt single-pixel colors.
  let foundImgX = -1
  let foundImgY = -1
  let foundBrX = -1
  let foundBrY = -1
  if (highlight && clip) {
    const raw = nativeImg.toBitmap()  // BGRA, stride = width * 4
    const { width: imgW, height: imgH } = nativeImg.getSize()
    
    // Find magenta marker (top-left) - BGRA layout: [B, G, R, A] — magenta = B≈255, G≈0, R≈255
    outerMagenta: for (let py = 0; py < imgH; py++) {
      if (py % 16 === 0 && signal?.aborted) throw createAbortError()
      for (let px = 0; px < imgW; px++) {
        const i = (py * imgW + px) * 4
        if (raw[i] > 200 && raw[i + 1] < 30 && raw[i + 2] > 200) {
          foundImgX = px
          foundImgY = py
          break outerMagenta
        }
      }
    }
    
    // Find cyan marker (bottom-right) - BGRA layout: [B, G, R, A] — cyan = B≈255, G≈255, R≈0
    outerCyan: for (let py = 0; py < imgH; py++) {
      if (py % 16 === 0 && signal?.aborted) throw createAbortError()
      for (let px = 0; px < imgW; px++) {
        const i = (py * imgW + px) * 4
        if (raw[i] > 200 && raw[i + 1] > 200 && raw[i + 2] < 30) {
          foundBrX = px
          foundBrY = py
          break outerCyan
        }
      }
    }
  }

  let buffer = nativeImg.toJPEG(SCREENSHOT_QUALITY)
  let annotationError: string | undefined
  if (highlight && clip) {
    // Use dual markers for precise positioning and dimensions when both are found
    let imgX = foundImgX >= 0 ? foundImgX : Math.max(0, highlight.x - clip.x)
    let imgY = foundImgY >= 0 ? foundImgY : Math.max(0, highlight.y - clip.y)
    let w = highlight.width
    let h = highlight.height
    
    // If both markers found, use them for precise dimensions
    if (foundImgX >= 0 && foundImgY >= 0 && foundBrX >= 0 && foundBrY >= 0) {
      // Calculate width and height from marker positions
      const markerWidth = Math.max(1, foundBrX - foundImgX + 4)
      const markerHeight = Math.max(1, foundBrY - foundImgY + 4)
      
      // Use marker dimensions if they're reasonable (not too small or too large compared to highlight)
      const reasonableWidth = markerWidth > 0 && markerWidth <= highlight.width * 1.5
      const reasonableHeight = markerHeight > 0 && markerHeight <= highlight.height * 1.5
      
      if (reasonableWidth && reasonableHeight) {
        w = markerWidth
        h = markerHeight
      }
    }
    
    try {
      buffer = await annotateHighlight(buffer, imgX, imgY, w, h, signal)
    } catch (err) {
      if (signal?.aborted || (err as Error).name === 'AbortError') {
        throw createAbortError()
      }
      annotationError = (err as Error).message ?? String(err)
    }
  }
  fs.writeFileSync(outputPath, buffer)
  return { annotationError }
}

/**
 * Captures a screenshot of `pageUrl`, clipped to the area around the `<a>`
 * element linking to `brokenLinkUrl` (with padding). Falls back to a full
 * viewport screenshot when the element cannot be located.
 *
 * @param pageUrl       The page to navigate to and screenshot.
 * @param filename      Base filename (without extension) for the saved image.
 * @param brokenLinkUrl Optional — the broken href to locate on the page.
 */
export async function captureScreenshot(
  pageUrl: string,
  filename: string,
  brokenLinkUrl?: string,
  signal?: AbortSignal,
): Promise<CaptureScreenshotResult> {
  throwIfAborted(signal)
  const screenshotsDir = getScreenshotsDir()
  fs.mkdirSync(screenshotsDir, { recursive: true })

  const outputPath = path.join(screenshotsDir, `${filename}.jpg`)
  
  // STEP 1: Extract HTML BEFORE browser operations to prevent data contamination
  let targetElementHtml = ''
  if (brokenLinkUrl) {
    try {
      const extractedHtml = await extractTargetElementHtml(pageUrl, brokenLinkUrl, signal)
      if (extractedHtml) {
        targetElementHtml = extractedHtml
      }
    } catch (err) {
      console.warn('Failed to extract target element HTML:', err)
    }
  }
  
  // Create a visible window for user observation
  const win = new BrowserWindow({
    show: false,
    width: SCREENSHOT_WIDTH,
    height: SCREENSHOT_HEIGHT,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#111827',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
    },
  })
  
  activeScreenshotWindows.add(win)
  win.once('closed', () => activeScreenshotWindows.delete(win))

  const onAbort = () => {
    if (!win.isDestroyed()) {
      win.destroy()
    }
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    await loadWithTimeout(win, pageUrl, signal)
    throwIfAborted(signal)

    // Pause any embedded video/audio so it can't play or make sound during capture.
    await win.webContents
      .executeJavaScript(
        `Array.from(document.querySelectorAll('video, audio')).forEach(m => {
           try { m.pause(); m.muted = true; m.autoplay = false; } catch {}
         })`,
        true,
      )
      .catch(() => {})

    // Try to clip around the broken link and return its highlight box for UI overlay.
    let clip: Rectangle | undefined
    let highlightViewport: Rectangle | undefined
    if (brokenLinkUrl && brokenLinkUrl !== pageUrl) {
      try {
        const targetUrl = new URL(brokenLinkUrl, pageUrl)
        const targetPathWithSearch = `${targetUrl.pathname}${targetUrl.search}`
        for (let attempt = 0; attempt < TARGET_LOOKUP_RETRIES; attempt++) {
          const targetInfo = await win.webContents.executeJavaScript(
            `(async () => {
            const targetHref = ${JSON.stringify(brokenLinkUrl)}
            const targetPathWithSearch = ${JSON.stringify(targetPathWithSearch)}
            const padding = ${CLIP_PADDING}
            const viewportWidth = ${SCREENSHOT_WIDTH}
            const viewportHeight = ${SCREENSHOT_HEIGHT}
            const anchors = Array.from(document.querySelectorAll('a[href]'))

            const normalizeHref = (raw) => {
              try {
                const u = new URL(raw, window.location.href)
                u.hash = ''
                if (u.pathname !== '/' && u.pathname.endsWith('/')) {
                  u.pathname = u.pathname.slice(0, -1)
                }
                return decodeURIComponent(u.href).toLowerCase()
              } catch {
                return decodeURIComponent(String(raw ?? '')).toLowerCase()
              }
            }

            const targetNormalized = normalizeHref(targetHref)
            const slugSource = (targetPathWithSearch || '').split('?')[0].split('/').filter(Boolean).pop() || ''
            const slugTokens = slugSource
              .toLowerCase()
              .split(/[^a-z0-9]+/)
              .filter((t) => t.length >= 3)

            const matchesTarget = (a) => {
              const raw = a.getAttribute('href') ?? ''
              if (normalizeHref(raw) === targetNormalized || normalizeHref(a.href) === targetNormalized) {
                return true
              }
              if (!targetPathWithSearch) return false
              try {
                const resolved = new URL(raw, window.location.href)
                const pathWithSearch = resolved.pathname + resolved.search
                return pathWithSearch === targetPathWithSearch
              } catch {
                return false
              }
            }

            const candidates = anchors.filter(matchesTarget)
            if (candidates.length === 0) return null

            const isVisibleElement = (el) => {
              let current = el
              while (current && current !== document.body) {
                const style = window.getComputedStyle(current)
                if (
                  style.display === 'none' ||
                  style.visibility === 'hidden' ||
                  style.visibility === 'collapse' ||
                  Number(style.opacity) === 0
                ) {
                  return false
                }
                current = current.parentElement
              }
              return true
            }

            const rectVisibleArea = (rect) => {
              const visibleW = Math.max(0, Math.min(viewportWidth, rect.right) - Math.max(0, rect.left))
              const visibleH = Math.max(0, Math.min(viewportHeight, rect.bottom) - Math.max(0, rect.top))
              return visibleW * visibleH
            }

            const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
            const settleLayout = async () => {
              await nextFrame()
              await nextFrame()
            }
            const scrollIntoViewNow = async (el) => {
              const html = document.documentElement
              const body = document.body
              const prevHtml = html.style.scrollBehavior
              const prevBody = body ? body.style.scrollBehavior : ''
              html.style.scrollBehavior = 'auto'
              if (body) body.style.scrollBehavior = 'auto'
              el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' })
              await settleLayout()
              await new Promise((resolve) => setTimeout(resolve, 50))
              if (body) body.style.scrollBehavior = prevBody
              html.style.scrollBehavior = prevHtml
            }

            const scoreCandidate = (a, rect) => {
              if (rect.width <= 0 || rect.height <= 0) return Number.NEGATIVE_INFINITY
              if (!isVisibleElement(a)) return Number.NEGATIVE_INFINITY

              const fullArea = rect.width * rect.height
              const visibleArea = rectVisibleArea(rect)
              if (visibleArea <= 0) return Number.NEGATIVE_INFINITY

              const visibleRatio = fullArea > 0 ? visibleArea / fullArea : 0
              const text = (a.innerText || a.textContent || '').replace(/\\s+/g, ' ').trim()
              const textLower = text.toLowerCase()
              const textScore = Math.min(500, text.length * 8)
              const areaScore = Math.min(500, visibleArea / 8)
              const visibilityScore = Math.min(1000, visibleRatio * 1000)
              const tokenHits = slugTokens.length
                ? slugTokens.reduce((count, token) => (textLower.includes(token) ? count + 1 : count), 0)
                : 0
              const tokenScore = slugTokens.length ? (tokenHits / slugTokens.length) * 1800 : 0
              const inMain = !!a.closest('main, article, [role="main"], #main, #content, .main-content, .content')
              const inNavLike = !!a.closest('header, nav, footer, [role="navigation"], .breadcrumb')
              return (
                (inMain ? 1000 : 0) +
                textScore +
                areaScore +
                visibilityScore +
                tokenScore -
                (inNavLike ? 600 : 0)
              )
            }

            const candidateCoverage = (textLower) => {
              if (!slugTokens.length) return 1
              const tokenHits = slugTokens.reduce((count, token) => (textLower.includes(token) ? count + 1 : count), 0)
              return tokenHits / slugTokens.length
            }

            const inspectCandidate = async (a) => {
              await scrollIntoViewNow(a)
              const rect = a.getBoundingClientRect()
              const text = (a.innerText || a.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase()
              const score = scoreCandidate(a, rect)
              if (!Number.isFinite(score)) return null
              return { link: a, rect, score, coverage: candidateCoverage(text) }
            }

            let best = null
            for (const candidate of candidates) {
              const inspected = await inspectCandidate(candidate)
              if (!inspected) continue
              if (!best || inspected.score > best.score) {
                best = inspected
              }
            }

            if (!best) return null
            if (slugTokens.length >= 2 && best.coverage < 0.67) return null

            await scrollIntoViewNow(best.link)
            const rect = best.link.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return null

            const highlight = {
              x: Math.max(0, Math.floor(rect.x - 6)),
              y: Math.max(0, Math.floor(rect.y - 6)),
              width: Math.max(24, Math.floor(rect.width + 12)),
              height: Math.max(24, Math.floor(rect.height + 12)),
            }

            const x = Math.max(0, rect.x - padding)
            const y = Math.max(0, rect.y - padding)
            const maxWidth = Math.max(0, viewportWidth - x)
            const maxHeight = Math.max(0, viewportHeight - y)

            const width = Math.min(maxWidth, rect.width + padding * 2)
            const height = Math.min(maxHeight, Math.min(420, rect.height + padding * 2))
            if (width <= 0 || height <= 0) return null

            // Inject magenta 4×4 marker at the element's top-left (position:fixed so no
            // layout shift). capturePage will capture it as ground-truth pixel coordinates.
            document.getElementById('__ml_marker__')?.remove()
            const __m = document.createElement('div')
            __m.id = '__ml_marker__'
            __m.style.cssText = 'position:fixed;left:' + Math.floor(rect.x) + 'px;top:' + Math.floor(rect.y) + 'px;width:4px;height:4px;background:#FF00FF;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:none;box-sizing:content-box'
            document.documentElement.appendChild(__m)

            // Inject cyan 4×4 marker at the element's bottom-right to determine dimensions.
            document.getElementById('__ml_marker_br__')?.remove()
            const __br = document.createElement('div')
            __br.id = '__ml_marker_br__'
            __br.style.cssText = 'position:fixed;left:' + Math.floor(rect.x + rect.width) + 'px;top:' + Math.floor(rect.y + rect.height) + 'px;width:4px;height:4px;background:#00FFFF;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:none;box-sizing:content-box'
            document.documentElement.appendChild(__br)
            await settleLayout()

            return { 
              clip: { x, y, width, height }, 
              highlight, 
              coverage: best.coverage,
              targetElementHtml: best.link.outerHTML
            }
          })()`,
            true
          )

          const candidate = targetInfo as { clip?: unknown; highlight?: unknown } | null
          clip = normalizeClip(candidate?.clip)
          highlightViewport = normalizeClip(candidate?.highlight)
          if (clip && highlightViewport) break
          await wait(TARGET_LOOKUP_INTERVAL_MS, signal)
        }
      } catch {
        // If link targeting fails, fall back to full viewport screenshot.
      }
    }

    throwIfAborted(signal)

    let annotationError: string | undefined
    try {
      ;({ annotationError } = await writeCapture(win, outputPath, clip, highlightViewport, signal))
    } catch (err) {
      if (signal?.aborted || (err as Error).name === 'AbortError') {
        throw createAbortError()
      }
      // Retry without clip when clipped capture fails or first paint wasn't ready.
      throwIfAborted(signal)
      ;({ annotationError } = await writeCapture(win, outputPath, undefined, undefined, signal))
    }

    throwIfAborted(signal)
    return { outputPath, annotationError, targetElementHtml }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    if (!win.isDestroyed()) {
      win.destroy()
    }
    if (signal?.aborted) {
      try { fs.unlinkSync(outputPath) } catch {}
    }
  }
}

export async function closeBrowser(): Promise<void> {
  for (const win of activeScreenshotWindows) {
    if (!win.isDestroyed()) {
      win.destroy()
    }
  }
  activeScreenshotWindows.clear()
}

/**
 * Delete all screenshot files.
 * Called on app startup and when Clear button is used.
 */
export function clearAllScreenshots(): void {
  const screenshotsDir = getScreenshotsDir()
  if (!fs.existsSync(screenshotsDir)) return

  for (const file of fs.readdirSync(screenshotsDir)) {
    const filePath = path.join(screenshotsDir, file)
    try {
      fs.unlinkSync(filePath)
    } catch {
      // ignore files we can't delete
    }
  }
}

/**
 * Delete screenshot files older than CLEANUP_AGE_DAYS.
 * Called on app startup (legacy function for backward compatibility).
 */
export function cleanupOldScreenshots(): void {
  const screenshotsDir = getScreenshotsDir()
  if (!fs.existsSync(screenshotsDir)) return

  const cutoff = Date.now() - CLEANUP_AGE_DAYS * 24 * 60 * 60 * 1000

  for (const file of fs.readdirSync(screenshotsDir)) {
    const filePath = path.join(screenshotsDir, file)
    try {
      const stat = fs.statSync(filePath)
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(filePath)
      }
    } catch {
      // ignore files we can't stat or delete
    }
  }
}
