import { dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { existsSync, readFileSync } from 'fs'
import type {
  AppSettings,
  CreatePageInput,
  ProfileInput,
  QueueItemInput,
  ScheduleMode
} from '../../shared/types'
import type { AppDatabase } from '../database'
import type { ChromeManager } from '../services/chrome-manager'
import type { QueueScheduler } from '../services/scheduler'
import { testProxyConnection } from '../services/proxy-relay'
import {
  importRowsIntoDatabase,
  loadRowsFromGoogleSheetCsv,
  loadRowsFromLocalFile,
  scanPagesFromRows
} from '../services/importers'
import {
  createQuickPage,
  scanPageStatsAndReels,
  scanPagesFromProfile
} from '../services/page-service'

export function registerIpcHandlers(
  db: AppDatabase,
  chromeManager: ChromeManager,
  scheduler: QueueScheduler,
  getMainWindow: () => BrowserWindow | null
): void {
  // ==================== SETTINGS ====================
  ipcMain.handle('settings:get', () => db.getSettings())
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => db.updateSettings(patch))

  // ==================== DIALOGS / FILE HELPERS ====================
  ipcMain.handle('dialog:pickFile', async (_e, filters?: { name: string; extensions: string[] }[]) => {
    const win = getMainWindow()
    const opts = {
      properties: ['openFile'] as ('openFile')[],
      filters: filters || [{ name: 'All Files', extensions: ['*'] }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : res.filePaths[0] || null
  })

  ipcMain.handle('dialog:pickFolder', async () => {
    const win = getMainWindow()
    const opts = { properties: ['openDirectory'] as ('openDirectory')[] }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : res.filePaths[0] || null
  })

  ipcMain.handle('shell:openUrl', async (_e, url: string) => {
    if (url && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url)
    }
  })

  ipcMain.handle('screenshot:readDataUrl', (_e, filePath: string) => {
    if (!filePath || !existsSync(filePath)) return null
    const buf = readFileSync(filePath)
    return `data:image/png;base64,${buf.toString('base64')}`
  })

  // ==================== CHROME PROFILES & PROXY ====================
  ipcMain.handle('profiles:list', () => db.listProfiles())
  ipcMain.handle('profiles:save', (_e, input: ProfileInput) => db.saveProfile(input))
  ipcMain.handle('profiles:delete', async (_e, id: number) => {
    await chromeManager.closeSession(id).catch(() => {})
    db.deleteProfile(id)
    return true
  })
  ipcMain.handle('profiles:testProxy', async (_e, payload: { profileId?: number; proxyRaw: string }) => {
    const res = await testProxyConnection(payload.proxyRaw)
    if (payload.profileId) {
      db.updateProfileRuntime(payload.profileId, {
        lastProxyIp: res.ok ? res.ip || '' : '',
        lastProxyLatencyMs: res.latencyMs ?? null,
        lastProxyCheckedAt: new Date().toISOString()
      })
    }
    return res
  })
  ipcMain.handle('profiles:openLogin', async (_e, profileId: number) => {
    const profile = db.getProfile(profileId)
    if (!profile) throw new Error('Không tìm thấy Chrome Profile')
    await chromeManager.openForManualLogin(profile)
    return true
  })
  ipcMain.handle('profiles:closeChrome', async (_e, profileId: number) => {
    await chromeManager.closeSession(profileId)
    return true
  })

  // ==================== FANPAGES, BLOCKLIST, STATS & REELS ====================
  ipcMain.handle('fanpages:list', (_e, includeBlocked = true) => db.listFanpages(includeBlocked))
  ipcMain.handle('fanpages:addManual', (_e, payload: { url: string; name?: string; profileId?: number | null }) => {
    return db.upsertFanpage({ url: payload.url, name: payload.name, profileId: payload.profileId, source: 'manual' }, false)
  })
  ipcMain.handle('fanpages:setBlocked', (_e, payload: { id: number; blocked: boolean; reason?: string }) => {
    const updated = db.setFanpageBlocked(payload.id, payload.blocked, payload.reason || '')
    db.addLog(
      payload.blocked ? 'warn' : 'info',
      'blocklist',
      `${payload.blocked ? 'Đã chặn' : 'Đã bỏ chặn'} Page: ${updated?.name || payload.id}`
    )
    return updated
  })
  ipcMain.handle('fanpages:assignProfile', (_e, payload: { fanpageId: number; profileId: number | null }) => {
    return db.assignFanpageProfile(payload.fanpageId, payload.profileId)
  })
  ipcMain.handle('fanpages:delete', (_e, id: number) => {
    db.deleteFanpage(id)
    return true
  })
  ipcMain.handle('fanpages:scanFromProfile', async (_e, profileId: number) => {
    return scanPagesFromProfile(db, chromeManager, profileId)
  })
  ipcMain.handle('fanpages:scanFromSheetUrl', async (_e, payload: { sheetUrl: string; profileId?: number | null }) => {
    const rows = await loadRowsFromGoogleSheetCsv(payload.sheetUrl)
    const res = scanPagesFromRows(db, rows, payload.profileId ?? db.getSettings().defaultProfileId)
    db.addLog(
      'success',
      'pages',
      `Quét Page từ Trang tính: tìm thấy ${res.found}, thêm ${res.added}, cập nhật ${res.updated}, bỏ qua ${res.skippedBlocked} Page đã chặn.`
    )
    return res
  })
  ipcMain.handle('fanpages:scanFromFile', (_e, payload: { filePath: string; profileId?: number | null }) => {
    const rows = loadRowsFromLocalFile(payload.filePath)
    const res = scanPagesFromRows(db, rows, payload.profileId ?? db.getSettings().defaultProfileId)
    db.addLog(
      'success',
      'pages',
      `Quét Page từ file: tìm thấy ${res.found}, thêm ${res.added}, cập nhật ${res.updated}, bỏ qua ${res.skippedBlocked} Page đã chặn.`
    )
    return res
  })
  ipcMain.handle('fanpages:createQuick', async (_e, input: CreatePageInput) => {
    return createQuickPage(db, chromeManager, input)
  })
  ipcMain.handle('fanpages:scanStatsAndReels', async (_e, fanpageId: number) => {
    return scanPageStatsAndReels(db, chromeManager, fanpageId)
  })
  ipcMain.handle('fanpages:listReels', (_e, fanpageId: number) => {
    return db.listReelsByFanpage(fanpageId)
  })
  ipcMain.handle('fanpages:listSnapshots', (_e, payload: { fanpageId: number; postId?: string }) => {
    return db.listSnapshotsByFanpage(payload.fanpageId, payload.postId)
  })

  // ==================== QUEUE & 4-COL IMPORT ====================
  ipcMain.handle('queue:list', () => db.listQueueItems())
  ipcMain.handle('queue:add', (_e, input: QueueItemInput) => db.enqueueItem(input))
  ipcMain.handle('queue:update', (_e, payload: { id: number; patch: Record<string, unknown> }) => {
    return db.updateQueueItem(payload.id, payload.patch)
  })
  ipcMain.handle('queue:delete', (_e, ids: number[]) => {
    db.deleteQueueItems(ids)
    return true
  })
  ipcMain.handle(
    'queue:bulkSchedule',
    (
      _e,
      payload: { ids: number[]; scheduleMode: ScheduleMode; startTimeIso: string; intervalMinutes: number }
    ) => {
      return db.bulkScheduleQueueItems(
        payload.ids,
        payload.scheduleMode,
        payload.startTimeIso,
        payload.intervalMinutes
      )
    }
  )
  ipcMain.handle('queue:importSheetUrl', async (_e, payload: { sheetUrl: string; scheduleMode?: ScheduleMode; profileId?: number | null }) => {
    const rows = await loadRowsFromGoogleSheetCsv(payload.sheetUrl)
    const summary = importRowsIntoDatabase(db, rows, {
      scheduleMode: payload.scheduleMode,
      profileId: payload.profileId
    })
    db.addLog(
      'success',
      'import',
      `Import Google Sheets: thêm ${summary.imported}, trùng ${summary.skippedDuplicate}, lỗi ${summary.skippedInvalid}, Page mới ${summary.discoveredPages}, bỏ qua Page chặn ${summary.skippedBlockedPages}.`
    )
    return summary
  })
  ipcMain.handle('queue:importFile', (_e, payload: { filePath: string; scheduleMode?: ScheduleMode; profileId?: number | null }) => {
    const rows = loadRowsFromLocalFile(payload.filePath)
    const summary = importRowsIntoDatabase(db, rows, {
      scheduleMode: payload.scheduleMode,
      profileId: payload.profileId
    })
    db.addLog(
      'success',
      'import',
      `Import file: thêm ${summary.imported}, trùng ${summary.skippedDuplicate}, lỗi ${summary.skippedInvalid}, Page mới ${summary.discoveredPages}, bỏ qua Page chặn ${summary.skippedBlockedPages}.`
    )
    return summary
  })
  ipcMain.handle('queue:runSingleNow', async (_e, id: number) => {
    await scheduler.runSingleItemNow(id)
    return true
  })
  ipcMain.handle('queue:verifyCommentNow', async (_e, id: number) => {
    return scheduler.verifyAndCommentItem(id)
  })

  // ==================== SCHEDULER ====================
  ipcMain.handle('scheduler:getState', () => scheduler.getState())
  ipcMain.handle('scheduler:start', () => {
    scheduler.start()
    return scheduler.getState()
  })
  ipcMain.handle('scheduler:stop', () => {
    scheduler.stop()
    return scheduler.getState()
  })
  ipcMain.handle('scheduler:resumeCheckpoint', () => {
    scheduler.resumeAfterCheckpoint()
    return scheduler.getState()
  })

  // ==================== LOGS ====================
  ipcMain.handle('logs:list', (_e, limit = 300) => db.listLogs(limit))
  ipcMain.handle('logs:clear', () => {
    db.clearLogs()
    return true
  })
}
