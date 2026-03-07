// Typed IPC channel definitions — the contract between main and renderer.
// Define ALL channels here before writing any other code.
// The preload contextBridge exposes exactly these channels and no others.

export const IpcChannels = {
  // Renderer → Main: start checking a list of URLs
  CHECK_URLS: 'check-urls',

  // Renderer → Main: cancel an in-progress check
  CANCEL_CHECK: 'cancel-check',

  // Renderer → Main: set paused/resumed state for processing
  SET_PAUSED: 'set-paused',

  // Renderer → Main: read persisted paused/resumed state
  GET_PAUSED: 'get-paused',

  // Main → Renderer: progress update during a check
  CHECK_PROGRESS: 'check-progress',

  // Main → Renderer: a single URL result is ready
  CHECK_RESULT: 'check-result',

  // Main → Renderer: step-by-step updates during link checking
  CHECK_STEP_UPDATE: 'check-step-update',

  // Main → Renderer: cancellation is complete
  CHECK_CANCELLED: 'check-cancelled',

  // Renderer → Main: open native file dialog to pick a CSV
  OPEN_FILE_DIALOG: 'open-file-dialog',

  // Renderer → Main: export results to XLSX at the given path
  EXPORT_RESULTS: 'export-results',

  // Main → Renderer: export status update
  EXPORT_STATUS: 'export-status',

  // Renderer → Main: crawl a site and check all links found
  CRAWL_SITE: 'crawl-site',

  // Renderer → Main: reload the window (used by ErrorBoundary)
  RELOAD_WINDOW: 'reload-window',

  // Renderer → Main: read a screenshot file and return base64 data URL
  GET_SCREENSHOT: 'get-screenshot',

  // Renderer → Main: open a URL in the default browser
  OPEN_EXTERNAL: 'open-external',

  // Renderer → Main: open the screenshots folder in the OS file manager
  OPEN_SCREENSHOTS_FOLDER: 'open-screenshots-folder',

  // Renderer → Main: clear all screenshots
  CLEAR_SCREENSHOTS: 'clear-screenshots',
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]
