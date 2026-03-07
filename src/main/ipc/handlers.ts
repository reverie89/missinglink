import { ipcMain, dialog, BrowserWindow, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import Bottleneck from 'bottleneck'
import ElectronStore from 'electron-store'
import { IpcChannels } from '../../shared/ipc-channels'
import { isBroken, isWarning, LinkCheckStep } from '../../shared/types'
import type { LinkCheckResult, StepUpdate } from '../../shared/types'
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
const StoreCtor =
  (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore
const pauseStore = new StoreCtor<{ isPaused: boolean }>({
  name: 'app-preferences',
  defaults: { isPaused: false },
})
let isPaused = pauseStore.get('isPaused')
const pauseWaiters = new Set<() => void>()

function createAbortError(): Error {
  const err = new Error('Operation aborted')
  err.name = 'AbortError'
  return err
}

function setPausedState(paused: boolean): boolean {
  isPaused = paused
  pauseStore.set('isPaused', paused)
  if (!paused) {
    for (const resume of pauseWaiters) resume()
    pauseWaiters.clear()
  }
  return isPaused
}

async function waitForResume(signal: AbortSignal): Promise<void> {
  while (isPaused) {
    await new Promise<void>((resolve, reject) => {
      if (!isPaused) {
        resolve()
        return
      }

      const onResume = () => {
        cleanup()
        resolve()
      }
      const onAbort = () => {
        cleanup()
        reject(createAbortError())
      }
      const cleanup = () => {
        pauseWaiters.delete(onResume)
        signal.removeEventListener('abort', onAbort)
      }

      pauseWaiters.add(onResume)
      if (signal.aborted) {
        cleanup()
        reject(createAbortError())
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }
}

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
const sendStepUpdate = (step: StepUpdate, signal: AbortSignal): void => {
  if (signal.aborted) return
  if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_STEP_UPDATE, step)
}

const emitResultWithProgressiveScreenshot = async (
  result: LinkCheckResult,
  signal: AbortSignal,
  nextSn: number,
  waitForResumeCallback: () => Promise<void>,
): Promise<void> => {
  await waitForResumeCallback()
  if (signal.aborted) return

  result.sn = nextSn
  result.currentStep =
    isBroken(result.errorCategory) || isWarning(result.errorCategory)
      ? LinkCheckStep.HTTP_COMPLETE
      : LinkCheckStep.COMPLETE
  if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_RESULT, result)

  if (!isBroken(result.errorCategory) && !isWarning(result.errorCategory)) {
    return
  }

  sendStepUpdate(
    {
      url: result.url,
      checkedAt: result.checkedAt,
      foundOnPage: result.foundOnPage,
      sn: result.sn,
      step: LinkCheckStep.SCREENSHOT_START,
      status: result.status ?? undefined,
      statusText: result.statusText,
      responseTime: result.responseTime ?? undefined,
      errorCategory: result.errorCategory,
      errorDetails: result.errorDetails,
    },
    signal
  )

  const candidates = [result.foundOnPage, result.url].filter((v, i, arr): v is string =>
    typeof v === 'string' && arr.indexOf(v) === i
  )
  let lastScreenshotError: string | undefined

  for (const pageToShot of candidates) {
    await waitForResumeCallback()
    if (signal.aborted) return
    try {
      const capture = await captureScreenshot(pageToShot, String(result.sn), result.url, signal)
      if (signal.aborted) return
      result.screenshotPath = capture.outputPath
      if (capture.annotationError) result.screenshotAnnotationError = capture.annotationError
      if (capture.targetElementHtml) result.targetElementHtml = capture.targetElementHtml
      sendStepUpdate(
        {
          url: result.url,
          checkedAt: result.checkedAt,
          foundOnPage: result.foundOnPage,
          sn: result.sn,
          step: LinkCheckStep.SCREENSHOT_COMPLETE,
          screenshotPath: result.screenshotPath,
          screenshotAnnotationError: result.screenshotAnnotationError,
          screenshotCaptureError: result.screenshotCaptureError,
          targetElementHtml: result.targetElementHtml,
        },
        signal
      )
      break
    } catch (err) {
      if (signal.aborted) return
      const message = err instanceof Error ? err.message : String(err)
      lastScreenshotError = `Failed on ${pageToShot}: ${message}`
      console.warn('[handlers] screenshot attempt failed:', { url: result.url, pageToShot, err })
    }
  }

  if (!result.screenshotPath) {
    result.screenshotCaptureError =
      lastScreenshotError ?? 'Screenshot capture failed for all attempted pages.'
    sendStepUpdate(
      {
        url: result.url,
        checkedAt: result.checkedAt,
        foundOnPage: result.foundOnPage,
        sn: result.sn,
        step: LinkCheckStep.SCREENSHOT_COMPLETE,
        screenshotCaptureError: result.screenshotCaptureError,
      },
      signal
    )
  }

  if (signal.aborted) return
  result.currentStep = LinkCheckStep.COMPLETE
  if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_RESULT, result)
}

// ── CHECK_URLS ─────────────────────────────────────────────────────────────
ipcMain.handle(IpcChannels.CHECK_URLS, async (_event, urls: string[]) => {
  // Create a new abort signal for this operation
  const signal = createAbortSignal()
  
  // Close any existing browser before starting new operation
  await closeBrowser()
  
  let snCounter = 0
  const pendingScreenshotTasks = new Set<Promise<void>>()
  const screenshotLimiter = new Bottleneck({ maxConcurrent: 1 })
  const waitForResumeCallback = () => waitForResume(signal)
  const onAbort = () => {
    void screenshotLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
  }
  signal.addEventListener('abort', onAbort, { once: true })

  try {
    await checkLinks(urls, {
      signal,
      waitForResume: waitForResumeCallback,
      onProgress: (progress) => {
        if (signal.aborted) return
        if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_PROGRESS, progress)
      },
      onStepUpdate: (step) => {
        sendStepUpdate(step, signal)
      },
      onResult: (result: LinkCheckResult) => {
        const task = screenshotLimiter.schedule(() =>
          emitResultWithProgressiveScreenshot(result, signal, ++snCounter, waitForResumeCallback)
        )
          .catch((err) => {
            if (!signal.aborted) {
              console.error('[handlers] screenshot flow error:', err)
            }
          })
          .finally(() => {
            pendingScreenshotTasks.delete(task)
          })
        pendingScreenshotTasks.add(task)
      },
    })
    if (!signal.aborted) {
      await Promise.allSettled([...pendingScreenshotTasks])
    }
  } catch (err) {
    if (!signal.aborted) {
      console.error('[handlers] checkLinks error:', err)
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    await closeBrowser()
    if (signal.aborted) {
      void screenshotLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
    } else {
      await screenshotLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
    }
  }
})

// ── CRAWL_SITE ─────────────────────────────────────────────────────────────
ipcMain.handle(IpcChannels.CRAWL_SITE, async (_event, startUrl: string) => {
  // Create a new abort signal for this operation
  const signal = createAbortSignal()
  
  // Close any existing browser before starting new operation
  await closeBrowser()
  
  let snCounter = 0
  const pendingScreenshotTasks = new Set<Promise<void>>()
  const screenshotLimiter = new Bottleneck({ maxConcurrent: 1 })
  const waitForResumeCallback = () => waitForResume(signal)
  const onAbort = () => {
    void screenshotLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
  }
  signal.addEventListener('abort', onAbort, { once: true })

  try {
    await crawlSite(startUrl, {
      signal,
      waitForResume: waitForResumeCallback,
      onProgress: (progress) => {
        if (signal.aborted) return
        if (!win.isDestroyed()) win.webContents.send(IpcChannels.CHECK_PROGRESS, progress)
      },
      onStepUpdate: (step) => {
        sendStepUpdate(step, signal)
      },
      onResult: (result: LinkCheckResult) => {
        const task = screenshotLimiter.schedule(() =>
          emitResultWithProgressiveScreenshot(result, signal, ++snCounter, waitForResumeCallback)
        )
          .catch((err) => {
            if (!signal.aborted) {
              console.error('[handlers] screenshot flow error:', err)
            }
          })
          .finally(() => {
            pendingScreenshotTasks.delete(task)
          })
        pendingScreenshotTasks.add(task)
      },
    })
    if (!signal.aborted) {
      await Promise.allSettled([...pendingScreenshotTasks])
    }
  } catch (err) {
    if (!signal.aborted) {
      console.error('[handlers] crawlSite error:', err)
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    await closeBrowser()
    if (signal.aborted) {
      void screenshotLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
    } else {
      await screenshotLimiter.stop({ dropWaitingJobs: true, dropErrorMessage: 'Operation cancelled' })
    }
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

  // ── PAUSE/RESUME ──────────────────────────────────────────────────────────
  ipcMain.handle(IpcChannels.SET_PAUSED, (_event, paused: boolean) => {
    return setPausedState(Boolean(paused))
  })

  ipcMain.handle(IpcChannels.GET_PAUSED, () => {
    return isPaused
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
