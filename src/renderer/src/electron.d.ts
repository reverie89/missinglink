import type { LinkCheckResult, ProgressUpdate, StepUpdate } from '../../shared/types'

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
  onProgress: (callback: (data: ProgressUpdate) => void) => () => void
  onResult: (callback: (result: LinkCheckResult) => void) => () => void
  onStepUpdate: (callback: (step: StepUpdate) => void) => () => void
  onCancelled: (callback: () => void) => () => void
  onExportStatus: (callback: (status: 'completed' | 'canceled' | 'error', message?: string) => void) => () => void
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
