import { describe, expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
  })
})
