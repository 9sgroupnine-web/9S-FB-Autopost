import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { AppDatabase } from './database'
import { ChromeManager } from './services/chrome-manager'
import { QueueScheduler } from './services/scheduler'
import { ViaRunnerManager } from './services/via-runner'
import { registerIpcHandlers } from './ipc/register-handlers'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let db: AppDatabase | null = null
let chromeManager: ChromeManager | null = null
let scheduler: QueueScheduler | null = null
let viaRunner: ViaRunnerManager | null = null

function getAppIconPath(): string {
  return join(__dirname, '../../build/icon.png')
}

function createMainWindow(): void {
  const icon = nativeImage.createFromPath(getAppIconPath())
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 880,
    minWidth: 1060,
    minHeight: 680,
    show: false,
    title: '9S FB Studio Poster v2.0.0',
    icon: icon.isEmpty() ? undefined : icon,
    backgroundColor: '#131312',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('close', (event) => {
    if (!isQuitting && db?.getSettings().keepRunningInTray) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function createTray(): void {
  const img = nativeImage.createFromPath(getAppIconPath())
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }))
  tray.setToolTip('9S FB Studio Poster')

  const menu = Menu.buildFromTemplate([
    {
      label: 'Mở 9S FB Studio Poster',
      click: () => {
        mainWindow?.show()
        mainWindow?.focus()
      }
    },
    {
      label: 'Dừng tất cả VIA',
      click: () => {
        viaRunner?.stopAll()
        scheduler?.stop()
      }
    },
    { type: 'separator' },
    {
      label: 'Thoát hẳn',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])

  tray.setContextMenu(menu)
  tray.on('double-click', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.ninesfbautopost.app')
  app.on('browser-window-created', (_e, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const dataDir = join(app.getPath('userData'), 'data')
  db = new AppDatabase(join(dataDir, 'autopost.db'), join(dataDir, 'profiles'))
  await db.init()

  chromeManager = new ChromeManager(db, join(dataDir, 'screenshots'))
  scheduler = new QueueScheduler(db, chromeManager, (state) => {
    mainWindow?.webContents.send('scheduler:state', state)
  })
  viaRunner = new ViaRunnerManager(db, chromeManager, (states) => {
    mainWindow?.webContents.send('viaRunner:state', states)
  })

  registerIpcHandlers(db, chromeManager, scheduler, viaRunner, dataDir, () => mainWindow)
  createMainWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    else mainWindow?.show()
  })
})

app.on('before-quit', async () => {
  isQuitting = true
  viaRunner?.stopAll()
  scheduler?.stop()
  await chromeManager?.closeAll().catch(() => {})
  db?.close()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !db?.getSettings().keepRunningInTray) {
    app.quit()
  }
})
