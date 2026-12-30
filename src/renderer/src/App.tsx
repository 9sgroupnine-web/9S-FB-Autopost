import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  Check,
  Cookie,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  Film,
  FolderOpen,
  Globe,
  KeyRound,
  Pencil,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Square,
  Trash2,
  TrendingUp,
  Upload,
  Zap
} from 'lucide-react'
import type {
  AppLog,
  ChromeProfile,
  ExchangeStatus,
  FanpageRecord,
  PageReelRecord,
  QueueItem,
  ViaRunState
} from '../../shared/types'
import logoUrl from './assets/logo.png'
import { cn, formatHoursAgo, formatNumber, Pill } from './components/ui/shared'
import {
  BlocklistModal,
  CookieModal,
  CreatePageModal,
  EditViaModal,
  ExtensionModal,
  PastePagesModal,
  ProxyTestModal,
  ReelsViewerModal,
  ViaReportModal
} from './components/ViaModals'

type PageFilter = 'all' | 'alive' | 'reach' | 'dead' | 'zero'
type PageSort = 'sheet' | 'max_view' | 'oldest' | 'follow'

export default function App(): React.JSX.Element {
  const [profiles, setProfiles] = useState<ChromeProfile[]>([])
  const [fanpages, setFanpages] = useState<FanpageRecord[]>([])
  const [queueItems, setQueueItems] = useState<QueueItem[]>([])
  const [logs, setLogs] = useState<AppLog[]>([])
  const [exchange, setExchange] = useState<ExchangeStatus | null>(null)
  const [runStates, setRunStates] = useState<Record<number, ViaRunState>>({})

  // Selection state
  const [activeViaId, setActiveViaId] = useState<number | null>(null)
  const [checkedViaIds, setCheckedViaIds] = useState<number[]>([])
  const [selectedPageIds, setSelectedPageIds] = useState<number[]>([])

  // Báo Cáo filters
  const [pageFilter, setPageFilter] = useState<PageFilter>('all')
  const [pageSort, setPageSort] = useState<PageSort>('sheet')
  const [pageQuery, setPageQuery] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)

  // Modals
  const [editViaOpen, setEditViaOpen] = useState(false)
  const [editingVia, setEditingVia] = useState<ChromeProfile | null>(null)
  const [cookieVia, setCookieVia] = useState<ChromeProfile | null>(null)
  const [extVia, setExtVia] = useState<ChromeProfile | null>(null)
  const [reportVia, setReportVia] = useState<ChromeProfile | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [createPageOpen, setCreatePageOpen] = useState(false)
  const [blocklistOpen, setBlocklistOpen] = useState(false)
  const [proxyTestOpen, setProxyTestOpen] = useState(false)
  const [reelsModalPage, setReelsModalPage] = useState<FanpageRecord | null>(null)
  const [reelsList, setReelsList] = useState<PageReelRecord[]>([])

  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  const notify = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => setToast((p) => (p?.msg === msg ? null : p)), 4500)
  }, [])

  const refreshAll = useCallback(async () => {
    const [p, f, q, l, ex, rs] = await Promise.all([
      window.api.listProfiles(),
      window.api.listFanpages(true),
      window.api.listQueueItems(),
      window.api.listLogs(300),
      window.api.getExchangeStatus(),
      window.api.getViaRunStates()
    ])
    setProfiles(p)
    setFanpages(f)
    setQueueItems(q)
    setLogs(l)
    setExchange(ex)
    setRunStates(rs)
    setActiveViaId((prev) => {
      if (prev && p.some((x) => x.id === prev)) return prev
      return p[0]?.id ?? null
    })
  }, [])

  useEffect(() => {
    void refreshAll()
    const offVia = window.api.onViaRunStates((states) => {
      setRunStates(states)
      void window.api.listProfiles().then(setProfiles)
      void window.api.listFanpages(true).then(setFanpages)
      void window.api.listLogs(300).then(setLogs)
      void window.api.getExchangeStatus().then(setExchange)
    })
    return () => offVia()
  }, [refreshAll])

  const activeVia = useMemo(
    () => profiles.find((p) => p.id === activeViaId) ?? null,
    [profiles, activeViaId]
  )

  const blockedPages = useMemo(() => fanpages.filter((f) => f.isBlocked), [fanpages])

  // Pages belonging to the active VIA (non-blocked)
  const viaPagesAll = useMemo(() => {
    return fanpages.filter((f) => {
      if (f.isBlocked) return false
      if (!activeViaId) return true
      return f.profileId === activeViaId
    })
  }, [fanpages, activeViaId])

  const filteredPages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase()
    const list = viaPagesAll.filter((fp) => {
      if (pageFilter === 'alive' && fp.pageStatus !== 'alive' && fp.pageStatus !== 'reach') return false
      if (pageFilter === 'reach' && fp.pageStatus !== 'reach') return false
      if (pageFilter === 'dead' && fp.pageStatus !== 'dead' && fp.pageStatus !== 'error') return false
      if (pageFilter === 'zero' && (fp.maxView ?? 0) > 0) return false
      if (!q) return true
      return (
        fp.name.toLowerCase().includes(q) ||
        fp.url.toLowerCase().includes(q) ||
        fp.pageId.includes(q)
      )
    })

    const sorted = [...list]
    if (pageSort === 'sheet') sorted.sort((a, b) => (a.sheetOrder || 999999) - (b.sheetOrder || 999999))
    else if (pageSort === 'max_view') sorted.sort((a, b) => (b.maxView ?? -1) - (a.maxView ?? -1))
    else if (pageSort === 'follow') sorted.sort((a, b) => (b.followerCount ?? -1) - (a.followerCount ?? -1))
    else if (pageSort === 'oldest') {
      sorted.sort((a, b) => {
        const ta = a.lastPostAt ? new Date(a.lastPostAt).getTime() : 0
        const tb = b.lastPostAt ? new Date(b.lastPostAt).getTime() : 0
        return ta - tb
      })
    }
    return sorted
  }, [viaPagesAll, pageFilter, pageSort, pageQuery])

  const pageStatsForVia = (viaId: number) => {
    const list = fanpages.filter((f) => !f.isBlocked && f.profileId === viaId)
    const alive = list.filter((f) => f.pageStatus === 'alive' || f.pageStatus === 'reach' || f.pageStatus === 'unknown').length
    const reach = list.filter((f) => f.pageStatus === 'reach').length
    const dead = list.filter((f) => f.pageStatus === 'dead' || f.pageStatus === 'error').length
    return { total: list.length, alive, reach, dead }
  }

  const anyRunning = Object.values(runStates).some((s) => s.running)
  const activeStepText =
    (activeViaId && runStates[activeViaId]?.step) ||
    Object.values(runStates).find((s) => s.running)?.step ||
    'Sẵn sàng'

  const allFilteredSelected =
    filteredPages.length > 0 && filteredPages.every((fp) => selectedPageIds.includes(fp.id))

  const handleLoadPagesFromSheet = async (): Promise<void> => {
    if (!activeVia) return notify('Hãy tạo/chọn 1 VIA trước.', 'err')
    if (!activeVia.sheetUrl.trim()) {
      setEditingVia(activeVia)
      setEditViaOpen(true)
      return notify(`VIA "${activeVia.name}" chưa gắn Link Google Sheet — hãy nhập ở đây.`, 'err')
    }
    setBusyAction('sheet')
    try {
      const res = await window.api.scanPagesFromSheetUrl({
        sheetUrl: activeVia.sheetUrl.trim(),
        profileId: activeVia.id
      })
      notify(
        `Nạp Sheet: tìm thấy ${res.found} | +${res.added} mới | ${res.updated} cập nhật | Bỏ qua ${res.skippedBlocked} Page chặn.`
      )
      await refreshAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err')
    } finally {
      setBusyAction(null)
    }
  }

  const handleScanPagesFromVia = async (): Promise<void> => {
    if (!activeVia) return notify('Hãy chọn 1 VIA.', 'err')
    setBusyAction('via_scan')
    try {
      const res = await window.api.scanPagesFromProfile(activeVia.id)
      if (res.errors.length > 0) notify(res.errors[0], 'err')
      else
        notify(
          `Quét VIA: tìm thấy ${res.found} | +${res.added} mới | Bỏ qua ${res.skippedBlocked} Page chặn.`
        )
      await refreshAll()
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#131312] text-[#EFECE6]">
      {/* ==================== TOP COMMAND HEADER ==================== */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#33312D] bg-[#191917] px-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src={logoUrl}
            alt="9S FB Studio Poster"
            className="h-9 w-9 shrink-0 rounded-lg border border-[#33312D] object-cover shadow"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-bold tracking-tight text-white">
                9S FB Studio Poster
              </span>
              <Pill tone="copper">v2.0.0</Pill>
            </div>
            <div className="truncate text-[10.5px] text-[#9A968E]">
              Lịch sử đã đăng:{' '}
              <strong className="text-[#EFECE6]">{exchange?.postedHistoryCount ?? 0}</strong>
              {' • '}
              {exchange?.hasContentPack ? (
                <span className="text-[#4DB896]">
                  content-pack.json ({exchange.contentPackCount})
                </span>
              ) : (
                <span>Chưa có content-pack.json</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            className="btn-obs-steel"
            onClick={async () => {
              try {
                const s = await window.api.importStudioPack(activeViaId)
                notify(`Nạp Studio: +${s.imported} bài | Trùng: ${s.skippedDuplicate}`)
                await refreshAll()
              } catch (err) {
                notify(err instanceof Error ? err.message : String(err), 'err')
              }
            }}
          >
            <Upload className="h-3 w-3" /> Nạp Reel Studio
          </button>
          <button
            type="button"
            className="btn-obs"
            onClick={async () => {
              const p = await window.api.pickFile([
                { name: 'JSON / CSV', extensions: ['json', 'csv'] }
              ])
              if (!p) return
              try {
                const s = await window.api.importExchangeFile({ filePath: p, profileId: activeViaId })
                notify(`Nạp file: +${s.imported} bài | Trùng: ${s.skippedDuplicate}`)
                await refreshAll()
              } catch (err) {
                notify(err instanceof Error ? err.message : String(err), 'err')
              }
            }}
          >
            <FileJson className="h-3 w-3" /> Nạp JSON/CSV
          </button>
          <button
            type="button"
            className="btn-obs-sage"
            onClick={async () => {
              const out = await window.api.exportStudioReport()
              notify(`Đã xuất báo cáo về Studio: ${out}`)
              await refreshAll()
            }}
          >
            <Check className="h-3 w-3" /> Xuất báo cáo Studio
          </button>
          <button
            type="button"
            className="btn-obs"
            onClick={async () => {
              const saved = await window.api.downloadReportJson()
              if (saved) notify(`Đã lưu JSON: ${saved}`)
            }}
          >
            <Download className="h-3 w-3" /> Tải JSON
          </button>

          <div className="mx-0.5 h-5 w-px bg-[#33312D]" />

          <button type="button" className="btn-obs" onClick={() => void window.api.openPosterDir()}>
            <FolderOpen className="h-3 w-3" /> Thư mục Poster
          </button>
          <button type="button" className="btn-obs" onClick={() => void window.api.openExchangeDir()}>
            <FolderOpen className="h-3 w-3" /> Trao đổi
          </button>
          <button type="button" className="btn-obs" onClick={() => setProxyTestOpen(true)}>
            <Globe className="h-3 w-3" /> Test Proxy
          </button>
          <button
            type="button"
            className="btn-obs"
            onClick={async () => {
              const r = await window.api.checkUpdate()
              if (r.hasUpdate) {
                notify(`Có bản mới v${r.latestVersion}! Đang mở trang Releases.`)
                await window.api.openUrl(r.releaseUrl)
              } else if (r.error) {
                notify(r.error, 'err')
              } else {
                notify(`Đang dùng bản mới nhất v${r.currentVersion}.`)
              }
            }}
          >
            <RefreshCw className="h-3 w-3" /> Cập nhật
          </button>
        </div>
      </header>

      {/* ==================== 2-PANE MAIN WORKSPACE ==================== */}
      <div className="flex min-h-0 flex-1">
        {/* LEFT RAIL: VERTICAL VIA LIST */}
        <aside className="flex w-[304px] shrink-0 flex-col border-r border-[#33312D] bg-[#191917]">
          <div className="space-y-2 border-b border-[#33312D] bg-[#161614] p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A968E]">
                Danh sách VIA ({profiles.length})
              </span>
              <button
                type="button"
                className="btn-obs-primary"
                onClick={() => {
                  setEditingVia(null)
                  setEditViaOpen(true)
                }}
              >
                <Plus className="h-3 w-3" /> Thêm VIA
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                className="btn-obs-steel"
                onClick={() => {
                  const targets = checkedViaIds.length > 0 ? checkedViaIds : activeViaId ? [activeViaId] : []
                  if (targets.length === 0) return notify('Hãy tích chọn ít nhất 1 VIA.', 'err')
                  void window.api.checkVias(targets)
                  notify(`Đang Check ${targets.length} VIA...`)
                }}
              >
                <Search className="h-3 w-3" /> Check VIA tích
              </button>
              <button
                type="button"
                className="btn-obs-sage"
                onClick={() => {
                  const targets = checkedViaIds.length > 0 ? checkedViaIds : activeViaId ? [activeViaId] : []
                  if (targets.length === 0) return notify('Hãy tích chọn ít nhất 1 VIA.', 'err')
                  void window.api.runSheetVias(targets)
                  notify(`Đang chạy Sheet cho ${targets.length} VIA...`)
                }}
              >
                <Play className="h-3 w-3" /> Chạy Sheet tích
              </button>
              <button type="button" className="btn-obs" onClick={() => void refreshAll()}>
                <RefreshCw className="h-3 w-3" /> Tải lại
              </button>
              <button
                type="button"
                className="btn-obs-brick"
                onClick={() => {
                  void window.api.stopAllVias()
                  notify('Đã gửi lệnh dừng tất cả VIA.')
                }}
              >
                <Square className="h-3 w-3" /> Dừng tất cả
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
            {profiles.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#3A3833] bg-[#201F1D] p-6 text-center text-xs text-[#9A968E]">
                Chưa có VIA nào. Bấm <strong>+ Thêm VIA</strong> để tạo hồ sơ Chrome đầu tiên.
              </div>
            ) : (
              profiles.map((p) => {
                const isActive = p.id === activeViaId
                const isChecked = checkedViaIds.includes(p.id)
                const stats = pageStatsForVia(p.id)
                const rs = runStates[p.id]
                const done = rs?.running ? rs.done : p.lastRunTotal
                const total = rs?.running ? rs.total : p.lastRunTotal
                const ok = rs?.running ? rs.ok : p.lastRunOk
                const warn = rs?.running ? rs.warn : p.lastRunWarn
                const fail = rs?.running ? rs.fail : p.lastRunFail
                const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0

                const pillTone =
                  rs?.checkpoint || p.status === 'checkpoint'
                    ? 'amber'
                    : rs?.running
                      ? 'steel'
                      : p.loginState === 'logged_in'
                        ? 'sage'
                        : 'amber'
                const pillLabel =
                  rs?.checkpoint || p.status === 'checkpoint'
                    ? 'Cần xác minh'
                    : rs?.running
                      ? rs.mode === 'check'
                        ? 'Đang Check'
                        : 'Đang chạy'
                      : p.loginState === 'logged_in'
                        ? '● Chrome OK'
                        : 'Chưa login'

                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      setActiveViaId(p.id)
                      setSelectedPageIds([])
                    }}
                    className={cn(
                      'cursor-pointer space-y-2 rounded-xl border-[1.5px] p-2.5 transition',
                      isActive
                        ? 'border-[#DE6B3F] bg-[#241F1C] shadow-[0_0_0_1px_rgba(222,107,63,0.2)]'
                        : 'border-[#33312D] bg-[#201F1D] hover:border-[#4A4640]'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-[13px] text-white">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() =>
                            setCheckedViaIds((prev) =>
                              prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                            )
                          }
                          aria-label={`Chọn VIA ${p.name}`}
                        />
                        <span className="truncate">{p.name}</span>
                      </div>
                      <Pill tone={pillTone}>{pillLabel}</Pill>
                    </div>

                    <div className="text-[10.5px] leading-relaxed text-[#9A968E]">
                      Page: <strong className="text-[#EFECE6]">{stats.total}</strong> • Nghỉ{' '}
                      <strong className="text-[#EFECE6]">{p.delaySeconds}s</strong> • Cách{' '}
                      <strong className="text-[#EFECE6]">{p.minCooldownHours}h</strong>
                      <br />
                      Còn: <strong className="text-[#EFECE6]">{stats.alive}</strong> •{' '}
                      <span className="text-[#E5A94C]">Reach: {stats.reach}</span> •{' '}
                      <span className="text-[#E06262]">Mất: {stats.dead}</span>
                    </div>

                    {(total > 0 || rs?.running) && (
                      <div className="space-y-1">
                        <div className="h-1.5 overflow-hidden rounded-full bg-[#2D2B27]">
                          <div
                            className="h-full rounded-full bg-[#4DB896] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10.5px] font-semibold">
                          <span className="text-[#9A968E]">
                            Đã chạy: <span className="text-[#EFECE6]">{done}</span>
                          </span>
                          <span>
                            <span className="text-[#4DB896]">{ok}✓</span> ·{' '}
                            <span className="text-[#E5A94C]">{warn}⚠</span> ·{' '}
                            <span className="text-[#E06262]">{fail}✗</span>
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn-obs px-1.5 py-1 text-[10.5px]"
                        onClick={async () => {
                          try {
                            await window.api.openLogin(p.id)
                            notify(`Đã mở Chrome cho "${p.name}".`)
                            await refreshAll()
                          } catch (err) {
                            notify(err instanceof Error ? err.message : String(err), 'err')
                          }
                        }}
                      >
                        <KeyRound className="h-3 w-3" /> Login
                      </button>
                      <button
                        type="button"
                        className="btn-obs-amber px-1.5 py-1 text-[10.5px]"
                        onClick={() => setCookieVia(p)}
                      >
                        <Cookie className="h-3 w-3" /> Cookie
                      </button>
                      <button
                        type="button"
                        className="btn-obs px-1.5 py-1 text-[10.5px]"
                        onClick={() => setExtVia(p)}
                        title={p.extensionDir || 'Chưa gắn Extension'}
                      >
                        <Puzzle className="h-3 w-3" /> Ext
                      </button>
                      <button
                        type="button"
                        className="btn-obs px-1.5 py-1 text-[10.5px]"
                        onClick={() => {
                          setEditingVia(p)
                          setEditViaOpen(true)
                        }}
                      >
                        <Pencil className="h-3 w-3" /> Sửa
                      </button>
                      <button
                        type="button"
                        className="btn-obs-steel px-1.5 py-1 text-[10.5px]"
                        onClick={() => {
                          void window.api.checkVias([p.id])
                          notify(`Đang Check Page của "${p.name}"...`)
                        }}
                      >
                        <Search className="h-3 w-3" /> Check
                      </button>
                      <button
                        type="button"
                        className="btn-obs-sage px-1.5 py-1 text-[10.5px]"
                        onClick={() => setReportVia(p)}
                      >
                        <TrendingUp className="h-3 w-3" /> Báo cáo
                      </button>
                    </div>

                    <div
                      className="flex items-center gap-1 border-t border-dashed border-[#33312D] pt-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {rs?.running ? (
                        <button
                          type="button"
                          className="btn-obs-brick flex-1 py-1 text-[11px]"
                          onClick={() => void window.api.stopVia(p.id)}
                        >
                          <Square className="h-3 w-3" /> Dừng
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={cn(
                            'flex-1 py-1 text-[11px]',
                            isActive ? 'btn-obs-primary' : 'btn-obs-sage'
                          )}
                          onClick={() => {
                            void window.api.runSheetVias([p.id])
                            notify(`Đang chạy Sheet cho "${p.name}"...`)
                          }}
                        >
                          <Play className="h-3 w-3" /> Chạy Sheet
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-obs px-2 py-1 text-[11px]"
                        title="Mở Google Sheet của VIA"
                        onClick={() => {
                          if (!p.sheetUrl) return notify('VIA này chưa gắn Link Google Sheet.', 'err')
                          void window.api.openUrl(p.sheetUrl)
                        }}
                      >
                        <ExternalLink className="h-3 w-3" /> Mở
                      </button>
                      <button
                        type="button"
                        className="btn-obs-brick px-2 py-1 text-[11px]"
                        title="Xóa VIA"
                        onClick={async () => {
                          await window.api.deleteProfile(p.id)
                          notify(`Đã xóa VIA "${p.name}".`)
                          await refreshAll()
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </aside>

        {/* MAIN FULL-WIDTH PANE: BÁO CÁO (No right Video pane, No TB column!) */}
        <section className="flex min-w-0 flex-1 flex-col bg-[#131312]">
          <div className="space-y-2.5 border-b border-[#33312D] bg-[#181816] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h1 className="text-[15px] font-bold text-white">Báo Cáo</h1>
                {activeVia && <Pill tone="copper">{activeVia.name}</Pill>}
                <Pill tone="steel">{viaPagesAll.length} Page</Pill>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9A968E]">
                <span>
                  Hiển thị: <strong className="text-[#EFECE6]">{filteredPages.length}/{viaPagesAll.length}</strong>
                </span>
                <span>
                  • Đã chọn: <strong className="text-[#EFECE6]">{selectedPageIds.length}</strong>
                </span>
                <span className="text-[#4DB896]">
                  • Còn: {viaPagesAll.filter((f) => f.pageStatus !== 'dead' && f.pageStatus !== 'error').length}
                </span>
                <span className="text-[#E5A94C]">
                  • Reach: {viaPagesAll.filter((f) => f.pageStatus === 'reach').length}
                </span>
                <span className="text-[#E06262]">
                  • Đang chặn: {blockedPages.length}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busyAction !== null}
                className="btn-obs-steel"
                onClick={() => void handleLoadPagesFromSheet()}
              >
                <FileSpreadsheet className="h-3 w-3" /> Nạp Page từ Sheet
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                className="btn-obs-sage"
                onClick={() => void handleScanPagesFromVia()}
              >
                <Search className="h-3 w-3" /> Nạp Page từ VIA
              </button>
              <button type="button" className="btn-obs" onClick={() => setPasteOpen(true)}>
                Dán list Page
              </button>
              <button type="button" className="btn-obs-primary" onClick={() => setCreatePageOpen(true)}>
                <Plus className="h-3 w-3" /> Tạo Page
              </button>
              <button
                type="button"
                className="btn-obs-amber"
                onClick={async () => {
                  const n = await window.api.deleteDeadOrZeroPages(activeViaId)
                  notify(`Đã xóa ${n} Page Mất / 0 view.`)
                  await refreshAll()
                }}
              >
                Xóa Mất/0v
              </button>
              <button type="button" className="btn-obs-brick" onClick={() => setBlocklistOpen(true)}>
                <Ban className="h-3 w-3" /> Chặn ({blockedPages.length})
              </button>
              {selectedPageIds.length > 0 && (
                <button
                  type="button"
                  className="btn-obs-brick"
                  onClick={async () => {
                    const n = await window.api.deleteFanpages(selectedPageIds)
                    setSelectedPageIds([])
                    notify(`Đã xóa ${n} Page đã tích.`)
                    await refreshAll()
                  }}
                >
                  <Trash2 className="h-3 w-3" /> Xóa đã tích ({selectedPageIds.length})
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={pageFilter}
                onChange={(e) => setPageFilter(e.target.value as PageFilter)}
                className="input-obs py-1 text-[11.5px]"
              >
                <option value="all">Tất cả Page</option>
                <option value="alive">Còn hoạt động</option>
                <option value="reach">Reach (≥200 view)</option>
                <option value="dead">Mất / Lỗi</option>
                <option value="zero">0 view</option>
              </select>
              <select
                value={pageSort}
                onChange={(e) => setPageSort(e.target.value as PageSort)}
                className="input-obs py-1 text-[11.5px]"
              >
                <option value="sheet">Thứ tự Sheet</option>
                <option value="max_view">Max View ↓</option>
                <option value="oldest">Cuối cũ nhất</option>
                <option value="follow">Follow ↓</option>
              </select>
              <input
                type="search"
                value={pageQuery}
                onChange={(e) => setPageQuery(e.target.value)}
                placeholder="Tìm tên Page, URL hoặc Page ID..."
                className="input-obs min-w-[200px] flex-1 py-1 text-[11.5px]"
              />
              <button
                type="button"
                className="btn-obs"
                onClick={() => setSelectedPageIds(filteredPages.map((p) => p.id))}
              >
                ✓ Hết (lọc)
              </button>
              <button type="button" className="btn-obs" onClick={() => setSelectedPageIds([])}>
                Bỏ (lọc)
              </button>
            </div>
          </div>

          {/* Sticky High-Density Báo Cáo Table (NO TB Column!) */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Bảng Báo Cáo Fanpages"
            className="table-wrapper flex-1"
          >
            <table className="w-full min-w-[780px] border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-[#1D1C1A] text-[10.5px] font-bold uppercase tracking-wider text-[#9A968E]">
                  <th className="w-9 border-b border-[#33312D] px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={() =>
                        setSelectedPageIds(
                          allFilteredSelected ? [] : filteredPages.map((p) => p.id)
                        )
                      }
                      aria-label="Chọn tất cả Page"
                    />
                  </th>
                  <th className="border-b border-[#33312D] px-3 py-2.5">Page</th>
                  <th className="border-b border-[#33312D] px-3 py-2.5">Follow</th>
                  <th className="border-b border-[#33312D] px-3 py-2.5">3 bài gần</th>
                  <th className="border-b border-[#33312D] px-3 py-2.5">Max view / Tăng mạnh</th>
                  <th className="border-b border-[#33312D] px-3 py-2.5">Cuối</th>
                  <th className="border-b border-[#33312D] px-3 py-2.5">TT</th>
                  <th className="border-b border-[#33312D] px-3 py-2.5 text-right">Video / Chặn</th>
                </tr>
              </thead>
              <tbody>
                {filteredPages.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-14 text-center text-[#9A968E]">
                      Chưa có Fanpage nào cho VIA này. Hãy bấm <strong>Nạp Page từ Sheet</strong>,{' '}
                      <strong>Nạp Page từ VIA</strong>, <strong>Dán list Page</strong> hoặc{' '}
                      <strong>+ Tạo Page</strong>.
                    </td>
                  </tr>
                ) : (
                  filteredPages.map((fp) => {
                    const checked = selectedPageIds.includes(fp.id)
                    const statusTone =
                      fp.pageStatus === 'dead' || fp.pageStatus === 'error'
                        ? 'brick'
                        : fp.pageStatus === 'reach'
                          ? 'amber'
                          : 'sage'
                    const statusLabel =
                      fp.pageStatus === 'dead'
                        ? 'Mất'
                        : fp.pageStatus === 'error'
                          ? 'Lỗi'
                          : fp.pageStatus === 'reach'
                            ? 'Reach'
                            : 'Còn'

                    return (
                      <tr key={fp.id} className="hover:bg-[#1B1A18]">
                        <td className="border-b border-[#242320] px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedPageIds((prev) =>
                                prev.includes(fp.id) ? prev.filter((x) => x !== fp.id) : [...prev, fp.id]
                              )
                            }
                            aria-label={`Chọn Page ${fp.name}`}
                          />
                        </td>
                        <td className="max-w-[260px] border-b border-[#242320] px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => void window.api.openUrl(fp.url)}
                            className="truncate font-semibold text-[#EFECE6] hover:text-[#F0936E] hover:underline"
                          >
                            {fp.name}
                          </button>
                          <div className="truncate font-mono text-[10.5px] text-[#9A968E]" title={fp.url}>
                            {fp.pageId ? `id=${fp.pageId}` : fp.url.replace(/^https?:\/\/(www\.)?facebook\.com\//i, '')}
                          </div>
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 font-mono text-[#D4CFC6]">
                          {formatNumber(fp.followerCount)}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 font-mono text-[11.5px] text-[#D4CFC6] whitespace-nowrap">
                          {[fp.recentPost1Views, fp.recentPost2Views, fp.recentPost3Views]
                            .map((v) => (v === null ? '—' : formatNumber(v)))
                            .join(' · ')}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 whitespace-nowrap">
                          {fp.maxView !== null || fp.topGrowthPostUrl ? (
                            <div className="inline-flex items-center gap-1.5">
                              <strong className="font-mono text-[#EFECE6]">
                                {formatNumber(fp.topGrowthViews ?? fp.maxView)}
                              </strong>
                              {!fp.topGrowthIsBaseline && fp.topGrowthDelta !== null && fp.topGrowthDelta > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => fp.topGrowthPostUrl && void window.api.openUrl(fp.topGrowthPostUrl)}
                                  title={fp.topGrowthPostTitle || 'Mở bài tăng mạnh nhất'}
                                >
                                  <Pill tone="sage">+{formatNumber(fp.topGrowthDelta)} tăng</Pill>
                                </button>
                              ) : fp.pageStatus === 'reach' ? (
                                <Pill tone="amber">
                                  <Zap className="h-2.5 w-2.5" /> Reach
                                </Pill>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-[#757169]">—</span>
                          )}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 font-semibold text-[#4DB896] whitespace-nowrap">
                          {formatHoursAgo(fp.lastPostAt)}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5">
                          <Pill tone={statusTone}>{statusLabel}</Pill>
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              className="btn-obs"
                              onClick={async () => {
                                const list = await window.api.listReelsByFanpage(fp.id)
                                setReelsList(list)
                                setReelsModalPage(fp)
                              }}
                              title="Xem kho Reels đã quét"
                            >
                              <Film className="h-3 w-3" /> Reels{fp.reelsCountCached > 0 ? ` (${fp.reelsCountCached})` : ''}
                            </button>
                            <button
                              type="button"
                              className="btn-obs-brick"
                              onClick={async () => {
                                await window.api.setFanpageBlocked({
                                  id: fp.id,
                                  blocked: true,
                                  reason: 'Chặn từ Báo Cáo'
                                })
                                notify(`Đã chặn "${fp.name}".`)
                                await refreshAll()
                              }}
                              title="Chặn Page khỏi danh sách đăng & quét"
                            >
                              Chặn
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
        </section>
      </div>

      {/* ==================== FOOTER STATUS BAR ==================== */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-[#33312D] bg-[#191917] px-3.5 text-[11px] text-[#9A968E]">
        <div className="truncate">
          Đang làm việc:{' '}
          <strong className="text-[#F0936E]">{activeVia?.name || 'Chưa chọn VIA'}</strong>
          {' • '}
          <span className={anyRunning ? 'text-[#4DB896]' : ''}>{activeStepText}</span>
        </div>
        <div className="hidden shrink-0 truncate font-mono text-[10px] sm:block">
          {exchange?.exchangeDir || ''}
        </div>
      </footer>

      {/* ==================== MODALS ==================== */}
      <EditViaModal
        open={editViaOpen}
        profile={editingVia}
        onClose={() => setEditViaOpen(false)}
        onSaved={refreshAll}
        onDeleted={refreshAll}
        onNotify={notify}
      />
      <CookieModal
        profile={cookieVia}
        onClose={() => setCookieVia(null)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <ExtensionModal
        profile={extVia}
        onClose={() => setExtVia(null)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <PastePagesModal
        open={pasteOpen}
        profile={activeVia}
        onClose={() => setPasteOpen(false)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <CreatePageModal
        open={createPageOpen}
        profile={activeVia}
        onClose={() => setCreatePageOpen(false)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <BlocklistModal
        open={blocklistOpen}
        blockedPages={blockedPages}
        onClose={() => setBlocklistOpen(false)}
        onRefresh={refreshAll}
        onNotify={notify}
      />
      <ReelsViewerModal
        fanpage={reelsModalPage}
        reels={reelsList}
        onClose={() => setReelsModalPage(null)}
      />
      <ViaReportModal
        profile={reportVia}
        logs={logs}
        queueItems={queueItems}
        onClose={() => setReportVia(null)}
        onRefresh={refreshAll}
        onNotify={notify}
      />
      <ProxyTestModal
        open={proxyTestOpen}
        profiles={profiles}
        onClose={() => setProxyTestOpen(false)}
        onRefresh={refreshAll}
        onNotify={notify}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={cn(
            'fixed bottom-9 right-4 z-50 max-w-md rounded-lg border px-3.5 py-2 text-xs font-medium shadow-xl',
            toast.type === 'err'
              ? 'border-[#5A2B2B] bg-[#361C1C] text-[#F5B0B0]'
              : 'border-[#265043] bg-[#173028] text-[#8DE0C3]'
          )}
        >
          {toast.msg}
        </div>
      )}
    </div>
  )
}
