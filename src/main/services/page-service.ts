import type {
  CreatePageInput,
  CreatePageResult,
  PageStatsResult,
  ScanPagesResult
} from '../../shared/types'
import type { AppDatabase, ScannedPostInput } from '../database'
import type { ChromeManager } from './chrome-manager'
import { inspectFacebookTarget } from './fb-actor-switch'
import { findActionButton } from './fb-selectors'
import { extractEntityIdFromUrl, extractPostOrReelId, normalizeFacebookUrl, parseCompactNumber } from '../utils/url-and-hash'

/**
 * Scans all Fanpages managed by the given Chrome Profile ("via").
 * Strictly skips any Page matching the blocklist (by page_id or normalized_url).
 */
export async function scanPagesFromProfile(
  db: AppDatabase,
  chromeManager: ChromeManager,
  profileId: number
): Promise<ScanPagesResult> {
  const profile = db.getProfile(profileId)
  if (!profile) {
    return { found: 0, added: 0, updated: 0, skippedBlocked: 0, errors: ['Không tìm thấy Chrome Profile.'] }
  }

  const result: ScanPagesResult = {
    found: 0,
    added: 0,
    updated: 0,
    skippedBlocked: 0,
    errors: []
  }

  try {
    const session = await chromeManager.ensureSession(profile, {
      minimize: db.getSettings().minimizeChromeWhileRunning
    })
    const { page } = session

    await page.goto('https://www.facebook.com/pages/?category=your_pages&ref=bookmarks', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000
    })
    await page.waitForTimeout(4_000)

    const cp = await chromeManager.checkCheckpoint(page, profile.id)
    if (cp.blocked) {
      result.errors.push(cp.reason)
      db.updateProfileRuntime(profile.id, { status: 'checkpoint' })
      db.addLog('warn', 'pages', cp.reason, { profileId: profile.id })
      return result
    }

    // Scroll to reveal additional managed Pages
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 900).catch(() => {})
      await page.waitForTimeout(1_000)
    }

    const rawPages = await page
      .evaluate(() => {
        const list: Array<{ url: string; name: string }> = []
        const seen = new Set<string>()
        const anchors = Array.from(document.querySelectorAll('a[href]'))
        const ignorePaths = [
          '/pages/create', '/pages/?', '/help', '/settings', '/bookmarks',
          '/marketplace', '/watch', '/gaming', '/groups', '/events',
          '/friends', '/messages', '/notifications', '/memories', '/saved',
          '/ads', '/business', '/policies', '/privacy', '/terms', '/reel', '/reels'
        ]

        for (const a of anchors) {
          const href = (a as HTMLAnchorElement).href
          if (!href || !href.includes('facebook.com/')) continue
          const low = href.toLowerCase()
          if (ignorePaths.some((p) => low.includes(p))) continue
          if (!low.includes('profile.php?id=') && !low.includes('/pages/') && !/^https:\/\/(www\.)?facebook\.com\/[a-z0-9._-]+\/?(\?.*)?$/i.test(href)) {
            continue
          }

          const label = (a.textContent || '').trim()
          if (label.length < 2 || label.length > 100) continue
          const key = href.split('?')[0].toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          list.push({ url: href, name: label })
        }
        return list
      })
      .catch(() => [] as Array<{ url: string; name: string }>)

    result.found = rawPages.length

    for (const p of rawPages) {
      const pageId = extractEntityIdFromUrl(p.url)
      const up = db.upsertFanpage(
        {
          profileId: profile.id,
          pageId,
          name: p.name,
          url: p.url,
          targetType: 'fanpage',
          source: 'profile_scan'
        },
        true
      )
      if (up.action === 'added') result.added++
      else if (up.action === 'updated') result.updated++
      else if (up.action === 'skipped_blocked') result.skippedBlocked++
    }

    db.addLog(
      'success',
      'pages',
      `Quét Page trong "${profile.name}": tìm thấy ${result.found}, thêm ${result.added}, cập nhật ${result.updated}, bỏ qua ${result.skippedBlocked} Page đã chặn.`,
      { profileId: profile.id }
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    result.errors.push(msg)
    db.addLog('error', 'pages', `Lỗi quét Page từ profile "${profile.name}": ${msg}`, {
      profileId: profile.id
    })
  }

  return result
}

/**
 * Minimal Quick Create Page workflow (Name + Category).
 * Pauses gracefully if Facebook requires verification or hits creation limits —
 * never attempts to bypass anti-bot/account limits.
 */
