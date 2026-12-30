import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import {
  DEFAULT_SETTINGS,
  type AppLog,
  type AppSettings,
  type ChromeProfile,
  type CommentStatus,
  type FanpageRecord,
  type PageHealthStatus,
  type PageReelRecord,
  type PostStatus,
  type PostViewSnapshot,
  type ProfileInput,
  type QueueItem,
  type QueueItemInput,
  type ScheduleMode,
  type TargetType,
  type ViaLoginState
} from '../shared/types'
import {
  composeEffectiveComment,
  computeQueueDedupeKey,
  detectTargetTypeFromUrl,
  extractEntityIdFromUrl,
  guessNameFromUrl,
  normalizeFacebookUrl
} from './utils/url-and-hash'

export interface ScannedPostInput {
  postId: string
  url: string
  title: string
  thumbnailUrl?: string
  views: number | null
  commentsCount?: number | null
  publishedAt?: string | null
}

function nowIso(): string {
  return new Date().toISOString()
}

function computePageHealth(
  recentViews: (number | null)[],
  explicitStatus?: PageHealthStatus
): { pageStatus: PageHealthStatus; maxView: number | null } {
  const nums = recentViews.filter((v): v is number => v !== null && Number.isFinite(v))
  const maxView = nums.length > 0 ? Math.max(...nums) : null
  if (explicitStatus === 'dead' || explicitStatus === 'error') {
    return { pageStatus: explicitStatus, maxView }
  }
  if (maxView !== null && maxView >= 200) {
    return { pageStatus: 'reach', maxView }
  }
  if (explicitStatus === 'alive' || nums.length > 0) {
    return { pageStatus: 'alive', maxView }
  }
  return { pageStatus: 'unknown', maxView }
}

function rowToProfile(row: Record<string, SqlValue>): ChromeProfile {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    mode: (row.mode === 'cdp' ? 'cdp' : 'managed') as 'managed' | 'cdp',
    userDataDir: String(row.user_data_dir || ''),
    cdpPort: row.cdp_port === null || row.cdp_port === undefined ? null : Number(row.cdp_port),
    proxyRaw: String(row.proxy_raw || ''),
    sheetUrl: String(row.sheet_url || ''),
    delaySeconds: Number(row.delay_seconds ?? 35),
    minCooldownHours: Number(row.min_cooldown_hours ?? 3),
    commentPrefix: String(row.comment_prefix || ''),
    extensionDir: String(row.extension_dir || ''),
    loginState: String(row.login_state || 'unknown') as ViaLoginState,
    lastProxyIp: String(row.last_proxy_ip || ''),
    lastProxyLatencyMs:
      row.last_proxy_latency_ms === null || row.last_proxy_latency_ms === undefined
        ? null
        : Number(row.last_proxy_latency_ms),
    lastProxyCheckedAt: row.last_proxy_checked_at ? String(row.last_proxy_checked_at) : null,
    lastDetectedLang: String(row.last_detected_lang || ''),
    status: String(row.status || 'idle') as ChromeProfile['status'],
    lastRunTotal: Number(row.last_run_total || 0),
    lastRunOk: Number(row.last_run_ok || 0),
    lastRunWarn: Number(row.last_run_warn || 0),
    lastRunFail: Number(row.last_run_fail || 0),
    lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || '')
  }
}

function rowToFanpage(row: Record<string, SqlValue>): FanpageRecord {
  const r1 = row.recent_post_1_views === null || row.recent_post_1_views === undefined ? null : Number(row.recent_post_1_views)
  const r2 = row.recent_post_2_views === null || row.recent_post_2_views === undefined ? null : Number(row.recent_post_2_views)
  const r3 = row.recent_post_3_views === null || row.recent_post_3_views === undefined ? null : Number(row.recent_post_3_views)
  const storedMax = row.max_view === null || row.max_view === undefined ? null : Number(row.max_view)
  const nums = [r1, r2, r3].filter((v): v is number => v !== null && Number.isFinite(v))
  const maxView = storedMax ?? (nums.length > 0 ? Math.max(...nums) : null)

  return {
    id: Number(row.id),
    profileId: row.profile_id === null || row.profile_id === undefined ? null : Number(row.profile_id),
    pageId: String(row.page_id || ''),
    name: String(row.name || ''),
    url: String(row.url || ''),
    normalizedUrl: String(row.normalized_url || ''),
    targetType: String(row.target_type || 'unknown') as TargetType,
    source: String(row.source || 'manual') as FanpageRecord['source'],
    sheetOrder: Number(row.sheet_order || 0),
    pageStatus: String(row.page_status || 'unknown') as PageHealthStatus,
    followerCount:
      row.follower_count === null || row.follower_count === undefined
        ? null
        : Number(row.follower_count),
    lastPostAt: row.last_post_at ? String(row.last_post_at) : null,
    recentPost1Views: r1,
    recentPost2Views: r2,
    recentPost3Views: r3,
    maxView,
    topGrowthPostUrl: String(row.top_growth_post_url || ''),
    topGrowthPostTitle: String(row.top_growth_post_title || ''),
    topGrowthDelta:
      row.top_growth_delta === null || row.top_growth_delta === undefined
        ? null
        : Number(row.top_growth_delta),
    topGrowthViews:
      row.top_growth_views === null || row.top_growth_views === undefined
        ? null
        : Number(row.top_growth_views),
    topGrowthIsBaseline: Number(row.top_growth_is_baseline || 0) === 1,
    reelsCountCached: Number(row.reels_count_cached || 0),
    lastScannedAt: row.last_scanned_at ? String(row.last_scanned_at) : null,
    isBlocked: Number(row.is_blocked || 0) === 1,
    blockReason: String(row.block_reason || ''),
    blockedAt: row.blocked_at ? String(row.blocked_at) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || '')
  }
}

