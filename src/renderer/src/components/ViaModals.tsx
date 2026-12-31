import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Play,
  RotateCcw,
  Save,
  Search,
  Trash2
} from 'lucide-react'
import {
  posterApi,
  type BlockedPageEntry,
  type FbLogEntry,
  type PosterAccount,
  type PosterPageRow,
  type ScannedReel
} from '../posterApi'
import { formatNumber, NativeModal, Pill } from './ui/shared'

/* ==================== 1. EDIT / ADD VIA MODAL (matches image_2.png) ==================== */
export function EditViaModal({
  open,
  account,
  onClose,
  onDone,
  onNotify
}: {
  open: boolean
  account: PosterAccount | null
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [sheetUrl, setSheetUrl] = useState('')
  const [proxy, setProxy] = useState('')
  const [clearProxy, setClearProxy] = useState(false)
  const [delaySeconds, setDelaySeconds] = useState(35)
  const [minHours, setMinHours] = useState(3)
  const [commentPrefix, setCommentPrefix] = useState('PART 2 and FULL ENDING 👉👉 https://l.facebook.com/l.php?u=')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (account) {
      setName(account.name)
      setSheetUrl(account.sheetUrl || '')
      setProxy('')
      setClearProxy(false)
      setDelaySeconds(account.delaySeconds ?? 35)
      setMinHours(account.minHoursBetweenPosts ?? 3)
      setCommentPrefix(account.commentPrefix ?? '')
    } else {
      setName('')
      setSheetUrl('')
      setProxy('')
      setClearProxy(false)
      setDelaySeconds(60)
      setMinHours(6)
      setCommentPrefix('NEXT PART :')
    }
  }, [open, account])

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(name.trim())) {
      onNotify('Tên VIA chỉ dùng chữ không dấu, số, _ hoặc - (tối đa 32 ký tự).', 'err')
      return
    }
    setSaving(true)
    try {
      await posterApi.saveAccount({
        name: name.trim(),
        sheetUrl: sheetUrl.trim(),
        proxy: clearProxy ? '' : proxy.trim() || undefined,
        clearProxy,
        delaySeconds: Number(delaySeconds) || 35,
        minHoursBetweenPosts: Number(minHours) || 0,
        commentPrefix
      })
      onNotify(account ? `Đã lưu VIA "${name.trim()}".` : `Đã thêm VIA "${name.trim()}".`)
      await onDone()
      onClose()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setSaving(false)
    }
  }

  return (
    <NativeModal
      open={open}
      title={account ? `Sửa VIA: ${account.name}` : 'Thêm VIA Facebook mới'}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
            Tên VIA (không dấu, ví dụ: nick1)
          </label>
          <input
            type="text"
            value={name}
            disabled={Boolean(account)}
            onChange={(e) => setName(e.target.value)}
            placeholder="nick1"
            className="input-obs w-full disabled:opacity-60"
            required
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
            Link Google Sheet (để nạp Page & Check Page)
          </label>
          <input
            type="text"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            className="input-obs w-full"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
            Proxy (tuỳ chọn — bỏ trống nếu giữ nguyên hoặc không dùng)
          </label>
          <input
            type="text"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
            placeholder={account?.proxyMasked || 'host:port:user:pass hoặc http://ip:port'}
            className="input-obs w-full font-mono"
          />
          {account?.hasProxy && (
            <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[#9A968E]">
              <input
                type="checkbox"
                checked={clearProxy}
                onChange={(e) => setClearProxy(e.target.checked)}
              />
              Xóa proxy hiện tại
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
              Nghỉ giữa bài (giây)
            </label>
            <input
              type="number"
              min={5}
              value={delaySeconds}
              onChange={(e) => setDelaySeconds(Number(e.target.value))}
              className="input-obs w-full"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
              Cách tối thiểu (giờ)
            </label>
            <input
              type="number"
              min={0}
              step={0.5}
              value={minHours}
              onChange={(e) => setMinHours(Number(e.target.value))}
              className="input-obs w-full"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
            Tiền tố bình luận Link Chap
          </label>
          <input
            type="text"
            value={commentPrefix}
            onChange={(e) => setCommentPrefix(e.target.value)}
            placeholder="PART 2 and FULL ENDING 👉👉 https://l.facebook.com/l.php?u="
            className="input-obs w-full"
          />
        </div>

        <div className="flex items-center justify-between border-t border-[#33312D] pt-3">
          {account ? (
            <button
              type="button"
              className="btn-obs-brick px-3 py-1.5"
              onClick={async () => {
                try {
                  await posterApi.deleteAccount(account.name)
                  onNotify(`Đã xóa VIA "${account.name}".`)
                  await onDone()
                  onClose()
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : String(err), 'err')
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa VIA
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-obs px-3 py-1.5">
              Huỷ
            </button>
            <button type="submit" disabled={saving} className="btn-obs-sage px-4 py-1.5 font-semibold">
              <Save className="h-3.5 w-3.5" /> {saving ? 'Đang lưu...' : 'Lưu VIA'}
            </button>
          </div>
        </div>
      </form>
    </NativeModal>
  )
}

/* ==================== 2. COOKIE LOGIN MODAL ==================== */
export function CookieModal({
  account,
  onClose,
  onDone,
  onNotify
}: {
  account: PosterAccount | null
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [raw, setRaw] = useState('')
  const [clearExisting, setClearExisting] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (account) setRaw('')
  }, [account])

  return (
    <NativeModal open={account !== null} title={`Login Cookie — ${account?.name || ''}`} onClose={onClose}>
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Hỗ trợ dán chuỗi cookie (<code className="text-[#EFECE6]">c_user=...; xs=...;</code>) hoặc JSON xuất từ
          Cookie-Editor. Dùng thẳng engine <code>loginPosterWithCookie</code> của <code>fb-reel-poster</code>.
        </p>
        <textarea
          rows={6}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder="c_user=...; xs=...; fr=...; datr=..."
          className="input-obs w-full font-mono text-[11px]"
        />
        <label className="inline-flex items-center gap-2 text-[11px] text-[#9A968E]">
          <input
            type="checkbox"
            checked={clearExisting}
            onChange={(e) => setClearExisting(e.target.checked)}
          />
          Xóa cookie cũ trước khi nạp mới
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-obs px-3 py-1.5">
            Đóng
          </button>
          <button
            type="button"
            disabled={busy || !raw.trim()}
            className="btn-obs-amber px-4 py-1.5 font-semibold"
            onClick={async () => {
              if (!account) return
              setBusy(true)
              try {
                const res = await posterApi.loginWithCookie(account.name, raw, clearExisting, true)
                onNotify(res.message, res.status === 'ok' ? 'ok' : 'err')
                await onDone()
                if (res.ok) onClose()
              } catch (err) {
                onNotify(err instanceof Error ? err.message : String(err), 'err')
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'Đang nạp...' : 'Nạp Cookie & Kiểm tra'}
          </button>
        </div>
      </div>
    </NativeModal>
  )
}

/* ==================== 3. PASTE PAGE LIST MODAL ==================== */
export function PastePagesModal({
  open,
  account,
  existingPages,
  onClose,
  onDone,
  onNotify
}: {
  open: boolean
  account: PosterAccount | null
  existingPages: PosterPageRow[]
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [text, setText] = useState('')

  return (
    <NativeModal open={open} title={`Dán list Page — ${account?.name || ''}`} onClose={onClose}>
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Mỗi dòng 1 link Facebook Page, ID số hoặc <code>Tên | Link</code>. Các Page trùng hoặc đang nằm trong
          Danh sách Chặn sẽ tự được lọc bỏ.
        </p>
        <textarea
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'https://www.facebook.com/profile.php?id=61597590792561\n61597989865226'}
          className="input-obs w-full font-mono text-[11px]"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-obs">
            Huỷ
          </button>
          <button
            type="button"
            disabled={!text.trim() || !account}
            className="btn-obs-primary"
            onClick={async () => {
              if (!account) return
              const parsed: Array<{ id?: string; pageUrl: string; label?: string }> = []
              for (const line of text.split(/\r?\n/)) {
                const t = line.trim()
                if (!t) continue
                if (t.includes('|')) {
                  const [a, b] = t.split('|').map((s) => s.trim())
                  if (/^https?:\/\//i.test(a)) parsed.push({ pageUrl: a, label: b })
                  else if (/^https?:\/\//i.test(b)) parsed.push({ pageUrl: b, label: a })
                } else if (/^\d{8,}$/.test(t)) {
                  parsed.push({ pageUrl: `https://www.facebook.com/profile.php?id=${t}`, id: t })
                } else if (/^https?:\/\//i.test(t) || /facebook\.com/i.test(t)) {
                  parsed.push({ pageUrl: /^https?:\/\//i.test(t) ? t : `https://${t}` })
                }
              }
              const merged = [
                ...existingPages.map((p) => ({ id: p.id, pageUrl: p.pageUrl, label: p.label })),
                ...parsed
              ]
              await posterApi.saveAccountPages(account.name, merged)
              onNotify(`Đã dán thêm ${parsed.length} dòng Page cho "${account.name}".`)
              setText('')
              await onDone()
              onClose()
            }}
          >
            Lưu danh sách
          </button>
        </div>
      </div>
    </NativeModal>
  )
}

/* ==================== 4. BLOCKLIST MODAL ==================== */
export function BlocklistModal({
  open,
  blocked,
  onClose,
  onRefresh,
  onNotify
}: {
  open: boolean
  blocked: BlockedPageEntry[]
  onClose: () => void
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [urlInput, setUrlInput] = useState('')
  const [reason, setReason] = useState('Đã chặn')

  return (
    <NativeModal
      open={open}
      title={`Danh sách Page bị chặn (${blocked.length})`}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Dán link Page hoặc ID cần chặn..."
            className="input-obs min-w-[200px] flex-1"
          />
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do"
            className="input-obs w-36"
          />
          <button
            type="button"
            disabled={!urlInput.trim()}
            className="btn-obs-brick px-3"
            onClick={async () => {
              const raw = /^\d{8,}$/.test(urlInput.trim())
                ? `https://www.facebook.com/profile.php?id=${urlInput.trim()}`
                : urlInput.trim()
              await posterApi.addBlockedPages([{ pageUrl: raw }], reason.trim() || 'Đã chặn')
              onNotify('Đã thêm Page vào Danh sách Chặn.')
              setUrlInput('')
              await onRefresh()
            }}
          >
            Thêm chặn
          </button>
          {blocked.length > 0 && (
            <button
              type="button"
              className="btn-obs"
              onClick={async () => {
                await posterApi.clearBlockedPages()
                onNotify('Đã xóa toàn bộ Danh sách Chặn.')
                await onRefresh()
              }}
            >
              Bỏ chặn tất cả
            </button>
          )}
        </div>

        <div className="max-h-72 space-y-1.5 overflow-y-auto">
          {blocked.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#33312D] py-8 text-center text-[#9A968E]">
              Chưa có Page nào bị chặn.
            </div>
          ) : (
            blocked.map((b, i) => (
              <div
                key={`${b.pageUrl}-${i}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#4D2A2A] bg-[#241919] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#EFECE6]">{b.name || b.pageUrl}</div>
                  <div className="truncate font-mono text-[10.5px] text-[#9A968E]">{b.pageUrl}</div>
                  {b.reason && <div className="text-[10.5px] text-[#E06262]">{b.reason}</div>}
                </div>
                <button
                  type="button"
                  className="btn-obs-sage shrink-0"
                  onClick={async () => {
                    await posterApi.removeBlockedPage(b.pageUrl)
                    onNotify('Đã bỏ chặn Page.')
                    await onRefresh()
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Bỏ chặn
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </NativeModal>
  )
}

/* ==================== 5. REELS VIEWER & LIVE SCANNER MODAL ==================== */
export function ReelsViewerModal({
  page,
  accountName,
  onClose,
  onNotify
}: {
  page: PosterPageRow | null
  accountName: string
  onClose: () => void
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [reels, setReels] = useState<ScannedReel[]>([])
  const [scanning, setScanning] = useState(false)

  useEffect(() => {
    setReels([])
  }, [page])

  const runScan = async (): Promise<void> => {
    if (!page) return
    setScanning(true)
    try {
      const res = await posterApi.scanPageReels(page.pageUrl, accountName, 12)
      const list = res.reels || res.items || []
      setReels(list)
      onNotify(`Đã quét ${list.length} Reels từ "${page.pageName || page.label || page.pageUrl}".`)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setScanning(false)
    }
  }

  return (
    <NativeModal
      open={page !== null}
      title={`Reels đã đăng — ${page?.pageName || page?.label || page?.pageUrl || ''}`}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="truncate font-mono text-[11px] text-[#9A968E]">{page?.pageUrl}</div>
          <div className="flex gap-2">
            <button type="button" disabled={scanning} className="btn-obs-steel" onClick={() => void runScan()}>
              <Search className="h-3.5 w-3.5" /> {scanning ? 'Đang quét...' : 'Quét Reels ngay'}
            </button>
            <button
              type="button"
              className="btn-obs"
              onClick={() => page && void window.desktop?.openUrl(page.pageUrl)}
            >
              <ExternalLink className="h-3.5 w-3.5" /> Mở Page
            </button>
          </div>
        </div>

        {reels.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#33312D] py-10 text-center text-[#9A968E]">
            Bấm <strong>Quét Reels ngay</strong> để đọc trực tiếp các video Reels đã đăng trên Page này.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {reels.map((r) => (
              <div
                key={r.reelId}
                className="flex gap-3 rounded-lg border border-[#33312D] bg-[#161614] p-2.5"
              >
                {r.thumb ? (
                  <img src={r.thumb} alt="" className="h-24 w-16 shrink-0 rounded object-cover" />
                ) : (
                  <div className="flex h-24 w-16 shrink-0 items-center justify-center rounded bg-[#262522] text-[#757169]">
                    <Film className="h-5 w-5" />
                  </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <div className="line-clamp-2 font-medium text-[#EFECE6]">
                      {r.caption || `Reel #${r.reelId}`}
                    </div>
                    <div className="mt-1 font-semibold text-[#80A9DE]">
                      {r.viewsLabel || formatNumber(r.views ?? r.viewsNum ?? null)} views
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.desktop?.openUrl(r.reelUrl)}
                    className="mt-2 inline-flex items-center gap-1 self-start text-[11px] text-[#F0936E] hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" /> Mở Reel
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </NativeModal>
  )
}

/* ==================== 6. VIA REPORT / LOGS / QUICK ACTIONS MODAL ==================== */
export function ViaReportModal({
  account,
  liveLogs,
  onClose,
  onRefresh,
  onNotify
}: {
  account: PosterAccount | null
  liveLogs: FbLogEntry[]
  onClose: () => void
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [diskLines, setDiskLines] = useState<string[]>([])
  const [screenshots, setScreenshots] = useState<string[]>([])
  const [activeShot, setActiveShot] = useState<string | null>(null)
  const [failedEntries, setFailedEntries] = useState<
    Array<{
      rowNum: number | string
      status: string
      id?: string
      pageUrl?: string
      reason?: string
      finishedAt?: string
    }>
  >([])

  useEffect(() => {
    if (!account) {
      setFailedEntries([])
      return
    }
    setActiveShot(null)
    void posterApi
      .getAccountLogs(account.name)
      .then((r) => {
        setDiskLines(r.lines || [])
        setScreenshots(r.screenshots || [])
      })
      .catch(() => {})
    void posterApi
      .getAccountProgress(account.name)
      .then((r) => {
        const list = (r.entries || []).filter((e) => {
          const st = (e.status || '').toLowerCase()
          return st === 'skipped' || st === 'error'
        })
        setFailedEntries(list)
      })
      .catch(() => setFailedEntries([]))
  }, [account, account?.sheetProgress?.skipped, account?.sheetProgress?.error, account?.running])

  const filteredLive = liveLogs.filter((l) => !account || l.name === account.name || l.name === 'SYSTEM')
  const prog = account?.sheetProgress
  const failCount = (prog?.skipped ?? 0) + (prog?.error ?? 0)

  return (
    <NativeModal
      open={account !== null}
      title={`Báo cáo & Nhật ký — ${account?.name || ''}`}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-4 gap-2">
          <div className="rounded-lg border border-[#33312D] bg-[#161614] p-2 text-center">
            <div className="text-[10.5px] text-[#9A968E]">Tổng</div>
            <div className="text-base font-bold text-[#EFECE6]">{prog?.total ?? 0}</div>
          </div>
          <div className="rounded-lg border border-[#265043] bg-[#173028] p-2 text-center">
            <div className="text-[10.5px] text-[#4DB896]">Đã đăng</div>
            <div className="text-base font-bold text-[#4DB896]">{prog?.done ?? 0}</div>
          </div>
          <div className="rounded-lg border border-[#543D1E] bg-[#332615] p-2 text-center">
            <div className="text-[10.5px] text-[#E5A94C]">Bỏ qua</div>
            <div className="text-base font-bold text-[#E5A94C]">{prog?.skipped ?? 0}</div>
          </div>
          <div className="rounded-lg border border-[#5A2B2B] bg-[#361C1C] p-2 text-center">
            <div className="text-[10.5px] text-[#E06262]">Lỗi</div>
            <div className="text-base font-bold text-[#E06262]">{prog?.error ?? 0}</div>
          </div>
        </div>

        {/* Extra actions directly from nghieptaro server.mjs */}
        {account && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className="btn-obs-steel"
              onClick={async () => {
                try {
                  await posterApi.runAccountAction(account.name, 'test-sheet')
                  onNotify('Đã bắt đầu Test Sheet 1 bài.')
                  await onRefresh()
                } catch (e) {
                  onNotify(e instanceof Error ? e.message : String(e), 'err')
                }
              }}
            >
              <Play className="h-3 w-3" /> Test 1 bài
            </button>
            <button
              type="button"
              className="btn-obs"
              onClick={async () => {
                try {
                  await posterApi.runAccountAction(account.name, 'dry-run')
                  onNotify('Đang kiểm tra dữ liệu Sheet (dry-run)...')
                } catch (e) {
                  onNotify(e instanceof Error ? e.message : String(e), 'err')
                }
              }}
            >
              Dry-run Sheet
            </button>
            <button
              type="button"
              disabled={account.running || failCount === 0}
              className="btn-obs-amber"
              title="Chỉ chạy lại các dòng lỗi hoặc bỏ qua trước đó (giữ nguyên các dòng đã đăng)"
              onClick={async () => {
                try {
                  const r = await posterApi.runAccountAction(account.name, 'retry-failed')
                  onNotify(`Đang chạy lại ${r.count ?? failCount} link lỗi/bỏ qua của "${account.name}"...`)
                  await onRefresh()
                } catch (e) {
                  onNotify(e instanceof Error ? e.message : String(e), 'err')
                }
              }}
            >
              <RotateCcw className="h-3 w-3" /> Chạy lại lỗi/bỏ qua ({failCount})
            </button>
            <button
              type="button"
              className="btn-obs"
              onClick={async () => {
                try {
                  await posterApi.runAccountAction(account.name, 'resume-batch')
                  onNotify('Đang chạy tiếp batch gần nhất...')
                } catch (e) {
                  onNotify(e instanceof Error ? e.message : String(e), 'err')
                }
              }}
            >
              Tiếp batch
            </button>
            <button
              type="button"
              className="btn-obs-brick ml-auto"
              onClick={async () => {
                try {
                  await posterApi.runAccountAction(account.name, 'reset-state')
                  onNotify(`Đã reset trạng thái Sheet của "${account.name}".`)
                  await onRefresh()
                } catch (e) {
                  onNotify(e instanceof Error ? e.message : String(e), 'err')
                }
              }}
            >
              Reset state
            </button>
          </div>
        )}

        {failedEntries.length > 0 && (
          <div className="space-y-1.5 rounded-lg border border-[#543D1E] bg-[#221C14] p-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#E5A94C]">
              Danh sách link lỗi / bỏ qua trước đó ({failedEntries.length})
            </div>
            <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
              {failedEntries.map((item, idx) => (
                <div
                  key={`fail-${item.rowNum}-${idx}`}
                  className="flex items-start justify-between gap-2 rounded border border-[#3B3020] bg-[#171512] px-2 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-[#EFECE6]">Dòng {item.rowNum}</span>
                      <Pill tone={item.status === 'error' ? 'brick' : 'amber'}>
                        {item.status === 'error' ? 'Lỗi' : 'Bỏ qua'}
                      </Pill>
                      {item.pageUrl && (
                        <button
                          type="button"
                          onClick={() => void window.desktop?.openUrl(item.pageUrl!)}
                          className="truncate font-mono text-[10.5px] text-[#80A9DE] hover:underline"
                          title={item.pageUrl}
                        >
                          {item.pageUrl.replace(/^https?:\/\/(www\.)?facebook\.com\//i, '')}
                        </button>
                      )}
                    </div>
                    {item.reason && (
                      <div className="break-words text-[10.5px] text-[#C8C0B4]">{item.reason}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-[#33312D] bg-[#161614] p-2.5 font-mono text-[11px]">
          {filteredLive.length === 0 && diskLines.length === 0 ? (
            <div className="py-6 text-center text-[#757169]">Chưa có nhật ký nào.</div>
          ) : (
            <>
              {filteredLive.slice(-80).map((l, idx) => (
                <div key={`live-${idx}`} className="flex gap-2 border-b border-[#242320] pb-1">
                  <span className="shrink-0 text-[#757169]">{l.ts}</span>
                  <span
                    className={
                      l.level === 'error'
                        ? 'text-[#E06262]'
                        : l.level === 'warn'
                          ? 'text-[#E5A94C]'
                          : l.level === 'success'
                            ? 'text-[#4DB896]'
                            : 'text-[#EFECE6]'
                    }
                  >
                    {l.text}
                  </span>
                </div>
              ))}
              {filteredLive.length === 0 &&
                diskLines.slice(-80).map((line, idx) => (
                  <div key={`disk-${idx}`} className="border-b border-[#242320] pb-1 text-[#CFC9BE]">
                    {line}
                  </div>
                ))}
            </>
          )}
        </div>

        {screenshots.length > 0 && account && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#9A968E]">
              Ảnh chụp gỡ lỗi ({screenshots.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {screenshots.slice(0, 12).map((file) => (
                <button
                  key={file}
                  type="button"
                  className="btn-obs text-[10.5px]"
                  onClick={() => setActiveShot(posterApi.getScreenshotUrl(account.name, file))}
                >
                  <ImageIcon className="h-3 w-3" /> {file}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeShot && (
          <img src={activeShot} alt="Screenshot" className="w-full rounded-lg border border-[#33312D]" />
        )}
      </div>
    </NativeModal>
  )
}

/* ==================== 7. PROXY TEST MODAL ==================== */
export function ProxyTestModal({
  open,
  onClose,
  onNotify
}: {
  open: boolean
  onClose: () => void
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [proxy, setProxy] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  return (
    <NativeModal open={open} title="Test Proxy (Chromium thật)" onClose={onClose} maxWidthClass="max-w-md">
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Kiểm tra proxy theo định dạng <code>host:port:user:pass</code> hoặc <code>http://ip:port</code>.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
            placeholder="host:port:user:pass"
            className="input-obs flex-1 font-mono"
          />
          <button
            type="button"
            disabled={busy || !proxy.trim()}
            className="btn-obs-primary"
            onClick={async () => {
              setBusy(true)
              setResult(null)
              try {
                const r = await posterApi.testProxy(proxy.trim())
                const msg = `Proxy OK — IP: ${r.ip} (${r.ms}ms)`
                setResult({ ok: true, text: msg })
                onNotify(msg)
              } catch (e) {
                const msg = e instanceof Error ? e.message : String(e)
                setResult({ ok: false, text: msg })
                onNotify(msg, 'err')
              } finally {
                setBusy(false)
              }
            }}
          >
            <Globe className="h-3.5 w-3.5" /> {busy ? '...' : 'Test'}
          </button>
        </div>
        {result && (
          <Pill tone={result.ok ? 'sage' : 'brick'}>{result.text}</Pill>
        )}
      </div>
    </NativeModal>
  )
}
