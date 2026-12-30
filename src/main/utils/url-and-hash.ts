import { createHash } from 'crypto'
import type { TargetType } from '../../shared/types'

const TRACKING_PARAMS = new Set([
  '__cft__[0]',
  '__tn__',
  'fbclid',
  'mibextid',
  'ref',
  'ref_component',
  'ref_page',
  'ref_type',
  's',
  'paipv',
  'eav',
  'rdr',
  'hc_ref',
  'fref'
])

/**
 * Normalizes a Facebook / Meta Business Suite URL so duplicates and
 * tracking parameters do not break matching or blocklist checks.
 */
export function normalizeFacebookUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return ''

  let candidate = trimmed
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`
  }

  try {
    const parsed = new URL(candidate)
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^(www\.|m\.|mbasic\.|web\.|touch\.)/, '')

    parsed.protocol = 'https:'
    parsed.hostname = host
    parsed.hash = ''

    // Remove tracking query params
    const toDelete: string[] = []
    parsed.searchParams.forEach((_v, key) => {
      if (TRACKING_PARAMS.has(key) || key.startsWith('__cft__') || key.startsWith('utm_')) {
        toDelete.push(key)
      }
    })
    for (const k of toDelete) {
      parsed.searchParams.delete(k)
    }

    // Keep only meaningful query params for profile.php / business.facebook.com
    const cleanParams = new URLSearchParams()
    const allowedKeys = ['id', 'asset_id', 'business_id', 'story_fbid', 'sk']
    for (const k of allowedKeys) {
      const val = parsed.searchParams.get(k)
      if (val) cleanParams.set(k, val)
    }

    // Normalize path: strip trailing slash (except root)
    let path = parsed.pathname.replace(/\/+/g, '/')
    if (path.length > 1 && path.endsWith('/')) {
      path = path.slice(0, -1)
    }

    const queryStr = cleanParams.toString()
    return `https://${host}${path.toLowerCase()}${queryStr ? `?${queryStr}` : ''}`
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '')
  }
}

/**
 * Detects initial target type directly from the URL before opening Chrome.
 * Note: For facebook.com/<slug> or profile.php?id=..., DOM/metadata inspection
 * refines whether it is a Fanpage (New Page Experience) or a Personal Profile.
 */
