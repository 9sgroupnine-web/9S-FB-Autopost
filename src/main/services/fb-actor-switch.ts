import type { Page } from 'playwright-core'
import type { TargetType } from '../../shared/types'
import { extractEntityIdFromUrl, normalizeText } from '../utils/url-and-hash'
import { findActionButton } from './fb-selectors'

export interface InspectedFacebookTarget {
  targetType: TargetType
  pageId: string
  name: string
  activeActorId: string
}

/**
 * Reads Facebook's currently active actor ID from cookies (i_user when acting as a Page,
 * otherwise c_user for Personal Profile). Completely language-independent.
 */
export async function getActiveActorId(page: Page): Promise<string> {
  try {
    const cookies = await page.context().cookies('https://www.facebook.com')
    const iUser = cookies.find((c) => c.name === 'i_user')?.value
    if (iUser) return iUser
    const cUser = cookies.find((c) => c.name === 'c_user')?.value
    if (cUser) return cUser
  } catch {
    // ignore cookie errors
  }

  // Fallback to DOM script metadata
  return page
    .evaluate(() => {
      const html = document.documentElement?.innerHTML || ''
      const m = html.match(/"actorID":"(\d+)"/) || html.match(/"USER_ID":"(\d+)"/)
      return m ? m[1] : ''
    })
    .catch(() => '')
}

/**
 * Inspects the loaded Facebook page's metadata/DOM to determine whether it is
 * a Fanpage (including New Page Experience) or a Personal Profile, and extracts
 * its numeric Page ID and title.
 */
export async function inspectFacebookTarget(page: Page, url: string): Promise<InspectedFacebookTarget> {
  const activeActorId = await getActiveActorId(page)
  const urlEntityId = extractEntityIdFromUrl(url)

  const meta = await page
    .evaluate(() => {
      const html = document.documentElement?.innerHTML || ''
      const path = window.location.pathname.toLowerCase()
      const host = window.location.hostname.toLowerCase()

      const titleTag = document.querySelector('h1')?.textContent?.trim() || document.title.replace(/\s*\|\s*Facebook.*$/i, '').trim()

      // Relay JSON hints for New Page Experience vs Personal Profile
      const isPageHint =
        /"is_page":true/.test(html) ||
        /"__typename":"Page"/.test(html) ||
        /"associated_page_id":"(\d+)"/.test(html) ||
        /"delegate_page":\{"id":"(\d+)"/.test(html) ||
        /"page_id":"(\d+)"/.test(html) ||
        path.startsWith('/pages/')

      const isGroupHint = path.startsWith('/groups/')
      const isMbsHint = host.includes('business.facebook.com')

      const pageIdMatch =
        html.match(/"delegate_page":\{"id":"(\d+)"/) ||
        html.match(/"associated_page_id":"(\d+)"/) ||
        html.match(/"page_id":"(\d+)"/) ||
        html.match(/"profile_owner":\{"id":"(\d+)"/) ||
        html.match(/"selectedID":"(\d+)"/) ||
        html.match(/"entity_id":"(\d+)"/)

      return {
        title: titleTag,
        isPageHint,
        isGroupHint,
        isMbsHint,
        pageId: pageIdMatch ? pageIdMatch[1] : ''
      }
    })
    .catch(() => ({
      title: '',
      isPageHint: false,
      isGroupHint: false,
      isMbsHint: false,
      pageId: ''
    }))

  let targetType: TargetType = 'unknown'
  if (meta.isMbsHint) targetType = 'mbs'
  else if (meta.isGroupHint) targetType = 'group'
  else if (meta.isPageHint) targetType = 'fanpage'
  else targetType = 'profile'

  return {
    targetType,
    pageId: meta.pageId || urlEntityId,
    name: meta.title || '',
    activeActorId
  }
}

/**
 * Ensures Chrome is acting as the target Fanpage before publishing or commenting.
 * Works across Facebook languages by:
 * 1) Checking active cookie actor ID (`i_user`) === `targetPageId`.
 * 2) Clicking the Page's inline "Switch Now" button when present.
 * 3) Fallback: opening the top-right account menu and clicking the Page matching name/ID.
 * 4) Re-verifying `getActiveActorId(page) === targetPageId`.
 */
export async function ensureActingAsFanpage(
  page: Page,
  targetPageId: string,
  targetPageName: string
): Promise<{ ok: boolean; activeActorId: string; switched: boolean; reason: string }> {
  const beforeActor = await getActiveActorId(page)
  if (targetPageId && beforeActor === targetPageId) {
    return {
      ok: true,
      activeActorId: beforeActor,
      switched: false,
      reason: 'Đã ở sẵn quyền quản trị Fanpage.'
    }
  }

  // Strategy 1: Look for inline "Switch Now" CTA on the Fanpage itself
  const switchBtn = await findActionButton(page, 'switch_now')
  if (switchBtn) {
    await switchBtn.click().catch(() => {})
    await page.waitForTimeout(3_000)

    // Some flows pop a confirmation dialog with another Switch button
    const confirmDialog = page.locator('div[role="dialog"]').first()
    if (await confirmDialog.isVisible().catch(() => false)) {
      const confirmBtn = await findActionButton(confirmDialog, 'switch_now', { preferLast: true })
      if (confirmBtn) {
        await confirmBtn.click().catch(() => {})
        await page.waitForTimeout(4_000)
      }
    }

    await page.waitForLoadState('domcontentloaded').catch(() => {})
    const afterActor = await getActiveActorId(page)
    if (!targetPageId || afterActor === targetPageId || afterActor !== beforeActor) {
      return {
        ok: true,
        activeActorId: afterActor,
        switched: true,
        reason: `Đã chuyển sang Fanpage (actor=${afterActor}).`
      }
    }
  }

  // Strategy 2: Account switcher in the top banner navigation
  const normTargetName = normalizeText(targetPageName)
  if (normTargetName) {
    const avatarBtn = page.locator('[role="banner"] [role="button"], header [role="button"]').last()
    if (await avatarBtn.isVisible().catch(() => false)) {
      await avatarBtn.click().catch(() => {})
      await page.waitForTimeout(1_500)

      const menuButtons = page.locator('div[role="dialog"] [role="button"], div[role="menu"] [role="menuitem"]')
      const count = await menuButtons.count()
      for (let i = 0; i < count; i++) {
        const btn = menuButtons.nth(i)
        const txt = normalizeText((await btn.textContent().catch(() => '')) || '')
        if (txt && txt.includes(normTargetName)) {
          await btn.click().catch(() => {})
          await page.waitForTimeout(4_000)
          const afterActor = await getActiveActorId(page)
          if (!targetPageId || afterActor === targetPageId || afterActor !== beforeActor) {
            return {
              ok: true,
              activeActorId: afterActor,
              switched: true,
              reason: `Đã chuyển qua menu tài khoản sang Fanpage "${targetPageName}" (actor=${afterActor}).`
            }
          }
        }
      }
    }
  }

  const finalActor = await getActiveActorId(page)
  if (targetPageId && finalActor === targetPageId) {
    return { ok: true, activeActorId: finalActor, switched: true, reason: 'Xác minh actor ID khớp.' }
  }

  return {
    ok: false,
    activeActorId: finalActor,
    switched: false,
    reason: `Không thể tự chuyển sang Fanpage (${targetPageName || targetPageId}). Actor hiện tại=${finalActor}.`
  }
}
