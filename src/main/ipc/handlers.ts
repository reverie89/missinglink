import { ipcMain, dialog, BrowserWindow, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import { IpcChannels } from '../../shared/ipc-channels'
import { isBroken } from '../../shared/types'
import type { LinkCheckResult } from '../../shared/types'
import { checkLinks } from '../services/linkChecker'
import { crawlSite } from '../services/siteCrawler'
import {
  captureScreenshot,
  closeBrowser,
  getScreenshotsDir,
  clearAllScreenshots,
} from '../services/screenshotService'
import { exportToCsv } from '../services/exportService'

// Global cancellation state management
let currentAbortController: AbortController | null = null

// Create a proper AbortController-based signal for operations
function createAbortSignal(): AbortSignal {
  currentAbortController = new AbortController()
  return currentAbortController.signal
}

// Cancel the current operation
function cancelCurrentOperation(): void {
  if (currentAbortController) {
    currentAbortController.abort()
    currentAbortController = null
  }
}

export function registerIpcHandlers(win: BrowserWindow): void {
// ── CHECK_URLS ─────────────────────────────────────────────────────────────
ipcMain.handle(IpcChannels.CHECK_URLS, async (_event, urls: string[]) => {
  // Create a new abort signal for this operation
  const signal = createAbortSignal()
  
  // Close any existing browser before starting new operation
  await closeBrowser()
  
  let snCounter = 0

  try {
    await checkLinks(urls, {
      signal,
      onProgress: (progress) => {
        if (signal.aborted) return
        if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_PROGRESS, progress)
      },
      onResult: async (result: LinkCheckResult) => {
        if (signal.aborted) return
        result.sn = ++snCounter

        // Take a screenshot for broken links
        if (isBroken(result.errorCategory) && !signal.aborted) {
          const candidates = [result.foundOnPage, result.url].filter((v, i, arr): v is string =>
            typeof v === 'string' && arr.indexOf(v) === i
          )
          for (const pageToShot of candidates) {
            if (signal.aborted) return
            try {
              const capture = await captureScreenshot(pageToShot, String(result.sn), result.url, signal)
              if (signal.aborted) return
              result.screenshotPath = capture.outputPath
              if (capture.annotationError) result.screenshotAnnotationError = capture.annotationError
              if (capture.targetElementHtml) result.targetElementHtml = capture.targetElementHtml
              break
            } catch (err) {
              if (signal.aborted) return
              console.warn('[handlers] screenshot attempt failed:', { url: result.url, pageToShot, err })
            }
          }
        }
        if (signal.aborted) return
        if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_RESULT, result)
      },
    })
  } catch (err) {
    if (!signal.aborted) {
      console.error('[handlers] checkLinks error:', err)
    }
  } finally {
    await closeBrowser()
  }
})

// ── CRAWL_SITE ─────────────────────────────────────────────────────────────
ipcMain.handle(IpcChannels.CRAWL_SITE, async (_event, startUrl: string) => {
  // Create a new abort signal for this operation
  const signal = createAbortSignal()
  
  // Close any existing browser before starting new operation
  await closeBrowser()
  
  let snCounter = 0

  try {
    await crawlSite(startUrl, {
      signal,
      onProgress: (progress) => {
        if (signal.aborted) return
        if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_PROGRESS, progress)
      },
      onResult: async (result: LinkCheckResult) => {
        if (signal.aborted) return
        result.sn = ++snCounter

        if (isBroken(result.errorCategory) && !signal.aborted) {
          const candidates = [result.foundOnPage, result.url].filter((v, i, arr): v is string =>
            typeof v === 'string' && arr.indexOf(v) === i
          )
          for (const pageToShot of candidates) {
            if (signal.aborted) return
            try {
              const capture = await captureScreenshot(pageToShot, String(result.sn), result.url, signal)
              if (signal.aborted) return
              result.screenshotPath = capture.outputPath
              if (capture.annotationError) result.screenshotAnnotationError = capture.annotationError
              if (capture.targetElementHtml) result.targetElementHtml = capture.targetElementHtml
              break
            } catch (err) {
              if (signal.aborted) return
              console.warn('[handlers] screenshot attempt failed:', { url: result.url, pageToShot, err })
            }
          }
        }
        if (signal.aborted) return
        if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_RESULT, result)
      },
    })
  } catch (err) {
    if (!signal.aborted) {
      console.error('[handlers] crawlSite error:', err)
    }
  } finally {
    await closeBrowser()
  }
})

// ── CANCEL_CHECK ───────────────────────────────────────────────────────────
ipcMain.on(IpcChannels.CANCEL_CHECK, () => {
  // Use the new cancellation system
  cancelCurrentOperation()
  closeBrowser()
  // Emit cancellation event to frontend to reset UI state
  if (!win.isDestroyed()) {
    win.webContents.send(IpcChannels.CHECK_CANCELLED)
  }
})

  // ── EXPORT_RESULTS ─────────────────────────────────────────────────────────
  ipcMain.handle(
    IpcChannels.EXPORT_RESULTS,
    async (_event, results: LinkCheckResult[], outputPath: string) => {
      try {
        // If outputPath was not provided, ask user where to save
        let savePath = outputPath
        if (!savePath) {
          const result = await dialog.showSaveDialog(win, {
            defaultPath: `broken-links-${Date.now()}.csv`,
            filters: [{ name: 'CSV', extensions: ['csv'] }],
          })
          if (result.canceled || !result.filePath) {
            win.webContents.send(IpcChannels.EXPORT_STATUS, 'canceled')
            return
          }
          savePath = result.filePath
        }
        await exportToCsv(results, savePath)
        win.webContents.send(IpcChannels.EXPORT_STATUS, 'completed')
        // Open the containing folder
        shell.openPath(path.dirname(savePath))
      } catch (err) {
        win.webContents.send(IpcChannels.EXPORT_STATUS, 'error', (err as Error).message)
        throw err
      }
    }
  )

  // ── RELOAD_WINDOW (for ErrorBoundary) ──────────────────────────────────────
  ipcMain.on(IpcChannels.RELOAD_WINDOW, () => {
    win.reload()
  })

  // ── GET_SCREENSHOT ─────────────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.GET_SCREENSHOT, (_event, filePath: string): string => {
    const buf = fs.readFileSync(filePath)
    return `data:image/jpeg;base64,${buf.toString('base64')}`
  })

  // ── OPEN_EXTERNAL ──────────────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.OPEN_EXTERNAL, (_event, url: string) => {
    shell.openExternal(url)
  })

  // ── OPEN_SCREENSHOTS_FOLDER ────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.OPEN_SCREENSHOTS_FOLDER, () => {
    shell.openPath(getScreenshotsDir())
  })

  // ── CLEAR_SCREENSHOTS ──────────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.CLEAR_SCREENSHOTS, () => {
    clearAllScreenshots()
  })
}
