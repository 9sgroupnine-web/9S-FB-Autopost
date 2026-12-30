import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  MessageSquareWarning,
  Save,
  Trash2
} from 'lucide-react'
import type {
  AppLog,
  ChromeProfile,
  FanpageRecord,
  PageReelRecord,
  QueueItem
} from '../../../shared/types'
import { formatDateTime, formatHoursAgo, formatNumber, NativeModal, Pill } from './ui/shared'

/* ==================== 1. EDIT / ADD VIA MODAL (matches image_2.png) ==================== */
export function EditViaModal({
  open,
  profile,
  onClose,
  onSaved,
  onDeleted,
  onNotify
}: {
  open: boolean
  profile: ChromeProfile | null
  onClose: () => void
  onSaved: () => Promise<void>
  onDeleted: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [sheetUrl, setSheetUrl] = useState('')
  const [proxyRaw, setProxyRaw] = useState('')
  const [clearProxy, setClearProxy] = useState(false)
  const [delaySeconds, setDelaySeconds] = useState(35)
  const [minCooldownHours, setMinCooldownHours] = useState(3)
  const [commentPrefix, setCommentPrefix] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (profile) {
      setName(profile.name)
      setSheetUrl(profile.sheetUrl || '')
      setProxyRaw('')
      setClearProxy(false)
      setDelaySeconds(profile.delaySeconds ?? 35)
      setMinCooldownHours(profile.minCooldownHours ?? 3)
      setCommentPrefix(profile.commentPrefix || '')
    } else {
      setName('')
      setSheetUrl('')
      setProxyRaw('')
      setClearProxy(false)
      setDelaySeconds(35)
      setMinCooldownHours(3)
      setCommentPrefix('')
    }
  }, [open, profile])

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) {
      onNotify('Vui lòng nhập tên VIA.', 'err')
      return
    }
    setSaving(true)
    try {
      await window.api.saveProfile({
        id: profile?.id,
        name: name.trim(),
        mode: profile?.mode || 'managed',
        sheetUrl: sheetUrl.trim(),
        proxyRaw: proxyRaw.trim(),
        clearProxy,
        delaySeconds: Number(delaySeconds) || 35,
        minCooldownHours: Number(minCooldownHours) || 0,
        commentPrefix: commentPrefix.trim()
      })
      onNotify(profile ? `Đã lưu VIA "${name.trim()}".` : `Đã thêm VIA "${name.trim()}".`)
      await onSaved()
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
      title={profile ? `Sửa VIA: ${profile.name}` : 'Thêm VIA Facebook mới'}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
            Tên VIA (không dấu, ví dụ: nick1)
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="nick1"
            className="input-obs w-full"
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
            value={proxyRaw}
            onChange={(e) => setProxyRaw(e.target.value)}
            placeholder={
              profile?.proxyRaw
                ? `Hiện tại: ${profile.proxyRaw.replace(/:[^:@]+@/, ':***@')}`
                : 'host:port:user:pass hoặc http://ip:port hoặc socks5://...'
            }
            className="input-obs w-full font-mono"
          />
          {profile?.proxyRaw && (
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
              value={minCooldownHours}
              onChange={(e) => setMinCooldownHours(Number(e.target.value))}
              className="input-obs w-full"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">
            Tiền tố bình luận Link Chap (riêng cho VIA này)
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
          {profile ? (
            <button
              type="button"
              onClick={async () => {
                await window.api.deleteProfile(profile.id)
                onNotify(`Đã xóa VIA "${profile.name}".`)
                await onDeleted()
                onClose()
              }}
              className="btn-obs-brick px-3 py-1.5"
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
  profile,
  onClose,
  onDone,
  onNotify
}: {
  profile: ChromeProfile | null
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (profile) setRaw('')
  }, [profile])

  return (
    <NativeModal
      open={profile !== null}
      title={`Login Cookie — ${profile?.name || ''}`}
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Dán cookie phiên Facebook của chính bạn (định dạng JSON xuất từ Cookie-Editor hoặc chuỗi{' '}
          <code className="text-[#EFECE6]">c_user=...; xs=...;</code>). Nếu Facebook yêu cầu 2FA/checkpoint,
          app sẽ dừng để bạn xác minh tay.
        </p>
        <textarea
          rows={6}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder='[{"name":"c_user","value":"...","domain":".facebook.com"}] hoặc c_user=...; xs=...;'
          className="input-obs w-full font-mono text-[11px]"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-obs px-3 py-1.5">
            Đóng
          </button>
          <button
            type="button"
            disabled={busy || !raw.trim()}
            onClick={async () => {
              if (!profile) return
              setBusy(true)
              try {
                const res = await window.api.importCookies({ profileId: profile.id, rawCookies: raw })
                onNotify(res.message, res.ok && res.loggedIn ? 'ok' : 'err')
                await onDone()
                if (res.ok) onClose()
              } catch (err) {
                onNotify(err instanceof Error ? err.message : String(err), 'err')
              } finally {
                setBusy(false)
              }
            }}
            className="btn-obs-amber px-4 py-1.5 font-semibold"
          >
            {busy ? 'Đang nạp...' : 'Nạp Cookie & Mở Chrome'}
          </button>
        </div>
      </div>
    </NativeModal>
  )
}

/* ==================== 3. EXTENSION MODAL ==================== */
export function ExtensionModal({
  profile,
  onClose,
  onDone,
  onNotify
}: {
  profile: ChromeProfile | null
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [dir, setDir] = useState('')
  useEffect(() => {
    if (profile) setDir(profile.extensionDir || '')
  }, [profile])

  return (
    <NativeModal
      open={profile !== null}
      title={`Chrome Extension — ${profile?.name || ''}`}
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Chọn thư mục Extension đã giải nén (chứa <code>manifest.json</code>) để tự động nạp khi mở Chrome cho VIA này.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            placeholder="Đường dẫn thư mục Extension..."
            className="input-obs flex-1 font-mono"
          />
          <button
            type="button"
            className="btn-obs"
            onClick={async () => {
              const p = await window.api.pickFolder()
              if (p) setDir(p)
            }}
          >
            <FolderOpen className="h-3.5 w-3.5" /> Chọn
          </button>
        </div>
        <div className="flex justify-between pt-2">
          <button
            type="button"
            className="btn-obs-brick"
            onClick={async () => {
              if (!profile) return
              await window.api.setExtension({ profileId: profile.id, extensionDir: '' })
              onNotify('Đã gỡ Extension.')
              await onDone()
              onClose()
            }}
          >
            Gỡ Extension
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-obs">
              Đóng
            </button>
            <button
              type="button"
              className="btn-obs-primary"
              onClick={async () => {
                if (!profile) return
                await window.api.setExtension({ profileId: profile.id, extensionDir: dir })
                onNotify('Đã lưu đường dẫn Extension (áp dụng ở lần mở Chrome tiếp theo).')
                await onDone()
                onClose()
              }}
            >
              Lưu
            </button>
          </div>
        </div>
      </div>
    </NativeModal>
  )
}

/* ==================== 4. PASTE PAGE LIST MODAL ==================== */
export function PastePagesModal({
  open,
  profile,
  onClose,
  onDone,
  onNotify
}: {
  open: boolean
  profile: ChromeProfile | null
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [text, setText] = useState('')

  return (
    <NativeModal
      open={open}
      title={`Dán list Page cho ${profile?.name || 'mặc định'}`}
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Mỗi dòng 1 URL Page, ID số, hoặc <code>Tên Page | URL</code>. Các Page đã nằm trong{' '}
          <strong className="text-[#E06262]">Danh sách Chặn</strong> sẽ tự động bị bỏ qua.
        </p>
        <textarea
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'https://www.facebook.com/profile.php?id=61597590792561\nMy Story Page | https://www.facebook.com/mystorypage\n61597989865226'}
          className="input-obs w-full font-mono text-[11px]"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-obs">
            Huỷ
          </button>
          <button
            type="button"
            disabled={!text.trim()}
            className="btn-obs-primary"
            onClick={async () => {
              const res = await window.api.pastePageList({
                rawText: text,
                profileId: profile?.id ?? null
              })
              onNotify(
                `Đã nạp ${res.added} Page mới | ${res.updated} cập nhật | Bỏ qua ${res.skippedBlocked} Page đã chặn.`
              )
              setText('')
              await onDone()
              onClose()
            }}
          >
            Nạp danh sách
          </button>
        </div>
      </div>
    </NativeModal>
  )
}

/* ==================== 5. QUICK CREATE PAGE MODAL (Name + Category) ==================== */
export function CreatePageModal({
  open,
  profile,
  onClose,
  onDone,
  onNotify
}: {
  open: boolean
  profile: ChromeProfile | null
  onClose: () => void
  onDone: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('Digital creator')
  const [busy, setBusy] = useState(false)

  return (
    <NativeModal open={open} title={`Tạo Page nhanh — ${profile?.name || ''}`} onClose={onClose} maxWidthClass="max-w-md">
      <form
        className="space-y-3 text-xs"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!profile) {
            onNotify('Hãy chọn một VIA trước khi tạo Page.', 'err')
            return
          }
          setBusy(true)
          try {
            const res = await window.api.createQuickPage({
              profileId: profile.id,
              name: name.trim(),
              category: category.trim()
            })
            if (res.ok) {
              onNotify(`Đã tạo Page "${name.trim()}" và thêm vào danh sách.`)
              setName('')
              await onDone()
              onClose()
            } else {
              onNotify(res.error || 'Tạo Page chưa thành công.', 'err')
            }
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="text-[#9A968E]">
          Điền tối giản Tên Page + Hạng mục. Nếu gặp xác minh/giới hạn của Facebook, app sẽ dừng và chụp ảnh màn hình.
        </p>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">Tên Page *</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Góc Truyện Đêm"
            className="input-obs w-full"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#9A968E]">Hạng mục *</label>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="input-obs w-full"
            required
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-obs">
            Huỷ
          </button>
          <button type="submit" disabled={busy} className="btn-obs-primary px-4">
            {busy ? 'Đang tạo...' : 'Tạo Page'}
          </button>
        </div>
      </form>
    </NativeModal>
  )
}

/* ==================== 6. BLOCKLIST MODAL ==================== */
export function BlocklistModal({
  open,
  blockedPages,
  onClose,
  onRefresh,
  onNotify
}: {
  open: boolean
  blockedPages: FanpageRecord[]
  onClose: () => void
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [urlInput, setUrlInput] = useState('')
  const [reason, setReason] = useState('')

  return (
    <NativeModal
      open={open}
      title={`Danh sách Page bị chặn (${blockedPages.length})`}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3 text-xs">
        <p className="text-[#9A968E]">
          Page bị chặn (khớp theo cả <strong>Page ID</strong> & <strong>URL chuẩn hóa</strong>) sẽ tự bỏ qua khi quét
          từ VIA/Sheet và bị khóa không cho đăng bài đang chờ.
        </p>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Dán URL Page hoặc ID cần chặn..."
            className="input-obs flex-1 min-w-[200px]"
          />
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do (tuỳ chọn)"
            className="input-obs w-40"
          />
          <button
            type="button"
            disabled={!urlInput.trim()}
            className="btn-obs-brick px-3"
            onClick={async () => {
              const raw = /^\d{8,}$/.test(urlInput.trim())
                ? `https://www.facebook.com/profile.php?id=${urlInput.trim()}`
                : urlInput.trim()
              const up = await window.api.addManualFanpage({ url: raw })
              if (up.record) {
                await window.api.setFanpageBlocked({
                  id: up.record.id,
                  blocked: true,
                  reason: reason.trim()
                })
                onNotify(`Đã chặn "${up.record.name}".`)
                setUrlInput('')
                setReason('')
                await onRefresh()
              }
            }}
          >
            Thêm chặn
          </button>
        </div>

        <div className="max-h-72 space-y-1.5 overflow-y-auto pt-1">
          {blockedPages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#33312D] py-8 text-center text-[#9A968E]">
              Chưa có Page nào bị chặn.
            </div>
          ) : (
            blockedPages.map((fp) => (
              <div
                key={fp.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#4D2A2A] bg-[#241919] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#EFECE6]">{fp.name}</div>
                  <div className="truncate font-mono text-[10.5px] text-[#9A968E]">
                    {fp.url} {fp.pageId ? `• ID: ${fp.pageId}` : ''}
                  </div>
                  {fp.blockReason && (
                    <div className="text-[10.5px] text-[#E06262]">Lý do: {fp.blockReason}</div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-obs-sage shrink-0"
                  onClick={async () => {
                    await window.api.setFanpageBlocked({ id: fp.id, blocked: false })
                    onNotify(`Đã bỏ chặn "${fp.name}".`)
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

/* ==================== 7. REELS VIEWER MODAL ==================== */
export function ReelsViewerModal({
  fanpage,
  reels,
  onClose
}: {
  fanpage: FanpageRecord | null
  reels: PageReelRecord[]
  onClose: () => void
}): React.JSX.Element {
  return (
    <NativeModal
      open={fanpage !== null}
      title={`Reels đã đăng — ${fanpage?.name || ''} (${reels.length})`}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      {reels.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#9A968E]">
          Chưa có Reels nào được quét. Bấm <strong>Check</strong> trên thẻ VIA hoặc trên Page để cập nhật.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {reels.map((r) => (
            <div
              key={r.id}
              className="flex gap-3 rounded-lg border border-[#33312D] bg-[#161614] p-2.5 text-xs"
            >
              {r.thumbnailUrl ? (
                <img src={r.thumbnailUrl} alt="" className="h-24 w-16 shrink-0 rounded object-cover" />
              ) : (
                <div className="flex h-24 w-16 shrink-0 items-center justify-center rounded bg-[#262522] text-[#757169]">
                  <Film className="h-5 w-5" />
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col justify-between">
                <div>
                  <div className="line-clamp-2 font-medium text-[#EFECE6]">
                    {r.title || `Reel #${r.reelId}`}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-[#9A968E]">
                    <span className="font-semibold text-[#80A9DE]">{formatNumber(r.views)} views</span>
                    <span>• {formatHoursAgo(r.publishedAt || r.capturedAt)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void window.api.openUrl(r.url)}
                  className="mt-2 inline-flex items-center gap-1 self-start text-[11px] text-[#F0936E] hover:underline"
                >
                  <ExternalLink className="h-3 w-3" /> Mở Reel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </NativeModal>
  )
}

/* ==================== 8. VIA REPORT & LOGS MODAL (includes pending comment retry & screenshots) ==================== */
export function ViaReportModal({
  profile,
  logs,
  queueItems,
  onClose,
  onRefresh,
  onNotify
}: {
  profile: ChromeProfile | null
  logs: AppLog[]
  queueItems: QueueItem[]
  onClose: () => void
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [shotUrl, setShotUrl] = useState<string | null>(null)
  const pendingComments = queueItems.filter(
    (q) =>
      q.profileId === profile?.id &&
      (q.commentStatus === 'comment_pending_verify' || q.commentStatus === 'comment_scheduled')
  )
  const viaLogs = logs.filter((l) => !profile || l.profileId === profile.id || l.profileId === null)

  return (
    <NativeModal
      open={profile !== null}
      title={`Báo cáo & Nhật ký — ${profile?.name || ''}`}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-4 gap-2">
          <div className="rounded-lg border border-[#33312D] bg-[#161614] p-2.5 text-center">
            <div className="text-[10.5px] text-[#9A968E]">Đã chạy</div>
            <div className="text-base font-bold text-[#EFECE6]">{profile?.lastRunTotal || 0}</div>
          </div>
          <div className="rounded-lg border border-[#265043] bg-[#173028] p-2.5 text-center">
            <div className="text-[10.5px] text-[#4DB896]">Thành công</div>
            <div className="text-base font-bold text-[#4DB896]">{profile?.lastRunOk || 0}</div>
          </div>
          <div className="rounded-lg border border-[#543D1E] bg-[#332615] p-2.5 text-center">
            <div className="text-[10.5px] text-[#E5A94C]">Cảnh báo</div>
            <div className="text-base font-bold text-[#E5A94C]">{profile?.lastRunWarn || 0}</div>
          </div>
          <div className="rounded-lg border border-[#5A2B2B] bg-[#361C1C] p-2.5 text-center">
            <div className="text-[10.5px] text-[#E06262]">Lỗi</div>
            <div className="text-base font-bold text-[#E06262]">{profile?.lastRunFail || 0}</div>
          </div>
        </div>

        {pendingComments.length > 0 && (
          <div className="space-y-1.5 rounded-lg border border-[#543D1E] bg-[#241D13] p-3">
            <div className="flex items-center gap-1.5 font-semibold text-[#E5A94C]">
              <MessageSquareWarning className="h-4 w-4" />
              Bài chờ xác minh bình luận ({pendingComments.length})
            </div>
            {pendingComments.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-2 rounded border border-[#3E301B] bg-[#161614] px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[#EFECE6]">#{q.id} • {q.targetUrl}</div>
                  <div className="truncate text-[10.5px] text-[#9A968E]">{q.commentEffective}</div>
                </div>
                <button
                  type="button"
                  className="btn-obs-amber shrink-0"
                  onClick={async () => {
                    const r = await window.api.verifyCommentNow(q.id)
                    onNotify(r.message, r.ok ? 'ok' : 'err')
                    await onRefresh()
                  }}
                >
                  Xác minh & Comment
                </button>
              </div>
            ))}
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-[#9A968E]">Nhật ký gần đây</span>
            <button
              type="button"
              className="btn-obs-brick"
              onClick={async () => {
                await window.api.clearLogs(profile?.id ?? null)
                await onRefresh()
              }}
            >
              Xóa log
            </button>
          </div>
          <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-lg border border-[#33312D] bg-[#161614] p-2 font-mono text-[11px]">
            {viaLogs.length === 0 ? (
              <div className="py-6 text-center text-[#757169]">Chưa có log nào.</div>
            ) : (
              viaLogs.map((l) => (
                <div key={l.id} className="flex flex-wrap items-start gap-2 border-b border-[#242320] pb-1.5">
                  <span className="text-[10px] text-[#757169]">{formatDateTime(l.createdAt)}</span>
                  <Pill
                    tone={
                      l.level === 'error'
                        ? 'brick'
                        : l.level === 'warn'
                          ? 'amber'
                          : l.level === 'success'
                            ? 'sage'
                            : 'steel'
                    }
                  >
                    {l.scope}
                  </Pill>
                  <span className="flex-1 text-[#EFECE6]">{l.message}</span>
                  {l.screenshotPath && (
                    <button
                      type="button"
                      className="btn-obs px-1.5 py-0.5 text-[10px]"
                      onClick={async () => {
                        const d = await window.api.readScreenshotDataUrl(l.screenshotPath)
                        if (d) setShotUrl(d)
                      }}
                    >
                      <ImageIcon className="h-3 w-3" /> Ảnh
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {shotUrl && (
          <div className="rounded-lg border border-[#423F39] bg-[#131312] p-2">
            <div className="mb-1 flex justify-between text-[11px] text-[#9A968E]">
              <span>Ảnh chụp màn hình gỡ lỗi</span>
              <button type="button" onClick={() => setShotUrl(null)} className="hover:text-white">
                Ẩn ảnh
              </button>
            </div>
            <img src={shotUrl} alt="Screenshot" className="w-full rounded" />
          </div>
        )}
      </div>
    </NativeModal>
  )
}

/* ==================== 9. GLOBAL PROXY TEST MODAL ==================== */
export function ProxyTestModal({
  open,
  profiles,
  onClose,
  onRefresh,
  onNotify
}: {
  open: boolean
  profiles: ChromeProfile[]
  onClose: () => void
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [proxyRaw, setProxyRaw] = useState('')
  const [testing, setTesting] = useState<string | null>(null)

  return (
    <NativeModal open={open} title="Kiểm tra Proxy (HTTP / HTTPS / SOCKS5)" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="flex gap-2">
          <input
            type="text"
            value={proxyRaw}
            onChange={(e) => setProxyRaw(e.target.value)}
            placeholder="host:port:user:pass hoặc http://user:pass@ip:port hoặc socks5://..."
            className="input-obs flex-1 font-mono"
          />
          <button
            type="button"
            disabled={testing !== null}
            className="btn-obs-primary"
            onClick={async () => {
              setTesting('manual')
              try {
                const res = await window.api.testProxy({ proxyRaw })
                onNotify(
                  res.ok ? `OK! IP: ${res.ip} (${res.latencyMs}ms)` : `Lỗi: ${res.error}`,
                  res.ok ? 'ok' : 'err'
                )
              } finally {
                setTesting(null)
              }
            }}
          >
            <Globe className="h-3.5 w-3.5" /> Test
          </button>
        </div>

        <div className="space-y-1.5 pt-2">
          <div className="text-[11px] font-semibold text-[#9A968E]">Proxy đang gán trên các VIA</div>
          {profiles.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[#33312D] bg-[#161614] px-3 py-2"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[#EFECE6]">{p.name}</div>
                <div className="truncate font-mono text-[10.5px] text-[#9A968E]">
                  {p.proxyRaw ? p.proxyRaw.replace(/:[^:@]+@/, ':***@') : 'Kết nối trực tiếp'}
                  {p.lastProxyIp ? ` → ${p.lastProxyIp} (${p.lastProxyLatencyMs ?? '?'}ms)` : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={testing !== null}
                className="btn-obs-steel shrink-0"
                onClick={async () => {
                  setTesting(String(p.id))
                  try {
                    const res = await window.api.testProxy({ profileId: p.id, proxyRaw: p.proxyRaw })
                    onNotify(
                      res.ok
                        ? `${p.name}: OK (${res.ip} - ${res.latencyMs}ms)`
                        : `${p.name}: ${res.error}`,
                      res.ok ? 'ok' : 'err'
                    )
                    await onRefresh()
                  } finally {
                    setTesting(null)
                  }
                }}
              >
                {testing === String(p.id) ? '...' : 'Test IP'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </NativeModal>
  )
}
