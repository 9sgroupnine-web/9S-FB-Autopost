import type { ViaRunState } from '../../shared/types'
import type { AppDatabase } from '../database'
import type { ChromeManager } from './chrome-manager'
import { importRowsIntoDatabase, loadRowsFromGoogleSheetCsv } from './importers'
import { scanPageStatsAndReels } from './page-service'
import { getPublisherPlugin } from './plugins/registry'
import {
  scanFeedCandidates,
  selectVerifiedNewPost,
  submitFirstCommentOnVerifiedPost
} from './comment-verifier'
import { normalizeFacebookUrl } from '../utils/url-and-hash'

/**
 * Parallel per-VIA runner managing Check Page and Chạy Sheet loops independently
 * for each Facebook VIA account with its own delaySeconds, minCooldownHours,
 * Google Sheet URL, proxy, and commentPrefix.
 */
export class ViaRunnerManager {
  private db: AppDatabase
  private chromeManager: ChromeManager
  private onState: (states: Record<number, ViaRunState>) => void
  private states = new Map<number, ViaRunState>()
  private abortFlags = new Map<number, boolean>()

  constructor(
    db: AppDatabase,
    chromeManager: ChromeManager,
    onState: (states: Record<number, ViaRunState>) => void
  ) {
    this.db = db
    this.chromeManager = chromeManager
    this.onState = onState
  }

  getStates(): Record<number, ViaRunState> {
    const obj: Record<number, ViaRunState> = {}
    this.states.forEach((v, k) => {
      obj[k] = { ...v }
    })
    return obj
  }

  private updateState(profileId: number, patch: Partial<ViaRunState>): void {
    const prev: ViaRunState = this.states.get(profileId) || {
      profileId,
      running: false,
      mode: 'idle',
      step: '',
      total: 0,
      done: 0,
      ok: 0,
      warn: 0,
      fail: 0,
      checkpoint: false,
      checkpointMessage: ''
    }
    const next = { ...prev, ...patch }
    this.states.set(profileId, next)
    this.onState(this.getStates())
  }

  stopVia(profileId: number): void {
    this.abortFlags.set(profileId, true)
    this.updateState(profileId, { running: false, mode: 'idle', step: 'Đang dừng...' })
  }

  stopAll(): void {
    for (const id of this.states.keys()) {
      this.abortFlags.set(id, true)
      const st = this.states.get(id)
      if (st?.running) {
        this.updateState(id, { running: false, mode: 'idle', step: 'Đã yêu cầu dừng tất cả.' })
      }
    }
  }

  /**
   * Checks Follow, recent 3 post views, max view, last post timestamp, and Reels
   * for all non-blocked Fanpages assigned to this VIA.
   */
  async checkViaPages(profileId: number): Promise<void> {
    const cur = this.states.get(profileId)
    if (cur?.running) return

    const profile = this.db.getProfile(profileId)
    if (!profile) throw new Error('Không tìm thấy VIA')

    const pages = this.db.listFanpages(false).filter((p) => p.profileId === profileId)
    if (pages.length === 0) {
      this.db.addLog('warn', 'check', `VIA "${profile.name}" chưa có Page nào để kiểm tra.`, { profileId })
      return
    }

    this.abortFlags.set(profileId, false)
    this.updateState(profileId, {
      running: true,
      mode: 'check',
      total: pages.length,
      done: 0,
      ok: 0,
      warn: 0,
      fail: 0,
      checkpoint: false,
      checkpointMessage: '',
      step: `Đang kiểm tra 0/${pages.length} Page...`
    })

    let ok = 0
    let warn = 0
    let fail = 0

    try {
      for (let i = 0; i < pages.length; i++) {
        if (this.abortFlags.get(profileId)) break
        const fp = pages[i]
        this.updateState(profileId, { step: `Check ${i + 1}/${pages.length}: ${fp.name}` })

        const res = await scanPageStatsAndReels(this.db, this.chromeManager, fp.id)
        if (res.checkpoint) {
          warn++
          this.updateState(profileId, {
            checkpoint: true,
            checkpointMessage: res.error || 'Yêu cầu xác minh trên Chrome',
            running: false,
            mode: 'idle',
            done: i + 1,
            ok,
            warn,
            fail,
            step: 'Tạm dừng chờ xác minh thủ công'
          })
          return
        }
        if (res.ok) {
          ok++
          this.db.updateProfileRuntime(profileId, { loginState: 'logged_in' })
        } else {
          fail++
        }
        this.updateState(profileId, { done: i + 1, ok, warn, fail })
      }
    } finally {
      this.db.updateProfileRuntime(profileId, {
        lastRunTotal: pages.length,
        lastRunOk: ok,
        lastRunWarn: warn,
        lastRunFail: fail,
        lastRunAt: new Date().toISOString()
      })
      if (!this.states.get(profileId)?.checkpoint) {
        this.updateState(profileId, {
          running: false,
          mode: 'idle',
          step: `Hoàn tất Check: ${ok} OK · ${fail} lỗi`
        })
      }
    }
  }

