export interface NormalizedCookie {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: 'Strict' | 'Lax' | 'None'
  expires?: number
}

/**
 * Parses Facebook session cookies from either:
 * 1) Cookie-Editor / EditThisCookie JSON array export
 * 2) Raw Cookie header string ("c_user=123; xs=abc; fr=xyz")
 */
export function parseFacebookCookies(raw: string): NormalizedCookie[] {
  const text = (raw || '').trim()
  if (!text) return []

  if (text.startsWith('[') || text.startsWith('{')) {
    const parsed = JSON.parse(text) as unknown
    const arr = Array.isArray(parsed) ? parsed : [parsed]
    const out: NormalizedCookie[] = []

    for (const item of arr) {
      if (!item || typeof item !== 'object') continue
      const c = item as Record<string, unknown>
      const name = String(c.name || '').trim()
      const value = String(c.value ?? '').trim()
      if (!name || !value) continue

      const domain = String(c.domain || '.facebook.com').trim()
      const sameRaw = String(c.sameSite || '').toLowerCase()
      const sameSite: NormalizedCookie['sameSite'] =
        sameRaw === 'strict' ? 'Strict' : sameRaw === 'none' || sameRaw === 'no_restriction' ? 'None' : 'Lax'

      const exp =
        typeof c.expirationDate === 'number'
          ? Math.floor(c.expirationDate)
          : typeof c.expires === 'number'
            ? Math.floor(c.expires)
            : undefined

      out.push({
        name,
        value,
        domain: domain.includes('facebook') ? domain : '.facebook.com',
        path: String(c.path || '/'),
        secure: c.secure !== false,
        httpOnly: Boolean(c.httpOnly),
        sameSite,
        ...(exp && exp > 0 ? { expires: exp } : {})
      })
    }
    return out
  }

  // Raw semicolon-separated cookie header string
  const out: NormalizedCookie[] = []
  for (const part of text.split(/[;\n]+/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx <= 0) continue
    const name = trimmed.slice(0, eqIdx).trim()
    const value = trimmed.slice(eqIdx + 1).trim()
    if (!name || !value) continue
    out.push({
      name,
      value,
      domain: '.facebook.com',
      path: '/',
      secure: true,
      httpOnly: false,
      sameSite: 'None'
    })
  }
  return out
}

/**
 * Checks whether a pasted list of lines contains Facebook Page URLs, numeric IDs,
 * or "Name | URL" pairs and normalizes them for bulk import.
 */
export function parsePastedPageLines(raw: string): Array<{ name: string; url: string }> {
  const results: Array<{ name: string; url: string }> = []
  const seen = new Set<string>()

  for (const line of (raw || '').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue

    let name = ''
    let url = ''

    if (trimmed.includes('|')) {
      const [a, b] = trimmed.split('|').map((s) => s.trim())
      if (/^https?:\/\//i.test(a) || /facebook\.com/i.test(a)) {
        url = a
        name = b || ''
      } else {
        name = a || ''
        url = b || ''
      }
    } else if (/^\d{8,}$/.test(trimmed)) {
      url = `https://www.facebook.com/profile.php?id=${trimmed}`
    } else if (/^https?:\/\//i.test(trimmed) || /facebook\.com/i.test(trimmed)) {
      url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    } else if (trimmed.includes('\t')) {
      const parts = trimmed.split('\t').map((s) => s.trim())
      const foundUrl = parts.find((p) => /facebook\.com/i.test(p) || /^\d{8,}$/.test(p))
      if (foundUrl) {
        url = /^\d{8,}$/.test(foundUrl)
          ? `https://www.facebook.com/profile.php?id=${foundUrl}`
          : foundUrl
        name = parts.find((p) => p !== foundUrl) || ''
      }
    }

    if (!url) continue
    const key = url.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    results.push({ name, url })
  }

  return results
}
