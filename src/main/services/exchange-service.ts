import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { ExchangeStatus, ImportSummary, UpdateCheckResult } from '../../shared/types'
import type { AppDatabase } from '../database'
import { importRowsIntoDatabase, mapRowsToFourColumns, parseCsv, type StandardFourColRow } from './importers'

export function getDefaultExchangeDir(posterDataDir: string): string {
  const configuredWin = 'C:\\ReelStudio\\reel-exchange'
  if (process.platform === 'win32' && existsSync('C:\\ReelStudio')) {
    return configuredWin
  }
  return join(posterDataDir, 'reel-exchange')
}

export function getExchangeStatus(db: AppDatabase, posterDataDir: string): ExchangeStatus {
  const settings = db.getSettings()
  const exchangeDir = settings.exchangeDir?.trim() || getDefaultExchangeDir(posterDataDir)
  const contentPackPath = join(exchangeDir, 'content-pack.json')
  const lastReportPath = join(exchangeDir, 'poster-report.json')

  let hasContentPack = false
  let contentPackCount = 0

  if (existsSync(contentPackPath)) {
    hasContentPack = true
    try {
      const parsed = JSON.parse(readFileSync(contentPackPath, 'utf8')) as unknown
      if (Array.isArray(parsed)) contentPackCount = parsed.length
      else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>
        const arr = obj.items || obj.posts || obj.videos || obj.rows
        if (Array.isArray(arr)) contentPackCount = arr.length
      }
    } catch {
      contentPackCount = 0
    }
  }

  return {
    exchangeDir,
    posterDir: posterDataDir,
    hasContentPack,
    contentPackPath,
    contentPackCount,
    postedHistoryCount: db.countPostedHistory(),
    lastReportPath: existsSync(lastReportPath) ? lastReportPath : ''
  }
}

function normalizeJsonToFourRows(raw: unknown): StandardFourColRow[] {
  let list: unknown[] = []
  if (Array.isArray(raw)) {
    list = raw
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const arr = obj.items || obj.posts || obj.videos || obj.rows || obj.data
    if (Array.isArray(arr)) list = arr
  }

  return list
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null
      const r = entry as Record<string, unknown>
      return {
        target_url: String(r.target_url || r.targetUrl || r.page_url || r.pageUrl || r.url || '').trim(),
        video_path: String(r.video_path || r.videoPath || r.file_path || r.filePath || r.video || '').trim(),
        caption: String(r.caption || r.content || r.description || r.title || '').trim(),
        comment: String(r.comment || r.first_comment || r.firstComment || r.cmt || r.link || '').trim()
      }
    })
    .filter((r): r is StandardFourColRow => r !== null)
}

export function importContentPackFile(
  db: AppDatabase,
  filePath: string,
  profileId?: number | null
): ImportSummary {
  if (!existsSync(filePath)) {
    throw new Error(`Không tìm thấy file trao đổi: ${filePath}`)
  }
  const text = readFileSync(filePath, 'utf8')
  const rows = filePath.toLowerCase().endsWith('.json')
    ? normalizeJsonToFourRows(JSON.parse(text))
    : mapRowsToFourColumns(parseCsv(text))

  return importRowsIntoDatabase(db, rows, { profileId: profileId ?? null })
}

export function buildExchangeReportPayload(db: AppDatabase): Record<string, unknown> {
  const profiles = db.listProfiles()
  const fanpages = db.listFanpages(true)
  const queue = db.listQueueItems()
  const posted = queue.filter((q) => q.status === 'posted' || q.status === 'mbs_scheduled')

  return {
    app: '9S FB Studio Poster',
    version: '2.0.0',
    exportedAt: new Date().toISOString(),
    summary: {
      totalVias: profiles.length,
      totalPages: fanpages.length,
      blockedPages: fanpages.filter((f) => f.isBlocked).length,
      postedHistoryCount: posted.length,
      pendingVerifyComments: queue.filter((q) => q.commentStatus === 'comment_pending_verify').length
    },
    vias: profiles.map((p) => ({
      id: p.id,
      name: p.name,
      loginState: p.loginState,
      delaySeconds: p.delaySeconds,
      minCooldownHours: p.minCooldownHours,
      lastRunTotal: p.lastRunTotal,
      lastRunOk: p.lastRunOk,
      lastRunWarn: p.lastRunWarn,
      lastRunFail: p.lastRunFail
    })),
    pages: fanpages.map((f) => ({
      id: f.id,
      profileId: f.profileId,
      pageId: f.pageId,
      name: f.name,
      url: f.url,
      pageStatus: f.pageStatus,
      followerCount: f.followerCount,
      recentPost1Views: f.recentPost1Views,
      recentPost2Views: f.recentPost2Views,
      recentPost3Views: f.recentPost3Views,
      maxView: f.maxView,
      lastPostAt: f.lastPostAt,
      isBlocked: f.isBlocked
    })),
    postedItems: posted.map((q) => ({
      id: q.id,
      targetUrl: q.targetUrl,
      videoPath: q.videoPath,
      postUrl: q.postUrl,
      postId: q.postId,
      status: q.status,
      commentStatus: q.commentStatus,
      postedAt: q.postedAt,
      commentedAt: q.commentedAt
    }))
  }
}

export function exportReportToExchangeDir(db: AppDatabase, posterDataDir: string): string {
  const settings = db.getSettings()
  const exchangeDir = settings.exchangeDir?.trim() || getDefaultExchangeDir(posterDataDir)
  if (!existsSync(exchangeDir)) mkdirSync(exchangeDir, { recursive: true })
  const outPath = join(exchangeDir, 'poster-report.json')
  writeFileSync(outPath, JSON.stringify(buildExchangeReportPayload(db), null, 2), 'utf8')
  return outPath
}

export async function checkLatestGitHubRelease(currentVersion: string): Promise<UpdateCheckResult> {
  const repo = '9sgroupnine-web/9S-FB-Autopost'
  const fallbackUrl = `https://github.com/${repo}/releases`
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { 'User-Agent': '9S-FB-Studio-Poster/2.0.0' }
    })
    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: fallbackUrl,
        error: `Không kiểm tra được bản mới (HTTP ${res.status})`
      }
    }
    const data = (await res.json()) as { tag_name?: string; html_url?: string }
    const latest = String(data.tag_name || currentVersion).replace(/^v/i, '')
    const cur = currentVersion.replace(/^v/i, '')
    return {
      currentVersion: cur,
      latestVersion: latest,
      hasUpdate: latest !== cur && compareSemver(latest, cur) > 0,
      releaseUrl: data.html_url || fallbackUrl
    }
  } catch (err) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: fallbackUrl,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => Number.parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] || 0
    const db = pb[i] || 0
    if (da > db) return 1
    if (da < db) return -1
  }
  return 0
}
