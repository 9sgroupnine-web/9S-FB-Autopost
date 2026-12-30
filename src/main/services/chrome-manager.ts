import { spawn, type ChildProcess } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import net from 'net'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
import type { CandidatePost, ChromeProfile } from '../../shared/types'
import { findGoogleChromePath } from '../utils/chrome-finder'
import { extractPostOrReelId } from '../utils/url-and-hash'
import { startLocalProxyRelay, type LocalProxyRelay } from './proxy-relay'
import { detectPageLanguage, STRUCTURAL_SELECTORS } from './fb-selectors'
import type { AppDatabase } from '../database'

export interface ManagedBrowserSession {
  profileId: number
  browser: Browser
  context: BrowserContext
  page: Page
  relay: LocalProxyRelay | null
  childProcess: ChildProcess | null
  capturedPosts: CandidatePost[]
  detachGraphQlListener: () => void
}

export interface CheckpointCheckResult {
  blocked: boolean
  reason: string
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => {
        if (!addr || typeof addr === 'string') reject(new Error('Không thể cấp cổng CDP'))
        else resolve(addr.port)
      })
    })
    srv.on('error', reject)
  })
}

async function waitForCdpEndpoint(port: number, timeoutMs = 20_000): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`Không thể kết nối CDP cổng ${port} sau ${timeoutMs / 1000}s`)
}

/**
 * Recursively inspects a Facebook /api/graphql/ JSON object to harvest newly created
 * story/post/reel IDs and permalink URLs without depending on UI language.
 */
function harvestPostsFromGraphQl(node: unknown, out: CandidatePost[], depth = 0): void {
  if (!node || depth > 14) return
  if (Array.isArray(node)) {
    for (const item of node) harvestPostsFromGraphQl(item, out, depth + 1)
    return
  }
  if (typeof node !== 'object') return

  const obj = node as Record<string, unknown>
  const urlCandidate =
    typeof obj.permalink_url === 'string'
      ? obj.permalink_url
      : typeof obj.url === 'string' && /\/(reel|reels|posts|videos)\//i.test(obj.url)
        ? obj.url
        : ''

  if (urlCandidate && /facebook\.com/i.test(urlCandidate)) {
    const id =
      extractPostOrReelId(urlCandidate) ||
      (typeof obj.post_id === 'string' ? obj.post_id : '') ||
      (typeof obj.video_id === 'string' ? obj.video_id : '') ||
      (typeof obj.id === 'string' && /^\d{8,}$/.test(obj.id) ? obj.id : '')

    if (id && !out.some((p) => p.id === id)) {
      const msgObj = obj.message as Record<string, unknown> | undefined
      const caption =
        typeof msgObj?.text === 'string'
          ? msgObj.text
          : typeof obj.description === 'string'
            ? obj.description
            : typeof obj.title === 'string'
              ? obj.title
              : ''
      const createdAt =
        typeof obj.creation_time === 'number'
          ? new Date(obj.creation_time * 1000).toISOString()
          : typeof obj.publish_time === 'number'
            ? new Date(obj.publish_time * 1000).toISOString()
            : null

      out.push({
        id,
        url: urlCandidate,
        caption,
        publishedAtIso: createdAt,
        source: 'graphql'
      })
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      harvestPostsFromGraphQl(val, out, depth + 1)
    }
  }
}

export class ChromeManager {
  private sessions = new Map<number, ManagedBrowserSession>()
  private screenshotsDir: string
  private db: AppDatabase

  constructor(db: AppDatabase, screenshotsDir: string) {
    this.db = db
    this.screenshotsDir = screenshotsDir
    if (!existsSync(this.screenshotsDir)) {
      mkdirSync(this.screenshotsDir, { recursive: true })
    }
  }

