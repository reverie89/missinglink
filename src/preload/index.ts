import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels } from '../shared/ipc-channels'
import type { LinkCheckResult, ProgressUpdate } from '../shared/types'

// The ElectronAPI interface defines the exact surface exposed to the renderer.
// Nothing else from ipcRenderer is accessible — raw ipcRenderer is never exposed.
export interface ElectronAPI {
  checkUrls: (urls: string[]) => Promise<void>
  crawlSite: (startUrl: string) => Promise<void>
  cancelCheck: () => void
  setPaused: (paused: boolean) => Promise<boolean>
  getPaused: () => Promise<boolean>
  exportResults: (results: LinkCheckResult[], outputPath: string) => Promise<void>
  reloadWindow: () => void

  getScreenshot: (filePath: string) => Promise<string>
  openExternal: (url: string) => Promise<void>
  openScreenshotsFolder: () => Promise<void>
  clearScreenshots: () => Promise<void>

  // Event subscriptions — return an unsubscribe function
  onProgress: (callback: (data: ProgressUpdate) => void) => () => void
  onResult: (callback: (result: LinkCheckResult) => void) => () => void
  onStepUpdate: (callback: (step: import('../shared/types').StepUpdate) => void) => () => void
  onCancelled: (callback: () => void) => () => void
  onExportStatus: (callback: (status: 'completed' | 'canceled' | 'error', message?: string) => void) => () => void
}

const api: ElectronAPI = {
  checkUrls: (urls) => ipcRenderer.invoke(IpcChannels.CHECK_URLS, urls),

  crawlSite: (startUrl) => ipcRenderer.invoke(IpcChannels.CRAWL_SITE, startUrl),

  cancelCheck: () => ipcRenderer.send(IpcChannels.CANCEL_CHECK),

  setPaused: (paused) => ipcRenderer.invoke(IpcChannels.SET_PAUSED, paused),

  getPaused: () => ipcRenderer.invoke(IpcChannels.GET_PAUSED),

  exportResults: (results, outputPath) =>
    ipcRenderer.invoke(IpcChannels.EXPORT_RESULTS, results, outputPath),

  reloadWindow: () => ipcRenderer.send(IpcChannels.RELOAD_WINDOW),

  getScreenshot: (filePath) => ipcRenderer.invoke(IpcChannels.GET_SCREENSHOT, filePath),

  openExternal: (url) => ipcRenderer.invoke(IpcChannels.OPEN_EXTERNAL, url),

  openScreenshotsFolder: () => ipcRenderer.invoke(IpcChannels.OPEN_SCREENSHOTS_FOLDER),

  clearScreenshots: () => ipcRenderer.invoke(IpcChannels.CLEAR_SCREENSHOTS),

  onProgress: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, data: ProgressUpdate) => callback(data)
    ipcRenderer.on(IpcChannels.CHECK_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IpcChannels.CHECK_PROGRESS, handler)
  },

  onResult: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, result: LinkCheckResult) => callback(result)
    ipcRenderer.on(IpcChannels.CHECK_RESULT, handler)
    return () => ipcRenderer.removeListener(IpcChannels.CHECK_RESULT, handler)
  },

  onStepUpdate: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, step: import('../shared/types').StepUpdate) => callback(step)
    ipcRenderer.on(IpcChannels.CHECK_STEP_UPDATE, handler)
    return () => ipcRenderer.removeListener(IpcChannels.CHECK_STEP_UPDATE, handler)
  },

  onExportStatus: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      status: 'completed' | 'canceled' | 'error',
      message?: string
    ) => callback(status, message)
    ipcRenderer.on(IpcChannels.EXPORT_STATUS, handler)
    return () => ipcRenderer.removeListener(IpcChannels.EXPORT_STATUS, handler)
  },

  onCancelled: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent) => callback()
    ipcRenderer.on(IpcChannels.CHECK_CANCELLED, handler)
    return () => ipcRenderer.removeListener(IpcChannels.CHECK_CANCELLED, handler)
  },
}

contextBridge.exposeInMainWorld('electronAPI', api)
