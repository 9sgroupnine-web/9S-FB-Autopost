import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppSettings,
  CreatePageInput,
  ProfileInput,
  QueueItemInput,
  ScheduleMode,
  SchedulerState,
  ViaRunState
} from '../shared/types'

const api = {
  // Settings & App
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),

  // Dialogs & Shell
  pickFile: (filters?: { name: string; extensions: string[] }[]) =>
    ipcRenderer.invoke('dialog:pickFile', filters),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  openUrl: (url: string) => ipcRenderer.invoke('shell:openUrl', url),
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:openPath', targetPath),
  readScreenshotDataUrl: (filePath: string) =>
    ipcRenderer.invoke('screenshot:readDataUrl', filePath),

  // Exchange (Reel Studio)
  getExchangeStatus: () => ipcRenderer.invoke('exchange:getStatus'),
  openPosterDir: () => ipcRenderer.invoke('exchange:openPosterDir'),
  openExchangeDir: () => ipcRenderer.invoke('exchange:openExchangeDir'),
  importStudioPack: (profileId?: number | null) =>
    ipcRenderer.invoke('exchange:importStudio', profileId),
  importExchangeFile: (payload: { filePath: string; profileId?: number | null }) =>
    ipcRenderer.invoke('exchange:importFile', payload),
  exportStudioReport: () => ipcRenderer.invoke('exchange:exportStudio'),
  downloadReportJson: () => ipcRenderer.invoke('exchange:downloadJson'),

  // Profiles (VIAs) & Proxy
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  saveProfile: (input: ProfileInput) => ipcRenderer.invoke('profiles:save', input),
  deleteProfile: (id: number) => ipcRenderer.invoke('profiles:delete', id),
  testProxy: (payload: { profileId?: number; proxyRaw: string }) =>
    ipcRenderer.invoke('profiles:testProxy', payload),
  openLogin: (profileId: number) => ipcRenderer.invoke('profiles:openLogin', profileId),
  importCookies: (payload: { profileId: number; rawCookies: string }) =>
    ipcRenderer.invoke('profiles:importCookies', payload),
  setExtension: (payload: { profileId: number; extensionDir: string }) =>
    ipcRenderer.invoke('profiles:setExtension', payload),
  closeChrome: (profileId: number) => ipcRenderer.invoke('profiles:closeChrome', profileId),

  // VIA Parallel Runner
  getViaRunStates: () => ipcRenderer.invoke('viaRunner:getStates'),
  checkVias: (profileIds: number[]) => ipcRenderer.invoke('viaRunner:checkMany', profileIds),
  runSheetVias: (profileIds: number[]) => ipcRenderer.invoke('viaRunner:runSheetMany', profileIds),
  stopVia: (profileId: number) => ipcRenderer.invoke('viaRunner:stop', profileId),
  stopAllVias: () => ipcRenderer.invoke('viaRunner:stopAll'),
  onViaRunStates: (callback: (states: Record<number, ViaRunState>) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, states: Record<number, ViaRunState>) =>
      callback(states)
    ipcRenderer.on('viaRunner:state', listener)
    return () => ipcRenderer.removeListener('viaRunner:state', listener)
  },

  // Fanpages, Blocklist, Stats & Reels
  listFanpages: (includeBlocked = true) => ipcRenderer.invoke('fanpages:list', includeBlocked),
  addManualFanpage: (payload: { url: string; name?: string; profileId?: number | null }) =>
    ipcRenderer.invoke('fanpages:addManual', payload),
  pastePageList: (payload: { rawText: string; profileId: number | null }) =>
    ipcRenderer.invoke('fanpages:pasteList', payload),
  setFanpageBlocked: (payload: { id: number; blocked: boolean; reason?: string }) =>
    ipcRenderer.invoke('fanpages:setBlocked', payload),
  assignFanpageProfile: (payload: { fanpageId: number; profileId: number | null }) =>
    ipcRenderer.invoke('fanpages:assignProfile', payload),
  deleteFanpage: (id: number) => ipcRenderer.invoke('fanpages:delete', id),
  deleteFanpages: (ids: number[]) => ipcRenderer.invoke('fanpages:deleteMany', ids),
  deleteDeadOrZeroPages: (profileId: number | null) =>
    ipcRenderer.invoke('fanpages:deleteDeadOrZero', profileId),
  scanPagesFromProfile: (profileId: number) =>
    ipcRenderer.invoke('fanpages:scanFromProfile', profileId),
  scanPagesFromSheetUrl: (payload: { sheetUrl: string; profileId?: number | null }) =>
    ipcRenderer.invoke('fanpages:scanFromSheetUrl', payload),
  scanPagesFromFile: (payload: { filePath: string; profileId?: number | null }) =>
    ipcRenderer.invoke('fanpages:scanFromFile', payload),
  createQuickPage: (input: CreatePageInput) => ipcRenderer.invoke('fanpages:createQuick', input),
  scanPageStatsAndReels: (fanpageId: number) =>
    ipcRenderer.invoke('fanpages:scanStatsAndReels', fanpageId),
  listReelsByFanpage: (fanpageId: number) => ipcRenderer.invoke('fanpages:listReels', fanpageId),
  listSnapshotsByFanpage: (payload: { fanpageId: number; postId?: string }) =>
    ipcRenderer.invoke('fanpages:listSnapshots', payload),

  // Queue & Verify Comment
  listQueueItems: () => ipcRenderer.invoke('queue:list'),
  addQueueItem: (input: QueueItemInput) => ipcRenderer.invoke('queue:add', input),
  updateQueueItem: (payload: { id: number; patch: Record<string, unknown> }) =>
    ipcRenderer.invoke('queue:update', payload),
  deleteQueueItems: (ids: number[]) => ipcRenderer.invoke('queue:delete', ids),
  bulkScheduleQueueItems: (payload: {
    ids: number[]
    scheduleMode: ScheduleMode
    startTimeIso: string
    intervalMinutes: number
  }) => ipcRenderer.invoke('queue:bulkSchedule', payload),
  importSheetUrl: (payload: { sheetUrl: string; scheduleMode?: ScheduleMode; profileId?: number | null }) =>
    ipcRenderer.invoke('queue:importSheetUrl', payload),
  importFile: (payload: { filePath: string; scheduleMode?: ScheduleMode; profileId?: number | null }) =>
    ipcRenderer.invoke('queue:importFile', payload),
  runSingleNow: (id: number) => ipcRenderer.invoke('queue:runSingleNow', id),
  verifyCommentNow: (id: number) => ipcRenderer.invoke('queue:verifyCommentNow', id),

  // Scheduler
  getSchedulerState: () => ipcRenderer.invoke('scheduler:getState'),
  startScheduler: () => ipcRenderer.invoke('scheduler:start'),
  stopScheduler: () => ipcRenderer.invoke('scheduler:stop'),
  resumeCheckpoint: () => ipcRenderer.invoke('scheduler:resumeCheckpoint'),
  onSchedulerState: (callback: (state: SchedulerState) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: SchedulerState) => callback(state)
    ipcRenderer.on('scheduler:state', listener)
    return () => ipcRenderer.removeListener('scheduler:state', listener)
  },

  // Logs
  listLogs: (payload?: number | { limit?: number; profileId?: number | null }) =>
    ipcRenderer.invoke('logs:list', payload),
  clearLogs: (profileId?: number | null) => ipcRenderer.invoke('logs:clear', profileId)
}

export type DesktopApi = typeof api

contextBridge.exposeInMainWorld('api', api)
