import React, { useMemo, useState } from 'react'
import {
  Activity,
  Ban,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Film,
  PlusCircle,
  Search,
  Trash2,
  TrendingUp
} from 'lucide-react'
import type {
  AppSettings,
  ChromeProfile,
  FanpageRecord,
  PageReelRecord
} from '../../../shared/types'
import {
  Badge,
  cn,
  formatNumber,
  formatRelativeTime,
  NativeModal
} from './ui/shared'

export function FanpagesPage({
  fanpages,
  profiles,
  settings,
  onRefresh,
  onNotify
}: {
  fanpages: FanpageRecord[]
  profiles: ChromeProfile[]
  settings: AppSettings
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [tab, setTab] = useState<'active' | 'blocked'>('active')
  const [query, setQuery] = useState('')
  const [selectedProfileId, setSelectedProfileId] = useState<number | ''>(
    settings.defaultProfileId || profiles[0]?.id || ''
  )
  const [busyId, setBusyId] = useState<number | 'scan_profile' | 'scan_sheet' | null>(null)

  // Quick Create Page modal (minimal: Name + Category)
  const [createOpen, setCreateOpen] = useState(false)
  const [newPageName, setNewPageName] = useState('')
  const [newPageCategory, setNewPageCategory] = useState('Digital creator')

  // Reels viewer modal
  const [reelsModalPage, setReelsModalPage] = useState<FanpageRecord | null>(null)
  const [reelsList, setReelsList] = useState<PageReelRecord[]>([])

  // Block modal
  const [blockTarget, setBlockTarget] = useState<FanpageRecord | null>(null)
  const [blockReason, setBlockReason] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return fanpages.filter((fp) => {
      if (tab === 'active' && fp.isBlocked) return false
      if (tab === 'blocked' && !fp.isBlocked) return false
      if (!q) return true
      return (
        fp.name.toLowerCase().includes(q) ||
        fp.url.toLowerCase().includes(q) ||
        fp.pageId.includes(q)
      )
    })
  }, [fanpages, tab, query])

  const activeProfileId = selectedProfileId === '' ? profiles[0]?.id : Number(selectedProfileId)

  const handleScanFromProfile = async (): Promise<void> => {
    if (!activeProfileId) {
      onNotify('Hãy tạo ít nhất 1 Chrome Profile trước khi quét Page.', 'err')
      return
    }
    setBusyId('scan_profile')
    try {
      const res = await window.api.scanPagesFromProfile(activeProfileId)
      if (res.errors.length > 0) {
        onNotify(res.errors[0], 'err')
      } else {
        onNotify(
          `Quét via xong: tìm thấy ${res.found} | +${res.added} mới | ${res.updated} cập nhật | Bỏ qua ${res.skippedBlocked} Page đã chặn.`
        )
      }
      await onRefresh()
    } finally {
      setBusyId(null)
    }
  }

  const handleScanFromSheet = async (): Promise<void> => {
    const url = settings.sheetCsvUrl.trim()
    if (!url) {
      const filePath = await window.api.pickFile([
        { name: 'CSV / Excel', extensions: ['csv', 'xlsx', 'xls'] }
      ])
      if (!filePath) return
      setBusyId('scan_sheet')
      try {
        const res = await window.api.scanPagesFromFile({
          filePath,
          profileId: activeProfileId || null
        })
        onNotify(
          `Quét file xong: ${res.found} URL | +${res.added} mới | Bỏ qua ${res.skippedBlocked} Page đã chặn.`
        )
        await onRefresh()
      } finally {
        setBusyId(null)
      }
      return
    }

    setBusyId('scan_sheet')
    try {
      const res = await window.api.scanPagesFromSheetUrl({
        sheetUrl: url,
        profileId: activeProfileId || null
      })
      onNotify(
        `Quét Sheet xong: ${res.found} URL | +${res.added} mới | Bỏ qua ${res.skippedBlocked} Page đã chặn.`
      )
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBusyId(null)
    }
  }

  const handleCreatePage = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!activeProfileId) {
      onNotify('Vui lòng chọn Chrome Profile để tạo Page.', 'err')
      return
    }
    setBusyId('scan_profile')
    try {
      const res = await window.api.createQuickPage({
        profileId: activeProfileId,
        name: newPageName.trim(),
        category: newPageCategory.trim()
      })
      if (res.ok) {
        onNotify(`Đã tạo Page "${newPageName.trim()}" và thêm vào danh sách.`)
        setCreateOpen(false)
        setNewPageName('')
      } else {
        onNotify(res.error || 'Tạo Page chưa thành công.', 'err')
      }
      await onRefresh()
    } finally {
      setBusyId(null)
    }
  }

  const handleScanStats = async (fp: FanpageRecord): Promise<void> => {
    setBusyId(fp.id)
    try {
      const res = await window.api.scanPageStatsAndReels(fp.id)
      if (res.ok) {
        onNotify(`Đã cập nhật chỉ số & ${res.reelsScanned} Reels cho "${fp.name}".`)
      } else {
        onNotify(res.error || 'Không thể quét chỉ số Page.', 'err')
      }
      await onRefresh()
    } finally {
      setBusyId(null)
    }
  }

  const handleOpenReels = async (fp: FanpageRecord): Promise<void> => {
    const list = await window.api.listReelsByFanpage(fp.id)
    setReelsList(list)
    setReelsModalPage(fp)
  }

  const handleConfirmBlock = async (): Promise<void> => {
    if (!blockTarget) return
    await window.api.setFanpageBlocked({
      id: blockTarget.id,
      blocked: true,
      reason: blockReason
    })
    onNotify(`Đã chặn "${blockTarget.name}". Các bài chờ đăng của Page này đã được khóa.`)
    setBlockTarget(null)
    setBlockReason('')
    await onRefresh()
  }

  const handleUnblock = async (fp: FanpageRecord): Promise<void> => {
    await window.api.setFanpageBlocked({ id: fp.id, blocked: false })
    onNotify(`Đã bỏ chặn "${fp.name}".`)
    await onRefresh()
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Quản lý Fanpages & Blocklist</h1>
          <p className="text-xs text-slate-400">
            Quét Page trong via/Sheet, tạo Page nhanh, check Follow, 3 bài gần nhất, bài tăng view mạnh nhất & kho Reels đã đăng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedProfileId}
            onChange={(e) => setSelectedProfileId(e.target.value ? Number(e.target.value) : '')}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-200"
            aria-label="Chọn Chrome Profile"
          >
            <option value="">Profile mặc định</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void handleScanFromProfile()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-60"
          >
            <Search className="h-3.5 w-3.5" /> Quét Page từ via
          </button>
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void handleScanFromSheet()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/70 bg-emerald-950/60 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-900/60"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Quét Page từ Sheet
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-700/70 bg-purple-950/60 px-3 py-2 text-xs font-medium text-purple-300 hover:bg-purple-900/60"
          >
            <PlusCircle className="h-3.5 w-3.5" /> Tạo Page nhanh
          </button>
        </div>
      </div>

      {/* Tabs + search */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={cn(
              'rounded-md px-3 py-1 text-xs font-medium',
              tab === 'active' ? 'bg-brand-600 text-white' : 'text-slate-400 hover:bg-slate-800'
            )}
          >
            Đang hoạt động ({fanpages.filter((f) => !f.isBlocked).length})
          </button>
          <button
            type="button"
            onClick={() => setTab('blocked')}
            className={cn(
              'rounded-md px-3 py-1 text-xs font-medium',
              tab === 'blocked' ? 'bg-rose-700 text-white' : 'text-slate-400 hover:bg-slate-800'
            )}
          >
            Đã chặn ({fanpages.filter((f) => f.isBlocked).length})
          </button>
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm tên Page, URL hoặc Page ID..."
          className="w-64 rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-200"
        />
      </div>

      {/* Fanpages table */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Bảng danh sách Fanpages"
        className="table-wrapper flex-1 rounded-xl border border-slate-800 bg-slate-900"
      >
        <table className="w-full min-w-[1060px] border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr className="bg-slate-800/95 text-slate-300">
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Fanpage</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Profile</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Follow</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Bài gần nhất</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">View 3 bài gần nhất</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Tăng view mạnh nhất</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                  {tab === 'blocked'
                    ? 'Chưa có Page nào trong danh sách chặn.'
                    : 'Chưa có Fanpage nào. Hãy bấm "Quét Page từ via", "Quét Page từ Sheet" hoặc "Tạo Page nhanh".'}
                </td>
              </tr>
            ) : (
              filtered.map((fp) => (
                <tr key={fp.id} className="align-top hover:bg-slate-800/40">
                  <td className="max-w-[230px] px-3 py-2.5">
                    <div className="flex items-center gap-1.5 font-medium text-white">
                      <span className="truncate">{fp.name}</span>
                      <Badge tone="slate">{fp.targetType}</Badge>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-400" title={fp.url}>
                      {fp.url}
                    </div>
                    {fp.pageId && (
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                        ID: {fp.pageId}
                      </div>
                    )}
                    {fp.isBlocked && fp.blockReason && (
                      <div className="mt-1 text-[11px] text-rose-300">Lý do: {fp.blockReason}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      value={fp.profileId ?? ''}
                      onChange={async (e) => {
                        await window.api.assignFanpageProfile({
                          fanpageId: fp.id,
                          profileId: e.target.value ? Number(e.target.value) : null
                        })
                        await onRefresh()
                      }}
                      className="max-w-[140px] rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="">Chưa gán</option>
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-blue-300">
                    {formatNumber(fp.followerCount)}
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">
                    <div>{formatRelativeTime(fp.lastPostAt)}</div>
                    <div className="text-[10px] text-slate-500">
                      Quét: {formatRelativeTime(fp.lastScannedAt)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-200">
                    {[fp.recentPost1Views, fp.recentPost2Views, fp.recentPost3Views]
                      .map((v) => formatNumber(v))
                      .join(' / ')}
                  </td>
                  <td className="max-w-[200px] px-3 py-2.5">
                    {fp.topGrowthPostUrl ? (
                      <div>
                        <button
                          type="button"
                          onClick={() => void window.api.openUrl(fp.topGrowthPostUrl)}
                          className="inline-flex items-center gap-1 font-medium text-emerald-300 hover:underline"
                        >
                          <TrendingUp className="h-3.5 w-3.5" />
                          {fp.topGrowthIsBaseline
                            ? `Top: ${formatNumber(fp.topGrowthViews)} (lần đầu)`
                            : `+${formatNumber(fp.topGrowthDelta)} (${formatNumber(fp.topGrowthViews)})`}
                        </button>
                        {fp.topGrowthPostTitle && (
                          <div className="mt-0.5 truncate text-[10px] text-slate-400">
                            {fp.topGrowthPostTitle}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-500">Chưa quét</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {!fp.isBlocked && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === fp.id}
                            onClick={() => void handleScanStats(fp)}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-600/80 px-2 py-1 text-[11px] text-white hover:bg-blue-500 disabled:opacity-60"
                            title="Check Follow, 3 bài gần nhất, bài tăng mạnh nhất & quét Reels"
                          >
                            <Activity className="h-3 w-3" /> {busyId === fp.id ? '...' : 'Check'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenReels(fp)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                            title="Xem kho Reels đã quét"
                          >
                            <Film className="h-3 w-3" /> {fp.reelsCountCached}
                          </button>
                          <button
                            type="button"
                            onClick={() => setBlockTarget(fp)}
                            className="rounded-md p-1 text-amber-400 hover:bg-rose-950 hover:text-rose-300"
                            title="Chặn Page khỏi danh sách đăng & quét"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {fp.isBlocked && (
                        <button
                          type="button"
                          onClick={() => void handleUnblock(fp)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 text-[11px] text-white hover:bg-emerald-600"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Bỏ chặn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await window.api.deleteFanpage(fp.id)
                          await onRefresh()
                        }}
                        className="rounded-md p-1 text-slate-500 hover:bg-rose-950 hover:text-rose-300"
                        title="Xóa bản ghi"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Quick Create Page Modal (Minimal: Name + Category) */}
      <NativeModal open={createOpen} title="Tạo Page nhanh" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreatePage(e)} className="space-y-3 text-xs">
          <p className="text-slate-400">
            Nhập tối giản Tên Page + Hạng mục. Nếu Facebook yêu cầu xác minh hoặc chạm giới hạn tạo Page,
            app sẽ dừng và chụp ảnh màn hình để bạn kiểm tra tay.
          </p>
          <div>
            <label className="mb-1 block font-medium text-slate-300">Tên Page *</label>
            <input
              type="text"
              value={newPageName}
              onChange={(e) => setNewPageName(e.target.value)}
              placeholder="VD: Góc Truyện Đêm Khuya"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-300">Hạng mục (Category) *</label>
            <input
              type="text"
              value={newPageCategory}
              onChange={(e) => setNewPageCategory(e.target.value)}
              placeholder="VD: Digital creator / Entertainment"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="submit"
              disabled={busyId !== null}
              className="rounded-lg bg-purple-600 px-4 py-2 font-medium text-white hover:bg-purple-500"
            >
              Tạo Page
            </button>
          </div>
        </form>
      </NativeModal>

      {/* Block Page Confirmation Modal */}
      <NativeModal
        open={blockTarget !== null}
        title={`Chặn Page "${blockTarget?.name || ''}"`}
        onClose={() => setBlockTarget(null)}
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-300">
            Page sẽ bị chặn theo cả <strong>Page ID</strong> lẫn <strong>URL chuẩn hóa</strong>.
            Các bài đã nằm sẵn trong hàng đợi sẽ được <strong>giữ nguyên trạng thái</strong> nhưng bị{' '}
            <strong>khóa không cho đăng</strong>, và khi quét lại via/Sheet sẽ tự bỏ qua Page này.
          </p>
          <input
            type="text"
            value={blockReason}
            onChange={(e) => setBlockReason(e.target.value)}
            placeholder="Lý do chặn (tuỳ chọn, VD: die / hạn chế / ngừng chạy)"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              autoFocus
              onClick={() => setBlockTarget(null)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmBlock()}
              className="rounded-lg bg-rose-600 px-4 py-2 font-medium text-white hover:bg-rose-500"
            >
              Xác nhận chặn
            </button>
          </div>
        </div>
      </NativeModal>

      {/* Published Reels Viewer Modal */}
      <NativeModal
        open={reelsModalPage !== null}
        title={`Reels đã đăng — ${reelsModalPage?.name || ''} (${reelsList.length})`}
        onClose={() => setReelsModalPage(null)}
        maxWidthClass="max-w-3xl"
      >
        {reelsList.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Chưa có Reels nào được cache. Bấm nút <strong>Check</strong> ở dòng Fanpage để quét Reels mới nhất.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {reelsList.map((r) => (
              <div
                key={r.id}
                className="flex gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs"
              >
                {r.thumbnailUrl ? (
                  <img
                    src={r.thumbnailUrl}
                    alt=""
                    className="h-24 w-16 shrink-0 rounded object-cover"
                  />
                ) : (
                  <div className="flex h-24 w-16 shrink-0 items-center justify-center rounded bg-slate-800 text-slate-500">
                    <Film className="h-5 w-5" />
                  </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <div className="line-clamp-2 font-medium text-slate-100">
                      {r.title || `Reel #${r.reelId}`}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span className="font-semibold text-blue-300">
                        {formatNumber(r.views)} views
                      </span>
                      <span>{formatRelativeTime(r.publishedAt || r.capturedAt)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.api.openUrl(r.url)}
                    className="mt-2 inline-flex items-center gap-1 self-start text-[11px] text-blue-400 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" /> Mở Reel
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </NativeModal>
    </div>
  )
}