export async function createQuickPage(
  db: AppDatabase,
  chromeManager: ChromeManager,
  input: CreatePageInput
): Promise<CreatePageResult> {
  const profile = db.getProfile(input.profileId)
  if (!profile) return { ok: false, error: 'Không tìm thấy Chrome Profile.' }
  if (!input.name.trim() || !input.category.trim()) {
    return { ok: false, error: 'Vui lòng nhập đầy đủ Tên Page và Hạng mục.' }
  }

  try {
    const session = await chromeManager.ensureSession(profile, { minimize: false })
    const { page } = session

    await page.goto('https://www.facebook.com/pages/create/', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000
    })
    await page.waitForTimeout(3_500)

    const cp = await chromeManager.checkCheckpoint(page, profile.id)
    if (cp.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `create-page-cp-${profile.id}`)
      db.updateProfileRuntime(profile.id, { status: 'checkpoint' })
      return { ok: false, checkpoint: true, screenshotPath: shot, error: cp.reason }
    }

    // Fill Page Name (first visible text input inside main form)
    const inputs = page.locator('input[type="text"], input:not([type])')
    const count = await inputs.count()
    let nameFilled = false
    let categoryInputIdx = -1

    for (let i = 0; i < count; i++) {
      const inp = inputs.nth(i)
      if (!(await inp.isVisible().catch(() => false))) continue
      if (!nameFilled) {
        await inp.click()
        await inp.fill(input.name.trim())
        nameFilled = true
        await page.waitForTimeout(600)
        continue
      }
      categoryInputIdx = i
      break
    }

    if (!nameFilled) {
      const shot = await chromeManager.captureScreenshot(page, `create-page-no-name-${profile.id}`)
      return { ok: false, screenshotPath: shot, error: 'Không tìm thấy ô nhập Tên Page trên /pages/create.' }
    }

    // Fill Category & select first autocomplete option
    if (categoryInputIdx >= 0) {
      const catInp = inputs.nth(categoryInputIdx)
      await catInp.click()
      await catInp.fill(input.category.trim())
      await page.waitForTimeout(1_800)
      const firstOption = page.locator('[role="option"], [role="listbox"] li').first()
      if (await firstOption.isVisible().catch(() => false)) {
        await firstOption.click().catch(() => {})
        await page.waitForTimeout(800)
      } else {
        await page.keyboard.press('ArrowDown').catch(() => {})
        await page.keyboard.press('Enter').catch(() => {})
        await page.waitForTimeout(600)
      }
    }

    const createBtn = await findActionButton(page, 'create_page', { preferLast: true })
    if (!createBtn) {
      const shot = await chromeManager.captureScreenshot(page, `create-page-no-btn-${profile.id}`)
      return { ok: false, screenshotPath: shot, error: 'Không tìm thấy nút Tạo Trang (có thể Hạng mục chưa khớp gợi ý của Facebook).' }
    }

    await createBtn.click()
    await page.waitForTimeout(6_000)

    const cpAfter = await chromeManager.checkCheckpoint(page, profile.id)
    if (cpAfter.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `create-page-cp-after-${profile.id}`)
      return { ok: false, checkpoint: true, screenshotPath: shot, error: cpAfter.reason }
    }

    const createdUrl = page.url()
    if (createdUrl.includes('/pages/create')) {
      const shot = await chromeManager.captureScreenshot(page, `create-page-stay-${profile.id}`)
      return {
        ok: false,
        screenshotPath: shot,
        error: 'Facebook chưa chuyển sang trang mới (có thể tên Page bị từ chối hoặc tài khoản chạm giới hạn tạo Page). Xem ảnh chụp màn hình để kiểm tra.'
      }
    }

    const inspected = await inspectFacebookTarget(page, createdUrl)
    const up = db.upsertFanpage(
      {
        profileId: profile.id,
        pageId: inspected.pageId || extractEntityIdFromUrl(createdUrl),
        name: input.name.trim(),
        url: createdUrl,
        targetType: 'fanpage',
        source: 'created'
      },
      false
    )

    db.addLog('success', 'pages', `Đã tạo Page mới "${input.name.trim()}" (${createdUrl})`, {
      profileId: profile.id
    })
    return { ok: true, fanpage: up.record || undefined }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    db.addLog('error', 'pages', `Lỗi tạo Page "${input.name}": ${msg}`, { profileId: profile.id })
    return { ok: false, error: msg }
  }
}

/**
 * Scans a Fanpage's follower count, latest post timestamp, views of the 3 most recent
 * posts/Reels, caches published Reels (up to reelsScanLimit), and records view snapshots
 * to calculate the strongest view-growth post delta.
 */
