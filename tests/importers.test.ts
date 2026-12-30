import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  importRowsIntoDatabase,
  mapRowsToFourColumns,
  parseCsv,
  resolveCommentFromLinkedSource,
  scanPagesFromRows
} from '../src/main/services/importers'
import { AppDatabase } from '../src/main/database'

describe('4-column CSV importer and Sheet Page scanner', () => {
  it('parses RFC-4180 CSV with BOM, quoted newlines, and escaped quotes', () => {
    const csv = `\uFEFFtarget_url,video_path,caption,comment\n"https://facebook.com/pageA","C:\\v\\a.mp4","Line 1\nLine ""2""","First cmt"\n`
    const matrix = parseCsv(csv)
    expect(matrix).toHaveLength(2)
    const mapped = mapRowsToFourColumns(matrix)
    expect(mapped).toHaveLength(1)
    expect(mapped[0].target_url).toBe('https://facebook.com/pageA')
    expect(mapped[0].caption).toBe('Line 1\nLine "2"')
    expect(mapped[0].comment).toBe('First cmt')
  })

  it('supports headerless positional 4-column rows', () => {
    const matrix = [
      ['https://facebook.com/pageB', 'C:\\v\\b.mp4', 'Cap B', 'Cmt B']
    ]
    const mapped = mapRowsToFourColumns(matrix)
    expect(mapped[0]).toEqual({
      target_url: 'https://facebook.com/pageB',
      video_path: 'C:\\v\\b.mp4',
      caption: 'Cap B',
      comment: 'Cmt B'
    })
  })

  it('resolves fallback comment from linked .txt folder matching video basename', () => {
    const dir = mkdtempSync(join(tmpdir(), '9s-cmt-'))
    writeFileSync(join(dir, 'ep01.txt'), 'https://example.com/read-ep01', 'utf8')
    expect(resolveCommentFromLinkedSource('C:\\Videos\\ep01.mp4', dir)).toBe('https://example.com/read-ep01')
  })

  it('deduplicates re-imports and skips blocked Pages during Sheet scan', async () => {
    const db = new AppDatabase(':memory:')
    await db.init()

    const blocked = db.upsertFanpage({ url: 'https://www.facebook.com/blockedpage', name: 'Blocked' }, false).record!
    db.setFanpageBlocked(blocked.id, true, 'die')

    const rows = [
      { target_url: 'https://facebook.com/blockedpage', video_path: 'v1.mp4', caption: 'c1', comment: 'm1' },
      { target_url: 'https://facebook.com/goodpage', video_path: 'v2.mp4', caption: 'c2', comment: 'm2' },
      { target_url: 'https://facebook.com/goodpage', video_path: 'v2.mp4', caption: 'c2', comment: 'm2' }
    ]

    const scanRes = scanPagesFromRows(db, rows, null)
    expect(scanRes.skippedBlocked).toBe(1)
    expect(scanRes.added).toBe(1)

    const impRes = importRowsIntoDatabase(db, rows)
    expect(impRes.imported).toBe(2)
    expect(impRes.skippedDuplicate).toBe(1)
    expect(impRes.skippedBlockedPages).toBe(1)

    db.close()
  })
})
