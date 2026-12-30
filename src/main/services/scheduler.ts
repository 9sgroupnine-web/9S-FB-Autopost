import type { PostBaselineSnapshot, QueueItem, SchedulerState } from '../../shared/types'
import type { AppDatabase } from '../database'
import type { ChromeManager } from './chrome-manager'
import { getPublisherPlugin } from './plugins/registry'
import {
  scanFeedCandidates,
  selectVerifiedNewPost,
  submitFirstCommentOnVerifiedPost
} from './comment-verifier'
import { normalizeFacebookUrl } from '../utils/url-and-hash'

function randomInt(min: number, max: number): number {
  const lo = Math.min(min, max)
  const hi = Math.max(min, max)
  return Math.floor(Math.random() * (hi - lo + 1)) + lo
}

export class QueueScheduler {
  private db: AppDatabase
  private chromeManager: ChromeManager
  private onStateChange: (state: SchedulerState) => void
  private timer: NodeJS.Timeout | null = null
  private busy = false

  private state: SchedulerState = {
    running: false,
    pausedCheckpoint: false,
    checkpointMessage: '',
    checkpointProfileId: null,
    currentQueueItemId: null,
    currentStep: '',
    nextRunAt: null,
    activeProfileId: null
  }

  constructor(
    db: AppDatabase,
    chromeManager: ChromeManager,
    onStateChange: (state: SchedulerState) => void
  ) {
    this.db = db
    this.chromeManager = chromeManager
    this.onStateChange = onStateChange
  }

  getState(): SchedulerState {
    return { ...this.state }
  }

  private emit(patch: Partial<SchedulerState>): void {
    this.state = { ...this.state, ...patch }
    this.onStateChange(this.getState())
  }

  start(): void {
    if (this.state.running) return
    this.emit({
      running: true,
      pausedCheckpoint: false,
      checkpointMessage: '',
      checkpointProfileId: null,
      currentStep: 'Đang kiểm tra hàng đợi...'
    })
    this.scheduleNextTick(500)
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.emit({
      running: false,
      currentStep: 'Đã dừng hàng đợi.',
      nextRunAt: null
    })
  }

  resumeAfterCheckpoint(): void {
    if (this.state.checkpointProfileId) {
      this.db.updateProfileRuntime(this.state.checkpointProfileId, { status: 'open' })
    }
    this.emit({
      pausedCheckpoint: false,
      checkpointMessage: '',
      checkpointProfileId: null,
      running: true,
      currentStep: 'Đã tiếp tục sau khi xác minh thủ công.'
    })
    this.scheduleNextTick(1_000)
  }

  private scheduleNextTick(delayMs: number): void {
    if (this.timer) clearTimeout(this.timer)
    if (!this.state.running || this.state.pausedCheckpoint) return
    this.emit({ nextRunAt: new Date(Date.now() + delayMs).toISOString() })
    this.timer = setTimeout(() => {
      void this.tick()
    }, delayMs)
  }

  private async tick(): Promise<void> {
    if (!this.state.running || this.state.pausedCheckpoint || this.busy) return
    this.busy = true

    try {
      const items = this.db.listQueueItems().reverse() // FIFO oldest first
      const nowMs = Date.now()

      // 1) Pick next eligible post item (never pick blocked target Pages!)
      const nextPost = items.find((it) => {
        if (it.isTargetBlocked) return false
        if (it.status === 'queued') return true
        if (it.status === 'scheduled' && it.scheduleTime) {
          return new Date(it.scheduleTime).getTime() <= nowMs
        }
        return false
      })

      if (nextPost) {
        await this.executePublishItem(nextPost)
        const settings = this.db.getSettings()
        const waitSec = randomInt(settings.minDelaySeconds, settings.maxDelaySeconds)
        this.scheduleNextTick(waitSec * 1_000)
        return
      }

      // 2) Check due MBS-scheduled comments (comment_scheduled whose scheduleTime has passed)
      const dueComment = items.find((it) => {
        if (it.isTargetBlocked) return false
        if (it.commentStatus !== 'comment_scheduled' || !it.commentEffective) return false
        if (!it.scheduleTime) return false
        return new Date(it.scheduleTime).getTime() + 60_000 <= nowMs
      })

      if (dueComment) {
        await this.verifyAndCommentItem(dueComment.id)
        this.scheduleNextTick(15_000)
        return
      }

      this.emit({ currentStep: 'Không có bài tới hạn. Đang chờ...', currentQueueItemId: null })
      this.scheduleNextTick(15_000)
    } finally {
      this.busy = false
    }
  }

