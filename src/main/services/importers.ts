import { existsSync, readFileSync, statSync } from 'fs'
import { basename, extname, join } from 'path'
import * as XLSX from 'xlsx'
import type { ImportSummary, QueueItemInput, ScanPagesResult, ScheduleMode } from '../../shared/types'
import { toGoogleSheetsCsvUrl } from '../utils/url-and-hash'
import type { AppDatabase } from '../database'

export interface StandardFourColRow {
  target_url: string
  video_path: string
  caption: string
  comment: string
}

/**
 * RFC-4180 CSV parser handling UTF-8 BOM, quoted fields, embedded newlines,
 * and escaped double-quotes ("").
 */
export function parseCsv(content: string): string[][] {
  const text = (content || '').replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\r' && next === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i++
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0))
}

/**
 * Converts parsed 2D table rows into the fixed 4-column format:
 *   target_url | video_path | caption | comment
 * Accepts either a matching header row or positional 4 columns.
 */
export function mapRowsToFourColumns(matrix: string[][]): StandardFourColRow[] {
  if (matrix.length === 0) return []

  const first = matrix[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'))
  const hasHeader =
    first.includes('target_url') ||
    first.includes('video_path') ||
    first.includes('caption') ||
    first.includes('comment') ||
    first.includes('url') ||
    first.includes('video')

  let idxUrl = 0
  let idxVideo = 1
  let idxCaption = 2
  let idxComment = 3
  let startRow = 0

  if (hasHeader) {
    startRow = 1
    const findIdx = (keys: string[], fallback: number): number => {
      const i = first.findIndex((h) => keys.includes(h))
      return i >= 0 ? i : fallback
    }
    idxUrl = findIdx(['target_url', 'url', 'page_url', 'link'], 0)
    idxVideo = findIdx(['video_path', 'video', 'file_path', 'path'], 1)
    idxCaption = findIdx(['caption', 'content', 'description'], 2)
    idxComment = findIdx(['comment', 'first_comment', 'cmt'], 3)
  }

  const out: StandardFourColRow[] = []
  for (let i = startRow; i < matrix.length; i++) {
    const r = matrix[i]
    const target_url = String(r[idxUrl] ?? '').trim()
    const video_path = String(r[idxVideo] ?? '').trim()
    const caption = String(r[idxCaption] ?? '').trim()
    const comment = String(r[idxComment] ?? '').trim()
    if (!target_url && !video_path && !caption && !comment) continue
    out.push({ target_url, video_path, caption, comment })
  }
  return out
}

/**
 * Resolves fallback comment content from a linked comment file or directory
 * when a row's comment column is empty.
 */
export function resolveCommentFromLinkedSource(
  videoPath: string,
  linkedPathOrDir: string
): string {
  const ref = (linkedPathOrDir || '').trim()
  if (!ref || !existsSync(ref)) return ''

  try {
    const st = statSync(ref)
    const normalizedVideoPath = videoPath.replace(/\\/g, '/')
    const videoStem = basename(normalizedVideoPath, extname(normalizedVideoPath))
    const videoBase = videoStem.toLowerCase()

    if (st.isDirectory()) {
      const txtPath = join(ref, `${videoStem}.txt`)
      if (existsSync(txtPath)) {
        return readFileSync(txtPath, 'utf8').trim()
      }
      return ''
    }

    const ext = extname(ref).toLowerCase()
    if (ext === '.txt') {
      return readFileSync(ref, 'utf8').trim()
    }
    if (ext === '.csv') {
      const matrix = parseCsv(readFileSync(ref, 'utf8'))
      for (const r of matrix) {
        if (r.length >= 2) {
          const normKey = r[0].trim().replace(/\\/g, '/')
          const key = basename(normKey, extname(normKey)).toLowerCase()
          if (key === videoBase || normKey.toLowerCase() === normalizedVideoPath.trim().toLowerCase()) {
            return (r[1] || '').trim()
          }
        }
      }
    }
    if (ext === '.xlsx' || ext === '.xls') {
      const wb = XLSX.read(readFileSync(ref), { type: 'buffer' })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      if (sheet) {
        const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false })
        for (const r of rows) {
          if (Array.isArray(r) && r.length >= 2) {
            const k = String(r[0] || '').trim().replace(/\\/g, '/')
            const keyBase = basename(k, extname(k)).toLowerCase()
            if (keyBase === videoBase || k.toLowerCase() === normalizedVideoPath.trim().toLowerCase()) {
              return String(r[1] || '').trim()
            }
          }
        }
      }
    }
  } catch {
    return ''
  }
  return ''
}

