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
} from '../services/screenshotService'
import { exportToCsv } from '../services/exportService'

// One AbortController per check session
let checkAbortController: AbortController | null = null

export function registerIpcHandlers(win: BrowserWindow): void {
  // ── CHECK_URLS ─────────────────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.CHECK_URLS, async (_event, urls: string[]) => {
    if (checkAbortController) {
      checkAbortController.abort()
      await closeBrowser()
    }
    const controller = new AbortController()
    checkAbortController = controller
    const { signal } = controller
    const isRunActive = () => checkAbortController === controller && !signal.aborted
    let snCounter = 0

    try {
      await checkLinks(urls, {
        signal,
        onProgress: (progress) => {
          if (!isRunActive()) return
          if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_PROGRESS, progress)
        },
        onResult: async (result: LinkCheckResult) => {
          if (!isRunActive()) return
          result.sn = ++snCounter

          // Take a screenshot for broken links
          if (isBroken(result.errorCategory) && isRunActive()) {
            const candidates = [result.foundOnPage, result.url].filter((v, i, arr): v is string =>
              typeof v === 'string' && arr.indexOf(v) === i
            )
            for (const pageToShot of candidates) {
              if (!isRunActive()) return
              try {
                const capture = await captureScreenshot(pageToShot, String(result.sn), result.url, signal)
                if (!isRunActive()) return
                result.screenshotPath = capture.outputPath
                result.screenshotHighlight = capture.highlight
                break
              } catch (err) {
                if (!isRunActive() || (err as Error).name === 'AbortError') return
                console.warn('[handlers] screenshot attempt failed:', { url: result.url, pageToShot, err })
              }
            }
          }
          if (!isRunActive()) return
          if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_RESULT, result)
        },
      })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error('[handlers] checkLinks error:', err)
      }
    } finally {
      if (checkAbortController === controller) {
        await closeBrowser()
        checkAbortController = null
      }
    }
  })

  // ── CRAWL_SITE ─────────────────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.CRAWL_SITE, async (_event, startUrl: string) => {
    if (checkAbortController) {
      checkAbortController.abort()
      await closeBrowser()
    }
    const controller = new AbortController()
    checkAbortController = controller
    const { signal } = controller
    const isRunActive = () => checkAbortController === controller && !signal.aborted
    let snCounter = 0

    try {
      await crawlSite(startUrl, {
        signal,
        onProgress: (progress) => {
          if (!isRunActive()) return
          if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_PROGRESS, progress)
        },
        onResult: async (result: LinkCheckResult) => {
          if (!isRunActive()) return
          result.sn = ++snCounter

          if (isBroken(result.errorCategory) && isRunActive()) {
            const candidates = [result.foundOnPage, result.url].filter((v, i, arr): v is string =>
              typeof v === 'string' && arr.indexOf(v) === i
            )
            for (const pageToShot of candidates) {
              if (!isRunActive()) return
              try {
                const capture = await captureScreenshot(pageToShot, String(result.sn), result.url, signal)
                if (!isRunActive()) return
                result.screenshotPath = capture.outputPath
                result.screenshotHighlight = capture.highlight
                break
              } catch (err) {
                if (!isRunActive() || (err as Error).name === 'AbortError') return
                console.warn('[handlers] screenshot attempt failed:', { url: result.url, pageToShot, err })
              }
            }
          }
          if (!isRunActive()) return
          if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_RESULT, result)
        },
      })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error('[handlers] crawlSite error:', err)
      }
    } finally {
      if (checkAbortController === controller) {
        await closeBrowser()
        checkAbortController = null
      }
    }
  })

  // ── CANCEL_CHECK ───────────────────────────────────────────────────────────
  ipcMain.on(IpcChannels.CANCEL_CHECK, async () => {
    const controller = checkAbortController
    checkAbortController = null
    controller?.abort()
    await closeBrowser()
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
}
