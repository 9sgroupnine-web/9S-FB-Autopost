import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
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
import type { ViaRunnerManager } from '../services/via-runner'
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
import { parsePastedPageLines } from '../services/cookie-parser'
import {
  buildExchangeReportPayload,
  checkLatestGitHubRelease,
  exportReportToExchangeDir,
  getExchangeStatus,
  importContentPackFile
} from '../services/exchange-service'

export function registerIpcHandlers(
  db: AppDatabase,
  chromeManager: ChromeManager,
  scheduler: QueueScheduler,
  viaRunner: ViaRunnerManager,
  posterDataDir: string,
  getMainWindow: () => BrowserWindow | null
): void {
  // ==================== SETTINGS & APP ====================
  ipcMain.handle('settings:get', () => db.getSettings())
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => db.updateSettings(patch))
  ipcMain.handle('app:checkUpdate', () => checkLatestGitHubRelease(app.getVersion() || '2.0.0'))

  // ==================== DIALOGS / SHELL ====================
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

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    if (!targetPath) return ''
    if (!existsSync(targetPath)) {
      mkdirSync(targetPath, { recursive: true })
    }
    return shell.openPath(targetPath)
  })

  ipcMain.handle('screenshot:readDataUrl', (_e, filePath: string) => {
    if (!filePath || !existsSync(filePath)) return null
    const buf = readFileSync(filePath)
    return `data:image/png;base64,${buf.toString('base64')}`
  })

  // ==================== EXCHANGE (REEL STUDIO) ====================
  ipcMain.handle('exchange:getStatus', () => getExchangeStatus(db, posterDataDir))
  ipcMain.handle('exchange:openPosterDir', async () => {
    if (!existsSync(posterDataDir)) mkdirSync(posterDataDir, { recursive: true })
    await shell.openPath(posterDataDir)
    return posterDataDir
  })
  ipcMain.handle('exchange:openExchangeDir', async () => {
    const st = getExchangeStatus(db, posterDataDir)
    if (!existsSync(st.exchangeDir)) mkdirSync(st.exchangeDir, { recursive: true })
    await shell.openPath(st.exchangeDir)
    return st.exchangeDir
  })
  ipcMain.handle('exchange:importStudio', (_e, profileId?: number | null) => {
    const st = getExchangeStatus(db, posterDataDir)
    const summary = importContentPackFile(db, st.contentPackPath, profileId ?? null)
    db.addLog('success', 'exchange', `Nạp từ Reel Studio: +${summary.imported} bài, trùng ${summary.skippedDuplicate}.`)
    return summary
  })
  ipcMain.handle('exchange:importFile', (_e, payload: { filePath: string; profileId?: number | null }) => {
    const summary = importContentPackFile(db, payload.filePath, payload.profileId ?? null)
    db.addLog('success', 'exchange', `Nạp JSON/CSV: +${summary.imported} bài, trùng ${summary.skippedDuplicate}.`)
    return summary
  })
  ipcMain.handle('exchange:exportStudio', () => {
    const outPath = exportReportToExchangeDir(db, posterDataDir)
    db.addLog('success', 'exchange', `Đã xuất báo cáo về Studio: ${outPath}`)
    return outPath
  })
  ipcMain.handle('exchange:downloadJson', async () => {
    const win = getMainWindow()
    const opts = {
      defaultPath: `9s-fb-report-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    writeFileSync(res.filePath, JSON.stringify(buildExchangeReportPayload(db), null, 2), 'utf8')
    return res.filePath
  })

  // ==================== CHROME PROFILES (VIAs) ====================
  ipcMain.handle('profiles:list', () => db.listProfiles())
  ipcMain.handle('profiles:save', (_e, input: ProfileInput) => db.saveProfile(input))
  ipcMain.handle('profiles:delete', async (_e, id: number) => {
    viaRunner.stopVia(id)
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
    if (!profile) throw new Error('Không tìm thấy VIA')
    await chromeManager.openForManualLogin(profile)
    return true
  })
  ipcMain.handle('profiles:importCookies', async (_e, payload: { profileId: number; rawCookies: string }) => {
    const profile = db.getProfile(payload.profileId)
    if (!profile) throw new Error('Không tìm thấy VIA')
    return chromeManager.importCookiesAndVerify(profile, payload.rawCookies)
  })
  ipcMain.handle('profiles:setExtension', (_e, payload: { profileId: number; extensionDir: string }) => {
    db.updateProfileRuntime(payload.profileId, { extensionDir: payload.extensionDir.trim() })
    db.addLog(
      'info',
      'ext',
      payload.extensionDir.trim()
        ? `Đã gắn thư mục Extension cho VIA #${payload.profileId}: ${payload.extensionDir.trim()}`
        : `Đã gỡ Extension của VIA #${payload.profileId}`,
      { profileId: payload.profileId }
    )
    return db.getProfile(payload.profileId)
  })
  ipcMain.handle('profiles:closeChrome', async (_e, profileId: number) => {
    await chromeManager.closeSession(profileId)
    return true
  })

  // ==================== VIA PARALLEL RUNNER ====================
  ipcMain.handle('viaRunner:getStates', () => viaRunner.getStates())
  ipcMain.handle('viaRunner:checkMany', (_e, profileIds: number[]) => {
    for (const id of profileIds) {
      void viaRunner.checkViaPages(id)
    }
    return true
  })
  ipcMain.handle('viaRunner:runSheetMany', (_e, profileIds: number[]) => {
    for (const id of profileIds) {
      void viaRunner.runViaSheet(id)
    }
    return true
  })
  ipcMain.handle('viaRunner:stop', (_e, profileId: number) => {
    viaRunner.stopVia(profileId)
    return true
  })
  ipcMain.handle('viaRunner:stopAll', () => {
    viaRunner.stopAll()
    scheduler.stop()
    return true
  })

  // ==================== FANPAGES, BLOCKLIST, STATS & REELS ====================
  ipcMain.handle('fanpages:list', (_e, includeBlocked = true) => db.listFanpages(includeBlocked))
  ipcMain.handle('fanpages:addManual', (_e, payload: { url: string; name?: string; profileId?: number | null }) => {
    return db.upsertFanpage({ url: payload.url, name: payload.name, profileId: payload.profileId, source: 'manual' }, false)
  })
  ipcMain.handle('fanpages:pasteList', (_e, payload: { rawText: string; profileId: number | null }) => {
    const parsed = parsePastedPageLines(payload.rawText)
    let added = 0
    let updated = 0
    let skippedBlocked = 0
    let order = db.listFanpages(true).length
    for (const item of parsed) {
      order++
      const up = db.upsertFanpage(
        {
          url: item.url,
          name: item.name || undefined,
          profileId: payload.profileId,
          source: 'pasted',
          sheetOrder: order
        },
        true
      )
      if (up.action === 'added') added++
      else if (up.action === 'updated') updated++
      else skippedBlocked++
    }
    db.addLog('success', 'pages', `Dán list Page: tìm thấy ${parsed.length}, +${added} mới, ${updated} cập nhật, bỏ qua ${skippedBlocked} Page đã chặn.`, {
      profileId: payload.profileId
    })
    return { found: parsed.length, added, updated, skippedBlocked, errors: [] }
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
  ipcMain.handle('fanpages:deleteMany', (_e, ids: number[]) => db.deleteFanpages(ids))
  ipcMain.handle('fanpages:deleteDeadOrZero', (_e, profileId: number | null) =>
    db.deleteDeadOrZeroViewPages(profileId)
  )
  ipcMain.handle('fanpages:scanFromProfile', async (_e, profileId: number) => {
    return scanPagesFromProfile(db, chromeManager, profileId)
  })
  ipcMain.handle('fanpages:scanFromSheetUrl', async (_e, payload: { sheetUrl: string; profileId?: number | null }) => {
    const rows = await loadRowsFromGoogleSheetCsv(payload.sheetUrl)
    const res = scanPagesFromRows(db, rows, payload.profileId ?? db.getSettings().defaultProfileId)
    db.addLog(
      'success',
      'pages',
      `Quét Page từ Trang tính: tìm thấy ${res.found}, thêm ${res.added}, cập nhật ${res.updated}, bỏ qua ${res.skippedBlocked} Page đã chặn.`,
      { profileId: payload.profileId ?? null }
    )
    return res
  })
  ipcMain.handle('fanpages:scanFromFile', (_e, payload: { filePath: string; profileId?: number | null }) => {
    const rows = loadRowsFromLocalFile(payload.filePath)
    const res = scanPagesFromRows(db, rows, payload.profileId ?? db.getSettings().defaultProfileId)
    db.addLog(
      'success',
      'pages',
      `Quét Page từ file: tìm thấy ${res.found}, thêm ${res.added}, cập nhật ${res.updated}, bỏ qua ${res.skippedBlocked} Page đã chặn.`,
      { profileId: payload.profileId ?? null }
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

  // ==================== QUEUE & VERIFY COMMENT ====================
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
    (_e, payload: { ids: number[]; scheduleMode: ScheduleMode; startTimeIso: string; intervalMinutes: number }) => {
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
    return importRowsIntoDatabase(db, rows, {
      scheduleMode: payload.scheduleMode,
      profileId: payload.profileId
    })
  })
  ipcMain.handle('queue:importFile', (_e, payload: { filePath: string; scheduleMode?: ScheduleMode; profileId?: number | null }) => {
    const rows = loadRowsFromLocalFile(payload.filePath)
    return importRowsIntoDatabase(db, rows, {
      scheduleMode: payload.scheduleMode,
      profileId: payload.profileId
    })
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
  ipcMain.handle('logs:list', (_e, payload?: number | { limit?: number; profileId?: number | null }) => {
    if (typeof payload === 'number') return db.listLogs(payload)
    return db.listLogs(payload?.limit ?? 300, payload?.profileId ?? null)
  })
  ipcMain.handle('logs:clear', (_e, profileId?: number | null) => {
    db.clearLogs(profileId ?? null)
    return true
  })
}
