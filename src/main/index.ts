import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { AppDatabase } from './database'
import { ChromeManager } from './services/chrome-manager'
import { QueueScheduler } from './services/scheduler'
import { registerIpcHandlers } from './ipc/register-handlers'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let db: AppDatabase | null = null
let chromeManager: ChromeManager | null = null
let scheduler: QueueScheduler | null = null

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: '9S FB Autopost',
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

  // Keep running in System Tray when enabled for local scheduling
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
  const iconPath = join(__dirname, '../../build/icon.png')
  const img = nativeImage.createFromPath(iconPath)
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }))
  tray.setToolTip('9S FB Autopost')

  const menu = Menu.buildFromTemplate([
    {
      label: 'Mở 9S FB Autopost',
      click: () => {
        mainWindow?.show()
        mainWindow?.focus()
      }
    },
    {
      label: 'Bắt đầu hàng đợi',
      click: () => scheduler?.start()
    },
    {
      label: 'Tạm dừng hàng đợi',
      click: () => scheduler?.stop()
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

  registerIpcHandlers(db, chromeManager, scheduler, () => mainWindow)
  createMainWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    else mainWindow?.show()
  })
})

app.on('before-quit', async () => {
  isQuitting = true
  scheduler?.stop()
  await chromeManager?.closeAll().catch(() => {})
  db?.close()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !db?.getSettings().keepRunningInTray) {
    app.quit()
  }
})