function rowToReel(row: Record<string, SqlValue>): PageReelRecord {
  return {
    id: Number(row.id),
    fanpageId: Number(row.fanpage_id),
    reelId: String(row.reel_id || ''),
    url: String(row.url || ''),
    title: String(row.title || ''),
    thumbnailUrl: String(row.thumbnail_url || ''),
    views: row.views === null || row.views === undefined ? null : Number(row.views),
    commentsCount:
      row.comments_count === null || row.comments_count === undefined
        ? null
        : Number(row.comments_count),
    publishedAt: row.published_at ? String(row.published_at) : null,
    capturedAt: String(row.captured_at || '')
  }
}

function rowToSnapshot(row: Record<string, SqlValue>): PostViewSnapshot {
  return {
    id: Number(row.id),
    fanpageId: Number(row.fanpage_id),
    postId: String(row.post_id || ''),
    url: String(row.url || ''),
    title: String(row.title || ''),
    views: Number(row.views || 0),
    publishedAt: row.published_at ? String(row.published_at) : null,
    capturedAt: String(row.captured_at || '')
  }
}

function rowToLog(row: Record<string, SqlValue>): AppLog {
  return {
    id: Number(row.id),
    level: String(row.level || 'info') as AppLog['level'],
    scope: String(row.scope || 'system'),
    message: String(row.message || ''),
    profileId: row.profile_id === null || row.profile_id === undefined ? null : Number(row.profile_id),
    queueItemId:
      row.queue_item_id === null || row.queue_item_id === undefined
        ? null
        : Number(row.queue_item_id),
    screenshotPath: String(row.screenshot_path || ''),
    createdAt: String(row.created_at || '')
  }
}

export class AppDatabase {
  private db!: SqlJsDatabase
  private dbPath: string
  private profilesRootDir: string
  private inMemory: boolean

  constructor(dbPath: string, profilesRootDir?: string) {
    this.inMemory = dbPath === ':memory:'
    this.dbPath = dbPath
    this.profilesRootDir =
      profilesRootDir || join(dirname(dbPath === ':memory:' ? '.' : dbPath), 'profiles')
  }

  async init(): Promise<void> {
    const SQL = await initSqlJs()
    if (!this.inMemory && existsSync(this.dbPath)) {
      const buf = readFileSync(this.dbPath)
      this.db = new SQL.Database(buf)
    } else {
      this.db = new SQL.Database()
    }
    this.db.run('PRAGMA foreign_keys = ON;')
    this.createSchema()
    this.runMigrations()
    this.persist()
  }

