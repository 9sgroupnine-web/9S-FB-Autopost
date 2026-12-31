import { describe, expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const POSTER_DIR_CODE = resolve(__dirname, '../resources/poster')

describe('Embedded fb-reel-poster backend (poster_core.mjs & server.mjs)', () => {
  it('loads poster_core.mjs cleanly and enforces VIA, cookies, and blocklist', async () => {
    const tmpData = mkdtempSync(join(tmpdir(), '9s-poster-core-'))
    process.env.POSTER_DATA_DIR = tmpData

    try {
      const core = await import(`${POSTER_DIR_CODE}/poster_core.mjs?t=${Date.now()}`)

      expect(core.isPosterAvailable()).toBe(true)
      expect(core.validPosterName('nick1')).toBe(true)
      expect(core.validPosterName('bad name!')).toBe(false)

      // Cookie parsing (header string + JSON array)
      const c1 = core.parseFacebookCookies('c_user=1000123; xs=abc123; fr=xyz')
      expect(c1.cookies.length).toBeGreaterThanOrEqual(2)
      const c2 = core.parseFacebookCookies(
        JSON.stringify([
          { name: 'c_user', value: '999', domain: '.facebook.com' },
          { name: 'xs', value: 'xyz_secret', domain: '.facebook.com' }
        ])
      )
      expect(c2.cookies.some((c: { name: string }) => c.name === 'c_user')).toBe(true)

      // Save VIA account + pages + blocklist enforcement
      core.savePosterAccounts([
        {
          name: 'nick1',
          sheet: 'https://docs.google.com/spreadsheets/d/abc/edit',
          delaySeconds: 35,
          minHoursBetweenPosts: 3
        }
      ])
      expect(core.listPosterAccounts().map((a: { name: string }) => a.name)).toContain('nick1')

      core.savePagesForAccount('nick1', [
        { pageUrl: 'https://www.facebook.com/profile.php?id=111222333', label: 'Good Page' },
        { pageUrl: 'https://www.facebook.com/profile.php?id=444555666', label: 'Blocked Page' }
      ])
      expect(core.getSavedPagesForAccount('nick1')).toHaveLength(2)

      core.addBlockedPages(
        [{ pageUrl: 'https://m.facebook.com/profile.php?id=444555666' }],
        'Test block'
      )
      const afterBlock = core.getSavedPagesForAccount('nick1')
      expect(afterBlock).toHaveLength(1)
      expect(afterBlock[0].pageUrl).toContain('111222333')
    } finally {
      rmSync(tmpData, { recursive: true, force: true })
    }
  })

  it('boots embedded server.mjs on ephemeral port and serves core API endpoints', async () => {
    const tmpData = mkdtempSync(join(tmpdir(), '9s-poster-srv-'))
    const port = 3499
    const child = spawn(process.execPath, [join(POSTER_DIR_CODE, 'server.mjs')], {
      env: { ...process.env, PORT: String(port), POSTER_DATA_DIR: tmpData, APP_VERSION: '3.0.0' },
      stdio: 'ignore'
    })

    try {
      let ready = false
      for (let i = 0; i < 30; i++) {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/api/info`)
          if (r.ok) {
            ready = true
            break
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 200))
      }
      expect(ready).toBe(true)

      const accRes = await fetch(`http://127.0.0.1:${port}/api/poster/accounts`)
      expect(accRes.ok).toBe(true)
      const accJson = (await accRes.json()) as { available: boolean; accounts: unknown[] }
      expect(accJson.available).toBe(true)
      expect(Array.isArray(accJson.accounts)).toBe(true)

      const exRes = await fetch(`http://127.0.0.1:${port}/api/exchange/info`)
      expect(exRes.ok).toBe(true)
      const exJson = (await exRes.json()) as { exchangeDir: string; localHistoryCount: number }
      expect(exJson.exchangeDir).toBeTruthy()
      expect(typeof exJson.localHistoryCount).toBe('number')

      const blkRes = await fetch(`http://127.0.0.1:${port}/api/poster/blocked-pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pages: [{ pageUrl: 'https://www.facebook.com/testblock' }],
          reason: 'test'
        })
      })
      expect(blkRes.ok).toBe(true)

      // Confirm import routes match server.mjs (must NOT return 404 "API not found")
      const impSheetRes = await fetch(`http://127.0.0.1:${port}/api/poster/accounts/nick1/import-sheet-pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      })
      expect(impSheetRes.status).not.toBe(404)

      const impViaRes = await fetch(`http://127.0.0.1:${port}/api/poster/accounts/nick1/import-via-pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      })
      expect(impViaRes.status).not.toBe(404)

      const pcRes = await fetch(`http://127.0.0.1:${port}/api/poster/accounts/nick1/page-check`)
      expect(pcRes.ok).toBe(true)
      const pcJson = (await pcRes.json()) as { exists: boolean; results: unknown[]; summary: unknown }
      expect(Array.isArray(pcJson.results)).toBe(true)
      expect(pcJson.summary).toBeTruthy()
    } finally {
      child.kill()
      rmSync(tmpData, { recursive: true, force: true })
    }
  })

  it('validates post_reels.mjs syntax and AI label toggle wiring', () => {
    const scriptPath = join(POSTER_DIR_CODE, 'post_reels.mjs')
    execFileSync(process.execPath, ['--check', scriptPath])

    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toContain('const ADD_AI_LABEL =')
    expect(src).toContain('async function enableAiLabelIfAvailable(page)')
    expect(src).toContain('thêm nhãn ai')
    expect(src).toContain('add ai label')

    const callCount = (src.match(/await enableAiLabelIfAvailable\(page\);/g) || []).length
    expect(callCount).toBe(2)

    // Verify single-composer anti-split-brain guards (Create reel vs Create post overlay)
    expect(src).toContain('async function inspectComposerContainers(page, baseNameLower = \'\')')
    expect(src).toContain('async function closeConflictingEmptyCreatePostDialog(page,')
    expect(src).toContain('occludedByDialog')
    expect(src).toContain('await submitReelPost(page, composer, row.content);')
    expect(src).toContain('matchFollowerToken')
    expect(src).toContain('followersLabel,')
    expect(src).toContain("const ONLY_FAILED = Boolean(args['only-failed']);")
    expect(src).toContain('async function acceptFacebookCookiesIfShown(page)')
    expect(src).toContain('Allow all cookies')
    expect(src).toContain('async function dismissEventPopupIfShown(page)')
    expect(src).toContain('Thêm lịch sự kiện')

    const coreSrc = readFileSync(join(POSTER_DIR_CODE, 'poster_core.mjs'), 'utf8')
    expect(coreSrc).toContain('export async function acceptFacebookCookiesIfShown')

    const srvSrc = readFileSync(join(POSTER_DIR_CODE, 'server.mjs'), 'utf8')
    expect(srvSrc).toContain('retry-failed')
    expect(srvSrc).toContain('--only-failed')
  })

  it('passes followers and followersLabel from page_check.json through getSavedPagesForAccount', async () => {
    const tmpData = mkdtempSync(join(tmpdir(), '9s-poster-follow-'))
    process.env.POSTER_DATA_DIR = tmpData

    try {
      const core = await import(`${POSTER_DIR_CODE}/poster_core.mjs?tf=${Date.now()}`)
      core.savePosterAccounts([{ name: 'fb_follow', sheet: '', delaySeconds: 30, minHoursBetweenPosts: 3 }])
      core.savePagesForAccount('fb_follow', [
        { pageUrl: 'https://www.facebook.com/profile.php?id=999111222', label: 'Page Alpha' }
      ])
      const logsDir = join(tmpData, 'logs', 'fb_follow')
      mkdirSync(logsDir, { recursive: true })
      writeFileSync(
        join(logsDir, 'page_check.json'),
        JSON.stringify({
          finished: true,
          summary: { total: 1, checked: 1, admin: 1, hot: 1, viewOnly: 0, missing: 0, error: 0 },
          results: [
            {
              rowNum: 3,
              pageUrl: 'https://www.facebook.com/profile.php?id=999111222',
              pageName: 'Page Alpha',
              status: 'admin',
              followers: 12450,
              followersLabel: '12.5K',
              recentLabels: ['1.2K', '800', '500'],
              maxViews: 1200,
              avgViews: 833,
              lastPostHoursAgo: 4.2
            }
          ]
        }),
        'utf8'
      )

      const rows = core.getSavedPagesForAccount('fb_follow')
      expect(rows).toHaveLength(1)
      expect(rows[0].followers).toBe(12450)
      expect(rows[0].followersLabel).toBe('12.5K')

      const appSrc = readFileSync(resolve(__dirname, '../src/renderer/src/App.tsx'), 'utf8')
      expect(appSrc).toContain('>Follow</th>')
      expect(appSrc).toContain('value="followers"')
      expect(appSrc).toContain('retry-failed')
      expect(appSrc).toContain('Chạy lại lỗi/bỏ qua')
      expect(appSrc).toContain("'reset-state'")
      expect(appSrc).toContain('Reset chạy lại')

      const modalsSrc = readFileSync(resolve(__dirname, '../src/renderer/src/components/ViaModals.tsx'), 'utf8')
      expect(modalsSrc).toContain('getAccountProgress')
      expect(modalsSrc).toContain('retry-failed')

      const postSrc = readFileSync(join(POSTER_DIR_CODE, 'post_reels.mjs'), 'utf8')
      expect(postSrc).toContain('const START_ROW = Number(args.start || fileConfig.startRow || 3);')
    } finally {
      rmSync(tmpData, { recursive: true, force: true })
    }
  })

  it('resets progress strictly for one VIA without affecting other or similarly prefixed VIAs', async () => {
    const tmpData = mkdtempSync(join(tmpdir(), '9s-poster-reset-'))
    process.env.POSTER_DATA_DIR = tmpData

    try {
      const core = await import(`${POSTER_DIR_CODE}/poster_core.mjs?tr=${Date.now()}`)
      core.savePosterAccounts([
        { name: 'Fb1', sheet: '', delaySeconds: 15, minHoursBetweenPosts: 4 },
        { name: 'Fb1_backup', sheet: '', delaySeconds: 15, minHoursBetweenPosts: 4 },
        { name: 'Fb2', sheet: '', delaySeconds: 60, minHoursBetweenPosts: 6 }
      ])
      const statesDir = join(tmpData, 'states')
      const queueDir = join(tmpData, 'queue')
      mkdirSync(statesDir, { recursive: true })
      mkdirSync(queueDir, { recursive: true })
      writeFileSync(join(statesDir, 'Fb1.json'), '{"rows":{"3":{"status":"done"}}}', 'utf8')
      writeFileSync(join(statesDir, 'Fb1_backup.json'), '{"rows":{"3":{"status":"done"}}}', 'utf8')
      writeFileSync(join(statesDir, 'Fb2.json'), '{"rows":{"3":{"status":"done"}}}', 'utf8')
      writeFileSync(join(queueDir, 'Fb1_20261230120000.state.json'), '{"rows":{}}', 'utf8')
      writeFileSync(join(queueDir, 'Fb1_backup_20261230120000.state.json'), '{"rows":{}}', 'utf8')
      writeFileSync(join(queueDir, 'Fb2_20261230120000.state.json'), '{"rows":{}}', 'utf8')

      const removed = core.resetPosterSheetState('Fb1')
      expect(removed).toBe(2)
      expect(core.getAccountSheetProgress('Fb1').total).toBe(0)
      expect(core.getAccountSheetProgress('Fb1_backup').done).toBe(1)
      expect(core.getAccountSheetProgress('Fb2').done).toBe(1)
    } finally {
      rmSync(tmpData, { recursive: true, force: true })
    }
  })

  it('parses messy Google Sheet CSV accurately with quotes, Page ID/Name columns, subdomains, and normPageKey merging', async () => {
    const tmpData = mkdtempSync(join(tmpdir(), '9s-poster-sheet-'))
    process.env.POSTER_DATA_DIR = tmpData

    try {
      const core = await import(`${POSTER_DIR_CODE}/poster_core.mjs?ts=${Date.now()}`)

      // Test URL cleaning
      expect(core.extractCleanFbPageUrl('web.facebook.com/profile.php?id=61598202629168&sk=reels_tab&fbclid=abc')).toEqual({
        pageUrl: 'https://www.facebook.com/profile.php?id=61598202629168',
        extractedId: '61598202629168',
        embeddedLabel: ''
      })
      expect(core.extractCleanFbPageUrl('61597916891650')).toEqual({
        pageUrl: 'https://www.facebook.com/profile.php?id=61597916891650',
        extractedId: '61597916891650',
        embeddedLabel: ''
      })
      expect(core.extractCleanFbPageUrl('My Cool Page - https://m.facebook.com/MyCoolPage/reels/?ref=123')).toEqual({
        pageUrl: 'https://www.facebook.com/MyCoolPage',
        extractedId: '',
        embeddedLabel: 'My Cool Page'
      })

      // Test CSV with Row 1 title, Row 2 headers where "Page ID" comes BEFORE "Link Page",
      // plus "Page Name", multiline quoted caption with escaped quotes, duplicate, blocked, and invalid row
      const csv = [
        'Sheet Title Confidential,,,,',
        'Page ID,Link Page,Page Name,Conten,Chap',
        '1,https://www.facebook.com/profile.php?id=61598202629168,Wyatt Moreno,"Line 1\n""Someone told me""\nLine 3",https://x.com/1',
        '2,https://web.facebook.com/profile.php?id=61598202629168&sk=reels_tab,Wyatt Dup,"Duplicate URL",https://x.com/2',
        '3,facebook.com/profile.php?id=61597916891650,,No Name Here,https://x.com/3',
        '4,https://m.facebook.com/profile.php?id=61598380581743,Blocked Page,"Should skip",https://x.com/4',
        '5,not-a-valid-url,Bad Row,"Bad",https://x.com/5',
        '6,https://www.facebook.com/profile.php?id=61598047236387,Annie Watts,"After quote row",https://x.com/6'
      ].join('\n')

      const prevLabels = new Map([['id:61597916891650', 'Skylar Wiley']])
      const blocked = new Set(['id:61598380581743'])
      const parsed = core.parseSheetPagesFromCsv(csv, { blockedKeys: blocked, prevLabelByKey: prevLabels })

      expect(parsed.detectedHeaderRow).toBe(2)
      expect(parsed.detectedColumns).toEqual({ id: 0, page: 1, name: 2 })
      expect(parsed.totalRowsScanned).toBe(6)
      expect(parsed.duplicateSkipped).toBe(1)
      expect(parsed.blockedSkipped).toBe(1)
      expect(parsed.invalidSkipped).toBe(1)
      expect(parsed.pages).toHaveLength(3)
      expect(parsed.pages[0]).toEqual({
        id: '1',
        pageUrl: 'https://www.facebook.com/profile.php?id=61598202629168',
        label: 'Wyatt Moreno'
      })
      expect(parsed.pages[1]).toEqual({
        id: '3',
        pageUrl: 'https://www.facebook.com/profile.php?id=61597916891650',
        label: 'Skylar Wiley'
      })
      expect(parsed.pages[2]).toEqual({
        id: '6',
        pageUrl: 'https://www.facebook.com/profile.php?id=61598047236387',
        label: 'Annie Watts'
      })

      // Test normPageKey merge between saved page URL and different subdomain/query in page_check.json
      core.savePosterAccounts([{ name: 'FbSheet', sheet: '', delaySeconds: 15, minHoursBetweenPosts: 4 }])
      core.savePagesForAccount('FbSheet', parsed.pages)
      const logsDir = join(tmpData, 'logs', 'FbSheet')
      mkdirSync(logsDir, { recursive: true })
      writeFileSync(
        join(logsDir, 'page_check.json'),
        JSON.stringify({
          finished: true,
          results: [
            {
              pageUrl: 'https://m.facebook.com/profile.php?id=61598202629168&sk=reels_tab',
              pageName: 'Wyatt Moreno Checked',
              status: 'admin',
              followers: 15400,
              followersLabel: '15.4K',
              maxViews: 2400
            }
          ]
        }),
        'utf8'
      )
      const merged = core.getSavedPagesForAccount('FbSheet')
      expect(merged[0].status).toBe('admin')
      expect(merged[0].followers).toBe(15400)
      expect(merged[0].maxViews).toBe(2400)
      expect(merged[0].pageName).toBe('Wyatt Moreno Checked')
    } finally {
      rmSync(tmpData, { recursive: true, force: true })
    }
  })

  it('prunes stale page_check.json results and recomputes summary when pages are saved or deleted', async () => {
    const tmpData = mkdtempSync(join(tmpdir(), '9s-poster-prune-'))
    process.env.POSTER_DATA_DIR = tmpData

    try {
      const core = await import(`${POSTER_DIR_CODE}/poster_core.mjs?tp=${Date.now()}`)
      core.savePosterAccounts([{ name: 'Fb1', sheet: '', delaySeconds: 15, minHoursBetweenPosts: 4 }])
      core.savePagesForAccount('Fb1', [
        { pageUrl: 'https://www.facebook.com/profile.php?id=1001', label: 'Keep' },
        { pageUrl: 'https://www.facebook.com/profile.php?id=1002', label: 'Remove1' },
        { pageUrl: 'https://www.facebook.com/profile.php?id=1003', label: 'Remove2' }
      ])
      const logsDir = join(tmpData, 'logs', 'Fb1')
      mkdirSync(logsDir, { recursive: true })
      writeFileSync(
        join(logsDir, 'page_check.json'),
        JSON.stringify({
          finished: true,
          summary: { total: 3, checked: 3, admin: 2, viewOnly: 1, missing: 0, error: 0, hot: 2 },
          results: [
            { pageUrl: 'https://www.facebook.com/profile.php?id=1001', pageName: 'Keep', status: 'admin', maxViews: 500 },
            { pageUrl: 'https://www.facebook.com/profile.php?id=1002', pageName: 'Remove1', status: 'admin', maxViews: 900 },
            { pageUrl: 'https://www.facebook.com/profile.php?id=1003', pageName: 'Remove2', status: 'view_only', maxViews: 0 }
          ]
        }),
        'utf8'
      )

      // Replace saved pages with only 1001 (simulates Sheet import or deleting 1002 & 1003)
      core.savePagesForAccount('Fb1', [
        { pageUrl: 'https://www.facebook.com/profile.php?id=1001', label: 'Keep' }
      ])
      const report = core.getPageCheckReport('Fb1')
      expect(report.results).toHaveLength(1)
      expect(report.summary).toEqual({
        total: 1,
        checked: 1,
        admin: 1,
        viewOnly: 0,
        missing: 0,
        error: 0,
        hot: 1
      })
      const acc = core.listPosterAccounts().find((a: { name: string }) => a.name === 'Fb1')
      expect(acc.savedPagesCount).toBe(1)
      expect(acc.pageCheckSummary.admin).toBe(1)
      expect(acc.pageCheckSummary.viewOnly).toBe(0)

      // Deleting ALL pages also clears page_check.json completely
      core.savePagesForAccount('Fb1', [])
      expect(core.getPageCheckReport('Fb1').results).toHaveLength(0)

      const appSrc = readFileSync(resolve(__dirname, '../src/renderer/src/App.tsx'), 'utf8')
      expect(appSrc).toContain('if ((pagesRes.pages || []).length === 0)')
    } finally {
      rmSync(tmpData, { recursive: true, force: true })
    }
  })
})
