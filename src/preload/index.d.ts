import type {
  AppLog,
  AppSettings,
  ChromeProfile,
  CreatePageInput,
  CreatePageResult,
  ExchangeStatus,
  FanpageRecord,
  ImportSummary,
  PageReelRecord,
  PageStatsResult,
  PostViewSnapshot,
  ProfileInput,
  ProxyTestResult,
  QueueItem,
  QueueItemInput,
  ScanPagesResult,
  ScheduleMode,
  SchedulerState,
  UpdateCheckResult,
  ViaRunState
} from '../shared/types'

export interface RendererApi {
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  checkUpdate(): Promise<UpdateCheckResult>
  pickFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>
  pickFolder(): Promise<string | null>
  openUrl(url: string): Promise<void>
  openPath(targetPath: string): Promise<string>
  readScreenshotDataUrl(filePath: string): Promise<string | null>
  getExchangeStatus(): Promise<ExchangeStatus>
  openPosterDir(): Promise<string>
  openExchangeDir(): Promise<string>
  importStudioPack(profileId?: number | null): Promise<ImportSummary>
  importExchangeFile(payload: { filePath: string; profileId?: number | null }): Promise<ImportSummary>
  exportStudioReport(): Promise<string>
  downloadReportJson(): Promise<string | null>
  listProfiles(): Promise<ChromeProfile[]>
  saveProfile(input: ProfileInput): Promise<ChromeProfile>
  deleteProfile(id: number): Promise<boolean>
  testProxy(payload: { profileId?: number; proxyRaw: string }): Promise<ProxyTestResult>
  openLogin(profileId: number): Promise<boolean>
  importCookies(payload: {
    profileId: number
    rawCookies: string
  }): Promise<{ ok: boolean; cookieCount: number; loggedIn: boolean; message: string }>
  setExtension(payload: { profileId: number; extensionDir: string }): Promise<ChromeProfile | null>
  closeChrome(profileId: number): Promise<boolean>
  getViaRunStates(): Promise<Record<number, ViaRunState>>
  checkVias(profileIds: number[]): Promise<boolean>
  runSheetVias(profileIds: number[]): Promise<boolean>
  stopVia(profileId: number): Promise<boolean>
  stopAllVias(): Promise<boolean>
  onViaRunStates(callback: (states: Record<number, ViaRunState>) => void): () => void
  listFanpages(includeBlocked?: boolean): Promise<FanpageRecord[]>
  addManualFanpage(payload: {
    url: string
    name?: string
    profileId?: number | null
  }): Promise<{ record: FanpageRecord | null; action: string }>
  pastePageList(payload: { rawText: string; profileId: number | null }): Promise<ScanPagesResult>
  setFanpageBlocked(payload: {
    id: number
    blocked: boolean
    reason?: string
  }): Promise<FanpageRecord | null>
  assignFanpageProfile(payload: {
    fanpageId: number
    profileId: number | null
  }): Promise<FanpageRecord | null>
  deleteFanpage(id: number): Promise<boolean>
  deleteFanpages(ids: number[]): Promise<number>
  deleteDeadOrZeroPages(profileId: number | null): Promise<number>
  scanPagesFromProfile(profileId: number): Promise<ScanPagesResult>
  scanPagesFromSheetUrl(payload: {
    sheetUrl: string
    profileId?: number | null
  }): Promise<ScanPagesResult>
  scanPagesFromFile(payload: {
    filePath: string
    profileId?: number | null
  }): Promise<ScanPagesResult>
  createQuickPage(input: CreatePageInput): Promise<CreatePageResult>
  scanPageStatsAndReels(fanpageId: number): Promise<PageStatsResult>
  listReelsByFanpage(fanpageId: number): Promise<PageReelRecord[]>
  listSnapshotsByFanpage(payload: {
    fanpageId: number
    postId?: string
  }): Promise<PostViewSnapshot[]>
  listQueueItems(): Promise<QueueItem[]>
  addQueueItem(input: QueueItemInput): Promise<{
    item: QueueItem | null
    duplicate: boolean
    discoveredPage: boolean
    skippedBlockedPage: boolean
  }>
  updateQueueItem(payload: {
    id: number
    patch: Record<string, unknown>
  }): Promise<QueueItem | null>
  deleteQueueItems(ids: number[]): Promise<boolean>
  bulkScheduleQueueItems(payload: {
    ids: number[]
    scheduleMode: ScheduleMode
    startTimeIso: string
    intervalMinutes: number
  }): Promise<number>
  importSheetUrl(payload: {
    sheetUrl: string
    scheduleMode?: ScheduleMode
    profileId?: number | null
  }): Promise<ImportSummary>
  importFile(payload: {
    filePath: string
    scheduleMode?: ScheduleMode
    profileId?: number | null
  }): Promise<ImportSummary>
  runSingleNow(id: number): Promise<boolean>
  verifyCommentNow(id: number): Promise<{ ok: boolean; message: string }>
  getSchedulerState(): Promise<SchedulerState>
  startScheduler(): Promise<SchedulerState>
  stopScheduler(): Promise<SchedulerState>
  resumeCheckpoint(): Promise<SchedulerState>
  onSchedulerState(callback: (state: SchedulerState) => void): () => void
  listLogs(payload?: number | { limit?: number; profileId?: number | null }): Promise<AppLog[]>
  clearLogs(profileId?: number | null): Promise<boolean>
}

declare global {
  interface Window {
    api: RendererApi
  }
}