export async function loadRowsFromGoogleSheetCsv(sheetUrl: string): Promise<StandardFourColRow[]> {
  const csvUrl = toGoogleSheetsCsvUrl(sheetUrl)
  if (!csvUrl) throw new Error('Link Google Sheets CSV trống.')

  const res = await fetch(csvUrl, {
    headers: { 'User-Agent': '9S-FB-Autopost/1.0' }
  })
  if (!res.ok) {
    throw new Error(`Không thể tải Google Sheets CSV (HTTP ${res.status}). Hãy đảm bảo trang tính đã bật quyền xem công khai.`)
  }
  const csvText = await res.text()
  return mapRowsToFourColumns(parseCsv(csvText))
}

export function loadRowsFromLocalFile(filePath: string): StandardFourColRow[] {
  if (!existsSync(filePath)) {
    throw new Error(`Không tìm thấy file: ${filePath}`)
  }
  const ext = extname(filePath).toLowerCase()
  if (ext === '.csv' || ext === '.txt') {
    const content = readFileSync(filePath, 'utf8')
    return mapRowsToFourColumns(parseCsv(content))
  }
  if (ext === '.xlsx' || ext === '.xls') {
    const buf = readFileSync(filePath)
    const wb = XLSX.read(buf, { type: 'buffer' })
    const sheetName = wb.SheetNames[0]
    if (!sheetName) return []
    const matrix = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: '',
      raw: false
    })
    return mapRowsToFourColumns(matrix.map((r) => r.map((c) => String(c ?? ''))))
  }
  throw new Error(`Định dạng file không được hỗ trợ: ${ext} (chỉ hỗ trợ .csv, .xlsx, .xls, .txt)`)
}

export function importRowsIntoDatabase(
  db: AppDatabase,
  rows: StandardFourColRow[],
  options?: { scheduleMode?: ScheduleMode; profileId?: number | null }
): ImportSummary {
  const settings = db.getSettings()
  const summary: ImportSummary = {
    totalRows: rows.length,
    imported: 0,
    skippedDuplicate: 0,
    skippedInvalid: 0,
    discoveredPages: 0,
    skippedBlockedPages: 0,
    errors: []
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row.target_url || !row.video_path) {
      summary.skippedInvalid++
      summary.errors.push(`Dòng ${i + 1}: thiếu target_url hoặc video_path`)
      continue
    }

    const comment =
      row.comment ||
      resolveCommentFromLinkedSource(row.video_path, settings.linkedCommentFileOrDir)

    const input: QueueItemInput = {
      targetUrl: row.target_url,
      videoPath: row.video_path,
      caption: row.caption,
      comment,
      scheduleMode: options?.scheduleMode ?? settings.defaultScheduleMode,
      profileId: options?.profileId ?? null
    }

    try {
      const res = db.enqueueItem(input)
      if (res.duplicate) summary.skippedDuplicate++
      else summary.imported++
      if (res.discoveredPage) summary.discoveredPages++
      if (res.skippedBlockedPage) summary.skippedBlockedPages++
    } catch (err) {
      summary.skippedInvalid++
      summary.errors.push(`Dòng ${i + 1}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return summary
}

/**
 * Extracts all unique Page/Group URLs from a Google Sheet or local file and adds
 * them to Fanpages while strictly skipping any blocked Page.
 */
export function scanPagesFromRows(
  db: AppDatabase,
  rows: StandardFourColRow[],
  profileId: number | null
): ScanPagesResult {
  const seen = new Set<string>()
  const result: ScanPagesResult = {
    found: 0,
    added: 0,
    updated: 0,
    skippedBlocked: 0,
    errors: []
  }

  let order = 0
  for (const row of rows) {
    const url = (row.target_url || '').trim()
    if (!url || seen.has(url.toLowerCase())) continue
    seen.add(url.toLowerCase())
    order++
    result.found++

    const up = db.upsertFanpage(
      {
        url,
        profileId,
        source: 'sheet_scan',
        sheetOrder: order
      },
      true
    )
    if (up.action === 'added') result.added++
    else if (up.action === 'updated') result.updated++
    else if (up.action === 'skipped_blocked') result.skippedBlocked++
  }

  return result
}