  private createSchema(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS chrome_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'managed',
        user_data_dir TEXT NOT NULL DEFAULT '',
        cdp_port INTEGER,
        proxy_raw TEXT NOT NULL DEFAULT '',
        sheet_url TEXT NOT NULL DEFAULT '',
        delay_seconds INTEGER NOT NULL DEFAULT 35,
        min_cooldown_hours REAL NOT NULL DEFAULT 3,
        comment_prefix TEXT NOT NULL DEFAULT '',
        extension_dir TEXT NOT NULL DEFAULT '',
        login_state TEXT NOT NULL DEFAULT 'unknown',
        last_proxy_ip TEXT NOT NULL DEFAULT '',
        last_proxy_latency_ms INTEGER,
        last_proxy_checked_at TEXT,
        last_detected_lang TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'idle',
        last_run_total INTEGER NOT NULL DEFAULT 0,
        last_run_ok INTEGER NOT NULL DEFAULT 0,
        last_run_warn INTEGER NOT NULL DEFAULT 0,
        last_run_fail INTEGER NOT NULL DEFAULT 0,
        last_run_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fanpages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        profile_id INTEGER REFERENCES chrome_profiles(id) ON DELETE SET NULL,
        page_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        normalized_url TEXT NOT NULL UNIQUE,
        target_type TEXT NOT NULL DEFAULT 'unknown',
        source TEXT NOT NULL DEFAULT 'manual',
        sheet_order INTEGER NOT NULL DEFAULT 0,
        page_status TEXT NOT NULL DEFAULT 'unknown',
        follower_count INTEGER,
        last_post_at TEXT,
        recent_post_1_views INTEGER,
        recent_post_2_views INTEGER,
        recent_post_3_views INTEGER,
        max_view INTEGER,
        top_growth_post_url TEXT NOT NULL DEFAULT '',
        top_growth_post_title TEXT NOT NULL DEFAULT '',
        top_growth_delta INTEGER,
        top_growth_views INTEGER,
        top_growth_is_baseline INTEGER NOT NULL DEFAULT 0,
        reels_count_cached INTEGER NOT NULL DEFAULT 0,
        last_scanned_at TEXT,
        is_blocked INTEGER NOT NULL DEFAULT 0,
        block_reason TEXT NOT NULL DEFAULT '',
        blocked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_fanpages_page_id ON fanpages(page_id);
      CREATE INDEX IF NOT EXISTS idx_fanpages_blocked ON fanpages(is_blocked);
      CREATE INDEX IF NOT EXISTS idx_fanpages_profile ON fanpages(profile_id);

      CREATE TABLE IF NOT EXISTS page_reels (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fanpage_id INTEGER NOT NULL REFERENCES fanpages(id) ON DELETE CASCADE,
        reel_id TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        thumbnail_url TEXT NOT NULL DEFAULT '',
        views INTEGER,
        comments_count INTEGER,
        published_at TEXT,
        captured_at TEXT NOT NULL,
        UNIQUE(fanpage_id, reel_id)
      );

      CREATE TABLE IF NOT EXISTS post_view_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fanpage_id INTEGER NOT NULL REFERENCES fanpages(id) ON DELETE CASCADE,
        post_id TEXT NOT NULL,
        url TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        views INTEGER NOT NULL,
        published_at TEXT,
        captured_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_page_post ON post_view_snapshots(fanpage_id, post_id, captured_at);

      CREATE TABLE IF NOT EXISTS queue_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dedupe_key TEXT NOT NULL UNIQUE,
        profile_id INTEGER REFERENCES chrome_profiles(id) ON DELETE SET NULL,
        fanpage_id INTEGER REFERENCES fanpages(id) ON DELETE SET NULL,
        target_url TEXT NOT NULL,
        normalized_target_url TEXT NOT NULL,
        target_type TEXT NOT NULL DEFAULT 'unknown',
        video_path TEXT NOT NULL,
        caption TEXT NOT NULL DEFAULT '',
        comment_raw TEXT NOT NULL DEFAULT '',
        schedule_mode TEXT NOT NULL DEFAULT 'now',
        schedule_time TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        comment_status TEXT NOT NULL DEFAULT 'none',
        post_url TEXT NOT NULL DEFAULT '',
        post_id TEXT NOT NULL DEFAULT '',
        comment_attempts INTEGER NOT NULL DEFAULT 0,
        error_message TEXT NOT NULL DEFAULT '',
        screenshot_path TEXT NOT NULL DEFAULT '',
        posted_at TEXT,
        commented_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_queue_status ON queue_items(status);
      CREATE INDEX IF NOT EXISTS idx_queue_post_id ON queue_items(post_id);
      CREATE INDEX IF NOT EXISTS idx_queue_comment_status ON queue_items(comment_status);

      CREATE TABLE IF NOT EXISTS app_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL DEFAULT 'info',
        scope TEXT NOT NULL DEFAULT 'system',
        message TEXT NOT NULL,
        profile_id INTEGER,
        queue_item_id INTEGER,
        screenshot_path TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)
  }

  /**
   * Safely adds v2 columns to existing v1 SQLite databases without losing data.
   */
  private runMigrations(): void {
    const ensureColumn = (table: string, col: string, def: string): void => {
      const cols = this.queryAll(`PRAGMA table_info(${table})`).map((r) => String(r.name))
      if (!cols.includes(col)) {
        this.db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`)
      }
    }

    ensureColumn('chrome_profiles', 'sheet_url', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('chrome_profiles', 'delay_seconds', 'INTEGER NOT NULL DEFAULT 35')
    ensureColumn('chrome_profiles', 'min_cooldown_hours', 'REAL NOT NULL DEFAULT 3')
    ensureColumn('chrome_profiles', 'comment_prefix', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('chrome_profiles', 'extension_dir', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('chrome_profiles', 'login_state', "TEXT NOT NULL DEFAULT 'unknown'")
    ensureColumn('chrome_profiles', 'last_run_total', 'INTEGER NOT NULL DEFAULT 0')
    ensureColumn('chrome_profiles', 'last_run_ok', 'INTEGER NOT NULL DEFAULT 0')
    ensureColumn('chrome_profiles', 'last_run_warn', 'INTEGER NOT NULL DEFAULT 0')
    ensureColumn('chrome_profiles', 'last_run_fail', 'INTEGER NOT NULL DEFAULT 0')
    ensureColumn('chrome_profiles', 'last_run_at', 'TEXT')

    ensureColumn('fanpages', 'sheet_order', 'INTEGER NOT NULL DEFAULT 0')
    ensureColumn('fanpages', 'page_status', "TEXT NOT NULL DEFAULT 'unknown'")
    ensureColumn('fanpages', 'max_view', 'INTEGER')
  }

  private persist(): void {
    if (this.inMemory) return
    const dir = dirname(this.dbPath)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const data = this.db.export()
    writeFileSync(this.dbPath, Buffer.from(data))
  }

  private queryAll(sql: string, params: SqlValue[] = []): Record<string, SqlValue>[] {
    const stmt = this.db.prepare(sql)
    try {
      stmt.bind(params)
      const rows: Record<string, SqlValue>[] = []
      while (stmt.step()) {
        rows.push(stmt.getAsObject())
      }
      return rows
    } finally {
      stmt.free()
    }
  }

  private queryOne(sql: string, params: SqlValue[] = []): Record<string, SqlValue> | null {
    const rows = this.queryAll(sql, params)
    return rows.length > 0 ? rows[0] : null
  }

  private runStmt(sql: string, params: SqlValue[] = []): number {
    this.db.run(sql, params)
    const idRow = this.queryOne('SELECT last_insert_rowid() AS id')
    this.persist()
    return Number(idRow?.id || 0)
  }

  // ==================== SETTINGS ====================

  getSettings(): AppSettings {
    const rows = this.queryAll('SELECT key, value FROM settings')
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const r of rows) {
      const k = String(r.key)
      try {
        merged[k] = JSON.parse(String(r.value))
      } catch {
        merged[k] = String(r.value)
      }
    }
    return merged as unknown as AppSettings
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    for (const [k, v] of Object.entries(partial)) {
      if (v === undefined) continue
      this.db.run(
        'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [k, JSON.stringify(v)]
      )
    }
    this.persist()
    return this.getSettings()
  }

  // ==================== CHROME PROFILES (VIAs) ====================

  listProfiles(): ChromeProfile[] {
    return this.queryAll('SELECT * FROM chrome_profiles ORDER BY id ASC').map(rowToProfile)
  }

  getProfile(id: number): ChromeProfile | null {
    const row = this.queryOne('SELECT * FROM chrome_profiles WHERE id = ?', [id])
    return row ? rowToProfile(row) : null
  }

  saveProfile(input: ProfileInput): ChromeProfile {
    const ts = nowIso()
    if (input.id) {
      const existing = this.getProfile(input.id)
      if (!existing) throw new Error(`VIA #${input.id} không tồn tại`)

      const nextProxy = input.clearProxy
        ? ''
        : input.proxyRaw !== undefined && input.proxyRaw.trim() !== ''
          ? input.proxyRaw.trim()
          : existing.proxyRaw

      const nextUserDataDir =
        input.userDataDir !== undefined ? input.userDataDir.trim() : existing.userDataDir

      this.runStmt(
        `UPDATE chrome_profiles
         SET name = ?, mode = ?, user_data_dir = ?, cdp_port = ?, proxy_raw = ?,
             sheet_url = ?, delay_seconds = ?, min_cooldown_hours = ?, comment_prefix = ?,
             extension_dir = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.name.trim(),
          input.mode ?? existing.mode,
          nextUserDataDir,
          input.cdpPort !== undefined ? input.cdpPort : existing.cdpPort,
          nextProxy,
          input.sheetUrl !== undefined ? input.sheetUrl.trim() : existing.sheetUrl,
          input.delaySeconds !== undefined ? Math.max(5, Number(input.delaySeconds) || 35) : existing.delaySeconds,
          input.minCooldownHours !== undefined ? Math.max(0, Number(input.minCooldownHours) || 0) : existing.minCooldownHours,
          input.commentPrefix !== undefined ? input.commentPrefix.trim() : existing.commentPrefix,
          input.extensionDir !== undefined ? input.extensionDir.trim() : existing.extensionDir,
          input.notes !== undefined ? input.notes.trim() : existing.notes,
          ts,
          input.id
        ]
      )
      return this.getProfile(input.id)!
    }

    const mode = input.mode || 'managed'
    const safeSlug =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'via'
    const defaultDir =
      mode === 'managed'
        ? input.userDataDir?.trim() || join(this.profilesRootDir, `${safeSlug}-${Date.now()}`)
        : input.userDataDir?.trim() || ''

    const id = this.runStmt(
      `INSERT INTO chrome_profiles(
        name, mode, user_data_dir, cdp_port, proxy_raw, sheet_url,
        delay_seconds, min_cooldown_hours, comment_prefix, extension_dir,
        login_state, notes, status, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_logged_in', ?, 'idle', ?, ?)`,
      [
        input.name.trim(),
        mode,
        defaultDir,
        input.cdpPort ?? (mode === 'cdp' ? 9222 : null),
        (input.proxyRaw ?? '').trim(),
        (input.sheetUrl ?? '').trim(),
        Math.max(5, Number(input.delaySeconds ?? 35)),
        Math.max(0, Number(input.minCooldownHours ?? 3)),
        (input.commentPrefix ?? '').trim(),
        (input.extensionDir ?? '').trim(),
        (input.notes ?? '').trim(),
        ts,
        ts
      ]
    )

    const settings = this.getSettings()
    if (!settings.defaultProfileId) {
      this.updateSettings({ defaultProfileId: id })
    }

    return this.getProfile(id)!
  }

  updateProfileRuntime(
    id: number,
    patch: Partial<{
      status: ChromeProfile['status']
      loginState: ViaLoginState
      extensionDir: string
      lastProxyIp: string
      lastProxyLatencyMs: number | null
      lastProxyCheckedAt: string | null
      lastDetectedLang: string
      lastRunTotal: number
      lastRunOk: number
      lastRunWarn: number
      lastRunFail: number
      lastRunAt: string | null
    }>
  ): void {
    const existing = this.getProfile(id)
    if (!existing) return
    this.runStmt(
      `UPDATE chrome_profiles
       SET status = ?, login_state = ?, extension_dir = ?,
           last_proxy_ip = ?, last_proxy_latency_ms = ?, last_proxy_checked_at = ?,
           last_detected_lang = ?, last_run_total = ?, last_run_ok = ?,
           last_run_warn = ?, last_run_fail = ?, last_run_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        patch.status ?? existing.status,
        patch.loginState ?? existing.loginState,
        patch.extensionDir !== undefined ? patch.extensionDir : existing.extensionDir,
        patch.lastProxyIp ?? existing.lastProxyIp,
        patch.lastProxyLatencyMs !== undefined ? patch.lastProxyLatencyMs : existing.lastProxyLatencyMs,
        patch.lastProxyCheckedAt !== undefined ? patch.lastProxyCheckedAt : existing.lastProxyCheckedAt,
        patch.lastDetectedLang ?? existing.lastDetectedLang,
        patch.lastRunTotal ?? existing.lastRunTotal,
        patch.lastRunOk ?? existing.lastRunOk,
        patch.lastRunWarn ?? existing.lastRunWarn,
        patch.lastRunFail ?? existing.lastRunFail,
        patch.lastRunAt !== undefined ? patch.lastRunAt : existing.lastRunAt,
        nowIso(),
        id
      ]
    )
  }

  deleteProfile(id: number): void {
    this.runStmt('DELETE FROM chrome_profiles WHERE id = ?', [id])
    const settings = this.getSettings()
    if (settings.defaultProfileId === id) {
      const remaining = this.listProfiles()
      this.updateSettings({ defaultProfileId: remaining[0]?.id ?? null })
    }
  }

  // ==================== FANPAGES & BLOCKLIST ====================

  listFanpages(includeBlocked = true): FanpageRecord[] {
    const sql = includeBlocked
      ? 'SELECT * FROM fanpages ORDER BY is_blocked ASC, sheet_order ASC, id ASC'
      : 'SELECT * FROM fanpages WHERE is_blocked = 0 ORDER BY sheet_order ASC, id ASC'
    return this.queryAll(sql).map(rowToFanpage)
  }

  getFanpageById(id: number): FanpageRecord | null {
    const row = this.queryOne('SELECT * FROM fanpages WHERE id = ?', [id])
    return row ? rowToFanpage(row) : null
  }

  findFanpageByUrlOrPageId(url: string, pageId?: string): FanpageRecord | null {
    const norm = normalizeFacebookUrl(url)
    const extractedId = pageId?.trim() || extractEntityIdFromUrl(url)

    if (extractedId) {
      const byPid = this.queryOne('SELECT * FROM fanpages WHERE page_id = ? LIMIT 1', [extractedId])
      if (byPid) return rowToFanpage(byPid)
    }
    if (norm) {
      const byUrl = this.queryOne('SELECT * FROM fanpages WHERE normalized_url = ? LIMIT 1', [norm])
      if (byUrl) return rowToFanpage(byUrl)
    }
    return null
  }

  /**
   * Checks whether a Page is blocked by matching BOTH page_id and normalized_url.
   */
  isPageBlocked(url: string, pageId?: string): boolean {
    const norm = normalizeFacebookUrl(url)
    const extractedId = pageId?.trim() || extractEntityIdFromUrl(url)

    if (extractedId) {
      const byPid = this.queryOne(
        'SELECT id FROM fanpages WHERE is_blocked = 1 AND page_id = ? LIMIT 1',
        [extractedId]
      )
      if (byPid) return true
    }
    if (norm) {
      const byUrl = this.queryOne(
        'SELECT id FROM fanpages WHERE is_blocked = 1 AND normalized_url = ? LIMIT 1',
        [norm]
      )
      if (byUrl) return true
    }
    return false
  }

  /**
   * Inserts or updates a Fanpage record.
   * When respectBlocklist = true (used by Profile/Sheet/Paste scans), blocked Pages
   * are strictly skipped and never re-added or overwritten.
   */
  upsertFanpage(
    input: {
      profileId?: number | null
      pageId?: string
      name?: string
      url: string
      targetType?: TargetType
      source?: FanpageRecord['source']
      sheetOrder?: number
      pageStatus?: PageHealthStatus
    },
    respectBlocklist = true
  ): { record: FanpageRecord | null; action: 'added' | 'updated' | 'skipped_blocked' } {
    const norm = normalizeFacebookUrl(input.url)
    if (!norm) {
      return { record: null, action: 'skipped_blocked' }
    }
    const pageId = (input.pageId || extractEntityIdFromUrl(input.url) || '').trim()

    if (respectBlocklist && this.isPageBlocked(norm, pageId)) {
      return { record: null, action: 'skipped_blocked' }
    }

    const existing = this.findFanpageByUrlOrPageId(norm, pageId)
    const ts = nowIso()
    const detectedType =
      input.targetType && input.targetType !== 'unknown'
        ? input.targetType
        : detectTargetTypeFromUrl(input.url)

    if (existing) {
      if (respectBlocklist && existing.isBlocked) {
        return { record: null, action: 'skipped_blocked' }
      }
      const nextName = input.name?.trim() || existing.name
      const nextPageId = pageId || existing.pageId
      const nextProfileId =
        input.profileId !== undefined && input.profileId !== null
          ? input.profileId
          : existing.profileId
      const nextType = detectedType !== 'unknown' ? detectedType : existing.targetType
      const nextOrder =
        input.sheetOrder !== undefined && input.sheetOrder > 0
          ? input.sheetOrder
          : existing.sheetOrder
      const nextStatus = input.pageStatus ?? existing.pageStatus

      this.runStmt(
        `UPDATE fanpages
         SET profile_id = ?, page_id = ?, name = ?, target_type = ?, sheet_order = ?, page_status = ?, updated_at = ?
         WHERE id = ?`,
        [nextProfileId, nextPageId, nextName, nextType, nextOrder, nextStatus, ts, existing.id]
      )
      this.runStmt(
        "UPDATE queue_items SET fanpage_id = ?, target_type = ? WHERE normalized_target_url = ? AND (fanpage_id IS NULL OR target_type = 'unknown')",
        [existing.id, nextType, existing.normalizedUrl]
      )
      return { record: this.getFanpageById(existing.id)!, action: 'updated' }
    }

    const id = this.runStmt(
      `INSERT INTO fanpages(
        profile_id, page_id, name, url, normalized_url, target_type, source,
        sheet_order, page_status, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.profileId ?? null,
        pageId,
        input.name?.trim() || guessNameFromUrl(input.url),
        input.url.trim(),
        norm,
        detectedType,
        input.source || 'manual',
        input.sheetOrder ?? 0,
        input.pageStatus || 'unknown',
        ts,
        ts
      ]
    )

    this.runStmt(
      'UPDATE queue_items SET fanpage_id = ?, target_type = ? WHERE normalized_target_url = ? AND fanpage_id IS NULL',
      [id, detectedType, norm]
    )

    return { record: this.getFanpageById(id)!, action: 'added' }
  }

  setFanpageBlocked(id: number, blocked: boolean, reason = ''): FanpageRecord | null {
    const existing = this.getFanpageById(id)
    if (!existing) return null
    const ts = nowIso()
    this.runStmt(
      `UPDATE fanpages
       SET is_blocked = ?, block_reason = ?, blocked_at = ?, updated_at = ?
       WHERE id = ?`,
      [blocked ? 1 : 0, blocked ? reason.trim() : '', blocked ? ts : null, ts, id]
    )
    return this.getFanpageById(id)
  }

  setFanpageStatus(id: number, status: PageHealthStatus): FanpageRecord | null {
    const existing = this.getFanpageById(id)
    if (!existing) return null
    this.runStmt('UPDATE fanpages SET page_status = ?, updated_at = ? WHERE id = ?', [
      status,
      nowIso(),
      id
    ])
    return this.getFanpageById(id)
  }

  assignFanpageProfile(fanpageId: number, profileId: number | null): FanpageRecord | null {
    const existing = this.getFanpageById(fanpageId)
    if (!existing) return null
    this.runStmt('UPDATE fanpages SET profile_id = ?, updated_at = ? WHERE id = ?', [
      profileId,
      nowIso(),
      fanpageId
    ])
    this.runStmt('UPDATE queue_items SET profile_id = ? WHERE fanpage_id = ?', [
      profileId,
      fanpageId
    ])
    return this.getFanpageById(fanpageId)
  }

  deleteFanpage(id: number): void {
    this.runStmt('DELETE FROM fanpages WHERE id = ?', [id])
  }

  deleteFanpages(ids: number[]): number {
    let deleted = 0
    for (const id of ids) {
      this.db.run('DELETE FROM fanpages WHERE id = ?', [id])
      deleted++
    }
    this.persist()
    return deleted
  }

  deleteDeadOrZeroViewPages(profileId: number | null): number {
    const list = this.listFanpages(false).filter((fp) => {
      if (profileId !== null && fp.profileId !== profileId) return false
      const isDead = fp.pageStatus === 'dead' || fp.pageStatus === 'error'
      const isScannedZero = fp.lastScannedAt !== null && (fp.maxView === null || fp.maxView === 0)
      return isDead || isScannedZero
    })
    return this.deleteFanpages(list.map((p) => p.id))
  }

  // ==================== REELS & VIEW-GROWTH SNAPSHOTS ====================

  recordPageScanStats(
    fanpageId: number,
    payload: {
      followerCount?: number | null
      pageId?: string
      name?: string
      targetType?: TargetType
      pageStatus?: PageHealthStatus
      posts: ScannedPostInput[]
    }
  ): FanpageRecord | null {
    const page = this.getFanpageById(fanpageId)
    if (!page) return null

    const ts = nowIso()

    const ordered = [...payload.posts].sort((a, b) => {
      if (a.publishedAt && b.publishedAt) {
        return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      }
      if (a.publishedAt) return -1
      if (b.publishedAt) return 1
      return 0
    })

    let topGrowthPost: ScannedPostInput | null = null
    let topGrowthDelta: number | null = null
    let topGrowthIsBaseline = false
    let hasAnyPriorSnapshot = false

    for (const post of ordered) {
      if (!post.postId) continue

      this.db.run(
        `INSERT INTO page_reels(fanpage_id, reel_id, url, title, thumbnail_url, views, comments_count, published_at, captured_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(fanpage_id, reel_id) DO UPDATE SET
           url = excluded.url,
           title = CASE WHEN excluded.title != '' THEN excluded.title ELSE page_reels.title END,
           thumbnail_url = CASE WHEN excluded.thumbnail_url != '' THEN excluded.thumbnail_url ELSE page_reels.thumbnail_url END,
           views = COALESCE(excluded.views, page_reels.views),
           comments_count = COALESCE(excluded.comments_count, page_reels.comments_count),
           published_at = COALESCE(excluded.published_at, page_reels.published_at),
           captured_at = excluded.captured_at`,
        [
          fanpageId,
          post.postId,
          post.url,
          post.title || '',
          post.thumbnailUrl || '',
          post.views,
          post.commentsCount ?? null,
          post.publishedAt ?? null,
          ts
        ]
      )

      if (post.views !== null && Number.isFinite(post.views)) {
        const prevRow = this.queryOne(
          `SELECT views FROM post_view_snapshots
           WHERE fanpage_id = ? AND post_id = ?
           ORDER BY captured_at DESC, id DESC
           LIMIT 1`,
          [fanpageId, post.postId]
        )

        if (prevRow) {
          hasAnyPriorSnapshot = true
          const prevViews = Number(prevRow.views || 0)
          const delta = post.views - prevViews
          if (
            topGrowthDelta === null ||
            delta > topGrowthDelta ||
            (delta === topGrowthDelta && post.views > (topGrowthPost?.views ?? -1))
          ) {
            topGrowthDelta = delta
            topGrowthPost = post
            topGrowthIsBaseline = false
          }
        }

        this.db.run(
          `INSERT INTO post_view_snapshots(fanpage_id, post_id, url, title, views, published_at, captured_at)
           VALUES(?, ?, ?, ?, ?, ?, ?)`,
          [fanpageId, post.postId, post.url, post.title || '', post.views, post.publishedAt ?? null, ts]
        )
      }
    }

    if (!hasAnyPriorSnapshot) {
      const withViews = ordered.filter((p) => p.views !== null && Number.isFinite(p.views))
      if (withViews.length > 0) {
        withViews.sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
        topGrowthPost = withViews[0]
        topGrowthDelta = null
        topGrowthIsBaseline = true
      }
    }

    const r1 = ordered[0]?.views ?? null
    const r2 = ordered[1]?.views ?? null
    const r3 = ordered[2]?.views ?? null
    const lastPostAt = ordered.find((p) => p.publishedAt)?.publishedAt ?? page.lastPostAt
    const health = computePageHealth([r1, r2, r3], payload.pageStatus)

    const countRow = this.queryOne(
      'SELECT COUNT(*) AS cnt FROM page_reels WHERE fanpage_id = ?',
      [fanpageId]
    )
    const cachedCount = Number(countRow?.cnt || 0)

    this.runStmt(
      `UPDATE fanpages
       SET page_id = ?,
           name = ?,
           target_type = ?,
           page_status = ?,
           follower_count = ?,
           last_post_at = ?,
           recent_post_1_views = ?,
           recent_post_2_views = ?,
           recent_post_3_views = ?,
           max_view = ?,
           top_growth_post_url = ?,
           top_growth_post_title = ?,
           top_growth_delta = ?,
           top_growth_views = ?,
           top_growth_is_baseline = ?,
           reels_count_cached = ?,
           last_scanned_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        payload.pageId?.trim() || page.pageId,
        payload.name?.trim() || page.name,
        payload.targetType && payload.targetType !== 'unknown'
          ? payload.targetType
          : page.targetType,
        health.pageStatus,
        payload.followerCount !== undefined && payload.followerCount !== null
          ? payload.followerCount
          : page.followerCount,
        lastPostAt,
        r1,
        r2,
        r3,
        health.maxView,
        topGrowthPost?.url || '',
        topGrowthPost?.title || '',
        topGrowthDelta,
        topGrowthPost?.views ?? null,
        topGrowthIsBaseline ? 1 : 0,
        cachedCount,
        ts,
        ts,
        fanpageId
      ]
    )

    return this.getFanpageById(fanpageId)
  }

  listReelsByFanpage(fanpageId: number): PageReelRecord[] {
    return this.queryAll(
      `SELECT * FROM page_reels
       WHERE fanpage_id = ?
       ORDER BY COALESCE(published_at, captured_at) DESC, id DESC`,
      [fanpageId]
    ).map(rowToReel)
  }

  listSnapshotsByFanpage(fanpageId: number, postId?: string): PostViewSnapshot[] {
    if (postId) {
      return this.queryAll(
        'SELECT * FROM post_view_snapshots WHERE fanpage_id = ? AND post_id = ? ORDER BY captured_at DESC, id DESC',
        [fanpageId, postId]
      ).map(rowToSnapshot)
    }
    return this.queryAll(
      'SELECT * FROM post_view_snapshots WHERE fanpage_id = ? ORDER BY captured_at DESC, id DESC LIMIT 100',
      [fanpageId]
    ).map(rowToSnapshot)
  }

  // ==================== QUEUE ITEMS ====================

  private hydrateQueueRow(row: Record<string, SqlValue>, settings: AppSettings): QueueItem {
    const targetUrl = String(row.target_url || '')
    const fanpageId =
      row.fanpage_id === null || row.fanpage_id === undefined ? null : Number(row.fanpage_id)
    const profileId =
      row.profile_id === null || row.profile_id === undefined ? null : Number(row.profile_id)
    let pageId = ''
    let blocked = false

    if (fanpageId !== null) {
      const fp = this.getFanpageById(fanpageId)
      if (fp) {
        pageId = fp.pageId
        blocked = fp.isBlocked
      }
    }
    if (!blocked) {
      blocked = this.isPageBlocked(targetUrl, pageId)
    }

    // Per-VIA comment prefix takes priority over global defaultCommentPrefix
    let prefix = settings.defaultCommentPrefix
    if (profileId !== null) {
      const prof = this.getProfile(profileId)
      if (prof && prof.commentPrefix.trim()) {
        prefix = prof.commentPrefix
      }
    }

    const commentRaw = String(row.comment_raw || '')
    return {
      id: Number(row.id),
      dedupeKey: String(row.dedupe_key || ''),
      profileId,
      fanpageId,
      targetUrl,
      normalizedTargetUrl: String(row.normalized_target_url || ''),
      targetType: String(row.target_type || 'unknown') as TargetType,
      videoPath: String(row.video_path || ''),
      caption: String(row.caption || ''),
      commentRaw,
      commentEffective: composeEffectiveComment(
        commentRaw,
        prefix,
        settings.enableCommentPrefix || Boolean(profileId && prefix.trim())
      ),
      scheduleMode: String(row.schedule_mode || 'now') as ScheduleMode,
      scheduleTime: row.schedule_time ? String(row.schedule_time) : null,
      status: String(row.status || 'queued') as PostStatus,
      commentStatus: String(row.comment_status || 'none') as CommentStatus,
      postUrl: String(row.post_url || ''),
      postId: String(row.post_id || ''),
      commentAttempts: Number(row.comment_attempts || 0),
      errorMessage: String(row.error_message || ''),
      screenshotPath: String(row.screenshot_path || ''),
      isTargetBlocked: blocked,
      postedAt: row.posted_at ? String(row.posted_at) : null,
      commentedAt: row.commented_at ? String(row.commented_at) : null,
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || '')
    }
  }

  listQueueItems(): QueueItem[] {
    const settings = this.getSettings()
    return this.queryAll('SELECT * FROM queue_items ORDER BY id DESC').map((r) =>
      this.hydrateQueueRow(r, settings)
    )
  }

  countPostedHistory(): number {
    const row = this.queryOne("SELECT COUNT(*) AS cnt FROM queue_items WHERE status IN ('posted','mbs_scheduled')")
    return Number(row?.cnt || 0)
  }

  getQueueItem(id: number): QueueItem | null {
    const row = this.queryOne('SELECT * FROM queue_items WHERE id = ?', [id])
    if (!row) return null
    return this.hydrateQueueRow(row, this.getSettings())
  }

  isPostIdAlreadyBound(postId: string, excludeQueueItemId?: number): boolean {
    if (!postId) return false
    const row = excludeQueueItemId
      ? this.queryOne('SELECT id FROM queue_items WHERE post_id = ? AND id != ? LIMIT 1', [
          postId,
          excludeQueueItemId
        ])
      : this.queryOne('SELECT id FROM queue_items WHERE post_id = ? LIMIT 1', [postId])
    return row !== null
  }

  enqueueItem(input: QueueItemInput): {
    item: QueueItem | null
    duplicate: boolean
    discoveredPage: boolean
    skippedBlockedPage: boolean
  } {
    const settings = this.getSettings()
    const targetUrl = (input.targetUrl || '').trim()
    const normUrl = normalizeFacebookUrl(targetUrl)
    const videoPath = (input.videoPath || '').trim()
    const caption = (input.caption || '').trim()
    const commentRaw = (input.comment || '').trim()

    if (!normUrl || !videoPath) {
      throw new Error('target_url và video_path là bắt buộc')
    }

    const dedupeKey = computeQueueDedupeKey(targetUrl, videoPath, caption)
    const existing = this.queryOne('SELECT * FROM queue_items WHERE dedupe_key = ? LIMIT 1', [
      dedupeKey
    ])
    if (existing) {
      return {
        item: this.hydrateQueueRow(existing, settings),
        duplicate: true,
        discoveredPage: false,
        skippedBlockedPage: false
      }
    }

    let page = this.findFanpageByUrlOrPageId(normUrl)
    let discoveredPage = false
    let skippedBlockedPage = false
    if (!page) {
      const up = this.upsertFanpage(
        {
          url: targetUrl,
          profileId: input.profileId ?? settings.defaultProfileId,
          source: 'sheet_scan'
        },
        true
      )
      if (up.action === 'skipped_blocked') {
        skippedBlockedPage = true
      } else if (up.record) {
        page = up.record
        discoveredPage = up.action === 'added'
      }
    } else if (page.isBlocked) {
      skippedBlockedPage = true
    }

    const profileId =
      input.profileId !== undefined && input.profileId !== null
        ? input.profileId
        : page?.profileId ?? settings.defaultProfileId
    const targetType =
      page && page.targetType !== 'unknown'
        ? page.targetType
        : detectTargetTypeFromUrl(targetUrl)
    const scheduleMode: ScheduleMode = input.scheduleMode || settings.defaultScheduleMode
    const scheduleTime = input.scheduleTime?.trim() || null
    const status: PostStatus =
      scheduleMode === 'local_schedule' && scheduleTime ? 'scheduled' : 'queued'
    const commentStatus: CommentStatus = commentRaw ? 'pending' : 'none'
    const ts = nowIso()

    const id = this.runStmt(
      `INSERT INTO queue_items(
        dedupe_key, profile_id, fanpage_id, target_url, normalized_target_url, target_type,
        video_path, caption, comment_raw, schedule_mode, schedule_time,
        status, comment_status, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        dedupeKey,
        profileId ?? null,
        page?.id ?? null,
        targetUrl,
        normUrl,
        targetType,
        videoPath,
        caption,
        commentRaw,
        scheduleMode,
        scheduleTime,
        status,
        commentStatus,
        ts,
        ts
      ]
    )

    return {
      item: this.getQueueItem(id),
      duplicate: false,
      discoveredPage,
      skippedBlockedPage
    }
  }

  updateQueueItem(
    id: number,
    patch: Partial<{
      profileId: number | null
      fanpageId: number | null
      targetType: TargetType
      caption: string
      commentRaw: string
      scheduleMode: ScheduleMode
      scheduleTime: string | null
      status: PostStatus
      commentStatus: CommentStatus
      postUrl: string
      postId: string
      commentAttempts: number
      errorMessage: string
      screenshotPath: string
      postedAt: string | null
      commentedAt: string | null
    }>
  ): QueueItem | null {
    const existingRow = this.queryOne('SELECT * FROM queue_items WHERE id = ?', [id])
    if (!existingRow) return null

    this.runStmt(
      `UPDATE queue_items SET
        profile_id = ?, fanpage_id = ?, target_type = ?, caption = ?, comment_raw = ?,
        schedule_mode = ?, schedule_time = ?, status = ?, comment_status = ?,
        post_url = ?, post_id = ?, comment_attempts = ?, error_message = ?,
        screenshot_path = ?, posted_at = ?, commented_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        patch.profileId !== undefined ? patch.profileId : existingRow.profile_id,
        patch.fanpageId !== undefined ? patch.fanpageId : existingRow.fanpage_id,
        patch.targetType !== undefined ? patch.targetType : existingRow.target_type,
        patch.caption !== undefined ? patch.caption : existingRow.caption,
        patch.commentRaw !== undefined ? patch.commentRaw : existingRow.comment_raw,
        patch.scheduleMode !== undefined ? patch.scheduleMode : existingRow.schedule_mode,
        patch.scheduleTime !== undefined ? patch.scheduleTime : existingRow.schedule_time,
        patch.status !== undefined ? patch.status : existingRow.status,
        patch.commentStatus !== undefined ? patch.commentStatus : existingRow.comment_status,
        patch.postUrl !== undefined ? patch.postUrl : existingRow.post_url,
        patch.postId !== undefined ? patch.postId : existingRow.post_id,
        patch.commentAttempts !== undefined ? patch.commentAttempts : existingRow.comment_attempts,
        patch.errorMessage !== undefined ? patch.errorMessage : existingRow.error_message,
        patch.screenshotPath !== undefined ? patch.screenshotPath : existingRow.screenshot_path,
        patch.postedAt !== undefined ? patch.postedAt : existingRow.posted_at,
        patch.commentedAt !== undefined ? patch.commentedAt : existingRow.commented_at,
        nowIso(),
        id
      ]
    )
    return this.getQueueItem(id)
  }

  bulkScheduleQueueItems(
    ids: number[],
    scheduleMode: ScheduleMode,
    startTimeIso: string,
    intervalMinutes: number
  ): number {
    const startMs = new Date(startTimeIso).getTime()
    if (!Number.isFinite(startMs)) throw new Error('Thời gian bắt đầu không hợp lệ')
    const stepMs = Math.max(1, intervalMinutes) * 60_000
    let updated = 0

    ids.forEach((id, idx) => {
      const item = this.getQueueItem(id)
      if (!item) return
      const targetIso =
        scheduleMode === 'now' ? null : new Date(startMs + idx * stepMs).toISOString()
      const nextStatus: PostStatus =
        item.status === 'posted' || item.status === 'mbs_scheduled'
          ? item.status
          : scheduleMode === 'local_schedule'
            ? 'scheduled'
            : 'queued'
      this.updateQueueItem(id, {
        scheduleMode,
        scheduleTime: targetIso,
        status: nextStatus
      })
      updated++
    })
    return updated
  }

  deleteQueueItems(ids: number[]): void {
    for (const id of ids) {
      this.db.run('DELETE FROM queue_items WHERE id = ?', [id])
    }
    this.persist()
  }

  // ==================== LOGS ====================

  addLog(
    level: AppLog['level'],
    scope: string,
    message: string,
    meta?: { profileId?: number | null; queueItemId?: number | null; screenshotPath?: string }
  ): AppLog {
    const ts = nowIso()
    const id = this.runStmt(
      `INSERT INTO app_logs(level, scope, message, profile_id, queue_item_id, screenshot_path, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?)`,
      [
        level,
        scope,
        message,
        meta?.profileId ?? null,
        meta?.queueItemId ?? null,
        meta?.screenshotPath ?? '',
        ts
      ]
    )
    const row = this.queryOne('SELECT * FROM app_logs WHERE id = ?', [id])!
    return rowToLog(row)
  }

  listLogs(limit = 300, profileId?: number | null): AppLog[] {
    if (profileId) {
      return this.queryAll(
        'SELECT * FROM app_logs WHERE profile_id = ? ORDER BY id DESC LIMIT ?',
        [profileId, limit]
      ).map(rowToLog)
    }
    return this.queryAll('SELECT * FROM app_logs ORDER BY id DESC LIMIT ?', [limit]).map(rowToLog)
  }

  clearLogs(profileId?: number | null): void {
    if (profileId) {
      this.runStmt('DELETE FROM app_logs WHERE profile_id = ?', [profileId])
    } else {
      this.runStmt('DELETE FROM app_logs')
    }
  }

  close(): void {
    this.persist()
    this.db.close()
  }
}
