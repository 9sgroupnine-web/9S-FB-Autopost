import { existsSync } from 'fs'
import type { PublisherPlugin, PublishContext, PublishResult } from './types'
import { extractEntityIdFromUrl, extractPostOrReelId } from '../../utils/url-and-hash'
import {
  findActionButton,
  findComposerTextbox,
  STRUCTURAL_SELECTORS
} from '../fb-selectors'
import { captureBaselineSnapshot } from '../comment-verifier'

/**
 * Meta Business Suite (MBS) Reels & Video Publisher Plugin.
 * Supports immediate publish and native MBS scheduling (so posts publish even when PC is off).
 */
export const mbsPlugin: PublisherPlugin = {
  targetType: 'mbs',

  async publish(ctx: PublishContext): Promise<PublishResult> {
    const { session, item, fanpage, chromeManager, profile, onStep } = ctx
    const { page } = session
    const publishStartedAtMs = Date.now()

    if (!existsSync(item.videoPath)) {
      return { ok: false, publishStartedAtMs, error: `Không tìm thấy file video: ${item.videoPath}` }
    }

    const assetId = fanpage?.pageId || extractEntityIdFromUrl(item.targetUrl)
    const composerUrl = assetId
      ? `https://business.facebook.com/latest/reels_composer?asset_id=${assetId}`
      : item.targetUrl.includes('reels_composer')
        ? item.targetUrl
        : 'https://business.facebook.com/latest/reels_composer'

    onStep('Đang mở Meta Business Suite Reels Composer...')
    await page.goto(composerUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForTimeout(4_000)

    const cp = await chromeManager.checkCheckpoint(page, profile.id)
    if (cp.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `checkpoint-mbs-${item.id}`)
      return {
        ok: false,
        checkpoint: true,
        publishStartedAtMs,
        screenshotPath: shot,
        error: cp.reason
      }
    }

    // Clear prior GraphQL captures before starting this publish
    session.capturedPosts.length = 0
    const baseline = await captureBaselineSnapshot(page)

    // Step 1: Upload video file via language-agnostic input[type="file"]
    onStep('Đang tải file video lên Meta Business Suite...')
    const fileInput = page.locator(STRUCTURAL_SELECTORS.videoFileInput).first()
    try {
      await fileInput.waitFor({ state: 'attached', timeout: 15_000 })
      await fileInput.setInputFiles(item.videoPath)
    } catch {
      const shot = await chromeManager.captureScreenshot(page, `mbs-no-fileinput-${item.id}`)
      return {
        ok: false,
        publishStartedAtMs,
        baseline,
        screenshotPath: shot,
        error: 'Không tìm thấy ô tải video trên Meta Business Suite.'
      }
    }

    // Wait briefly for video upload processing
    await page.waitForTimeout(5_000)

    // Step 2: Fill caption/hashtag
    if (item.caption.trim()) {
      onStep('Đang nhập caption & hashtag...')
      const box = await findComposerTextbox(page)
      if (box) {
        await box.click()
        await page.waitForTimeout(300)
        await page.keyboard.insertText(item.caption.trim())
        await page.waitForTimeout(800)
      }
    }

    // Step 3: Advance wizard steps (Edit -> Share) using multi-locale Next button
    for (let step = 0; step < 3; step++) {
      const nextBtn = await findActionButton(page, 'next', { preferLast: true })
      if (!nextBtn) break
      onStep(`Đang chuyển bước ${step + 1} trên MBS...`)
      await nextBtn.click().catch(() => {})
      await page.waitForTimeout(2_500)
    }

    // Step 4: Native MBS scheduling if requested
    if (item.scheduleMode === 'mbs_schedule' && item.scheduleTime) {
      onStep(`Đang chọn chế độ hẹn giờ MBS (${item.scheduleTime})...`)
      const scheduleToggle = await findActionButton(page, 'schedule')
      if (scheduleToggle) {
        await scheduleToggle.click().catch(() => {})
        await page.waitForTimeout(1_200)
      }

      // Fill date & time inputs if visible (best effort across locales)
      const dt = new Date(item.scheduleTime)
      if (Number.isFinite(dt.getTime())) {
        const inputs = page.locator('input[type="text"], input[type="date"], input[type="time"]')
        const count = await inputs.count()
        const dateStr = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`
        const timeStr = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
        for (let i = 0; i < count; i++) {
          const inp = inputs.nth(i)
          if (!(await inp.isVisible().catch(() => false))) continue
          const placeholder = ((await inp.getAttribute('placeholder')) || '').toLowerCase()
          const aria = ((await inp.getAttribute('aria-label')) || '').toLowerCase()
          const type = ((await inp.getAttribute('type')) || '').toLowerCase()
          if (type === 'date' || placeholder.includes('dd') || placeholder.includes('mm') || aria.includes('date')) {
            await inp.fill(type === 'date' ? dt.toISOString().slice(0, 10) : dateStr).catch(() => {})
          } else if (type === 'time' || placeholder.includes('hh') || aria.includes('time')) {
            await inp.fill(timeStr).catch(() => {})
          }
        }
      }

      const submitSched = await findActionButton(page, 'schedule', { preferLast: true })
      if (!submitSched) {
        const shot = await chromeManager.captureScreenshot(page, `mbs-sched-btn-${item.id}`)
        return {
          ok: false,
          publishStartedAtMs,
          baseline,
          screenshotPath: shot,
          error: 'Không tìm thấy nút xác nhận Lên lịch (Schedule) trên MBS.'
        }
      }
      await submitSched.click()
      await page.waitForTimeout(5_000)
      return {
        ok: true,
        scheduledOnMbs: true,
        publishStartedAtMs,
        baseline,
        detectedTargetType: 'mbs'
      }
    }

    // Step 5: Immediate publish
    onStep('Đang bấm đăng (Publish/Share) trên Meta Business Suite...')
    const publishBtn = await findActionButton(page, 'publish', { preferLast: true })
    if (!publishBtn) {
      const shot = await chromeManager.captureScreenshot(page, `mbs-publish-btn-${item.id}`)
      return {
        ok: false,
        publishStartedAtMs,
        baseline,
        screenshotPath: shot,
        error: 'Không tìm thấy nút Publish/Share trên MBS (có thể video chưa tải xong).'
      }
    }

    await publishBtn.click()
    await page.waitForTimeout(6_000)

    const cpAfter = await chromeManager.checkCheckpoint(page, profile.id)
    if (cpAfter.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `checkpoint-mbs-after-${item.id}`)
      return {
        ok: false,
        checkpoint: true,
        publishStartedAtMs,
        baseline,
        screenshotPath: shot,
        error: cpAfter.reason
      }
    }

    // Check redirect URL or captured GraphQL response for exact new post/reel URL
    const currentUrl = page.url()
    const redirectId = extractPostOrReelId(currentUrl)
    const directCandidate = redirectId
      ? { id: redirectId, url: currentUrl, caption: item.caption, source: 'redirect' as const }
      : session.capturedPosts[0]

    return {
      ok: true,
      publishStartedAtMs,
      baseline,
      directCandidate,
      detectedTargetType: 'mbs'
    }
  }
}
