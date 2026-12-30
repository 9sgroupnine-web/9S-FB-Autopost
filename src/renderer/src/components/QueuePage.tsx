import React, { useMemo, useState } from 'react'
import {
  Ban,
  CalendarClock,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  MessageSquareWarning,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload
} from 'lucide-react'
import type {
  AppSettings,
  ChromeProfile,
  QueueItem,
  ScheduleMode
} from '../../../shared/types'
import { Badge, cn, formatDateTime, NativeModal } from './ui/shared'

const STATUS_BADGE: Record<QueueItem['status'], { label: string; tone: 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'purple' }> = {
  queued: { label: 'Chờ đăng', tone: 'blue' },
  scheduled: { label: 'Đã hẹn lịch', tone: 'purple' },
  running: { label: 'Đang đăng...', tone: 'amber' },
  posted: { label: 'Đã đăng', tone: 'green' },
  mbs_scheduled: { label: 'Hẹn giờ MBS', tone: 'purple' },
  paused_checkpoint: { label: 'Cần xác minh', tone: 'amber' },
  failed: { label: 'Lỗi', tone: 'red' }
}

const COMMENT_BADGE: Record<QueueItem['commentStatus'], { label: string; tone: 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'purple' }> = {
  none: { label: 'Không có', tone: 'slate' },
  pending: { label: 'Chờ comment', tone: 'blue' },
  comment_scheduled: { label: 'Chờ giờ MBS', tone: 'purple' },
  comment_pending_verify: { label: 'Chờ xác minh cmt', tone: 'amber' },
  commented: { label: 'Đã comment', tone: 'green' },
  failed: { label: 'Lỗi cmt', tone: 'red' }
}

