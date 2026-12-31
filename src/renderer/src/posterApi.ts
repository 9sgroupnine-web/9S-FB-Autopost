export interface PosterAccount {
  name: string
  enabled: boolean
  hasProfile: boolean
  extConfigured: boolean
  extName: string
  hasMeoExt: boolean
  hasSheet: boolean
  sheetUrl: string
  delaySeconds: number
  minHoursBetweenPosts: number
  commentPrefix: string
  startRow: number
  skipUnavailable: boolean
  hasProxy: boolean
  proxyMasked: string
  running: boolean
  runMode: string | null
  startedAt: string | null
  savedPagesCount: number
  pageCheckSummary: {
    total?: number
    checked?: number
    admin?: number
    hot?: number
    viewOnly?: number
    missing?: number
    error?: number
  } | null
  sheetProgress: {
    total: number
    done: number
    skipped: number
    error: number
    source: string
  }
  lastBatch: {
    csvPath?: string
    statePath?: string
    count?: number
  } | null
}

export interface PosterPageRow {
  id: string
  pageUrl: string
  label: string
  pageName: string
  status: string
  note?: string
  followers?: number | null
  followersLabel?: string
  recentLabels: string[]
  maxViews: number
  avgViews: number | null
  lastPostHoursAgo: number | null
}

export interface PageCheckReport {
  exists: boolean
  checkedAt?: string
  finished?: boolean
  results: Array<{
    rowNum?: number
    id?: string
    pageUrl: string
    pageName?: string
    status?: string
    note?: string
    followers?: number | null
    followersLabel?: string
    recentLabels?: string[]
    maxViews?: number
    avgViews?: number | null
    lastPostHoursAgo?: number | null
  }>
  summary?: {
    total?: number
    checked?: number
    admin?: number
    hot?: number
    viewOnly?: number
    missing?: number
    error?: number
  }
}

export interface BlockedPageEntry {
  pageUrl: string
  name?: string
  reason?: string
  blockedAt?: string
}

export interface ExchangeInfo {
  exchangeDir?: string
  contentPackFile?: string
  contentPackExists?: boolean
  contentPackCount?: number
  contentPackMissing?: number
  contentPackExportedAt?: string | null
  postedReportFile?: string
  postedReportExists?: boolean
  localHistoryCount?: number
}

export interface FbLogEntry {
  ts: string
  name: string
  text: string
  level: 'info' | 'warn' | 'error' | 'success'
}

export interface ScannedReel {
  reelId: string
  reelUrl: string
  viewsLabel?: string
  views?: number
  viewsNum?: number
  thumb?: string
  caption?: string
}

let cachedBase = 'http://127.0.0.1:3456'

export async function initApiBase(): Promise<string> {
  try {
    if (window.desktop?.getMeta) {
      const meta = await window.desktop.getMeta()
      if (meta?.apiBase) cachedBase = meta.apiBase
    }
  } catch {
    // fallback default 127.0.0.1:3456
  }
  return cachedBase
}

export function getApiBase(): string {
  return cachedBase
}

async function reqJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${cachedBase}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    }
  })
  const text = await res.text()
  let data: unknown = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { raw: text }
  }
  if (!res.ok) {
    const errObj = data as { error?: string }
    throw new Error(errObj?.error || `HTTP ${res.status}`)
  }
  return data as T
}

