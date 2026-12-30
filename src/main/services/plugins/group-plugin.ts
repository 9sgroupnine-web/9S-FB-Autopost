import { existsSync } from 'fs'
import type { PublisherPlugin, PublishContext, PublishResult } from './types'
import { extractPostOrReelId } from '../../utils/url-and-hash'
import {
  findActionButton,
  findComposerTextbox,
  findPrimaryDialogButton,
  STRUCTURAL_SELECTORS
} from '../fb-selectors'
import { captureBaselineSnapshot } from '../comment-verifier'

/**
 * Phase 2 Plugin: Facebook Group Video Publisher.
 */
export const groupPlugin: PublisherPlugin = {
  targetType: 'group',

  async publish(ctx: PublishContext): Promise<PublishResult> {
    const { session, item, chromeManager, profile, onStep } = ctx
    const { page } = session
    const publishStartedAtMs = Date.now()

    if (!existsSync(item.videoPath)) {
      return { ok: false, publishStartedAtMs, error: `Không tìm thấy file video: ${item.videoPath}` }
    }

    onStep(`Đang mở Group: ${item.targetUrl}`)
    await page.goto(item.targetUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForTimeout(3_500)

    const cp = await chromeManager.checkCheckpoint(page, profile.id)
    if (cp.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `checkpoint-group-${item.id}`)
      return { ok: false, checkpoint: true, publishStartedAtMs, screenshotPath: shot, error: cp.reason }
    }

    session.capturedPosts.length = 0
    const baseline = await captureBaselineSnapshot(page)

    // Attach video directly via Group composer file input
    const fileInput = page.locator(STRUCTURAL_SELECTORS.videoFileInput).first()
    try {
      await fileInput.waitFor({ state: 'attached', timeout: 12_000 })
      await fileInput.setInputFiles(item.videoPath)
    } catch {
      const shot = await chromeManager.captureScreenshot(page, `group-no-fileinput-${item.id}`)
      return {
        ok: false,
        publishStartedAtMs,
        baseline,
        detectedTargetType: 'group',
        screenshotPath: shot,
        error: 'Không tìm thấy ô tải video trong Group (hãy chắc chắn tài khoản đã tham gia nhóm).'
      }
    }

    await page.waitForTimeout(4_000)

    const dialog = page.locator(STRUCTURAL_SELECTORS.dialog).first()
    const scope = (await dialog.isVisible().catch(() => false)) ? dialog : page

    if (item.caption.trim()) {
      const box = await findComposerTextbox(scope)
      if (box) {
        await box.click()
        await page.keyboard.insertText(item.caption.trim())
        await page.waitForTimeout(600)
      }
    }

    const postBtn =
      scope === dialog
        ? await findPrimaryDialogButton(dialog, 'post')
        : await findActionButton(page, 'post', { preferLast: true })

    if (!postBtn) {
      const shot = await chromeManager.captureScreenshot(page, `group-post-btn-${item.id}`)
      return {
        ok: false,
        publishStartedAtMs,
        baseline,
        detectedTargetType: 'group',
        screenshotPath: shot,
        error: 'Không tìm thấy nút Đăng (Post) trong Group.'
      }
    }

    await postBtn.click()
    await page.waitForTimeout(6_000)

    const currentUrl = page.url()
    const redirectId = extractPostOrReelId(currentUrl)
    return {
      ok: true,
      publishStartedAtMs,
      baseline,
      detectedTargetType: 'group',
      directCandidate: redirectId
        ? { id: redirectId, url: currentUrl, caption: item.caption, source: 'redirect' }
        : session.capturedPosts[0]
    }
  }
}
