import React, { useState } from 'react'
import { Image as ImageIcon, RefreshCw, Trash2 } from 'lucide-react'
import type { AppLog } from '../../../shared/types'
import { Badge, formatDateTime, NativeModal } from './ui/shared'

export function LogsPage({
  logs,
  onRefresh
}: {
  logs: AppLog[]
  onRefresh: () => Promise<void>
}): React.JSX.Element {
  const [shotUrl, setShotUrl] = useState<string | null>(null)
  const [levelFilter, setLevelFilter] = useState<'all' | AppLog['level']>('all')

  const filtered = logs.filter((l) => levelFilter === 'all' || l.level === levelFilter)

  const openShot = async (path: string): Promise<void> => {
    const dataUrl = await window.api.readScreenshotDataUrl(path)
    if (dataUrl) setShotUrl(dataUrl)
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-white">Nhật ký & Ảnh chụp lỗi</h1>
          <p className="text-xs text-slate-400">
            Theo dõi quá trình đăng bài, chuyển Page, xác minh bình luận mới và các sự cố checkpoint/DOM.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value as 'all' | AppLog['level'])}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="all">Tất cả mức</option>
            <option value="success">Success</option>
            <option value="info">Info</option>
            <option value="warn">Warn</option>
            <option value="error">Error</option>
          </select>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Làm mới
          </button>
          <button
            type="button"
            onClick={async () => {
              await window.api.clearLogs()
              await onRefresh()
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-800/70 bg-rose-950/60 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-900/60"
          >
            <Trash2 className="h-3.5 w-3.5" /> Xóa log
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900 p-3">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">Chưa có nhật ký nào.</div>
        ) : (
          <div className="space-y-1.5 font-mono text-xs">
            {filtered.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-start gap-2 rounded-lg border border-slate-800/80 bg-slate-950/50 px-3 py-2"
              >
                <span className="text-[11px] text-slate-500">{formatDateTime(l.createdAt)}</span>
                <Badge
                  tone={
                    l.level === 'error'
                      ? 'red'
                      : l.level === 'warn'
                        ? 'amber'
                        : l.level === 'success'
                          ? 'green'
                          : 'blue'
                  }
                >
                  {l.scope}
                </Badge>
                <span className="flex-1 text-slate-200">{l.message}</span>
                {l.screenshotPath && (
                  <button
                    type="button"
                    onClick={() => void openShot(l.screenshotPath)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[11px] text-blue-300 hover:bg-slate-800"
                  >
                    <ImageIcon className="h-3 w-3" /> Xem ảnh
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <NativeModal
        open={shotUrl !== null}
        title="Ảnh chụp màn hình gỡ lỗi"
        onClose={() => setShotUrl(null)}
        maxWidthClass="max-w-4xl"
      >
        {shotUrl && <img src={shotUrl} alt="Debug screenshot" className="w-full rounded-lg border border-slate-700" />}
      </NativeModal>
    </div>
  )
}
