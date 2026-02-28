import { app, BrowserWindow, Rectangle } from 'electron'
import path from 'path'
import fs from 'fs'
import Jimp from 'jimp'

const SCREENSHOT_WIDTH = 1280
const SCREENSHOT_HEIGHT = 800
const SCREENSHOT_QUALITY = 85
const SCREENSHOT_TIMEOUT_MS = 15_000
const CLEANUP_AGE_DAYS = 30
const CLIP_PADDING = 80
const TARGET_LOOKUP_RETRIES = 12
const TARGET_LOOKUP_INTERVAL_MS = 300

interface CaptureScreenshotResult {
  outputPath: string
  annotationError?: string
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
  // Always use userData to ensure write permissions across platforms.
  return path.join(app.getPath('userData'), 'screenshots')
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
  highlight: Rectangle,
  clip: Rectangle,
): Promise<Buffer> {
  const imgX = Math.max(0, highlight.x - clip.x)
  const imgY = Math.max(0, highlight.y - clip.y)
  const w = highlight.width
  const h = highlight.height

  const image = await Jimp.read(jpegBuffer)
  const red = 0xef4444ff   // #ef4444 fully opaque for border
  const redFill = 0xef444426  // ~15% alpha fill
  const redGlow = 0xef444459  // ~35% alpha glow

  // Outer glow rect (10px outset)
  drawFilledRect(image, Math.max(0, imgX - 10), Math.max(0, imgY - 10), w + 20, h + 20, redGlow)
  // Inner fill
  drawFilledRect(image, imgX, imgY, w, h, redFill)
  // 4px border
  drawBorderRect(image, imgX, imgY, w, h, red, 4)

  // "Broken Link" label background
  const labelY = Math.max(0, imgY - 26)
  drawFilledRect(image, imgX, labelY, 100, 22, red)

  // Text via built-in jimp font — non-fatal: box/border are the critical annotation
  try {
    const font = await Jimp.loadFont(Jimp.FONT_SANS_16_WHITE)
    image.print(font, imgX + 4, labelY + 3, 'Broken Link')
  } catch {
    // label text optional; box and border are already drawn
  }

  return image.getBufferAsync(Jimp.MIME_JPEG)
}

function drawFilledRect(image: Jimp, x: number, y: number, w: number, h: number, color: number): void {
  const { width, height } = image.bitmap
  for (let py = y; py < Math.min(y + h, height); py++) {
    for (let px = x; px < Math.min(x + w, width); px++) {
      // Alpha blend onto existing pixel
      const src = Jimp.intToRGBA(color)
      const dst = Jimp.intToRGBA(image.getPixelColor(px, py))
      const a = src.a / 255
      const blended = Jimp.rgbaToInt(
        Math.round(src.r * a + dst.r * (1 - a)),
        Math.round(src.g * a + dst.g * (1 - a)),
        Math.round(src.b * a + dst.b * (1 - a)),
        255,
      )
      image.setPixelColor(blended, px, py)
    }
  }
}

function drawBorderRect(image: Jimp, x: number, y: number, w: number, h: number, color: number, thickness: number): void {
  const { width, height } = image.bitmap
  for (let t = 0; t < thickness; t++) {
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
  const image = await win.webContents.capturePage(clip)
  if (signal?.aborted) throw createAbortError()
  let buffer = image.toJPEG(SCREENSHOT_QUALITY)
  let annotationError: string | undefined
  if (highlight && clip) {
    try {
      buffer = await annotateHighlight(buffer, highlight, clip)
    } catch (err) {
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
  const win = new BrowserWindow({
    show: false,
    width: SCREENSHOT_WIDTH,
    height: SCREENSHOT_HEIGHT,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      deviceScaleFactor: 1,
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

            return { clip: { x, y, width, height }, highlight, coverage: best.coverage }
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
    return { outputPath, annotationError }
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
 * Delete screenshot files older than CLEANUP_AGE_DAYS.
 * Called on app startup.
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
