import { app, BrowserWindow, Rectangle } from 'electron'
import path from 'path'
import fs from 'fs'
import type { ScreenshotHighlight } from '../../shared/types'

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
  highlight?: ScreenshotHighlight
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

async function writeCapture(win: BrowserWindow, outputPath: string, clip?: Rectangle, signal?: AbortSignal): Promise<void> {
  const image = await win.webContents.capturePage(clip)
  if (signal?.aborted) throw createAbortError()
  fs.writeFileSync(outputPath, image.toJPEG(SCREENSHOT_QUALITY))
}

function projectHighlight(
  highlight: Rectangle | undefined,
  captureRect: Rectangle | undefined,
): ScreenshotHighlight | undefined {
  if (!highlight) return undefined

  const baseX = captureRect?.x ?? 0
  const baseY = captureRect?.y ?? 0
  const frameW = captureRect?.width ?? SCREENSHOT_WIDTH
  const frameH = captureRect?.height ?? SCREENSHOT_HEIGHT

  const x = Math.max(0, highlight.x - baseX)
  const y = Math.max(0, highlight.y - baseY)
  const width = Math.max(1, Math.min(highlight.width, frameW - x))
  const height = Math.max(1, Math.min(highlight.height, frameH - y))

  return { x, y, width, height }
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

    // Inject a visual annotation overlay matching the UI so the saved image includes it.
    if (clip && highlightViewport) {
      try {
        const { x: hx, y: hy, width: hw, height: hh } = highlightViewport
        const boxCss = `position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;left:${hx}px;top:${hy}px;width:${hw}px;height:${hh}px;border:4px solid #ef4444;box-shadow:0 0 0 10px rgba(239,68,68,0.35);background:rgba(239,68,68,0.14);border-radius:6px`
        const lblCss = `position:absolute;top:-30px;left:0;background:#ef4444;color:#fff;font:700 12px/1.2 sans-serif;padding:2px 8px;border-radius:4px;white-space:nowrap;letter-spacing:.02em`
        await win.webContents.executeJavaScript(
          `(function(){var ov=document.createElement('div');ov.style.cssText=${JSON.stringify(boxCss)};var lb=document.createElement('div');lb.textContent='Broken Link';lb.style.cssText=${JSON.stringify(lblCss)};ov.appendChild(lb);document.documentElement.appendChild(ov);return new Promise(function(r){setTimeout(r,50)})})()`
        )
      } catch {
        // overlay injection failed; proceed with unannotated screenshot
      }
    }

    throwIfAborted(signal)
    let usedClip = clip
    try {
      await writeCapture(win, outputPath, clip, signal)
    } catch (err) {
      if (signal?.aborted || (err as Error).name === 'AbortError') {
        throw createAbortError()
      }
      // Retry without clip when clipped capture fails or first paint wasn't ready.
      usedClip = undefined
      throwIfAborted(signal)
      await writeCapture(win, outputPath, undefined, signal)
    }

    throwIfAborted(signal)
    const highlight = projectHighlight(highlightViewport, usedClip)
    return { outputPath, highlight }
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
