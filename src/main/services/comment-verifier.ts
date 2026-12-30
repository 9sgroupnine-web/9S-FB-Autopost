import type { Page } from 'playwright-core'
import type {
  CandidatePost,
  PostBaselineSnapshot,
  VerifyMatchResult
} from '../../shared/types'
import {
  computeCaptionSimilarity,
  extractPostOrReelId,
  normalizeFacebookUrl,
  normalizeText
} from '../utils/url-and-hash'
import { findActionButton, findComposerTextbox, STRUCTURAL_SELECTORS } from './fb-selectors'

/**
 * Captures a baseline snapshot of all visible post/reel IDs and URLs
 * BEFORE clicking Publish so old posts can NEVER be mistaken for a new post.
 */
export async function captureBaselineSnapshot(page: Page): Promise<PostBaselineSnapshot> {
  const links = await page
    .evaluate(() => {
      const anchors = Array.from(
        document.querySelectorAll(
          'a[href*="/reel/"], a[href*="/reels/"], a[href*="/posts/"], a[href*="story_fbid="], a[href*="/videos/"]'
        )
      )
      return anchors.map((a) => (a as HTMLAnchorElement).href).filter(Boolean)
    })
    .catch(() => [] as string[])

  const idSet = new Set<string>()
  const urlSet = new Set<string>()

  for (const href of links) {
    const id = extractPostOrReelId(href)
    if (id) idSet.add(id)
    const norm = normalizeFacebookUrl(href)
    if (norm) urlSet.add(norm)
  }

  return {
    capturedAt: new Date().toISOString(),
    existingIds: Array.from(idSet),
    existingUrls: Array.from(urlSet)
  }
}

/**
 * Scans visible feed/Reels DOM cards on a Page/Profile/Group to produce candidate
 * newly published posts for verification against the pre-publish baseline.
 */
export async function scanFeedCandidates(page: Page, publishStartedAtMs: number): Promise<CandidatePost[]> {
  const rawCards = await page
    .evaluate(() => {
      const results: Array<{ url: string; text: string; timeIso: string | null }> = []
      const seen = new Set<string>()

      const anchors = Array.from(
        document.querySelectorAll(
          'a[href*="/reel/"], a[href*="/reels/"], a[href*="/posts/"], a[href*="story_fbid="], a[href*="/videos/"]'
        )
      )

      for (const a of anchors) {
        const href = (a as HTMLAnchorElement).href
        if (!href || seen.has(href)) continue
        seen.add(href)

        // Walk up to find the enclosing article / feed card / reel tile
        let card: HTMLElement | null = a.parentElement
        for (let depth = 0; depth < 7 && card; depth++) {
          if (
            card.getAttribute('role') === 'article' ||
            card.dataset.pagelet?.includes('FeedUnit') ||
            (card.textContent || '').trim().length > 40
          ) {
            break
          }
          card = card.parentElement
        }

        const timeEl = card?.querySelector('time[datetime], abbr[data-utime]')
        let timeIso: string | null = null
        if (timeEl) {
          const dt = timeEl.getAttribute('datetime')
          const utime = timeEl.getAttribute('data-utime')
          if (dt) timeIso = dt
          else if (utime && /^\d+$/.test(utime)) {
            timeIso = new Date(Number(utime) * 1000).toISOString()
          }
        }

        results.push({
          url: href,
          text: (card?.innerText || a.textContent || '').slice(0, 600),
          timeIso
        })
        if (results.length >= 25) break
      }
      return results
    })
    .catch(() => [] as Array<{ url: string; text: string; timeIso: string | null }>)

  const nowMs = Date.now()
  const candidates: CandidatePost[] = []

  for (const card of rawCards) {
    const id = extractPostOrReelId(card.url)
    if (!id) continue
    let ageMinutes: number | null = null
    if (card.timeIso) {
      const parsedMs = new Date(card.timeIso).getTime()
      if (Number.isFinite(parsedMs)) {
        // Ignore posts created clearly before we started publishing (1 min clock skew tolerance)
        ageMinutes = (nowMs - parsedMs) / 60_000
        if (parsedMs < publishStartedAtMs - 90_000) {
          ageMinutes = Math.max(ageMinutes, 9999)
        }
      }
    }

    candidates.push({
      id,
      url: card.url,
      caption: card.text,
      publishedAtIso: card.timeIso,
      ageMinutes,
      source: 'dom_scan'
    })
  }

  return candidates
}