export function QueuePage({
  items,
  profiles,
  settings,
  onRefresh,
  onNotify
}: {
  items: QueueItem[]
  profiles: ChromeProfile[]
  settings: AppSettings
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [filter, setFilter] = useState<'all' | 'pending' | 'posted' | 'verify' | 'blocked'>('all')
  const [addOpen, setAddOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  // Manual Add Form (4 standard columns + optional schedule in UI)
  const [targetUrl, setTargetUrl] = useState('')
  const [videoPath, setVideoPath] = useState('')
  const [caption, setCaption] = useState('')
  const [comment, setComment] = useState('')
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>(settings.defaultScheduleMode)
  const [scheduleTime, setScheduleTime] = useState('')
  const [profileId, setProfileId] = useState<number | ''>('')

  // Sheet import form
  const [sheetUrl, setSheetUrl] = useState(settings.sheetCsvUrl || '')

  // Bulk schedule form
  const [bulkMode, setBulkMode] = useState<ScheduleMode>('local_schedule')
  const [bulkStart, setBulkStart] = useState(() => {
    const d = new Date(Date.now() + 30 * 60_000)
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  })
  const [bulkInterval, setBulkInterval] = useState(60)

  const filtered = useMemo(() => {
    return items.filter((it) => {
      if (filter === 'pending') return it.status === 'queued' || it.status === 'scheduled'
      if (filter === 'posted') return it.status === 'posted' || it.status === 'mbs_scheduled'
      if (filter === 'verify') return it.commentStatus === 'comment_pending_verify'
      if (filter === 'blocked') return it.isTargetBlocked
      return true
    })
  }, [items, filter])

  const allSelected = filtered.length > 0 && filtered.every((it) => selectedIds.includes(it.id))

  const toggleAll = (): void => {
    if (allSelected) setSelectedIds([])
    else setSelectedIds(filtered.map((i) => i.id))
  }

  const toggleOne = (id: number): void => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleAddManual = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!targetUrl.trim() || !videoPath.trim()) {
      onNotify('Vui lòng nhập Link đích và chọn file video.', 'err')
      return
    }
    setBusy(true)
    try {
      const res = await window.api.addQueueItem({
        targetUrl: targetUrl.trim(),
        videoPath: videoPath.trim(),
        caption: caption.trim(),
        comment: comment.trim(),
        scheduleMode,
        scheduleTime: scheduleMode === 'now' ? null : scheduleTime ? new Date(scheduleTime).toISOString() : null,
        profileId: profileId === '' ? null : Number(profileId)
      })
      if (res.duplicate) {
        onNotify('Bài này đã tồn tại trong hàng đợi (trùng target_url + video_path + caption).', 'err')
      } else {
        onNotify(
          res.skippedBlockedPage
            ? 'Đã thêm bài (lưu ý: Page đích đang bị CHẶN nên sẽ bị khóa đăng).'
            : 'Đã thêm bài vào hàng đợi.'
        )
        setTargetUrl('')
        setVideoPath('')
        setCaption('')
        setComment('')
        setAddOpen(false)
      }
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBusy(false)
    }
  }

  const handleImportSheet = async (): Promise<void> => {
    if (!sheetUrl.trim()) {
      onNotify('Vui lòng dán link Google Sheets CSV.', 'err')
      return
    }
    setBusy(true)
    try {
      await window.api.updateSettings({ sheetCsvUrl: sheetUrl.trim() })
      const summary = await window.api.importSheetUrl({
        sheetUrl: sheetUrl.trim(),
        scheduleMode: settings.defaultScheduleMode
      })
      onNotify(
        `Đã nạp ${summary.imported} bài | Trùng: ${summary.skippedDuplicate} | Lỗi: ${summary.skippedInvalid} | Page mới: ${summary.discoveredPages} | Bỏ qua Page chặn: ${summary.skippedBlockedPages}`
      )
      setSheetOpen(false)
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBusy(false)
    }
  }

  const handleImportFile = async (): Promise<void> => {
    const filePath = await window.api.pickFile([
      { name: 'CSV / Excel', extensions: ['csv', 'xlsx', 'xls', 'txt'] }
    ])
    if (!filePath) return
    setBusy(true)
    try {
      const summary = await window.api.importFile({
        filePath,
        scheduleMode: settings.defaultScheduleMode
      })
      onNotify(
        `Import file xong: +${summary.imported} bài | Trùng: ${summary.skippedDuplicate} | Bỏ qua Page chặn: ${summary.skippedBlockedPages}`
      )
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBusy(false)
    }
  }

  const handleBulkSchedule = async (): Promise<void> => {
    if (selectedIds.length === 0) return
    setBusy(true)
    try {
      const count = await window.api.bulkScheduleQueueItems({
        ids: selectedIds,
        scheduleMode: bulkMode,
        startTimeIso: new Date(bulkStart).toISOString(),
        intervalMinutes: bulkInterval
      })
      onNotify(`Đã cập nhật lịch cho ${count} bài.`)
      setBulkOpen(false)
      setSelectedIds([])
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBusy(false)
    }
  }

  const handleRunOne = async (id: number): Promise<void> => {
    try {
      onNotify(`Đang chạy đăng bài #${id}...`)
      await window.api.runSingleNow(id)
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    }
  }

  const handleVerifyComment = async (id: number): Promise<void> => {
    try {
      const res = await window.api.verifyCommentNow(id)
      onNotify(res.message, res.ok ? 'ok' : 'err')
      await onRefresh()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'err')
    }
  }

  const handleDeleteSelected = async (): Promise<void> => {
    if (selectedIds.length === 0) return
    await window.api.deleteQueueItems(selectedIds)
    setSelectedIds([])
    onNotify('Đã xóa các bài đã chọn.')
    await onRefresh()
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Hàng đợi đăng bài</h1>
          <p className="text-xs text-slate-400">
            Định dạng chuẩn 4 cột: <code className="text-blue-300">target_url</code> |{' '}
            <code className="text-blue-300">video_path</code> |{' '}
            <code className="text-blue-300">caption</code> |{' '}
            <code className="text-blue-300">comment</code> — tự chống trùng & chống comment nhầm bài cũ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-medium text-white hover:bg-brand-500"
          >
            <Plus className="h-3.5 w-3.5" /> Thêm bài
          </button>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/70 bg-emerald-950/60 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-900/60"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Google Sheets CSV
          </button>
          <button
            type="button"
            onClick={handleImportFile}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Upload className="h-3.5 w-3.5" /> Import CSV/Excel
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-700"
            title="Làm mới"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Filters & Bulk bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `Tất cả (${items.length})`],
              ['pending', `Chờ đăng (${items.filter((i) => i.status === 'queued' || i.status === 'scheduled').length})`],
              ['posted', `Đã đăng/MBS (${items.filter((i) => i.status === 'posted' || i.status === 'mbs_scheduled').length})`],
              ['verify', `Chờ xác minh cmt (${items.filter((i) => i.commentStatus === 'comment_pending_verify').length})`],
              ['blocked', `Page bị chặn (${items.filter((i) => i.isTargetBlocked).length})`]
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition',
                filter === key
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-300">Đã chọn {selectedIds.length}</span>
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1 rounded-md bg-purple-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-purple-600"
            >
              <CalendarClock className="h-3.5 w-3.5" /> Rải lịch
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteSelected()}
              className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa
            </button>
          </div>
        )}
      </div>

      {/* Responsive sticky table */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Danh sách bài đăng trong hàng đợi"
        className="table-wrapper flex-1 rounded-xl border border-slate-800 bg-slate-900"
      >
        <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr className="bg-slate-800/95 text-slate-300">
              <th className="w-9 border-b border-slate-700 px-3 py-2.5">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Chọn tất cả" />
              </th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold"># / Đích đăng</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Video & Caption</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Bình luận thực tế</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Lịch</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold">Trạng thái</th>
              <th className="border-b border-slate-700 px-3 py-2.5 font-semibold text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                  Chưa có bài đăng nào trong mục này. Bấm <strong>Thêm bài</strong>,{' '}
                  <strong>Google Sheets CSV</strong> hoặc <strong>Import CSV/Excel</strong>.
                </td>
              </tr>
            ) : (
              filtered.map((item) => {
                const st = STATUS_BADGE[item.status]
                const cmt = COMMENT_BADGE[item.commentStatus]
                return (
                  <tr
                    key={item.id}
                    className={cn(
                      'align-top hover:bg-slate-800/40',
                      item.isTargetBlocked && 'bg-rose-950/15'
                    )}
                  >
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleOne(item.id)}
                        aria-label={`Chọn bài ${item.id}`}
                      />
                    </td>
                    <td className="max-w-[230px] px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-slate-400">#{item.id}</span>
                        <Badge tone="slate">{item.targetType}</Badge>
                        {item.isTargetBlocked && (
                          <Badge tone="red">
                            <Ban className="h-3 w-3" /> BỊ CHẶN
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1 truncate text-slate-200" title={item.targetUrl}>
                        {item.targetUrl}
                      </div>
                      {item.postUrl && (
                        <button
                          type="button"
                          onClick={() => void window.api.openUrl(item.postUrl)}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-blue-400 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" /> Mở bài đã đăng
                        </button>
                      )}
                    </td>
                    <td className="max-w-[260px] px-3 py-2.5">
                      <div className="truncate font-mono text-[11px] text-slate-400" title={item.videoPath}>
                        {item.videoPath}
                      </div>
                      <div className="mt-1 line-clamp-2 whitespace-pre-wrap text-slate-200">
                        {item.caption || <span className="italic text-slate-500">(Không caption)</span>}
                      </div>
                    </td>
                    <td className="max-w-[230px] px-3 py-2.5">
                      <Badge tone={cmt.tone}>{cmt.label}</Badge>
                      {item.commentEffective ? (
                        <div
                          className="mt-1 line-clamp-3 whitespace-pre-wrap rounded border border-slate-800 bg-slate-950/60 p-1.5 text-[11px] text-slate-300"
                          title={item.commentEffective}
                        >
                          {item.commentEffective}
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] italic text-slate-500">—</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-300">
                      <div className="text-[11px] font-medium">
                        {item.scheduleMode === 'now'
                          ? 'Đăng ngay'
                          : item.scheduleMode === 'mbs_schedule'
                            ? 'Hẹn giờ MBS'
                            : 'Lịch nội bộ'}
                      </div>
                      {item.scheduleTime && (
                        <div className="mt-0.5 text-[11px] text-purple-300">
                          {formatDateTime(item.scheduleTime)}
                        </div>
                      )}
                    </td>
                    <td className="max-w-[200px] px-3 py-2.5">
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {item.errorMessage && (
                        <div className="mt-1 line-clamp-2 text-[11px] text-rose-300" title={item.errorMessage}>
                          {item.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {!item.isTargetBlocked && item.status !== 'posted' && item.status !== 'mbs_scheduled' && (
                          <button
                            type="button"
                            onClick={() => void handleRunOne(item.id)}
                            className="rounded-md bg-brand-600/80 p-1.5 text-white hover:bg-brand-500"
                            title="Đăng bài này ngay"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {(item.commentStatus === 'comment_pending_verify' ||
                          item.commentStatus === 'comment_scheduled' ||
                          (item.status === 'posted' && item.commentStatus === 'pending')) && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyComment(item.id)}
                            className="rounded-md bg-amber-600/80 p-1.5 text-white hover:bg-amber-500"
                            title="Xác minh lại bài mới & thả bình luận"
                          >
                            <MessageSquareWarning className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await window.api.deleteQueueItems([item.id])
                            await onRefresh()
                          }}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-950 hover:text-rose-300"
                          title="Xóa bài"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add Single Item Modal */}
      <NativeModal open={addOpen} title="Thêm bài đăng mới" onClose={() => setAddOpen(false)}>
        <form onSubmit={(e) => void handleAddManual(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-300">Link đích (target_url) *</label>
            <input
              type="text"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://www.facebook.com/... hoặc https://business.facebook.com/..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-300">File video (video_path) *</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={videoPath}
                onChange={(e) => setVideoPath(e.target.value)}
                placeholder="C:\Videos\reel01.mp4"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                required
              />
              <button
                type="button"
                onClick={async () => {
                  const p = await window.api.pickFile([
                    { name: 'Video Files', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }
                  ])
                  if (p) setVideoPath(p)
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Chọn
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-300">Caption + Hashtag</label>
            <textarea
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-300">
              Nội dung bình luận đầu tiên (sẽ tự ghép dòng mặc định ở Cài đặt)
            </label>
            <textarea
              rows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Link truyện / bài viết chi tiết..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-300">Chế độ lịch</label>
              <select
                value={scheduleMode}
                onChange={(e) => setScheduleMode(e.target.value as ScheduleMode)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="now">Đăng ngay (hàng đợi)</option>
                <option value="local_schedule">Lịch nội bộ (System Tray)</option>
                <option value="mbs_schedule">Hẹn giờ trên Meta Business Suite</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">Chrome Profile (tuỳ chọn)</label>
              <select
                value={profileId}
                onChange={(e) => setProfileId(e.target.value ? Number(e.target.value) : '')}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="">Tự chọn theo Page / mặc định</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {scheduleMode !== 'now' && (
            <div>
              <label className="mb-1 block font-medium text-slate-300">Ngày giờ đăng</label>
              <input
                type="datetime-local"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-500"
            >
              Thêm vào hàng đợi
            </button>
          </div>
        </form>
      </NativeModal>

      {/* Import Google Sheets CSV Modal */}
      <NativeModal open={sheetOpen} title="Nạp bài từ Google Sheets CSV (4 cột)" onClose={() => setSheetOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="text-slate-400">
            Hỗ trợ link chia sẻ Google Sheets công khai hoặc link CSV export. Định dạng cột cố định:{' '}
            <code className="text-emerald-300">target_url, video_path, caption, comment</code>.
          </p>
          <input
            type="text"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=0"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImportSheet()}
              className="rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-500"
            >
              {busy ? 'Đang tải...' : 'Đồng bộ từ Sheet'}
            </button>
          </div>
        </div>
      </NativeModal>

      {/* Bulk Schedule Modal */}
      <NativeModal
        open={bulkOpen}
        title={`Rải lịch hàng loạt (${selectedIds.length} bài)`}
        onClose={() => setBulkOpen(false)}
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-300">Chế độ</label>
            <select
              value={bulkMode}
              onChange={(e) => setBulkMode(e.target.value as ScheduleMode)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            >
              <option value="now">Chuyển về Đăng ngay</option>
              <option value="local_schedule">Lịch nội bộ (System Tray)</option>
              <option value="mbs_schedule">Hẹn giờ trực tiếp trên MBS</option>
            </select>
          </div>
          {bulkMode !== 'now' && (
            <>
              <div>
                <label className="mb-1 block font-medium text-slate-300">Mốc bắt đầu</label>
                <input
                  type="datetime-local"
                  value={bulkStart}
                  onChange={(e) => setBulkStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-300">Khoảng cách giữa các bài (phút)</label>
                <input
                  type="number"
                  min={1}
                  value={bulkInterval}
                  onChange={(e) => setBulkInterval(Number(e.target.value) || 60)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBulkOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBulkSchedule()}
              className="rounded-lg bg-purple-600 px-4 py-2 font-medium text-white hover:bg-purple-500"
            >
              Áp dụng lịch
            </button>
          </div>
        </div>
      </NativeModal>
    </div>
  )
}
