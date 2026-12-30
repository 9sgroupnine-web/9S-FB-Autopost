import type { Page, Locator } from 'playwright-core'

export type ActionIntent =
  | 'next'
  | 'publish'
  | 'post'
  | 'schedule'
  | 'switch_now'
  | 'create_page'
  | 'comment_submit'
  | 'followers'
  | 'reels_tab'

/**
 * Multi-locale fallback keyword dictionary used ONLY when language-agnostic
 * structural DOM selectors (input[type=file], role=textbox, href patterns,
 * GraphQL interception) are insufficient to disambiguate a button.
 */
const INTENT_KEYWORDS: Record<ActionIntent, string[]> = {
  next: [
    'next', 'tiếp', 'tiếp tục', 'lanjut', 'berikutnya', 'ถัดไป',
    'siguiente', 'avançar', 'próximo', 'suivant', 'weiter', 'далее',
    '下一步', '继续', '次へ', '다음', 'التالي'
  ],
  publish: [
    'publish', 'share now', 'share', 'post now', 'đăng ngay', 'đăng', 'chia sẻ ngay', 'chia sẻ',
    'terbitkan', 'bagikan', 'unggah', 'เผยแพร่', 'โพสต์', 'แชร์',
    'publicar', 'compartir', 'publier', 'partager', 'veröffentlichen', 'опубликовать',
    '发布', '分享', '公開', 'シェア', '게시', '공유', 'نشر'
  ],
  post: [
    'post', 'publish', 'đăng', 'posting', 'kirim', 'โพสต์',
    'publicar', 'publier', 'posten', 'опубликовать', '发布', '投稿', '게시', 'نشر'
  ],
  schedule: [
    'schedule', 'lên lịch', 'hẹn giờ', 'jadwalkan', 'กำหนดเวลา',
    'programar', 'agendar', 'programmer', 'planen', 'запланировать',
    '排程', '定时发布', 'スケジュール', '예약', 'جدولة'
  ],
  switch_now: [
    'switch now', 'switch', 'chuyển ngay', 'chuyển', 'beralih sekarang', 'beralih',
    'สลับเลย', 'สลับ', 'cambiar ahora', 'cambiar', 'mudar agora', 'basculer',
    'wechseln', 'переключиться', '立即切换', '切换', '今すぐ切り替え', '지금 전환', 'تبديل الآن'
  ],
  create_page: [
    'create page', 'create new page', 'tạo trang', 'tạo trang mới',
    'buat halaman', 'สร้างเพจ', 'crear página', 'criar página',
    'créer une page', 'seite erstellen', 'создать страницу',
    '创建公共主页', 'ページを作成', '페이지 만들기', 'إنشاء صفحة'
  ],
  comment_submit: [
    'comment', 'send', 'post', 'bình luận', 'gửi', 'đăng',
    'komentar', 'kirim', 'แสดงความคิดเห็น', 'ส่ง', 'comentar', 'enviar',
    'commenter', 'envoyer', 'kommentieren', 'отправить', '评论', '发送', 'コメント', '送信', '댓글', '전송'
  ],
  followers: [
    'followers', 'người theo dõi', 'theo dõi', 'pengikut', 'ผู้ติดตาม',
    'seguidores', 'abonnés', 'abonnenten', 'подписчиков', 'подписчики',
    '位关注者', '关注者', 'フォロワー', '팔로워', 'متابع'
  ],
  reels_tab: [
    'reels', 'thước phim', 'video ngắn', 'คลิป reels', 'リール', '릴스', 'ريلز'
  ]
}

/**
 * Language-agnostic structural selectors for common Facebook composer primitives.
 */
export const STRUCTURAL_SELECTORS = {
  videoFileInput: 'input[type="file"][accept*="video"], input[type="file"][accept*="mp4"], input[type="file"]',
  textbox: 'div[role="textbox"][contenteditable="true"], textarea',
  dialog: 'div[role="dialog"]',
  reelLink: 'a[href*="/reel/"], a[href*="/reels/"]',
  postLink: 'a[href*="/posts/"], a[href*="story_fbid="], a[href*="/videos/"]',
  checkpointForm: 'form[action*="checkpoint"], input[name="approvals_code"], iframe[src*="captcha"], iframe[src*="recaptcha"]'
} as const

/**
 * Detects the active UI language code declared on Facebook's <html lang="..."> tag.
 */