  /**
   * Opens or reuses a Playwright-core session connected to real Google Chrome.
   * Supports both managed profiles (user-data-dir + local proxy relay) and CDP attach.
   */
  async ensureSession(
    profile: ChromeProfile,
    options?: { minimize?: boolean; initialUrl?: string }
  ): Promise<ManagedBrowserSession> {
    const existing = this.sessions.get(profile.id)
    if (existing && existing.browser.isConnected() && !existing.page.isClosed()) {
      return existing
    }
    if (existing) {
      await this.closeSession(profile.id).catch(() => {})
    }

    let browser: Browser
    let relay: LocalProxyRelay | null = null
    let childProcess: ChildProcess | null = null

    if (profile.mode === 'cdp') {
      const port = profile.cdpPort || 9222
      await waitForCdpEndpoint(port, 8_000)
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    } else {
      const settings = this.db.getSettings()
      const chromePath = findGoogleChromePath(settings.chromeExecutablePath)
      if (!chromePath) {
        throw new Error(
          'Không tìm thấy Google Chrome trên máy. Vui lòng cài Google Chrome hoặc chỉ định đường dẫn trong Cài đặt.'
        )
      }

      if (!existsSync(profile.userDataDir)) {
        mkdirSync(profile.userDataDir, { recursive: true })
      }

      if (profile.proxyRaw.trim()) {
        relay = await startLocalProxyRelay(profile.proxyRaw)
      }

      const cdpPort = await allocateFreePort()
      const args = [
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profile.userDataDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--window-size=1280,860'
      ]
      if (relay) {
        args.push(`--proxy-server=${relay.proxyUrl}`)
      }
      if (profile.extensionDir && existsSync(profile.extensionDir)) {
        args.push(`--disable-extensions-except=${profile.extensionDir}`)
        args.push(`--load-extension=${profile.extensionDir}`)
      }
      if (options?.minimize) {
        args.push('--window-position=-32000,-32000')
      }
      if (options?.initialUrl) {
        args.push(options.initialUrl)
      }

      childProcess = spawn(chromePath, args, {
        detached: false,
        stdio: 'ignore'
      })

      childProcess.on('exit', () => {
        const current = this.sessions.get(profile.id)
        if (current && current.childProcess === childProcess) {
          current.relay?.close().catch(() => {})
          this.sessions.delete(profile.id)
          this.db.updateProfileRuntime(profile.id, { status: 'idle' })
        }
      })

      await waitForCdpEndpoint(cdpPort, 25_000)
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`)
    }

    const context = browser.contexts()[0] || (await browser.newContext())
    const page = context.pages()[0] || (await context.newPage())
    const capturedPosts: CandidatePost[] = []

    const onResponse = async (res: import('playwright-core').Response): Promise<void> => {
      const url = res.url()
      if (!url.includes('/api/graphql/')) return
      try {
        const text = await res.text()
        if (!text || (!text.includes('permalink_url') && !text.includes('video_id') && !text.includes('/reel/'))) {
          return
        }
        // Facebook sometimes returns newline-delimited JSON chunks
        for (const line of text.split('\n')) {
          const clean = line.replace(/^for\s*\(;;\);/, '').trim()
          if (!clean.startsWith('{')) continue
          try {
            const parsed = JSON.parse(clean)
            harvestPostsFromGraphQl(parsed, capturedPosts)
          } catch {
            // ignore non-JSON chunk
          }
        }
      } catch {
        // ignore aborted or unreadable responses
      }
    }

    page.on('response', onResponse)

    const session: ManagedBrowserSession = {
      profileId: profile.id,
      browser,
      context,
      page,
      relay,
      childProcess,
      capturedPosts,
      detachGraphQlListener: () => {
        page.off('response', onResponse)
      }
    }

    this.sessions.set(profile.id, session)
    this.db.updateProfileRuntime(profile.id, { status: 'open' })

    if (options?.initialUrl && page.url() === 'about:blank') {
      await page.goto(options.initialUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {})
    }

    return session
  }

  /**
   * Opens a visible Chrome window for manual Facebook login / checkpoint resolution.
   */
  async openForManualLogin(profile: ChromeProfile): Promise<void> {
    const session = await this.ensureSession(profile, {
      minimize: false,
      initialUrl: 'https://www.facebook.com/'
    })
    await session.page.bringToFront().catch(() => {})
    if (!session.page.url().includes('facebook.com')) {
      await session.page
        .goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 45_000 })
        .catch(() => {})
    }
    const cp = await this.checkCheckpoint(session.page, profile.id)
    this.db.updateProfileRuntime(profile.id, {
      loginState: cp.blocked ? 'not_logged_in' : 'logged_in'
    })
    this.db.addLog('info', 'chrome', `Đã mở Chrome cho VIA "${profile.name}" để đăng nhập/kiểm tra.`, {
      profileId: profile.id
    })
  }

  /**
   * Injects user-provided Facebook session cookies into this VIA's Chrome context,
   * reloads facebook.com, and verifies login state (never bypasses 2FA/checkpoint).
   */
  async importCookiesAndVerify(
    profile: ChromeProfile,
    rawCookies: string
  ): Promise<{ ok: boolean; cookieCount: number; loggedIn: boolean; message: string }> {
    const { parseFacebookCookies } = await import('./cookie-parser')
    const cookies = parseFacebookCookies(rawCookies)
    if (cookies.length === 0) {
      return { ok: false, cookieCount: 0, loggedIn: false, message: 'Không đọc được cookie hợp lệ (hỗ trợ JSON Cookie-Editor hoặc chuỗi c_user=...; xs=...).' }
    }

    const session = await this.ensureSession(profile, {
      minimize: false,
      initialUrl: 'https://www.facebook.com/'
    })
    await session.context.addCookies(cookies)
    await session.page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await session.page.waitForTimeout(3_000)

    const cp = await this.checkCheckpoint(session.page, profile.id)
    const loggedIn = !cp.blocked
    this.db.updateProfileRuntime(profile.id, {
      loginState: loggedIn ? 'logged_in' : 'not_logged_in',
      status: cp.blocked ? 'checkpoint' : 'open'
    })

    const msg = loggedIn
      ? `Đã nạp ${cookies.length} cookie và xác nhận Chrome OK cho "${profile.name}".`
      : `Đã nạp ${cookies.length} cookie nhưng Facebook yêu cầu xác minh: ${cp.reason}`
    this.db.addLog(loggedIn ? 'success' : 'warn', 'cookie', msg, { profileId: profile.id })
    return { ok: true, cookieCount: cookies.length, loggedIn, message: msg }
  }

  /**
   * Detects login wall, 2FA, checkpoint, or CAPTCHA challenges.
   * Never attempts to solve or bypass — always signals pause for manual handling.
   */
  async checkCheckpoint(page: Page, profileId?: number): Promise<CheckpointCheckResult> {
    const url = page.url().toLowerCase()
    if (
      url.includes('/checkpoint/') ||
      url.includes('/two_step_verification') ||
      url.includes('/recover/') ||
      url.includes('/security/') ||
      url.includes('/login') ||
      url.includes('business.facebook.com/login')
    ) {
      return { blocked: true, reason: `Phát hiện trang đăng nhập/xác minh: ${page.url()}` }
    }

    const hasChallengeDom = await page
      .locator(STRUCTURAL_SELECTORS.checkpointForm)
      .first()
      .isVisible()
      .catch(() => false)
    if (hasChallengeDom) {
      return { blocked: true, reason: 'Phát hiện biểu mẫu xác minh 2FA/Checkpoint/CAPTCHA của Facebook.' }
    }

    // Check if logged-out login input is shown
    const hasLoginInput = await page
      .locator('input[name="email"][type="text"], input[name="pass"][type="password"]')
      .first()
      .isVisible()
      .catch(() => false)
    if (hasLoginInput && !url.includes('business.facebook.com')) {
      return { blocked: true, reason: 'Tài khoản chưa đăng nhập Facebook trên Chrome Profile này.' }
    }

    // Update detected <html lang> while we're here
    if (profileId) {
      const lang = await detectPageLanguage(page)
      if (lang) {
        this.db.updateProfileRuntime(profileId, { lastDetectedLang: lang })
      }
    }

    return { blocked: false, reason: '' }
  }

  /**
   * Captures a debug screenshot for errors, checkpoints, or low-confidence comment checks.
   */
  async captureScreenshot(page: Page, prefix: string): Promise<string> {
    try {
      const safe = prefix.replace(/[^a-zA-Z0-9_-]/g, '_')
      const filePath = join(this.screenshotsDir, `${safe}-${Date.now()}.png`)
      await page.screenshot({ path: filePath, fullPage: false })
      return filePath
    } catch {
      return ''
    }
  }

  async closeSession(profileId: number): Promise<void> {
    const session = this.sessions.get(profileId)
    if (!session) return
    this.sessions.delete(profileId)
    session.detachGraphQlListener()
    try {
      if (session.childProcess) {
        await session.browser.close().catch(() => {})
        session.childProcess.kill()
      }
    } catch {
      // ignore close errors
    }
    if (session.relay) {
      await session.relay.close().catch(() => {})
    }
    this.db.updateProfileRuntime(profileId, { status: 'idle' })
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys())
    for (const id of ids) {
      await this.closeSession(id).catch(() => {})
    }
  }

  getActiveSession(profileId: number): ManagedBrowserSession | undefined {
    return this.sessions.get(profileId)
  }
}
