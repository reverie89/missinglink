import { app, BrowserWindow, nativeTheme } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc/handlers'
import { WINDOW_BG_COLOR, WINDOW_MIN } from './config'

/** Default size of the main application window. */
const MAIN_WINDOW_DEFAULT = { width: 1200, height: 800 } as const

// Prevent multiple instances
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

nativeTheme.themeSource = 'dark'

// Stop media (e.g. embedded videos) from autoplaying in any window.
app.commandLine.appendSwitch('autoplay-policy', 'user-gesture-required')

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: MAIN_WINDOW_DEFAULT.width,
    height: MAIN_WINDOW_DEFAULT.height,
    minWidth: WINDOW_MIN.width,
    minHeight: WINDOW_MIN.height,
    backgroundColor: WINDOW_BG_COLOR,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,   // required for contextBridge
      nodeIntegration: false,    // never enable in renderer
      sandbox: false,            // needed for preload to access Node
      webSecurity: true,
    },
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    // Development: load from Vite dev server
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
    win.webContents.openDevTools()
  } else {
    // Production: load built file
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  registerIpcHandlers(win)

  return win
}

// Backstop: mute every browser window so any media that does play is silent.
app.on('browser-window-created', (_event, win) => {
  win.webContents.setAudioMuted(true)
})

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    // macOS: re-create window when dock icon is clicked and no windows open
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
