import { describe, expect, it } from 'vitest'
import { parseFacebookCookies, parsePastedPageLines } from '../src/main/services/cookie-parser'
import { AppDatabase } from '../src/main/database'

describe('cookie-parser and bulk Page paste', () => {
  it('parses Cookie-Editor JSON export arrays', () => {
    const json = JSON.stringify([
      { name: 'c_user', value: '10001234', domain: '.facebook.com', secure: true, httpOnly: false, sameSite: 'no_restriction' },
      { name: 'xs', value: 'secret_xs', domain: '.facebook.com', secure: true, httpOnly: true, expirationDate: 1999999999.5 }
    ])
    const cookies = parseFacebookCookies(json)
    expect(cookies).toHaveLength(2)
    expect(cookies[0].name).toBe('c_user')
    expect(cookies[0].sameSite).toBe('None')
    expect(cookies[1].expires).toBe(1999999999)
  })

  it('parses raw semicolon-separated Cookie strings', () => {
    const cookies = parseFacebookCookies('c_user=100099; xs=abc%3Adef; fr=xyz;')
    expect(cookies).toHaveLength(3)
    expect(cookies[0]).toMatchObject({ name: 'c_user', value: '100099', domain: '.facebook.com' })
  })

  it('parses pasted Page lists with URLs, numeric IDs, and Name | URL pairs', () => {
    const lines = [
      '61597590792561',
      'Skylar Wiley | https://www.facebook.com/profile.php?id=61597989865226',
      'https://www.facebook.com/susan.garrett',
      '61597590792561' // duplicate ignored
    ].join('\n')
    const parsed = parsePastedPageLines(lines)
    expect(parsed).toHaveLength(3)
    expect(parsed[0].url).toBe('https://www.facebook.com/profile.php?id=61597590792561')
    expect(parsed[1].name).toBe('Skylar Wiley')
  })
})

describe('v2 VIA fields and Báo Cáo helpers', () => {
  it('stores per-VIA Sheet/Proxy/Delay/Cooldown/CommentPrefix and supports clearProxy', async () => {
    const db = new AppDatabase(':memory:')
    await db.init()

    const via = db.saveProfile({
      name: 'nick1',
      sheetUrl: 'https://docs.google.com/spreadsheets/d/abc/edit',
      proxyRaw: '1.2.3.4:8080:u:p',
      delaySeconds: 40,
      minCooldownHours: 3,
      commentPrefix: 'PART 2 👉👉 https://l.facebook.com/l.php?u='
    })
    expect(via.delaySeconds).toBe(40)
    expect(via.minCooldownHours).toBe(3)
    expect(via.proxyRaw).toBe('1.2.3.4:8080:u:p')

    // Saving blank proxy preserves existing proxy
    const kept = db.saveProfile({ id: via.id, name: 'nick1', proxyRaw: '' })
    expect(kept.proxyRaw).toBe('1.2.3.4:8080:u:p')

    // Checking clearProxy removes it
    const cleared = db.saveProfile({ id: via.id, name: 'nick1', clearProxy: true })
    expect(cleared.proxyRaw).toBe('')

    // Per-VIA commentPrefix overrides global prefix in queue hydration
    const enq = db.enqueueItem({
      targetUrl: 'https://facebook.com/p1',
      videoPath: 'v1.mp4',
      caption: 'Story 1',
      comment: 'https://example.com/ch1',
      profileId: via.id
    })
    expect(enq.item?.commentEffective).toBe('PART 2 👉👉 https://l.facebook.com/l.php?u=\nhttps://example.com/ch1')

    db.close()
  })

  it('computes Reach status, maxView, and deletes dead/0v Pages cleanly', async () => {
    const db = new AppDatabase(':memory:')
    await db.init()

    const via = db.saveProfile({ name: 'nick2' })
    const pReach = db.upsertFanpage({ profileId: via.id, url: 'https://facebook.com/reach1', name: 'R1' }).record!
    const pZero = db.upsertFanpage({ profileId: via.id, url: 'https://facebook.com/zero1', name: 'Z1' }).record!

    const reachUpdated = db.recordPageScanStats(pReach.id, {
      posts: [
        { postId: 'r1', url: 'https://facebook.com/reel/r1', title: '', views: 160 },
        { postId: 'r2', url: 'https://facebook.com/reel/r2', title: '', views: 358 }
      ]
    })!
    expect(reachUpdated.pageStatus).toBe('reach')
    expect(reachUpdated.maxView).toBe(358)

    db.recordPageScanStats(pZero.id, {
      posts: [{ postId: 'z1', url: 'https://facebook.com/reel/z1', title: '', views: 0 }]
    })

    const removed = db.deleteDeadOrZeroViewPages(via.id)
    expect(removed).toBe(1)
    expect(db.listFanpages(false).map((f) => f.id)).toEqual([pReach.id])

    db.close()
  })
})
