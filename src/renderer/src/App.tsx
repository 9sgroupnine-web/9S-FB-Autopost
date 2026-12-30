import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Monitor,
  Flag,
  ListChecks,
  Pause,
  Play,
  ScrollText,
  Settings as SettingsIcon
} from 'lucide-react'
import {
  DEFAULT_SETTINGS,
  type AppLog,
  type AppSettings,
  type ChromeProfile,
  type FanpageRecord,
  type QueueItem,
  type SchedulerState
} from '../../shared/types'
import { QueuePage } from './components/QueuePage'
import { FanpagesPage } from './components/FanpagesPage'
import { ProfilesPage } from './components/ProfilesPage'
import { LogsPage } from './components/LogsPage'
import { SettingsPage } from './components/SettingsPage'
import { cn } from './components/ui/shared'

type NavTab = 'queue' | 'fanpages' | 'profiles' | 'logs' | 'settings'

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<NavTab>('queue')
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [profiles, setProfiles] = useState<ChromeProfile[]>([])
  const [fanpages, setFanpages] = useState<FanpageRecord[]>([])
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [logs, setLogs] = useState<AppLog[]>([])
  const [schedulerState, setSchedulerState] = useState<SchedulerState>({
    running: false,
    pausedCheckpoint: false,
    checkpointMessage: '',
    checkpointProfileId: null,
    currentQueueItemId: null,
    currentStep: '',
    nextRunAt: null,
    activeProfileId: null
  })
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  const notify = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev))
    }, 4500)
  }, [])

  const refreshAll = useCallback(async () => {
    const [s, p, f, q, l, st] = await Promise.all([
      window.api.getSettings(),
      window.api.listProfiles(),
      window.api.listFanpages(true),
      window.api.listQueueItems(),
      window.api.listLogs(300),
      window.api.getSchedulerState()
    ])
    setSettings(s)
    setProfiles(p)
    setFanpages(f)
    setQueue(q)
    setLogs(l)
    setSchedulerState(st)
  }, [])

  useEffect(() => {
    void refreshAll()
    const off = window.api.onSchedulerState((state) => {
      setSchedulerState(state)
      void window.api.listQueueItems().then(setQueue)
      void window.api.listLogs(300).then(setLogs)
      void window.api.listProfiles().then(setProfiles)
    })
    return () => off()
  }, [refreshAll])

  const handleSaveSettings = async (patch: Partial<AppSettings>): Promise<void> => {
    const next = await window.api.updateSettings(patch)
    setSettings(next)
    await refreshAll()
    notify('Đã lưu cài đặt.')
  }

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'queue', label: 'Hàng đợi đăng', icon: <ListChecks className="h-4 w-4" /> },
    { id: 'fanpages', label: 'Fanpages & Reels', icon: <Flag className="h-4 w-4" /> },
    { id: 'profiles', label: 'Chrome & Proxy', icon: <Monitor className="h-4 w-4" /> },
    { id: 'logs', label: 'Nhật ký & Ảnh lỗi', icon: <ScrollText className="h-4 w-4" /> },
    { id: 'settings', label: 'Cài đặt', icon: <SettingsIcon className="h-4 w-4" /> }
  ]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Sidebar */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-800 bg-slate-900">
        <div className="border-b border-slate-800 px-4 py-4">
          <div className="text-sm font-bold tracking-wide text-white">9S FB Autopost</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Chrome • Multi-Profile • v1.0.0</div>
        </div>

        <nav className="flex-1 space-y-1 p-2.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition',
                tab === item.id
                  ? 'bg-brand-600 text-white shadow'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              )}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        {/* Live scheduler control */}
        <div className="border-t border-slate-800 p-3 text-xs">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Trạng thái</span>
            <span
              className={cn(
                'font-semibold',
                schedulerState.pausedCheckpoint
                  ? 'text-amber-400'
                  : schedulerState.running
                    ? 'text-emerald-400'
                    : 'text-slate-500'
              )}
            >
              {schedulerState.pausedCheckpoint
                ? 'Tạm dừng (Xác minh)'
                : schedulerState.running
                  ? 'Đang chạy'
                  : 'Đang dừng'}
            </span>
          </div>
          {schedulerState.running ? (
            <button
              type="button"
              onClick={async () => setSchedulerState(await window.api.stopScheduler())}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 py-2 font-medium text-white hover:bg-rose-500"
            >
              <Pause className="h-3.5 w-3.5" /> Dừng hàng đợi
            </button>
          ) : (
            <button
              type="button"
              onClick={async () => setSchedulerState(await window.api.startScheduler())}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 font-medium text-white hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5" /> Bắt đầu chạy
            </button>
          )}
          {schedulerState.currentStep && (
            <div className="mt-2 line-clamp-2 text-[10px] text-slate-400" title={schedulerState.currentStep}>
              {schedulerState.currentStep}
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {schedulerState.pausedCheckpoint && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-700/70 bg-amber-950/70 px-5 py-2.5 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <strong>Cần xác minh thủ công:</strong> {schedulerState.checkpointMessage}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {schedulerState.checkpointProfileId && (
                <button
                  type="button"
                  onClick={() => void window.api.openLogin(schedulerState.checkpointProfileId!)}
                  className="rounded-md border border-amber-600 px-2.5 py-1 hover:bg-amber-900"
                >
                  Mở Chrome
                </button>
              )}
              <button
                type="button"
                onClick={async () => setSchedulerState(await window.api.resumeCheckpoint())}
                className="rounded-md bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-500"
              >
                Đã xác minh, tiếp tục
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'queue' && (
            <QueuePage
              items={queue}
              profiles={profiles}
              settings={settings}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === 'fanpages' && (
            <FanpagesPage
              fanpages={fanpages}
              profiles={profiles}
              settings={settings}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === 'profiles' && (
            <ProfilesPage profiles={profiles} onRefresh={refreshAll} onNotify={notify} />
          )}
          {tab === 'logs' && <LogsPage logs={logs} onRefresh={refreshAll} />}
          {tab === 'settings' && (
            <SettingsPage settings={settings} profiles={profiles} onSave={handleSaveSettings} />
          )}
        </div>
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={cn(
            'fixed bottom-4 right-4 z-50 max-w-md rounded-lg border px-4 py-2.5 text-xs font-medium shadow-xl',
            toast.type === 'err'
              ? 'border-rose-700 bg-rose-950 text-rose-200'
              : 'border-emerald-700 bg-emerald-950 text-emerald-200'
          )}
        >
          {toast.msg}
        </div>
      )}
    </div>
  )
}