/**
 * Pure strict verification algorithm deciding whether a candidate post is
 * provably the newly published post.
 *
 * Anti-wrong-post guarantees:
 * 1) Rejects ANY post ID or normalized URL present in pre-publish baseline.
 * 2) Rejects ANY post ID already bound to another queue item in SQLite.
 * 3) Rejects posts outside the freshness window when a timestamp is known.
 * 4) Requires caption similarity >= 0.45 for DOM scans (or no conflicting caption
 *    for direct GraphQL/redirect/toast captures).
 * 5) Never guesses when two DOM candidates tie with close scores.
 */
export function selectVerifiedNewPost(
  candidates: CandidatePost[],
  baseline: PostBaselineSnapshot,
  expectedCaption: string,
  alreadyBoundPostIds: Set<string>,
  windowMinutes = 15
): VerifyMatchResult {
  const baselineIds = new Set(baseline.existingIds)
  const baselineUrls = new Set(baseline.existingUrls.map((u) => normalizeFacebookUrl(u)))
  const hasExpectedCaption = normalizeText(expectedCaption).length >= 5

  const scored: Array<{ candidate: CandidatePost; score: number; sim: number }> = []

  for (const c of candidates) {
    if (!c.id || !c.url) continue

    // Hard block 1: existed before publishing
    if (baselineIds.has(c.id)) continue
    if (baselineUrls.has(normalizeFacebookUrl(c.url))) continue

    // Hard block 2: already bound to another row in SQLite
    if (alreadyBoundPostIds.has(c.id)) continue

    // Hard block 3: outside freshness window
    if (c.ageMinutes !== null && c.ageMinutes !== undefined && c.ageMinutes > windowMinutes) {
      continue
    }

    const sim = hasExpectedCaption && c.caption ? computeCaptionSimilarity(expectedCaption, c.caption) : 0

    // Direct structured sources (GraphQL / redirect / toast)
    if (c.source === 'graphql' || c.source === 'redirect' || c.source === 'toast') {
      // If caption IS present in payload and clearly contradicts expected caption, reject
      if (hasExpectedCaption && c.caption.trim().length >= 12 && sim < 0.2) {
        continue
      }
      const sourceBonus = c.source === 'graphql' ? 1.0 : c.source === 'redirect' ? 0.96 : 0.9
      scored.push({ candidate: c, score: sourceBonus + sim * 0.2, sim })
      continue
    }

    // DOM scan MUST match caption when expected caption is present
    if (hasExpectedCaption) {
      if (sim < 0.45) continue
      const freshnessBonus =
        c.ageMinutes !== null && c.ageMinutes !== undefined && c.ageMinutes <= 5 ? 0.15 : 0
      scored.push({ candidate: c, score: sim + freshnessBonus, sim })
    }
    // If post has NO caption at all, only accept DOM scan if timestamp is strictly fresh (<= 3m)
    else if (c.ageMinutes !== null && c.ageMinutes !== undefined && c.ageMinutes <= 3) {
      scored.push({ candidate: c, score: 0.65, sim: 0 })
    }
  }

  if (scored.length === 0) {
    return {
      confident: false,
      reason: 'Chưa tìm thấy bài viết mới vượt qua kiểm tra baseline + thời gian + caption.',
      score: 0
    }
  }

  scored.sort((a, b) => b.score - a.score)
  const best = scored[0]

  // Ambiguity guard: if two DOM candidates both pass with nearly identical scores, refuse to guess
  if (
    scored.length >= 2 &&
    best.candidate.source === 'dom_scan' &&
    scored[1].candidate.source === 'dom_scan' &&
    Math.abs(best.score - scored[1].score) < 0.08
  ) {
    return {
      confident: false,
      reason: `Phát hiện nhiều bài mới tương tự nhau (${best.candidate.id} vs ${scored[1].candidate.id}), không tự động comment để tránh nhầm.`,
      score: best.score
    }
  }

  return {
    confident: true,
    reason: `Xác minh thành công bài mới (${best.candidate.source}, id=${best.candidate.id}, captionSim=${best.sim.toFixed(2)}).`,
    candidate: best.candidate,
    score: best.score
  }
}

