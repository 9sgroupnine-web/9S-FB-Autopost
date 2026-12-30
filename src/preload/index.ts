import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppSettings,
  CreatePageInput,
  ProfileInput,
  QueueItemInput,
  ScheduleMode,
  SchedulerState
} from '../shared/types'

const api = {
  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),

  // Dialogs & Shell
  pickFile: (filters?: { name: string; extensions: string[] }[]) =>
    ipcRenderer.invoke('dialog:pickFile', filters),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  openUrl: (url: string) => ipcRenderer.invoke('shell:openUrl', url),
  readScreenshotDataUrl: (filePath: string) =>
    ipcRenderer.invoke('screenshot:readDataUrl', filePath),

  // Profiles & Proxy
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  saveProfile: (input: ProfileInput) => ipcRenderer.invoke('profiles:save', input),
  deleteProfile: (id: number) => ipcRenderer.invoke('profiles:delete', id),
  testProxy: (payload: { profileId?: number; proxyRaw: string }) =>
    ipcRenderer.invoke('profiles:testProxy', payload),
  openLogin: (profileId: number) => ipcRenderer.invoke('profiles:openLogin', profileId),
  closeChrome: (profileId: number) => ipcRenderer.invoke('profiles:closeChrome', profileId),

  // Fanpages, Blocklist, Stats & Reels
  listFanpages: (includeBlocked = true) => ipcRenderer.invoke('fanpages:list', includeBlocked),
  addManualFanpage: (payload: { url: string; name?: string; profileId?: number | null }) =>
    ipcRenderer.invoke('fanpages:addManual', payload),
  setFanpageBlocked: (payload: { id: number; blocked: boolean; reason?: string }) =>
    ipcRenderer.invoke('fanpages:setBlocked', payload),
  assignFanpageProfile: (payload: { fanpageId: number; profileId: number | null }) =>
    ipcRenderer.invoke('fanpages:assignProfile', payload),
  deleteFanpage: (id: number) => ipcRenderer.invoke('fanpages:delete', id),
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

  // Queue & 4-col Import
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
  listLogs: (limit = 300) => ipcRenderer.invoke('logs:list', limit),
  clearLogs: () => ipcRenderer.invoke('logs:clear')
}

export type DesktopApi = typeof api

contextBridge.exposeInMainWorld('api', api)
