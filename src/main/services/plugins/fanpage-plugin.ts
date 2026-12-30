import { existsSync } from 'fs'
import type { PublisherPlugin, PublishContext, PublishResult } from './types'
import { extractPostOrReelId } from '../../utils/url-and-hash'
import { ensureActingAsFanpage, inspectFacebookTarget } from '../fb-actor-switch'
import {
  findActionButton,
  findComposerTextbox,
  findPrimaryDialogButton,
  STRUCTURAL_SELECTORS
} from '../fb-selectors'
import { captureBaselineSnapshot } from '../comment-verifier'

/**
 * Direct Fanpage Reels/Video Publisher Plugin.
 * Automatically inspects whether target URL is a Fanpage, switches Chrome into
 * that Fanpage actor identity (verifying actor ID === page ID), captures a
 * pre-publish baseline snapshot, uploads the video, publishes, and returns any
 * captured GraphQL/redirect candidate URL.
 */
export const fanpagePlugin: PublisherPlugin = {
  targetType: 'fanpage',

  async publish(ctx: PublishContext): Promise<PublishResult> {
    const { session, item, fanpage, chromeManager, profile, onStep } = ctx
    const { page } = session
    const publishStartedAtMs = Date.now()

    if (!existsSync(item.videoPath)) {
      return { ok: false, publishStartedAtMs, error: `Không tìm thấy file video: ${item.videoPath}` }
    }

    onStep(`Đang mở Fanpage: ${item.targetUrl}`)
    await page.goto(item.targetUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForTimeout(3_500)

    const cp = await chromeManager.checkCheckpoint(page, profile.id)
    if (cp.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `checkpoint-page-${item.id}`)
      return { ok: false, checkpoint: true, publishStartedAtMs, screenshotPath: shot, error: cp.reason }
    }

    // Detect Page ID, name, and true type (Fanpage vs Profile)
    const inspected = await inspectFacebookTarget(page, item.targetUrl)
    const pageId = inspected.pageId || fanpage?.pageId || ''
    const pageName = inspected.name || fanpage?.name || ''

    // Auto-switch into Fanpage if acting as personal profile or another Page
    if (inspected.targetType === 'fanpage' || fanpage?.targetType === 'fanpage') {
      onStep(`Đang kiểm tra & tự động chuyển quyền sang Fanpage "${pageName || pageId}"...`)
      const sw = await ensureActingAsFanpage(page, pageId, pageName)
      if (!sw.ok) {
        const shot = await chromeManager.captureScreenshot(page, `switch-fail-${item.id}`)
        return {
          ok: false,
          publishStartedAtMs,
          detectedTargetType: 'fanpage',
          detectedPageId: pageId,
          detectedPageName: pageName,
          screenshotPath: shot,
          error: sw.reason
        }
      }
      // Ensure we are back on the Page URL after switching
      if (!page.url().toLowerCase().includes(item.normalizedTargetUrl.replace(/^https:\/\/facebook\.com/, ''))) {
        await page.goto(item.targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {})
        await page.waitForTimeout(2_500)
      }
    }

    // Capture strict pre-publish baseline snapshot on the target Page's Reels/feed
    session.capturedPosts.length = 0
    const baseline = await captureBaselineSnapshot(page)

    // Navigate directly to Reels creator (language-independent URL) for video Reels
    onStep('Đang mở trình tạo Reels trên Facebook...')
    await page.goto('https://www.facebook.com/reels/create/', {
      waitUntil: 'domcontentloaded',
      timeout: 45_000
    })
    await page.waitForTimeout(3_000)

    const fileInput = page.locator(STRUCTURAL_SELECTORS.videoFileInput).first()
    try {
      await fileInput.waitFor({ state: 'attached', timeout: 15_000 })
      await fileInput.setInputFiles(item.videoPath)
    } catch {
      const shot = await chromeManager.captureScreenshot(page, `reel-no-fileinput-${item.id}`)
      return {
        ok: false,
        publishStartedAtMs,
        baseline,
        detectedTargetType: inspected.targetType,
        detectedPageId: pageId,
        detectedPageName: pageName,
        screenshotPath: shot,
        error: 'Không tìm thấy ô tải video trên /reels/create.'
      }
    }

    onStep('Đang chờ Facebook nhận video Reels...')
    await page.waitForTimeout(5_000)

    // Advance Next steps (up to 3)
    for (let i = 0; i < 3; i++) {
      const box = await findComposerTextbox(page)
      if (box && i >= 1) break
      const nextBtn = await findActionButton(page, 'next', { preferLast: true })
      if (!nextBtn) break
      await nextBtn.click().catch(() => {})
      await page.waitForTimeout(2_500)
    }

    // Fill caption in description textbox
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

    // Click final Publish button
    onStep('Đang bấm đăng Reels...')
    const dialog = page.locator(STRUCTURAL_SELECTORS.dialog).first()
    const scope = (await dialog.isVisible().catch(() => false)) ? dialog : page
    const publishBtn =
      scope === dialog
        ? await findPrimaryDialogButton(dialog, 'publish')
        : await findActionButton(page, 'publish', { preferLast: true })

    if (!publishBtn) {
      const shot = await chromeManager.captureScreenshot(page, `reel-publish-btn-${item.id}`)
      return {
        ok: false,
        publishStartedAtMs,
        baseline,
        detectedTargetType: inspected.targetType,
        detectedPageId: pageId,
        detectedPageName: pageName,
        screenshotPath: shot,
        error: 'Không tìm thấy nút Đăng (Publish/Share) cho Reels.'
      }
    }

    await publishBtn.click()
    await page.waitForTimeout(6_000)

    const cpAfter = await chromeManager.checkCheckpoint(page, profile.id)
    if (cpAfter.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `checkpoint-after-${item.id}`)
      return {
        ok: false,
        checkpoint: true,
        publishStartedAtMs,
        baseline,
        screenshotPath: shot,
        error: cpAfter.reason
      }
    }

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
      detectedTargetType: inspected.targetType,
      detectedPageId: pageId,
      detectedPageName: pageName
    }
  }
}