  async runSingleItemNow(queueItemId: number): Promise<void> {
    if (this.busy) {
      throw new Error('Hệ thống đang xử lý một bài khác, vui lòng đợi hoàn tất.')
    }
    const item = this.db.getQueueItem(queueItemId)
    if (!item) throw new Error('Không tìm thấy bài trong hàng đợi.')
    if (item.isTargetBlocked) {
      throw new Error('Page đích đang bị CHẶN (Blocklist). Hãy bỏ chặn trước khi đăng.')
    }

    this.busy = true
    try {
      await this.executePublishItem(item)
    } finally {
      this.busy = false
    }
  }

  private async executePublishItem(item: QueueItem): Promise<void> {
    // Hard blocklist check right before executing
    if (this.db.isPageBlocked(item.targetUrl)) {
      this.db.addLog('warn', 'queue', `Đã khóa bài #${item.id} vì Page đích nằm trong Blocklist.`, {
        queueItemId: item.id
      })
      return
    }

    const settings = this.db.getSettings()
    const profileId = item.profileId ?? settings.defaultProfileId
    const profile = profileId ? this.db.getProfile(profileId) : null
    if (!profile) {
      this.db.updateQueueItem(item.id, {
        status: 'failed',
        errorMessage: 'Chưa gán Chrome Profile cho bài đăng hoặc chưa đặt Profile mặc định.'
      })
      return
    }

    const fanpage = item.fanpageId
      ? this.db.getFanpageById(item.fanpageId)
      : this.db.findFanpageByUrlOrPageId(item.targetUrl)

    this.emit({
      currentQueueItemId: item.id,
      activeProfileId: profile.id,
      currentStep: `Đang chuẩn bị bài #${item.id} trên "${profile.name}"...`
    })
    this.db.updateQueueItem(item.id, { status: 'running', errorMessage: '' })
    this.db.updateProfileRuntime(profile.id, { status: 'running' })

    try {
      const session = await this.chromeManager.ensureSession(profile, {
        minimize: settings.minimizeChromeWhileRunning
      })
      const plugin = getPublisherPlugin(item.targetType)
      const result = await plugin.publish({
        profile,
        fanpage,
        item,
        session,
        chromeManager: this.chromeManager,
        onStep: (msg) => this.emit({ currentStep: `[#${item.id}] ${msg}` })
      })

      // Update discovered page metadata if plugin resolved it
      if (result.detectedTargetType && result.detectedTargetType !== 'unknown') {
        const up = this.db.upsertFanpage(
          {
            profileId: profile.id,
            pageId: result.detectedPageId,
            name: result.detectedPageName,
            url: item.targetUrl,
            targetType: result.detectedTargetType
          },
          true
        )
        if (up.record) {
          this.db.updateQueueItem(item.id, {
            fanpageId: up.record.id,
            targetType: up.record.targetType
          })
        }
      }

      if (result.checkpoint) {
        this.db.updateQueueItem(item.id, {
          status: 'paused_checkpoint',
          errorMessage: result.error || 'Cần xác minh đăng nhập/2FA/checkpoint thủ công.',
          screenshotPath: result.screenshotPath || ''
        })
        this.db.updateProfileRuntime(profile.id, { status: 'checkpoint' })
        this.db.addLog('warn', 'checkpoint', result.error || 'Yêu cầu xác minh thủ công.', {
          profileId: profile.id,
          queueItemId: item.id,
          screenshotPath: result.screenshotPath
        })
        this.emit({
          pausedCheckpoint: true,
          checkpointMessage: result.error || 'Facebook yêu cầu xác minh thủ công trên cửa sổ Chrome.',
          checkpointProfileId: profile.id,
          currentStep: 'Đã tạm dừng để chờ xác minh thủ công.'
        })
        return
      }

      if (!result.ok) {
        this.db.updateQueueItem(item.id, {
          status: 'failed',
          errorMessage: result.error || 'Đăng bài thất bại.',
          screenshotPath: result.screenshotPath || ''
        })
        this.db.addLog('error', 'publish', `Bài #${item.id} lỗi: ${result.error}`, {
          profileId: profile.id,
          queueItemId: item.id,
          screenshotPath: result.screenshotPath
        })
        return
      }

      // MBS native schedule: mark comment as scheduled to verify after scheduleTime
      if (result.scheduledOnMbs) {
        this.db.updateQueueItem(item.id, {
          status: 'mbs_scheduled',
          postedAt: new Date().toISOString(),
          commentStatus: item.commentEffective ? 'comment_scheduled' : 'none'
        })
        this.db.addLog('success', 'publish', `Bài #${item.id} đã lên lịch trực tiếp trên MBS.`, {
          profileId: profile.id,
          queueItemId: item.id
        })
        return
      }

      // Published immediately!
      this.db.updateQueueItem(item.id, {
        status: 'posted',
        postedAt: new Date().toISOString(),
        commentStatus: item.commentEffective ? 'pending' : 'none'
      })
      this.db.addLog('success', 'publish', `Bài #${item.id} đã đăng thành công.`, {
        profileId: profile.id,
        queueItemId: item.id
      })

      // Execute strict anti-wrong-post first comment verification immediately
      if (item.commentEffective) {
        await this.performStrictVerifiedComment(
          item,
          profile.id,
          result.baseline || { capturedAt: new Date().toISOString(), existingIds: [], existingUrls: [] },
          result.publishStartedAtMs,
          result.directCandidate
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.db.updateQueueItem(item.id, { status: 'failed', errorMessage: msg })
      this.db.addLog('error', 'publish', `Bài #${item.id} lỗi ngoại lệ: ${msg}`, {
        profileId: profile.id,
        queueItemId: item.id
      })
    } finally {
      if (!this.state.pausedCheckpoint) {
        this.db.updateProfileRuntime(profile.id, { status: 'open' })
      }
    }
  }

  /**
   * Public retry entry point for items in comment_pending_verify or comment_scheduled.
   */
  async verifyAndCommentItem(queueItemId: number): Promise<{ ok: boolean; message: string }> {
    const item = this.db.getQueueItem(queueItemId)
    if (!item) return { ok: false, message: 'Không tìm thấy bài đăng.' }
    if (!item.commentEffective) return { ok: true, message: 'Bài không có nội dung bình luận.' }
    const settings = this.db.getSettings()
    const profileId = item.profileId ?? settings.defaultProfileId
    if (!profileId) return { ok: false, message: 'Chưa gán Chrome Profile.' }

    const baseline: PostBaselineSnapshot = {
      capturedAt: item.postedAt || item.createdAt,
      existingIds: [],
      existingUrls: []
    }
    const refTime =
      item.scheduleMode === 'mbs_schedule' && item.scheduleTime
        ? item.scheduleTime
        : item.postedAt
    const publishStartedAtMs = refTime
      ? new Date(refTime).getTime()
      : Date.now() - 10 * 60_000

    return this.performStrictVerifiedComment(item, profileId, baseline, publishStartedAtMs)
  }

  private async performStrictVerifiedComment(
    item: QueueItem,
    profileId: number,
    baseline: PostBaselineSnapshot,
    publishStartedAtMs: number,
    directCandidate?: import('../../shared/types').CandidatePost
  ): Promise<{ ok: boolean; message: string }> {
    const profile = this.db.getProfile(profileId)
    if (!profile) return { ok: false, message: 'Không tìm thấy profile.' }

    const settings = this.db.getSettings()
    const session = await this.chromeManager.ensureSession(profile, {
      minimize: settings.minimizeChromeWhileRunning
    })
    const { page } = session

    // Build set of all post_ids already bound to OTHER queue rows in SQLite
    const allBoundIds = new Set(
      this.db
        .listQueueItems()
        .filter((q) => q.id !== item.id && q.postId)
        .map((q) => q.postId)
    )

    const maxRetries = Math.max(1, settings.maxCommentVerifyRetries || 6)
    const windowMinutes = Math.max(5, settings.commentVerifyWindowMinutes || 15)

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      this.emit({
        currentStep: `[#${item.id}] Xác minh bài mới để bình luận (lần ${attempt}/${maxRetries})...`
      })
      this.db.updateQueueItem(item.id, { commentAttempts: item.commentAttempts + attempt })

      const candidates = [
        ...(directCandidate ? [directCandidate] : []),
        ...session.capturedPosts
      ]

      // Also scan target Page's /reels/ tab (and feed) for newly published post
      if (attempt > 1 || candidates.length === 0) {
        const normTarget = normalizeFacebookUrl(item.targetUrl)
        const scanUrl =
          item.targetType === 'fanpage' && !normTarget.includes('/reels')
            ? normTarget.includes('profile.php?id=')
              ? `${normTarget}&sk=reels_tab`
              : `${normTarget}/reels/`
            : item.targetUrl
        await page.goto(scanUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {})
        await page.waitForTimeout(3_000)
        const domCandidates = await scanFeedCandidates(page, publishStartedAtMs)
        candidates.push(...domCandidates)
      }

      const verified = selectVerifiedNewPost(
        candidates,
        baseline,
        item.caption,
        allBoundIds,
        windowMinutes
      )

      if (verified.confident && verified.candidate) {
        this.emit({ currentStep: `[#${item.id}] Đã xác minh bài mới (${verified.candidate.id}). Đang gửi bình luận...` })
        const cmtRes = await submitFirstCommentOnVerifiedPost(
          page,
          verified.candidate,
          item.commentEffective
        )

        if (cmtRes.ok) {
          this.db.updateQueueItem(item.id, {
            postId: verified.candidate.id,
            postUrl: verified.candidate.url,
            commentStatus: 'commented',
            commentedAt: new Date().toISOString(),
            errorMessage: ''
          })
          this.db.addLog(
            'success',
            'comment',
            cmtRes.duplicateSkipped
              ? `Bài #${item.id}: bình luận đã tồn tại trên bài mới (${verified.candidate.id}).`
              : `Bài #${item.id}: đã bình luận chính xác vào bài mới (${verified.candidate.url}).`,
            { profileId, queueItemId: item.id }
          )
          return { ok: true, message: verified.reason }
        }

        // Comment box wasn't ready (e.g. Reels still encoding) — retry
        this.db.addLog('warn', 'comment', `Bài #${item.id} lần ${attempt}: ${cmtRes.error}`, {
          profileId,
          queueItemId: item.id
        })
      }

      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 8_000 * attempt))
      }
    }

    // Never guess top post! Mark comment_pending_verify + screenshot.
    const shot = await this.chromeManager.captureScreenshot(page, `comment-verify-${item.id}`)
    const msg =
      'Chưa xác minh chắc chắn được URL bài/Reels vừa đăng sau nhiều lần thử. Đã giữ lại trạng thái "Chờ xác minh comment" để tránh bình luận nhầm bài cũ.'
    this.db.updateQueueItem(item.id, {
      commentStatus: 'comment_pending_verify',
      errorMessage: msg,
      screenshotPath: shot
    })
    this.db.addLog('warn', 'comment', `Bài #${item.id}: ${msg}`, {
      profileId,
      queueItemId: item.id,
      screenshotPath: shot
    })
    return { ok: false, message: msg }
  }
}
