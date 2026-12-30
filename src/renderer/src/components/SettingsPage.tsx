import React, { useEffect, useState } from 'react'
import { FolderOpen, Save } from 'lucide-react'
import type { AppSettings, ChromeProfile, ScheduleMode } from '../../../shared/types'

export function SettingsPage({
  settings,
  profiles,
  onSave
}: {
  settings: AppSettings
  profiles: ChromeProfile[]
  onSave: (patch: Partial<AppSettings>) => Promise<void>
}): React.JSX.Element {
  const [form, setForm] = useState<AppSettings>(settings)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setForm(settings)
  }, [settings])

  const previewComment = form.enableCommentPrefix && form.defaultCommentPrefix.trim()
    ? `${form.defaultCommentPrefix.trim()}\nĐọc tiếp chương 1 tại: https://example.com/story`
    : 'Đọc tiếp chương 1 tại: https://example.com/story'

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    try {
      await onSave(form)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="mx-auto max-w-3xl space-y-5 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Cài đặt hệ thống</h1>
          <p className="text-slate-400">
            Cấu hình dòng đầu mặc định cho bình luận, nguồn Google Sheets / file bình luận, độ trễ an toàn và Chrome.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-500"
        >
          <Save className="h-3.5 w-3.5" /> {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
        </button>
      </div>

      {/* Default Comment Prefix */}
      <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Dòng đầu mặc định cho mỗi bình luận</h2>
          <label className="inline-flex items-center gap-2 text-slate-300">
            <input
              type="checkbox"
              checked={form.enableCommentPrefix}
              onChange={(e) => setForm({ ...form, enableCommentPrefix: e.target.checked })}
            />
            Bật tự động ghép
          </label>
        </div>
        <input
          type="text"
          value={form.defaultCommentPrefix}
          onChange={(e) => setForm({ ...form, defaultCommentPrefix: e.target.value })}
          placeholder="VD: Full story here 👇 hoặc Link đọc full bên dưới:"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
        />
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">
            Xem trước bình luận thực tế
          </div>
          <pre className="whitespace-pre-wrap font-sans text-xs text-emerald-300">{previewComment}</pre>
          <div className="mt-1 text-[10px] text-slate-500">
            * Tự chống ghép trùng nếu cột comment đã bắt đầu bằng dòng mặc định; bỏ qua nếu bài không có comment.
          </div>
        </div>
      </section>

      {/* Data sources */}
      <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="text-sm font-semibold text-white">Nguồn Google Sheets & File bình luận</h2>
        <div>
          <label className="mb-1 block text-slate-300">Link Google Sheets CSV mặc định (read-only)</label>
          <input
            type="text"
            value={form.sheetCsvUrl}
            onChange={(e) => setForm({ ...form, sheetCsvUrl: e.target.value })}
            placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=0"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-slate-300">
            File/Thư mục bình luận nối vào ứng dụng (CSV/XLSX/TXT dự phòng khi cột comment trống)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={form.linkedCommentFileOrDir}
              onChange={(e) => setForm({ ...form, linkedCommentFileOrDir: e.target.value })}
              placeholder="Thư mục chứa <ten-video>.txt hoặc file comments.csv"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
            <button
              type="button"
              onClick={async () => {
                const p = await window.api.pickFolder()
                if (p) setForm({ ...form, linkedCommentFileOrDir: p })
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Thư mục
            </button>
          </div>
        </div>
      </section>

      {/* Scheduler & Verification */}
      <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:grid-cols-2">
        <h2 className="col-span-full text-sm font-semibold text-white">Hàng đợi, Giãn cách & Xác minh bài mới</h2>
        <div>
          <label className="mb-1 block text-slate-300">Profile mặc định</label>
          <select
            value={form.defaultProfileId ?? ''}
            onChange={(e) =>
              setForm({ ...form, defaultProfileId: e.target.value ? Number(e.target.value) : null })
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          >
            <option value="">Chưa chọn</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-slate-300">Chế độ lịch mặc định khi import</label>
          <select
            value={form.defaultScheduleMode}
            onChange={(e) => setForm({ ...form, defaultScheduleMode: e.target.value as ScheduleMode })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          >
            <option value="now">Đăng ngay (tuần tự có giãn cách)</option>
            <option value="local_schedule">Lịch nội bộ (System Tray)</option>
            <option value="mbs_schedule">Hẹn giờ trực tiếp trên MBS</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-slate-300">Giãn cách tối thiểu (giây)</label>
          <input
            type="number"
            min={10}
            value={form.minDelaySeconds}
            onChange={(e) => setForm({ ...form, minDelaySeconds: Number(e.target.value) || 45 })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-slate-300">Giãn cách tối đa (giây)</label>
          <input
            type="number"
            min={15}
            value={form.maxDelaySeconds}
            onChange={(e) => setForm({ ...form, maxDelaySeconds: Number(e.target.value) || 120 })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-slate-300">Số lần thử xác minh bài mới trước khi dừng comment</label>
          <input
            type="number"
            min={1}
            max={20}
            value={form.maxCommentVerifyRetries}
            onChange={(e) => setForm({ ...form, maxCommentVerifyRetries: Number(e.target.value) || 6 })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-slate-300">Số Reels tối đa khi quét hiệu suất Page</label>
          <input
            type="number"
            min={5}
            max={100}
            value={form.reelsScanLimit}
            onChange={(e) => setForm({ ...form, reelsScanLimit: Number(e.target.value) || 20 })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
        </div>
      </section>

      {/* Browser */}
      <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="text-sm font-semibold text-white">Trình duyệt & Nền</h2>
        <div>
          <label className="mb-1 block text-slate-300">Đường dẫn Google Chrome (để trống = tự dò)</label>
          <input
            type="text"
            value={form.chromeExecutablePath}
            onChange={(e) => setForm({ ...form, chromeExecutablePath: e.target.value })}
            placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
          />
        </div>
        <div className="flex flex-wrap gap-6 text-slate-300">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.keepRunningInTray}
              onChange={(e) => setForm({ ...form, keepRunningInTray: e.target.checked })}
            />
            Thu gọn xuống System Tray khi đóng cửa sổ
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.minimizeChromeWhileRunning}
              onChange={(e) => setForm({ ...form, minimizeChromeWhileRunning: e.target.checked })}
            />
            Ẩn vị trí cửa sổ Chrome khi chạy tự động
          </label>
        </div>
      </section>
    </form>
  )
}