  /**
   * Loads this VIA's Google Sheet (4-column CSV), imports new rows (deduped + skips blocked Pages),
   * enforces minCooldownHours per Page, publishes with delaySeconds spacing, and executes
   * strict anti-wrong-post first comments using this VIA's commentPrefix.
   */
  async runViaSheet(profileId: number): Promise<void> {
    const cur = this.states.get(profileId)
    if (cur?.running) return

    const profile = this.db.getProfile(profileId)
    if (!profile) throw new Error('Không tìm thấy VIA')

    const settings = this.db.getSettings()
    const sheetUrl = profile.sheetUrl.trim() || settings.sheetCsvUrl.trim()
    if (!sheetUrl) {
      this.db.addLog('warn', 'sheet', `VIA "${profile.name}" chưa gắn Link Google Sheet.`, { profileId })
      throw new Error(`VIA "${profile.name}" chưa cấu hình Link Google Sheet (bấm nút Sửa trên thẻ VIA).`)
    }

    this.abortFlags.set(profileId, false)
    this.updateState(profileId, {
      running: true,
      mode: 'sheet',
      total: 0,
      done: 0,
      ok: 0,
      warn: 0,
      fail: 0,
      checkpoint: false,
      checkpointMessage: '',
      step: 'Đang nạp Google Sheet...'
    })

    let ok = 0
    let warn = 0
    let fail = 0
    let total = 0

    try {
      const rows = await loadRowsFromGoogleSheetCsv(sheetUrl)
      importRowsIntoDatabase(this.db, rows, { profileId })

      const queue = this.db
        .listQueueItems()
        .reverse()
        .filter(
          (q) =>
            (q.profileId === profileId || q.profileId === null) &&
            !q.isTargetBlocked &&
            q.status === 'queued'
        )

      total = queue.length
      this.updateState(profileId, { total, step: `Có ${total} bài chờ đăng...` })

      for (let i = 0; i < queue.length; i++) {
        if (this.abortFlags.get(profileId)) break
        const item = queue[i]

        // Hard Blocklist check before every post
        if (this.db.isPageBlocked(item.targetUrl)) {
          warn++
          this.updateState(profileId, { done: i + 1, ok, warn, fail })
          continue
        }

        // Per-VIA minCooldownHours check on the target Page
        const fp = item.fanpageId
          ? this.db.getFanpageById(item.fanpageId)
          : this.db.findFanpageByUrlOrPageId(item.targetUrl)
        if (fp?.lastPostAt && profile.minCooldownHours > 0) {
          const hoursSince = (Date.now() - new Date(fp.lastPostAt).getTime()) / 3_600_000
          if (hoursSince < profile.minCooldownHours) {
            warn++
            this.db.addLog(
              'info',
              'cooldown',
              `Bỏ qua "${fp.name}" (bài trước cách ${hoursSince.toFixed(1)}h < ${profile.minCooldownHours}h).`,
              { profileId, queueItemId: item.id }
            )
            this.updateState(profileId, { done: i + 1, ok, warn, fail })
            continue
          }
        }

        this.updateState(profileId, { step: `Đang đăng ${i + 1}/${total}: #${item.id}` })
        this.db.updateQueueItem(item.id, { status: 'running', profileId, errorMessage: '' })
        this.db.updateProfileRuntime(profileId, { status: 'running' })

        const session = await this.chromeManager.ensureSession(profile, {
          minimize: settings.minimizeChromeWhileRunning
        })
        const plugin = getPublisherPlugin(item.targetType)
        const result = await plugin.publish({
          profile,
          fanpage: fp,
          item,
          session,
          chromeManager: this.chromeManager,
          onStep: (msg) => this.updateState(profileId, { step: `[#${item.id}] ${msg}` })
        })

        if (result.checkpoint) {
          warn++
          this.db.updateQueueItem(item.id, {
            status: 'paused_checkpoint',
            errorMessage: result.error || 'Cần xác minh thủ công',
            screenshotPath: result.screenshotPath || ''
          })
          this.db.updateProfileRuntime(profileId, { status: 'checkpoint', loginState: 'not_logged_in' })
          this.updateState(profileId, {
            checkpoint: true,
            checkpointMessage: result.error || 'Cần xác minh 2FA/Login/Checkpoint trên Chrome',
            running: false,
            mode: 'idle',
            done: i + 1,
            ok,
            warn,
            fail,
            step: 'Tạm dừng chờ xác minh thủ công'
          })
          return
        }

        if (!result.ok) {
          fail++
          this.db.updateQueueItem(item.id, {
            status: 'failed',
            errorMessage: result.error || 'Lỗi đăng bài',
            screenshotPath: result.screenshotPath || ''
          })
          this.db.addLog('error', 'publish', `VIA ${profile.name} bài #${item.id} lỗi: ${result.error}`, {
            profileId,
            queueItemId: item.id,
            screenshotPath: result.screenshotPath
          })
        } else {
          ok++
          this.db.updateProfileRuntime(profileId, { loginState: 'logged_in' })
          this.db.updateQueueItem(item.id, {
            status: result.scheduledOnMbs ? 'mbs_scheduled' : 'posted',
            postedAt: new Date().toISOString(),
            commentStatus: item.commentEffective ? 'pending' : 'none'
          })
          this.db.addLog('success', 'publish', `VIA ${profile.name}: đã đăng bài #${item.id}.`, {
            profileId,
            queueItemId: item.id
          })

          // Strict anti-wrong-post first comment verification
          if (item.commentEffective && !result.scheduledOnMbs) {
            const boundIds = new Set(
              this.db
                .listQueueItems()
                .filter((q) => q.id !== item.id && q.postId)
                .map((q) => q.postId)
            )
            const baseline = result.baseline || {
              capturedAt: new Date().toISOString(),
              existingIds: [],
              existingUrls: []
            }
            let commented = false
            const maxRetries = Math.max(1, settings.maxCommentVerifyRetries || 6)
            for (let att = 1; att <= maxRetries; att++) {
              if (this.abortFlags.get(profileId)) break
              const cands = [
                ...(result.directCandidate ? [result.directCandidate] : []),
                ...session.capturedPosts
              ]
              if (att > 1 || cands.length === 0) {
                const normTarget = normalizeFacebookUrl(item.targetUrl)
                const scanUrl = normTarget.includes('profile.php?id=')
                  ? `${normTarget}&sk=reels_tab`
                  : `${normTarget}/reels/`
                await session.page.goto(scanUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {})
                await session.page.waitForTimeout(3_000)
                cands.push(...(await scanFeedCandidates(session.page, result.publishStartedAtMs)))
              }
              const verified = selectVerifiedNewPost(
                cands,
                baseline,
                item.caption,
                boundIds,
                settings.commentVerifyWindowMinutes || 15
              )
              if (verified.confident && verified.candidate) {
                const cRes = await submitFirstCommentOnVerifiedPost(
                  session.page,
                  verified.candidate,
                  item.commentEffective
                )
                if (cRes.ok) {
                  commented = true
                  this.db.updateQueueItem(item.id, {
                    postId: verified.candidate.id,
                    postUrl: verified.candidate.url,
                    commentStatus: 'commented',
                    commentedAt: new Date().toISOString()
                  })
                  this.db.addLog('success', 'comment', `Bài #${item.id}: đã comment đúng bài mới (${verified.candidate.id}).`, {
                    profileId,
                    queueItemId: item.id
                  })
                  break
                }
              }
              if (att < maxRetries) await new Promise((r) => setTimeout(r, 7_000 * att))
            }
            if (!commented) {
              warn++
              const shot = await this.chromeManager.captureScreenshot(session.page, `cmt-verify-${item.id}`)
              this.db.updateQueueItem(item.id, {
                commentStatus: 'comment_pending_verify',
                errorMessage: 'Chưa xác minh chắc chắn URL bài mới — đã giữ chờ kiểm tra tay.',
                screenshotPath: shot
              })
            }
          }
        }

        this.updateState(profileId, { done: i + 1, ok, warn, fail })
        if (i < queue.length - 1 && !this.abortFlags.get(profileId)) {
          const waitSec = Math.max(5, profile.delaySeconds || 35)
          this.updateState(profileId, { step: `Nghỉ ${waitSec}s trước bài kế...` })
          await new Promise((r) => setTimeout(r, waitSec * 1_000))
        }
      }
    } catch (err) {
      fail++
      const msg = err instanceof Error ? err.message : String(err)
      this.db.addLog('error', 'sheet', `VIA ${profile.name} lỗi: ${msg}`, { profileId })
    } finally {
      this.db.updateProfileRuntime(profileId, {
        status: this.states.get(profileId)?.checkpoint ? 'checkpoint' : 'open',
        lastRunTotal: total,
        lastRunOk: ok,
        lastRunWarn: warn,
        lastRunFail: fail,
        lastRunAt: new Date().toISOString()
      })
      if (!this.states.get(profileId)?.checkpoint) {
        this.updateState(profileId, {
          running: false,
          mode: 'idle',
          step: `Xong: ${ok}✓ · ${warn}⚠ · ${fail}✗`
        })
      }
    }
  }
}
