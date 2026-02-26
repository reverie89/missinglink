import { app, BrowserWindow, nativeTheme } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc/handlers'
import { cleanupOldScreenshots } from './services/screenshotService'

// Prevent multiple instances
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

nativeTheme.themeSource = 'dark'

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#111827',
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

app.whenReady().then(() => {
  cleanupOldScreenshots()
  createWindow()

  app.on('activate', () => {
    // macOS: re-create window when dock icon is clicked and no windows open
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
