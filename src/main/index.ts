import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { initAutoUpdater, stopAutoUpdaterTimers } from './updater'

const POSTER_PORT = Number(process.env.POSTER_PORT || 3456)
const API_BASE = `http://127.0.0.1:${POSTER_PORT}`

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let serverProc: ChildProcess | null = null
let isQuitting = false

function getAppIconPath(): string {
  return app.isPackaged
    ? join(app.getAppPath(), 'build', 'icon.png')
    : join(__dirname, '../../build/icon.png')
}

function getPosterServerPath(): string {
  if (app.isPackaged) {
    const unpacked = join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'poster', 'server.mjs')
    if (existsSync(unpacked)) return unpacked
  }
  return join(app.getAppPath(), 'resources', 'poster', 'server.mjs')
}

function getPosterDataDir(): string {
  const dir = join(app.getPath('userData'), 'poster-data')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

async function isServerReady(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/info`)
    return res.ok
  } catch {
    return false
  }
}

async function waitForServer(timeoutMs = 15_000): Promise<boolean> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await isServerReady()) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return false
}

async function startEmbeddedPosterServer(): Promise<void> {
  if (await isServerReady()) {
    console.log(`[poster-server] Reusing existing server at ${API_BASE}`)
    return
  }

  const serverScript = getPosterServerPath()
  const dataDir = getPosterDataDir()
  console.log(`[poster-server] Starting ${serverScript} (dataDir=${dataDir})`)

  if (!existsSync(serverScript)) {
    console.error(`[poster-server] Missing server script: ${serverScript}`)
    return
  }

  serverProc = spawn(process.execPath, [serverScript], {
    cwd: dataDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(POSTER_PORT),
      POSTER_DATA_DIR: dataDir,
      APP_VERSION: app.getVersion() || '3.0.0',
      NO_COLOR: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })

  serverProc.stdout?.on('data', (buf) => {
    const line = buf.toString('utf8').trim()
    if (line) console.log(`[poster-server] ${line}`)
  })
  serverProc.stderr?.on('data', (buf) => {
    const line = buf.toString('utf8').trim()
    if (line) console.error(`[poster-server] ${line}`)
  })
  serverProc.on('exit', (code) => {
    console.log(`[poster-server] exited with code ${code}`)
    serverProc = null
  })

  await waitForServer(15_000)
}

function stopEmbeddedPosterServer(): void {
  if (!serverProc) return
  try {
    serverProc.kill()
  } catch {
    // ignore
  }
  serverProc = null
}

function registerElectronIpc(): void {
  ipcMain.handle('poster:getMeta', () => ({
    apiBase: API_BASE,
    port: POSTER_PORT,
    version: app.getVersion() || '3.0.0',
    dataDir: getPosterDataDir()
  }))

  ipcMain.handle('dialog:pickFile', async (_e, filters?: { name: string; extensions: string[] }[]) => {
    const opts = {
      properties: ['openFile'] as ('openFile')[],
      filters: filters || [{ name: 'JSON / CSV', extensions: ['json', 'csv'] }]
    }
    const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : res.filePaths[0] || null
  })

  ipcMain.handle('dialog:pickFolder', async () => {
    const opts = { properties: ['openDirectory'] as ('openDirectory')[] }
    const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : res.filePaths[0] || null
  })

  ipcMain.handle('fs:readText', (_e, filePath: string) => {
    if (!filePath || !existsSync(filePath)) throw new Error('Không tìm thấy file')
    return readFileSync(filePath, 'utf8')
  })

  ipcMain.handle('dialog:saveJson', async (_e, payload: { defaultName: string; content: string }) => {
    const opts = {
      defaultPath: payload.defaultName || 'posted-report.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    }
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    writeFileSync(res.filePath, payload.content, 'utf8')
    return res.filePath
  })

  ipcMain.handle('shell:openUrl', async (_e, url: string) => {
    if (url && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url)
    }
  })
}

function createMainWindow(): void {
  const iconFallback = join(__dirname, '../../build/icon.png')
  const iconPath = existsSync(getAppIconPath()) ? getAppIconPath() : iconFallback
  const icon = nativeImage.createFromPath(iconPath)

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 890,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    title: `9S FB Studio Poster v${app.getVersion() || '3.0.10'}`,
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
    if (!isQuitting) {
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
  const iconFallback = join(__dirname, '../../build/icon.png')
  const iconPath = existsSync(getAppIconPath()) ? getAppIconPath() : iconFallback
  const img = nativeImage.createFromPath(iconPath)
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
        void fetch(`${API_BASE}/api/poster/stop-all`, { method: 'POST' }).catch(() => {})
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

  registerElectronIpc()
  await startEmbeddedPosterServer()
  createMainWindow()
  createTray()
  initAutoUpdater({
    getMainWindow: () => mainWindow,
    markInstallingUpdate: () => {
      isQuitting = true
    },
    prepareBeforeUpdateInstall: async () => {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2500)
        await fetch(`${API_BASE}/api/poster/stop-all`, {
          method: 'POST',
          signal: controller.signal
        }).catch(() => {})
        clearTimeout(timer)
      } catch {
        // ignore if server is already stopped
      }
      stopEmbeddedPosterServer()
      await new Promise((r) => setTimeout(r, 450))
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    else mainWindow?.show()
  })
})

app.on('before-quit', () => {
  isQuitting = true
  stopAutoUpdaterTimers()
  stopEmbeddedPosterServer()
})
