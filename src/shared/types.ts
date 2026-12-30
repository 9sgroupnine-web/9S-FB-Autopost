export type TargetType = 'mbs' | 'fanpage' | 'group' | 'profile' | 'unknown'

export type ChromeMode = 'managed' | 'cdp'

export type ScheduleMode = 'now' | 'local_schedule' | 'mbs_schedule'

export type PostStatus =
  | 'queued'
  | 'scheduled'
  | 'running'
  | 'posted'
  | 'mbs_scheduled'
  | 'paused_checkpoint'
  | 'failed'

export type CommentStatus =
  | 'none'
  | 'pending'
  | 'comment_scheduled'
  | 'comment_pending_verify'
  | 'commented'
  | 'failed'

export interface ChromeProfile {
  id: number
  name: string
  mode: ChromeMode
  userDataDir: string
  cdpPort: number | null
  proxyRaw: string
  lastProxyIp: string
  lastProxyLatencyMs: number | null
  lastProxyCheckedAt: string | null
  lastDetectedLang: string
  status: 'idle' | 'open' | 'running' | 'checkpoint'
  notes: string
  createdAt: string
  updatedAt: string
}

export interface ProfileInput {
  id?: number
  name: string
  mode: ChromeMode
  userDataDir?: string
  cdpPort?: number | null
  proxyRaw?: string
  notes?: string
}

export interface ProxyTestResult {
  ok: boolean
  ip?: string
  country?: string
  latencyMs?: number
  error?: string
}

export interface ParsedProxy {
  protocol: 'http' | 'https' | 'socks5'
  host: string
  port: number
  username?: string
  password?: string
  display: string
}

export interface FanpageRecord {
  id: number
  profileId: number | null
  pageId: string
  name: string
  url: string
  normalizedUrl: string
  targetType: TargetType
  source: 'profile_scan' | 'sheet_scan' | 'created' | 'manual'
  followerCount: number | null
  lastPostAt: string | null
  recentPost1Views: number | null
  recentPost2Views: number | null
  recentPost3Views: number | null
  topGrowthPostUrl: string
  topGrowthPostTitle: string
  topGrowthDelta: number | null
  topGrowthViews: number | null
  topGrowthIsBaseline: boolean
  reelsCountCached: number
  lastScannedAt: string | null
  isBlocked: boolean
  blockReason: string
  blockedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface PageReelRecord {
  id: number
  fanpageId: number
  reelId: string
  url: string
  title: string
  thumbnailUrl: string
  views: number | null
  commentsCount: number | null
  publishedAt: string | null
  capturedAt: string
}

export interface PostViewSnapshot {
  id: number
  fanpageId: number
  postId: string
  url: string
  title: string
  views: number
  publishedAt: string | null
  capturedAt: string
}

export interface QueueItem {
  id: number
  dedupeKey: string
  profileId: number | null
  fanpageId: number | null
  targetUrl: string
  normalizedTargetUrl: string
  targetType: TargetType
  videoPath: string
  caption: string
  commentRaw: string
  commentEffective: string
  scheduleMode: ScheduleMode
  scheduleTime: string | null
  status: PostStatus
  commentStatus: CommentStatus
  postUrl: string
  postId: string
  commentAttempts: number
  errorMessage: string
  screenshotPath: string
  isTargetBlocked: boolean
  postedAt: string | null
  commentedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface QueueItemInput {
  targetUrl: string
  videoPath: string
  caption: string
  comment: string
  scheduleMode?: ScheduleMode
  scheduleTime?: string | null
  profileId?: number | null
}

export interface AppLog {
  id: number
  level: 'info' | 'warn' | 'error' | 'success'
  scope: string
  message: string
  profileId: number | null
  queueItemId: number | null
  screenshotPath: string
  createdAt: string
}

export interface AppSettings {
  defaultCommentPrefix: string
  enableCommentPrefix: boolean
  sheetCsvUrl: string
  linkedCommentFileOrDir: string
  defaultScheduleMode: ScheduleMode
  minDelaySeconds: number
  maxDelaySeconds: number
  maxCommentVerifyRetries: number
  commentVerifyWindowMinutes: number
  reelsScanLimit: number
  defaultProfileId: number | null
  minimizeChromeWhileRunning: boolean
  keepRunningInTray: boolean
  chromeExecutablePath: string
}

export interface ImportSummary {
  totalRows: number
  imported: number
  skippedDuplicate: number
  skippedInvalid: number
  discoveredPages: number
  skippedBlockedPages: number
  errors: string[]
}

export interface ScanPagesResult {
  found: number
  added: number
  updated: number
  skippedBlocked: number
  errors: string[]
}

export interface CreatePageInput {
  profileId: number
  name: string
  category: string
}

export interface CreatePageResult {
  ok: boolean
  fanpage?: FanpageRecord
  checkpoint?: boolean
  screenshotPath?: string
  error?: string
}

export interface PageStatsResult {
  ok: boolean
  fanpage?: FanpageRecord
  reelsScanned: number
  checkpoint?: boolean
  screenshotPath?: string
  error?: string
}

export interface SchedulerState {
  running: boolean
  pausedCheckpoint: boolean
  checkpointMessage: string
  checkpointProfileId: number | null
  currentQueueItemId: number | null
  currentStep: string
  nextRunAt: string | null
  activeProfileId: number | null
}

export interface PostBaselineSnapshot {
  capturedAt: string
  existingIds: string[]
  existingUrls: string[]
}

export interface CandidatePost {
  id: string
  url: string
  caption: string
  publishedAtIso?: string | null
  ageMinutes?: number | null
  source: 'graphql' | 'redirect' | 'toast' | 'dom_scan'
}

export interface VerifyMatchResult {
  confident: boolean
  reason: string
  candidate?: CandidatePost
  score: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultCommentPrefix: '',
  enableCommentPrefix: true,
  sheetCsvUrl: '',
  linkedCommentFileOrDir: '',
  defaultScheduleMode: 'now',
  minDelaySeconds: 45,
  maxDelaySeconds: 120,
  maxCommentVerifyRetries: 6,
  commentVerifyWindowMinutes: 15,
  reelsScanLimit: 20,
  defaultProfileId: null,
  minimizeChromeWhileRunning: false,
  keepRunningInTray: true,
  chromeExecutablePath: ''
}

export const STANDARD_IMPORT_COLUMNS = [
  'target_url',
  'video_path',
  'caption',
  'comment'
] as const