export async function scanPageStatsAndReels(
  db: AppDatabase,
  chromeManager: ChromeManager,
  fanpageId: number
): Promise<PageStatsResult> {
  const fanpage = db.getFanpageById(fanpageId)
  if (!fanpage) return { ok: false, reelsScanned: 0, error: 'Không tìm thấy Fanpage.' }

  const settings = db.getSettings()
  const profileId = fanpage.profileId ?? settings.defaultProfileId
  const profile = profileId ? db.getProfile(profileId) : null
  if (!profile) {
    return { ok: false, reelsScanned: 0, error: 'Fanpage chưa được gán Chrome Profile.' }
  }

  try {
    const session = await chromeManager.ensureSession(profile, {
      minimize: settings.minimizeChromeWhileRunning
    })
    const { page } = session

    await page.goto(fanpage.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForTimeout(3_500)

    const cp = await chromeManager.checkCheckpoint(page, profile.id)
    if (cp.blocked) {
      const shot = await chromeManager.captureScreenshot(page, `stats-cp-${fanpage.id}`)
      db.updateProfileRuntime(profile.id, { status: 'checkpoint' })
      return { ok: false, reelsScanned: 0, checkpoint: true, screenshotPath: shot, error: cp.reason }
    }

    const inspected = await inspectFacebookTarget(page, fanpage.url)

    // Extract follower count from page header / Relay JSON (language-independent first)
    const rawFollowers = await page
      .evaluate(() => {
        const html = document.documentElement?.innerHTML || ''
        const jsonMatch =
          html.match(/"follower_count":(\d+)/) ||
          html.match(/"followers_count":(\d+)/) ||
          html.match(/"global_likers_count":(\d+)/)
        if (jsonMatch) return jsonMatch[1]

        const bodyText = document.body?.innerText || ''
        const textMatch = bodyText.match(
          /(\d+(?:[.,]\d+)?\s*(?:k|m|b|tr|triệu|nghìn|ngàn|tỷ|rb|jt|万|만)?)\s*(?:followers|người theo dõi|pengikut|ผู้ติดตาม|seguidores|abonnés|подписчиков|フォロワー|팔로워|关注者)/i
        )
        return textMatch ? textMatch[1] : ''
      })
      .catch(() => '')

    const followerCount =
      /^\d+$/.test(rawFollowers)
        ? Number.parseInt(rawFollowers, 10)
        : parseCompactNumber(rawFollowers)

    // Navigate to Reels tab to scan published Reels & views
    const normBase = normalizeFacebookUrl(fanpage.url)
    const reelsUrl = normBase.includes('profile.php?id=')
      ? `${normBase}&sk=reels_tab`
      : `${normBase}/reels/`

    await page.goto(reelsUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {})
    await page.waitForTimeout(3_500)

    const limit = Math.max(5, Math.min(100, settings.reelsScanLimit || 20))
    const scrollPasses = Math.min(8, Math.ceil(limit / 6))
    for (let i = 0; i < scrollPasses; i++) {
      await page.mouse.wheel(0, 1000).catch(() => {})
      await page.waitForTimeout(1_000)
    }

    const rawReels = await page
      .evaluate((maxItems) => {
        const out: Array<{
          url: string
          title: string
          thumbnailUrl: string
          viewsRaw: string
          publishedAt: string | null
        }> = []
        const seen = new Set<string>()
        const anchors = Array.from(document.querySelectorAll('a[href*="/reel/"]'))

        for (const a of anchors) {
          const href = (a as HTMLAnchorElement).href
          if (!href || seen.has(href)) continue
          seen.add(href)

          const img = a.querySelector('img')
          const timeEl = a.querySelector('time[datetime], abbr[data-utime]')
          let publishedAt: string | null = null
          if (timeEl) {
            const dt = timeEl.getAttribute('datetime')
            const utime = timeEl.getAttribute('data-utime')
            if (dt) publishedAt = dt
            else if (utime && /^\d+$/.test(utime)) {
              publishedAt = new Date(Number(utime) * 1000).toISOString()
            }
          }

          const cardText = ((a as HTMLElement).innerText || a.textContent || '').trim()
          const aria = (a.getAttribute('aria-label') || '').trim()
          out.push({
            url: href,
            title: aria || img?.getAttribute('alt') || cardText.slice(0, 80) || '',
            thumbnailUrl: img?.getAttribute('src') || '',
            viewsRaw: cardText,
            publishedAt
          })
          if (out.length >= maxItems) break
        }
        return out
      }, limit)
      .catch(() => [])

    const posts: ScannedPostInput[] = rawReels.map((r) => ({
      postId: extractPostOrReelId(r.url),
      url: r.url,
      title: r.title,
      thumbnailUrl: r.thumbnailUrl,
      views: parseCompactNumber(r.viewsRaw),
      publishedAt: r.publishedAt
    })).filter((p) => Boolean(p.postId))

    const updated = db.recordPageScanStats(fanpage.id, {
      followerCount,
      pageId: inspected.pageId || fanpage.pageId,
      name: inspected.name || fanpage.name,
      targetType: inspected.targetType,
      posts
    })

    db.addLog(
      'success',
      'stats',
      `Đã quét "${updated?.name || fanpage.name}": Follow=${followerCount ?? '—'}, Reels=${posts.length}`,
      { profileId: profile.id }
    )

    return { ok: true, fanpage: updated || undefined, reelsScanned: posts.length }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    db.addLog('error', 'stats', `Lỗi quét chỉ số "${fanpage.name}": ${msg}`, { profileId: profile.id })
    return { ok: false, reelsScanned: 0, error: msg }
  }
}