export async function detectPageLanguage(page: Page): Promise<string> {
  try {
    const lang = await page.evaluate(() => document.documentElement?.lang || navigator.language || '')
    return lang.toLowerCase().trim()
  } catch {
    return ''
  }
}

/**
 * Builds a case-insensitive matcher checking whether a button label matches an intent
 * across all supported locales (independent of the account's UI language).
 */
export function matchesIntent(label: string, intent: ActionIntent): boolean {
  const norm = (label || '').trim().toLowerCase()
  if (!norm) return false
  const words = INTENT_KEYWORDS[intent]
  return words.some((kw) => norm === kw || norm.startsWith(`${kw} `) || norm.includes(kw))
}

/**
 * Finds the best matching clickable button inside a container (or whole page)
 * for a semantic action intent, independent of Facebook UI language.
 * Prefers exact keyword match and visible enabled buttons at the bottom-right
 * (standard Facebook composer primary CTA position).
 */
export async function findActionButton(
  scope: Page | Locator,
  intent: ActionIntent,
  options?: { exactFirst?: boolean; preferLast?: boolean }
): Promise<Locator | null> {
  const keywords = INTENT_KEYWORDS[intent]
  const buttons = scope.locator('[role="button"], button')
  const count = await buttons.count()

  let exactMatch: Locator | null = null
  let partialMatch: Locator | null = null

  const indices = Array.from({ length: count }, (_, i) => i)
  if (options?.preferLast) indices.reverse()

  for (const idx of indices) {
    const btn = buttons.nth(idx)
    const visible = await btn.isVisible().catch(() => false)
    if (!visible) continue
    const disabled = await btn
      .evaluate((el) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled)
      .catch(() => false)
    if (disabled) continue

    const info = await btn
      .evaluate((el) => ({
        text: (el.textContent || '').trim().toLowerCase(),
        aria: (el.getAttribute('aria-label') || '').trim().toLowerCase()
      }))
      .catch(() => ({ text: '', aria: '' }))

    const candidates = [info.aria, info.text].filter(Boolean)
    if (candidates.some((c) => keywords.includes(c))) {
      exactMatch = btn
      break
    }
    if (!partialMatch && candidates.some((c) => c.length <= 42 && keywords.some((kw) => c.includes(kw)))) {
      partialMatch = btn
    }
  }

  return exactMatch || partialMatch
}

/**
 * Finds the primary submit button inside a Facebook dialog by checking:
 * 1) multi-locale intent match (exact/partial)
 * 2) fallback to the visible enabled bottom-most primary button (blue FB CTA).
 */
export async function findPrimaryDialogButton(
  dialog: Locator,
  intent: ActionIntent
): Promise<Locator | null> {
  const byIntent = await findActionButton(dialog, intent, { preferLast: true })
  if (byIntent) return byIntent

  // Language-independent fallback: find rightmost/bottommost enabled button with blue primary background
  const handleIdx = await dialog.evaluate((root) => {
    const nodes = Array.from(root.querySelectorAll('[role="button"], button'))
    let bestIdx = -1
    let bestScore = -1
    nodes.forEach((node, idx) => {
      const el = node as HTMLElement
      const rect = el.getBoundingClientRect()
      if (rect.width < 50 || rect.height < 28) return
      if (el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled) return
      const bg = getComputedStyle(el).backgroundColor
      // Facebook primary button colors are blue hues (rgb(8, 102, 255), rgb(24, 119, 242), rgb(0, 100, 224) etc.)
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
      const isBlue = m ? Number(m[3]) > 180 && Number(m[3]) > Number(m[1]) + 80 : false
      const score = (isBlue ? 10000 : 0) + rect.bottom * 2 + rect.right
      if (score > bestScore) {
        bestScore = score
        bestIdx = idx
      }
    })
    return bestIdx
  })

  if (handleIdx >= 0) {
    return dialog.locator('[role="button"], button').nth(handleIdx)
  }
  return null
}

/**
 * Finds the first visible editable textbox inside a scope.
 */
export async function findComposerTextbox(scope: Page | Locator): Promise<Locator | null> {
  const boxes = scope.locator(STRUCTURAL_SELECTORS.textbox)
  const count = await boxes.count()
  for (let i = 0; i < count; i++) {
    const box = boxes.nth(i)
    if (await box.isVisible().catch(() => false)) {
      return box
    }
  }
  return null
}
