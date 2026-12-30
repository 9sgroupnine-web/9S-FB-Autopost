import { describe, expect, it } from 'vitest'
import { AppDatabase } from '../src/main/database'

describe('AppDatabase core invariants', () => {
  it('blocks Page by both page_id and normalized URL and keeps existing queue items locked', async () => {
    const db = new AppDatabase(':memory:')
    await db.init()

    const { record: page } = db.upsertFanpage({
      url: 'https://www.facebook.com/profile.php?id=99887766',
      pageId: '99887766',
      name: 'Story Page'
    })
    expect(page).not.toBeNull()

    const enq = db.enqueueItem({
      targetUrl: 'https://m.facebook.com/profile.php?id=99887766&fbclid=abc',
      videoPath: 'C:\\v\\s1.mp4',
      caption: 'Story 1',
      comment: 'Read more'
    })
    expect(enq.item?.status).toBe('queued')
    expect(enq.item?.isTargetBlocked).toBe(false)

    // Block Page -> existing queue row keeps status='queued', isTargetBlocked becomes true
    db.setFanpageBlocked(page!.id, true, 'Paused')
    const afterBlock = db.getQueueItem(enq.item!.id)!
    expect(afterBlock.status).toBe('queued')
    expect(afterBlock.isTargetBlocked).toBe(true)

    // Re-scanning by matching page_id with a different slug MUST still skip as blocked
    const rescan = db.upsertFanpage({
      url: 'https://www.facebook.com/renamed-slug-story-page',
      pageId: '99887766',
      name: 'Story Page Renamed'
    }, true)
    expect(rescan.action).toBe('skipped_blocked')
    expect(rescan.record).toBeNull()

    db.close()
  })

  it('computes view growth delta across snapshots and uses baseline on first scan', async () => {
    const db = new AppDatabase(':memory:')
    await db.init()

    const { record: page } = db.upsertFanpage({
      url: 'https://facebook.com/growthpage',
      name: 'Growth Page'
    })

    // First scan: no prior snapshots -> topGrowthIsBaseline=true, picks highest view post
    const first = db.recordPageScanStats(page!.id, {
      followerCount: 1500,
      posts: [
        { postId: 'p1', url: 'https://facebook.com/reel/p1', title: 'R1', views: 500, publishedAt: '2026-12-30T02:00:00Z' },
        { postId: 'p2', url: 'https://facebook.com/reel/p2', title: 'R2', views: 3000, publishedAt: '2026-12-29T02:00:00Z' },
        { postId: 'p3', url: 'https://facebook.com/reel/p3', title: 'R3', views: 800, publishedAt: '2026-12-28T02:00:00Z' }
      ]
    })!
    expect(first.followerCount).toBe(1500)
    expect(first.recentPost1Views).toBe(500)
    expect(first.recentPost2Views).toBe(3000)
    expect(first.recentPost3Views).toBe(800)
    expect(first.topGrowthIsBaseline).toBe(true)
    expect(first.topGrowthViews).toBe(3000)
    expect(first.topGrowthPostUrl).toBe('https://facebook.com/reel/p2')

    // Second scan: p1 jumps +4500, p2 jumps +200 -> p1 MUST win as strongest growth!
    const second = db.recordPageScanStats(page!.id, {
      followerCount: 1620,
      posts: [
        { postId: 'p1', url: 'https://facebook.com/reel/p1', title: 'R1', views: 5000, publishedAt: '2026-12-30T02:00:00Z' },
        { postId: 'p2', url: 'https://facebook.com/reel/p2', title: 'R2', views: 3200, publishedAt: '2026-12-29T02:00:00Z' },
        { postId: 'p3', url: 'https://facebook.com/reel/p3', title: 'R3', views: 850, publishedAt: '2026-12-28T02:00:00Z' }
      ]
    })!
    expect(second.topGrowthIsBaseline).toBe(false)
    expect(second.topGrowthPostUrl).toBe('https://facebook.com/reel/p1')
    expect(second.topGrowthDelta).toBe(4500)
    expect(second.topGrowthViews).toBe(5000)
    expect(second.reelsCountCached).toBe(3)

    db.close()
  })

  it('applies editable default comment prefix dynamically to hydrated queue items', async () => {
    const db = new AppDatabase(':memory:')
    await db.init()

    db.updateSettings({
      defaultCommentPrefix: 'Full story link below:',
      enableCommentPrefix: true
    })

    const { item } = db.enqueueItem({
      targetUrl: 'https://facebook.com/mypage',
      videoPath: 'v.mp4',
      caption: 'Cap',
      comment: 'https://example.com/1'
    })
    expect(item?.commentEffective).toBe('Full story link below:\nhttps://example.com/1')

    db.updateSettings({ defaultCommentPrefix: 'Đọc full tại đây:' })
    expect(db.getQueueItem(item!.id)?.commentEffective).toBe('Đọc full tại đây:\nhttps://example.com/1')

    db.close()
  })
})