/**
 * Navigates directly to the verified post/Reel URL, double-checks post ID,
 * guards against duplicate identical comments, and submits the first comment.
 */
export async function submitFirstCommentOnVerifiedPost(
  page: Page,
  verifiedPost: CandidatePost,
  commentText: string
): Promise<{ ok: boolean; duplicateSkipped?: boolean; error?: string }> {
  const cleanComment = (commentText || '').trim()
  if (!cleanComment) {
    return { ok: true, duplicateSkipped: true }
  }

  await page.goto(verifiedPost.url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
  await page.waitForTimeout(3_000)

  // Verify we are actually viewing the intended post/reel ID
  const currentUrl = page.url()
  const currentId = extractPostOrReelId(currentUrl)
  if (currentId && verifiedPost.id && currentId !== verifiedPost.id) {
    return {
      ok: false,
      error: `URL đang mở không khớp Post ID đã xác minh (mong đợi ${verifiedPost.id}, thực tế ${currentId}). Đã hủy bình luận.`
    }
  }

  // Idempotency guard: skip if exact normalized comment text is already on screen
  const alreadyPresent = await page
    .evaluate((needle) => {
      const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
      const n = norm(needle)
      if (n.length < 4) return false
      const articles = Array.from(document.querySelectorAll('[role="article"], div[dir="auto"]'))
      return articles.some((el) => norm(el.textContent || '').includes(n))
    }, cleanComment)
    .catch(() => false)

  if (alreadyPresent) {
    return { ok: true, duplicateSkipped: true }
  }

  // Locate comment textbox (on Reels, we may need to open the comment drawer button first)
  let textbox = await findComposerTextbox(page)
  if (!textbox && currentUrl.includes('/reel/')) {
    const commentOpenBtn = await findActionButton(page, 'comment_submit')
    if (commentOpenBtn) {
      await commentOpenBtn.click().catch(() => {})
      await page.waitForTimeout(1_800)
      textbox = await findComposerTextbox(page)
    }
  }

  if (!textbox) {
    return {
      ok: false,
      error: 'Không tìm thấy ô bình luận trên bài/Reel vừa đăng (có thể Reels vẫn đang xử lý mã hóa).'
    }
  }

  await textbox.click()
  await page.waitForTimeout(300)

  // Insert lines cleanly using Shift+Enter so multi-line prefix + comment stays in one comment
  const lines = cleanComment.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) {
      await page.keyboard.insertText(lines[i])
    }
    if (i < lines.length - 1) {
      await page.keyboard.press('Shift+Enter')
    }
  }

  await page.waitForTimeout(500)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(2_500)

  // If textbox still holds the full comment text, try clicking an explicit submit button
  const stillHasText = await textbox
    .evaluate((el, expected) => {
      const txt = (el.textContent || '').trim()
      return txt.length > 0 && expected.toLowerCase().includes(txt.slice(0, 12).toLowerCase())
    }, cleanComment)
    .catch(() => false)

  if (stillHasText) {
    const submitBtn = await findActionButton(page.locator(STRUCTURAL_SELECTORS.dialog).first().or(page.locator('body')), 'comment_submit', {
      preferLast: true
    })
    if (submitBtn) {
      await submitBtn.click().catch(() => {})
      await page.waitForTimeout(2_500)
    }
  }

  return { ok: true }
}