export const posterApi = {
  getInfo: () => reqJson<{ ok?: boolean; port?: number; posterDir?: string }>('/api/info'),
  checkUpdate: () =>
    reqJson<{
      ok: boolean
      hasUpdate: boolean
      currentVersion: string
      latestVersion: string
      releaseUrl: string
      error?: string
    }>('/api/update/check'),

  getExchangeInfo: () => reqJson<ExchangeInfo>('/api/exchange/info'),
  importPack: (body: { pack?: unknown; csvText?: string; filePath?: string; sourceLabel?: string }) =>
    reqJson<{ ok: boolean; contents?: unknown[]; packInfo?: { missingCount?: number }; error?: string }>(
      '/api/exchange/import-pack',
      { method: 'POST', body: JSON.stringify(body) }
    ),
  exportReport: () =>
    reqJson<{ ok: boolean; file?: string; postedReportFile?: string }>(
      '/api/exchange/export-report',
      { method: 'POST', body: JSON.stringify({}) }
    ),
  downloadReportRaw: async (): Promise<string> => {
    const res = await fetch(`${cachedBase}/api/exchange/export-report/download`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  },

  listAccounts: () =>
    reqJson<{
      available: boolean
      accounts: PosterAccount[]
      blockedPagesCount: number
      postedHistoryCount?: number
    }>('/api/poster/accounts'),
  saveAccount: (payload: {
    name: string
    sheetUrl?: string
    proxy?: string
    clearProxy?: boolean
    delaySeconds?: number
    minHoursBetweenPosts?: number
    commentPrefix?: string
  }) =>
    reqJson<{ ok: boolean; accounts: PosterAccount[] }>('/api/poster/accounts', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteAccount: (name: string) =>
    reqJson<{ ok: boolean; accounts: PosterAccount[] }>(
      `/api/poster/accounts/${encodeURIComponent(name)}`,
      { method: 'DELETE' }
    ),
  runAccountAction: (
    name: string,
    action:
      | 'login'
      | 'extensions'
      | 'open-chrome'
      | 'check-pages'
      | 'stop'
      | 'resume-batch'
      | 'run-sheet'
      | 'test-sheet'
      | 'dry-run'
      | 'retry-skipped'
      | 'retry-failed'
      | 'reset-state'
      | 'wipe-data'
  ) =>
    reqJson<{ ok: boolean; count?: number; source?: string; [k: string]: unknown }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/${action}`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  loginWithCookie: (name: string, cookie: string, clearExisting = true, verify = true) =>
    reqJson<{ ok: boolean; status?: string; message: string }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/login-cookie`,
      { method: 'POST', body: JSON.stringify({ cookie, clearExisting, verify }) }
    ),
  runAllSheets: (names: string[]) =>
    reqJson<{
      ok: boolean
      started: string[]
      skipped: Array<{ name: string; reason: string }>
    }>('/api/poster/run-all-sheets', {
      method: 'POST',
      body: JSON.stringify({ names })
    }),
  stopAll: () =>
    reqJson<{ ok: boolean }>('/api/poster/stop-all', {
      method: 'POST',
      body: JSON.stringify({})
    }),

  getAccountPages: (name: string) =>
    reqJson<{ name: string; pages: PosterPageRow[] }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/pages`
    ),
  getAccountProgress: (name: string) =>
    reqJson<{
      name: string
      total: number
      done: number
      skipped: number
      error: number
      source: string
      entries: Array<{
        rowNum: number | string
        status: string
        id?: string
        pageUrl?: string
        reason?: string
        finishedAt?: string
      }>
    }>(`/api/poster/accounts/${encodeURIComponent(name)}/progress`),
  getPageCheck: (name: string) =>
    reqJson<PageCheckReport>(
      `/api/poster/accounts/${encodeURIComponent(name)}/page-check`
    ),
  saveAccountPages: (name: string, pages: Array<{ id?: string; pageUrl: string; label?: string }>) =>
    reqJson<{ ok: boolean; pages: PosterPageRow[] }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/pages`,
      { method: 'POST', body: JSON.stringify({ pages }) }
    ),
  importPagesFromSheet: (name: string) =>
    reqJson<{
      ok: boolean
      pages: PosterPageRow[]
      blockedSkipped?: number
      duplicateSkipped?: number
      invalidSkipped?: number
      totalRowsScanned?: number
      detectedHeaderRow?: number
      count?: number
    }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/import-sheet-pages`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  importPagesFromVia: (name: string) =>
    reqJson<{ ok: boolean; pages: PosterPageRow[]; blockedSkipped?: number; count?: number }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/import-via-pages`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  getAccountLogs: (name: string) =>
    reqJson<{ name: string; lines: string[]; screenshots: string[] }>(
      `/api/poster/accounts/${encodeURIComponent(name)}/logs`
    ),
  getScreenshotUrl: (name: string, file: string) =>
    `${cachedBase}/api/screenshot/${encodeURIComponent(name)}/${encodeURIComponent(file)}`,

  getBlockedPages: () =>
    reqJson<{ blocked: BlockedPageEntry[] }>('/api/poster/blocked-pages'),
  addBlockedPages: (pages: Array<{ pageUrl: string; name?: string }>, reason = 'Đã lọc/chặn') =>
    reqJson<{ ok: boolean; blocked: BlockedPageEntry[]; added?: number }>(
      '/api/poster/blocked-pages',
      { method: 'POST', body: JSON.stringify({ pages, reason }) }
    ),
  removeBlockedPage: (pageUrl: string) =>
    reqJson<{ ok: boolean }>(`/api/poster/blocked-pages?pageUrl=${encodeURIComponent(pageUrl)}`, {
      method: 'DELETE'
    }),
  clearBlockedPages: () =>
    reqJson<{ ok: boolean }>('/api/poster/blocked-pages?all=1', { method: 'DELETE' }),

  scanPageReels: (pageUrl: string, accountName: string, maxReels = 12) =>
    reqJson<{ ok: boolean; reels?: ScannedReel[]; items?: ScannedReel[]; error?: string }>(
      '/api/poster/pages/scan-reels',
      { method: 'POST', body: JSON.stringify({ pageUrl, accountName, maxReels }) }
    ),
  getPageHistory: (pageUrl: string) =>
    reqJson<{ items?: unknown[]; history?: unknown[] }>(
      `/api/poster/pages/history?pageUrl=${encodeURIComponent(pageUrl)}`
    ),

  testProxy: (proxy: string) =>
    reqJson<{ ok: boolean; ip: string; ms: number; server: string }>('/api/test-proxy', {
      method: 'POST',
      body: JSON.stringify({ proxy })
    }),
  openFolder: (which: 'poster' | 'exchange' | 'queue') =>
    reqJson<{ ok: boolean }>('/api/open-folder', {
      method: 'POST',
      body: JSON.stringify({ which })
    }),

  subscribeEvents: (handlers: {
    onStatus?: (data: { accounts: PosterAccount[]; blockedPagesCount?: number }) => void
    onLog?: (entry: FbLogEntry) => void
  }): (() => void) => {
    const es = new EventSource(`${cachedBase}/api/events`)
    es.addEventListener('fb_status', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data)
        handlers.onStatus?.(data)
      } catch {
        // ignore parse error
      }
    })
    es.addEventListener('fb_log', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data)
        handlers.onLog?.(data)
      } catch {
        // ignore
      }
    })
    return () => es.close()
  }
}
