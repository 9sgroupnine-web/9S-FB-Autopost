import React, { useState } from 'react'
import {
  Monitor,
  Globe,
  Pencil,
  Plus,
  Power,
  Trash2
} from 'lucide-react'
import type { ChromeMode, ChromeProfile } from '../../../shared/types'
import { Badge, formatRelativeTime, NativeModal } from './ui/shared'

export function ProfilesPage({
  profiles,
  onRefresh,
  onNotify
}: {
  profiles: ChromeProfile[]
  onRefresh: () => Promise<void>
  onNotify: (msg: string, type?: 'ok' | 'err') => void
}): React.JSX.Element {
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | undefined>()
  const [name, setName] = useState('')
  const [mode, setMode] = useState<ChromeMode>('managed')
  const [cdpPort, setCdpPort] = useState(9222)
  const [proxyRaw, setProxyRaw] = useState('')
  const [notes, setNotes] = useState('')
  const [testingId, setTestingId] = useState<number | 'modal' | null>(null)

  const openCreate = (): void => {
    setEditingId(undefined)
    setName('')
    setMode('managed')
    setCdpPort(9222)
    setProxyRaw('')
    setNotes('')
    setModalOpen(true)
  }

  const openEdit = (p: ChromeProfile): void => {
    setEditingId(p.id)
    setName(p.name)
    setMode(p.mode)
    setCdpPort(p.cdpPort || 9222)
    setProxyRaw(p.proxyRaw)
    setNotes(p.notes)
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) return
    await window.api.saveProfile({
      id: editingId,
      name: name.trim(),
      mode,
      cdpPort: mode === 'cdp' ? cdpPort : null,
      proxyRaw: proxyRaw.trim(),
      notes: notes.trim()
    })
    setModalOpen(false)
    onNotify(editingId ? 'Đã cập nhật Monitor Profile.' : 'Đã thêm Monitor Profile mới.')
    await onRefresh()
  }

  const handleTestProxy = async (raw: string, profileId?: number): Promise<void> => {
    setTestingId(profileId ?? 'modal')
    try {
      const res = await window.api.testProxy({ profileId, proxyRaw: raw })
      if (res.ok) {
        onNotify(`Proxy OK! IP: ${res.ip} (${res.latencyMs}ms)`)
      } else {
        onNotify(`Proxy lỗi: ${res.error}`, 'err')
      }
      await onRefresh()
    } finally {
      setTestingId(null)
    }
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Chrome Profiles & Proxy</h1>
          <p className="text-xs text-slate-400">
            Hỗ trợ Profile riêng (tự login 1 lần) hoặc gắn CDP đang mở. Gán 1 Proxy riêng (HTTP/HTTPS/SOCKS5 có user:pass) cho từng Profile.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-medium text-white hover:bg-brand-500"
        >
          <Plus className="h-3.5 w-3.5" /> Thêm Profile
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {profiles.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-10 text-center text-xs text-slate-400">
            Chưa có Chrome Profile nào. Bấm <strong>Thêm Profile</strong> để tạo tài khoản đầu tiên.
          </div>
        ) : (
          profiles.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Monitor className="h-4 w-4 text-blue-400" />
                    <span className="text-sm font-semibold text-white">{p.name}</span>
                  </div>
                  <Badge
                    tone={
                      p.status === 'checkpoint'
                        ? 'amber'
                        : p.status === 'running'
                          ? 'blue'
                          : p.status === 'open'
                            ? 'green'
                            : 'slate'
                    }
                  >
                    {p.status}
                  </Badge>
                </div>

                <div className="mt-2.5 space-y-1 text-[11px] text-slate-400">
                  <div>
                    Chế độ:{' '}
                    <span className="text-slate-200">
                      {p.mode === 'cdp' ? `CDP Attach (port ${p.cdpPort || 9222})` : 'Profile riêng (Managed)'}
                    </span>
                  </div>
                  <div className="truncate" title={p.proxyRaw || 'Kết nối trực tiếp'}>
                    Proxy:{' '}
                    <span className="font-mono text-slate-200">
                      {p.proxyRaw ? p.proxyRaw.replace(/:[^:@]+@/, ':***@') : 'Trực tiếp (không proxy)'}
                    </span>
                  </div>
                  {p.lastProxyIp && (
                    <div>
                      IP gần nhất: <span className="text-emerald-300">{p.lastProxyIp}</span>
                      {p.lastProxyLatencyMs !== null ? ` (${p.lastProxyLatencyMs}ms)` : ''} •{' '}
                      {formatRelativeTime(p.lastProxyCheckedAt)}
                    </div>
                  )}
                  {p.lastDetectedLang && (
                    <div>
                      Ngôn ngữ FB phát hiện:{' '}
                      <span className="font-mono text-blue-300">{p.lastDetectedLang}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await window.api.openLogin(p.id)
                      onNotify(`Đã mở Chrome cho "${p.name}".`)
                      await onRefresh()
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : String(err), 'err')
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-brand-500"
                >
                  <Monitor className="h-3 w-3" /> Mở Chrome
                </button>
                <button
                  type="button"
                  disabled={testingId === p.id}
                  onClick={() => void handleTestProxy(p.proxyRaw, p.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  <Globe className="h-3 w-3" /> {testingId === p.id ? 'Đang test...' : 'Test IP'}
                </button>
                {p.status !== 'idle' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await window.api.closeChrome(p.id)
                      await onRefresh()
                    }}
                    className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                    title="Đóng phiên Chrome"
                  >
                    <Power className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(p)}
                  className="ml-auto rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Sửa profile"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await window.api.deleteProfile(p.id)
                    await onRefresh()
                  }}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-rose-950 hover:text-rose-300"
                  title="Xóa profile"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <NativeModal
        open={modalOpen}
        title={editingId ? 'Sửa Chrome Profile' : 'Thêm Chrome Profile mới'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-300">Tên gợi nhớ *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Via Chính 01"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-300">Chế độ kết nối</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as ChromeMode)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="managed">Profile riêng (tự quản lý)</option>
                <option value="cdp">Attach Chrome đang mở (CDP)</option>
              </select>
            </div>
            {mode === 'cdp' && (
              <div>
                <label className="mb-1 block font-medium text-slate-300">Cổng CDP</label>
                <input
                  type="number"
                  value={cdpPort}
                  onChange={(e) => setCdpPort(Number(e.target.value) || 9222)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-300">
              Proxy (HTTP / HTTPS / SOCKS5 — tuỳ chọn)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={proxyRaw}
                onChange={(e) => setProxyRaw(e.target.value)}
                placeholder="http://user:pass@ip:port hoặc ip:port:user:pass hoặc socks5://..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
              />
              <button
                type="button"
                disabled={testingId === 'modal'}
                onClick={() => void handleTestProxy(proxyRaw)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
              >
                {testingId === 'modal' ? '...' : 'Test'}
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-300">Ghi chú</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="submit"
              className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-500"
            >
              Lưu Profile
            </button>
          </div>
        </form>
      </NativeModal>
    </div>
  )
}
