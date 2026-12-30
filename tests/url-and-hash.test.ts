import { describe, expect, it } from 'vitest'
import {
  composeEffectiveComment,
  computeCaptionSimilarity,
  computeQueueDedupeKey,
  detectTargetTypeFromUrl,
  extractEntityIdFromUrl,
  extractPostOrReelId,
  normalizeFacebookUrl,
  parseCompactNumber,
  toGoogleSheetsCsvUrl
} from '../src/main/utils/url-and-hash'

describe('url-and-hash utilities', () => {
  it('normalizes Facebook URLs and strips tracking params', () => {
    const a = normalizeFacebookUrl('https://m.facebook.com/MyPage/?fbclid=123&mibextid=abc')
    const b = normalizeFacebookUrl('https://www.facebook.com/mypage')
    expect(a).toBe('https://facebook.com/mypage')
    expect(a).toBe(b)
  })

  it('detects MBS, group, fanpage, and ambiguous URLs', () => {
    expect(detectTargetTypeFromUrl('https://business.facebook.com/latest/reels_composer?asset_id=12345')).toBe('mbs')
    expect(detectTargetTypeFromUrl('https://www.facebook.com/groups/987654321/')).toBe('group')
    expect(detectTargetTypeFromUrl('https://www.facebook.com/pages/Story/11223344')).toBe('fanpage')
    expect(detectTargetTypeFromUrl('https://www.facebook.com/some.slug')).toBe('unknown')
  })

  it('extracts entity and post/reel IDs', () => {
    expect(extractEntityIdFromUrl('https://business.facebook.com/latest/home?asset_id=55667788')).toBe('55667788')
    expect(extractEntityIdFromUrl('https://www.facebook.com/profile.php?id=10008991234')).toBe('10008991234')
    expect(extractPostOrReelId('https://www.facebook.com/reel/123456789012345/?s=single_unit')).toBe('123456789012345')
    expect(extractPostOrReelId('https://www.facebook.com/page/posts/pfbid02AbCdEf')).toBe('pfbid02AbCdEf')
  })

  it('converts Google Sheets edit URL to CSV export URL', () => {
    expect(
      toGoogleSheetsCsvUrl('https://docs.google.com/spreadsheets/d/1AbC_dEf123/edit#gid=456')
    ).toBe('https://docs.google.com/spreadsheets/d/1AbC_dEf123/export?format=csv&gid=456')
  })

  it('computes deterministic SHA-256 dedupe key from normalized inputs', () => {
    const k1 = computeQueueDedupeKey(
      'https://www.facebook.com/MyPage/?fbclid=xyz',
      'C:\\Videos\\Clip1.mp4',
      'Hello World   #reel'
    )
    const k2 = computeQueueDedupeKey(
      'https://facebook.com/mypage',
      'c:/videos/clip1.mp4',
      'hello world #reel'
    )
    expect(k1).toBe(k2)
    expect(k1).toHaveLength(64)
  })

  it('composes default comment prefix without duplicating or spamming empty comments', () => {
    expect(composeEffectiveComment('https://site.com/c1', 'Link đọc full:', true)).toBe(
      'Link đọc full:\nhttps://site.com/c1'
    )
    expect(composeEffectiveComment('Link đọc full:\nhttps://site.com/c1', 'Link đọc full:', true)).toBe(
      'Link đọc full:\nhttps://site.com/c1'
    )
    expect(composeEffectiveComment('', 'Link đọc full:', true)).toBe('')
    expect(composeEffectiveComment('https://site.com/c1', 'Link đọc full:', false)).toBe(
      'https://site.com/c1'
    )
  })

  it('computes caption similarity accurately', () => {
    const sim = computeCaptionSimilarity(
      'A dramatic wedding secret revealed at midnight #drama #story',
      'Just now · A dramatic wedding secret revealed at midnight #drama #story ... See more'
    )
    expect(sim).toBeGreaterThanOrEqual(0.9)
    expect(computeCaptionSimilarity('Completely different topic', 'Cooking pasta recipe today')).toBeLessThan(0.2)
  })

  it('parses localized compact view/follower counts', () => {
    expect(parseCompactNumber('1.2K')).toBe(1200)
    expect(parseCompactNumber('3,4 Tr')).toBe(3_400_000)
    expect(parseCompactNumber('12,345')).toBe(12345)
    expect(parseCompactNumber('5万')).toBe(50000)
    expect(parseCompactNumber('—')).toBeNull()
  })
})