export function detectTargetTypeFromUrl(rawUrl: string): TargetType {
  const normalized = normalizeFacebookUrl(rawUrl)
  if (!normalized) return 'unknown'

  try {
    const parsed = new URL(normalized)
    const host = parsed.hostname
    const path = parsed.pathname

    if (host.includes('business.facebook.com')) {
      return 'mbs'
    }
    if (!host.includes('facebook.com') && !host.includes('fb.com')) {
      return 'unknown'
    }
    if (path.startsWith('/groups/')) {
      return 'group'
    }
    if (path.startsWith('/pages/') || parsed.searchParams.has('asset_id')) {
      return 'fanpage'
    }
    if (path === '/profile.php' && parsed.searchParams.has('id')) {
      // Ambiguous in New Page Experience — resolved via DOM/metadata when loaded
      return 'unknown'
    }
    if (path.length > 1) {
      // facebook.com/<slug> can be either a Fanpage or a Personal Profile
      return 'unknown'
    }
    return 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Extracts a numeric Page/Asset/Group ID from a Facebook URL if present.
 */
export function extractEntityIdFromUrl(rawUrl: string): string {
  const normalized = normalizeFacebookUrl(rawUrl)
  if (!normalized) return ''

  try {
    const parsed = new URL(normalized)
    const assetId = parsed.searchParams.get('asset_id')
    if (assetId && /^\d+$/.test(assetId)) return assetId

    const idParam = parsed.searchParams.get('id')
    if (idParam && /^\d+$/.test(idParam)) return idParam

    const groupMatch = parsed.pathname.match(/\/groups\/(\d+)/)
    if (groupMatch) return groupMatch[1]

    const pagesMatch = parsed.pathname.match(/\/pages\/[^/]+\/(\d+)/)
    if (pagesMatch) return pagesMatch[1]

    const peopleMatch = parsed.pathname.match(/\/people\/[^/]+\/(\d+)/)
    if (peopleMatch) return peopleMatch[1]

    return ''
  } catch {
    return ''
  }
}

/**
 * Extracts a post/reel ID from a Facebook permalink or Reel URL.
 */
export function extractPostOrReelId(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return ''

  const reelMatch = trimmed.match(/\/reels?\/(\d+)/i)
  if (reelMatch) return reelMatch[1]

  const videoMatch = trimmed.match(/\/videos\/(?:[^/]+\/)?(\d+)/i)
  if (videoMatch) return videoMatch[1]

  const postsMatch = trimmed.match(/\/posts\/(?:pfbid[a-zA-Z0-9]+|\d+)/i)
  if (postsMatch) {
    const idPart = postsMatch[0].split('/').pop()
    if (idPart) return idPart
  }

  try {
    const parsed = new URL(trimmed)
    const storyFbid = parsed.searchParams.get('story_fbid')
    if (storyFbid) return storyFbid
    const vParam = parsed.searchParams.get('v')
    if (vParam && /^\d+$/.test(vParam)) return vParam
    const fbid = parsed.searchParams.get('fbid')
    if (fbid) return fbid
  } catch {
    // ignore malformed URL
  }

  return ''
}

/**
 * Converts a Google Sheets share/edit URL to a direct CSV export URL.
 * Already-CSV URLs are returned as-is.
 */
export function toGoogleSheetsCsvUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return ''

  if (trimmed.includes('output=csv') || trimmed.includes('format=csv')) {
    return trimmed
  }

  const sheetMatch = trimmed.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  if (!sheetMatch) return trimmed

  const sheetId = sheetMatch[1]
  const gidMatch = trimmed.match(/[#?&]gid=(\d+)/)
  const gid = gidMatch ? gidMatch[1] : '0'
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`
}

/**
 * Normalizes text for caption matching and dedupe hashing.
 */
export function normalizeText(text: string): string {
  return (text || '')
    .normalize('NFKC')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Computes deterministic SHA-256 deduplication key from the 4-column input
 * (target_url + video_path + caption). Prevents duplicate posts when re-syncing
 * a read-only Google Sheet CSV.
 */
export function computeQueueDedupeKey(
  targetUrl: string,
  videoPath: string,
  caption: string
): string {
  const normUrl = normalizeFacebookUrl(targetUrl)
  const normPath = (videoPath || '').trim().replace(/\\/g, '/').toLowerCase()
  const normCaption = normalizeText(caption)
  return createHash('sha256').update(`${normUrl}|${normPath}|${normCaption}`).digest('hex')
}

/**
 * Composes the effective first comment by prepending defaultCommentPrefix.
 * Rules:
 * - If commentRaw is empty, return '' (never spam only the default prefix line).
 * - If prefix is disabled or empty, return trimmed commentRaw.
 * - If commentRaw already starts with the prefix line, do not duplicate it.
 */
export function composeEffectiveComment(
  commentRaw: string,
  defaultCommentPrefix: string,
  enableCommentPrefix: boolean
): string {
  const body = (commentRaw || '').trim()
  if (!body) return ''

  if (!enableCommentPrefix) return body

  const prefix = (defaultCommentPrefix || '').trim()
  if (!prefix) return body

  if (normalizeText(body).startsWith(normalizeText(prefix))) {
    return body
  }

  return `${prefix}\n${body}`
}

/**
 * Computes caption similarity score (0..1) using normalized prefix containment
 * and token Jaccard overlap, resilient to hashtag truncation by Facebook.
 */
export function computeCaptionSimilarity(expectedCaption: string, observedText: string): number {
  const exp = normalizeText(expectedCaption)
  const obs = normalizeText(observedText)
  if (!exp || !obs) return 0

  if (obs.includes(exp) || exp.includes(obs)) return 1

  const prefix = exp.slice(0, Math.min(45, exp.length))
  if (prefix.length >= 12 && obs.includes(prefix)) return 0.92

  const toTokens = (s: string): Set<string> =>
    new Set(
      s
        .split(/[^\p{L}\p{N}#]+/u)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )

  const expTokens = toTokens(exp)
  const obsTokens = toTokens(obs)
  if (expTokens.size === 0 || obsTokens.size === 0) return 0

  let intersection = 0
  for (const tok of expTokens) {
    if (obsTokens.has(tok)) intersection++
  }

  // Recall against expected tokens (handles extra FB UI chrome words around caption)
  const recall = intersection / expTokens.size
  // Jaccard balance
  const union = expTokens.size + obsTokens.size - intersection
  const jaccard = union > 0 ? intersection / union : 0

  return Math.max(recall * 0.85, jaccard)
}

/**
 * Parses human-readable localized view/follower counts like "1.2K", "3,4 Tr", "12.5M", "1,234".
 */
export function parseCompactNumber(raw: string | null | undefined): number | null {
  if (!raw) return null
  const text = raw
    .normalize('NFKC')
    .replace(/\u00a0/g, ' ')
    .trim()
    .toLowerCase()
  if (!text) return null

  // Match number + optional suffix (k, m, b, n, tr, t, rb, jt, 万, 億, etc.)
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(k|m|b|tr|triệu|nghìn|ngàn|tỷ|rb|jt|mil|mi|万|억|만|千)?/i)
  if (!match) return null

  let numStr = match[1]
  const suffix = (match[2] || '').toLowerCase()

  // Determine decimal vs thousands separator
  if (suffix) {
    // With suffix, comma/dot is almost always decimal separator (e.g., "1,2K" or "3.5M")
    numStr = numStr.replace(',', '.')
  } else if (/^\d{1,3}(?:,\d{3})+$/.test(numStr)) {
    numStr = numStr.replace(/,/g, '')
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(numStr)) {
    numStr = numStr.replace(/\./g, '')
  } else {
    numStr = numStr.replace(',', '.')
  }

  const base = Number.parseFloat(numStr)
  if (!Number.isFinite(base)) return null

  let mult = 1
  if (suffix === 'k' || suffix === 'nghìn' || suffix === 'ngàn' || suffix === 'rb' || suffix === '千') {
    mult = 1_000
  } else if (suffix === 'm' || suffix === 'tr' || suffix === 'triệu' || suffix === 'jt' || suffix === 'mi' || suffix === 'mil') {
    mult = 1_000_000
  } else if (suffix === 'b' || suffix === 'tỷ') {
    mult = 1_000_000_000
  } else if (suffix === '万' || suffix === '만') {
    mult = 10_000
  } else if (suffix === '억') {
    mult = 100_000_000
  }

  return Math.round(base * mult)
}

/**
 * Generates a readable fallback name from a Facebook URL slug.
 */
export function guessNameFromUrl(rawUrl: string): string {
  const normalized = normalizeFacebookUrl(rawUrl)
  if (!normalized) return 'Facebook Page'
  try {
    const parsed = new URL(normalized)
    const idParam = parsed.searchParams.get('id') || parsed.searchParams.get('asset_id')
    if (idParam) return `Page ${idParam}`
    const segs = parsed.pathname.split('/').filter(Boolean)
    const last = segs[segs.length - 1]
    if (!last) return 'Facebook Page'
    return decodeURIComponent(last).replace(/[._-]+/g, ' ')
  } catch {
    return 'Facebook Page'
  }
}
