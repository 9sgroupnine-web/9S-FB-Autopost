import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  Check,
  Cookie,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  Film,
  Flame,
  FolderOpen,
  Globe,
  KeyRound,
  Pencil,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
  TrendingUp,
  Upload,
  Zap
} from 'lucide-react'
import logoUrl from './assets/logo.png'
import {
  initApiBase,
  posterApi,
  type BlockedPageEntry,
  type ExchangeInfo,
  type FbLogEntry,
  type PosterAccount,
  type PosterPageRow
} from './posterApi'
import { cn, formatNumber, Pill } from './components/ui/shared'
import {
  BlocklistModal,
  CookieModal,
  EditViaModal,
  PastePagesModal,
  ProxyTestModal,
  ReelsViewerModal,
  ViaReportModal
} from './components/ViaModals'
import { UpdateModal } from './components/UpdateModal'
import type { UpdaterStatus } from '../../preload/index.d'

type PageFilter = 'all' | 'alive' | 'view_only' | 'viral' | 'reach' | 'dead' | 'zero'
type PageSort = 'sheet' | 'max_view' | 'followers' | 'oldest'

const VIRAL_VIEW_THRESHOLD = 100_000

function normalizeKey(u: string): string {
  const s = (u || '').trim().toLowerCase()
  if (!s) return ''
  try {
    const parsed = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
    if (/\/profile\.php$/i.test(parsed.pathname)) {
      const id = (parsed.searchParams.get('id') || '').replace(/\D/g, '')
      if (id) return `id:${id}`
    }
    const host = parsed.hostname.replace(/^(www\.|m\.|mbasic\.|web\.)/i, '')
    const pathClean = parsed.pathname.replace(/\/(reels|videos|photos|about|posts)\/?$/i, '').replace(/\/+$/, '')
    return `${host}${pathClean}`
  } catch {
    return s
      .replace(/^https?:\/\/(www\.|m\.|mbasic\.|web\.)?/, 'https://')
      .replace(/[?&](fbclid|mibextid|__cft__[^=]*|__tn__)=[^&]*/g, '')
      .replace(/\/+$/, '')
  }
}

function isDeadStatus(status: string): boolean {
  const s = (status || '').toLowerCase()
  return s === 'missing' || s === 'error' || s === 'dead'
}

function isViewOnlyStatus(status: string): boolean {
  return (status || '').toLowerCase() === 'view_only'
}

function isViralPage(p: PosterPageRow): boolean {
  return (p.maxViews || 0) > VIRAL_VIEW_THRESHOLD
}

function isReachPage(p: PosterPageRow): boolean {
  return (p.status || '').toLowerCase() === 'hot' || (p.maxViews || 0) >= 150
}

function formatLastHours(h: number | null): string {
  if (h === null || h === undefined || !Number.isFinite(h)) return '—'
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}p`
  if (h < 72) return `${h.toFixed(1)}h`
  return `${Math.round(h / 24)}d`
}

export default function App(): React.JSX.Element {
  const [accounts, setAccounts] = useState<PosterAccount[]>([])
  const [pages, setPages] = useState<PosterPageRow[]>([])
  const [blocked, setBlocked] = useState<BlockedPageEntry[]>([])
  const [exchange, setExchange] = useState<ExchangeInfo | null>(null)
  const [liveLogs, setLiveLogs] = useState<FbLogEntry[]>([])
  const [serverReady, setServerReady] = useState(false)

  const [activeViaName, setActiveViaName] = useState<string>('')
  const [checkedViaNames, setCheckedViaNames] = useState<string[]>([])
  const [selectedPageUrls, setSelectedPageUrls] = useState<string[]>([])

  const [pageFilter, setPageFilter] = useState<PageFilter>('all')
  const [pageSort, setPageSort] = useState<PageSort>('sheet')
  const [pageQuery, setPageQuery] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)

  const activeViaRef = useRef<string>('')
  const lastCheckSigRef = useRef<string>('')
  const blockedKeysRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    activeViaRef.current = activeViaName
  }, [activeViaName])

  useEffect(() => {
    blockedKeysRef.current = new Set(blocked.map((b) => normalizeKey(b.pageUrl)))
  }, [blocked])

  // Modals
  const [editViaOpen, setEditViaOpen] = useState(false)
  const [editingVia, setEditingVia] = useState<PosterAccount | null>(null)
  const [cookieVia, setCookieVia] = useState<PosterAccount | null>(null)
  const [reportVia, setReportVia] = useState<PosterAccount | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [blocklistOpen, setBlocklistOpen] = useState(false)
  const [proxyTestOpen, setProxyTestOpen] = useState(false)
  const [reelsPage, setReelsPage] = useState<PosterPageRow | null>(null)
  const [updateOpen, setUpdateOpen] = useState(false)
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus>({
    phase: 'idle',
    currentVersion: '3.0.10',
    availableVersion: null,
    releaseNotes: null,
    releaseDate: null,
    releaseUrl: 'https://github.com/9sgroupnine-web/9S-FB-Autopost/releases',
    percent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    bytesPerSecond: 0,
    error: null,
    autoInstallAfterDownload: true
  })

  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  const notify = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => setToast((p) => (p?.msg === msg ? null : p)), 4500)
  }, [])

  useEffect(() => {
    let disposed = false
    let prevPhase: UpdaterStatus['phase'] = 'idle'
    if (!window.desktop?.getUpdaterStatus) return
    void window.desktop
      .getUpdaterStatus()
      .then((st) => {
        if (!disposed && st) {
          prevPhase = st.phase
          setUpdaterStatus(st)
        }
      })
      .catch(() => {})
    const unsubscribe = window.desktop.onUpdaterStatusChanged((st) => {
      if (disposed || !st) return
      setUpdaterStatus(st)
      if (st.phase === 'available' && prevPhase !== 'available' && st.availableVersion) {
        notify(`Có bản cập nhật mới v${st.availableVersion} — bấm "Có v${st.availableVersion}" ở góc phải để cập nhật trực tiếp!`)
      }
      prevPhase = st.phase
    })
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [notify])

  const loadPagesForVia = useCallback(async (viaName: string) => {
    if (!viaName) {
      setPages([])
      return
    }
    try {
      const [pagesRes, checkRes] = await Promise.all([
        posterApi.getAccountPages(viaName).catch(() => ({ name: viaName, pages: [] as PosterPageRow[] })),
        posterApi.getPageCheck(viaName).catch(() => ({ exists: false, results: [] }))
      ])

      const blockedSet = blockedKeysRef.current
      const checkByUrl = new Map<string, (typeof checkRes.results)[number]>()
      for (const r of checkRes.results || []) {
        if (!r?.pageUrl) continue
        checkByUrl.set(normalizeKey(r.pageUrl), r)
      }

      const seen = new Set<string>()
      const merged: PosterPageRow[] = []

      for (const p of pagesRes.pages || []) {
        const key = normalizeKey(p.pageUrl)
        if (!key || blockedSet.has(key) || seen.has(key)) continue
        seen.add(key)
        const c = checkByUrl.get(key)
        merged.push({
          ...p,
          pageName: c?.pageName || p.pageName || '',
          status: c?.status || p.status || '',
          note: c?.note || p.note || '',
          followers: c?.followers ?? p.followers ?? null,
          followersLabel: c?.followersLabel || p.followersLabel || '',
          recentLabels: c?.recentLabels?.length ? c.recentLabels : p.recentLabels || [],
          maxViews: c?.maxViews ?? p.maxViews ?? 0,
          avgViews: c?.avgViews ?? p.avgViews ?? null,
          lastPostHoursAgo: c?.lastPostHoursAgo ?? p.lastPostHoursAgo ?? null
        })
      }

      // Only show page_check.json-only entries when no saved page list exists yet (e.g. checked straight from Sheet).
      // Once a VIA has a saved page list (from Sheet/VIA/paste), NEVER resurrect stale/deleted pages from old page_check.json!
      if ((pagesRes.pages || []).length === 0) {
        for (const r of checkRes.results || []) {
          const key = normalizeKey(r.pageUrl)
          if (!key || blockedSet.has(key) || seen.has(key)) continue
          seen.add(key)
          merged.push({
            id: r.id || '',
            pageUrl: r.pageUrl,
            label: r.pageName || '',
            pageName: r.pageName || '',
            status: r.status || '',
            note: r.note || '',
            followers: r.followers ?? null,
            followersLabel: r.followersLabel || '',
            recentLabels: r.recentLabels || [],
            maxViews: r.maxViews ?? 0,
            avgViews: r.avgViews ?? null,
            lastPostHoursAgo: r.lastPostHoursAgo ?? null
          })
        }
      }

      setPages(merged)
    } catch {
      setPages([])
    }
  }, [])

  const refreshAll = useCallback(async () => {
    try {
      const [accRes, blkRes, exRes] = await Promise.all([
        posterApi.listAccounts(),
        posterApi.getBlockedPages(),
        posterApi.getExchangeInfo().catch(() => null)
      ])
      setServerReady(true)
      const list = accRes.accounts || []
      const blkList = blkRes.blocked || []
      blockedKeysRef.current = new Set(blkList.map((b) => normalizeKey(b.pageUrl)))
      setAccounts(list)
      setBlocked(blkList)
      if (exRes) setExchange(exRes)

      const nextActive =
        activeViaName && list.some((a) => a.name === activeViaName)
          ? activeViaName
          : list[0]?.name || ''
      activeViaRef.current = nextActive
      setActiveViaName(nextActive)
      if (nextActive) await loadPagesForVia(nextActive)
      else setPages([])
    } catch {
      setServerReady(false)
    }
  }, [activeViaName, loadPagesForVia])

  useEffect(() => {
    let cleanupSse: (() => void) | undefined
    void (async () => {
      await initApiBase()
      await refreshAll()
      cleanupSse = posterApi.subscribeEvents({
        onStatus: (data) => {
          setServerReady(true)
          if (Array.isArray(data.accounts)) {
            setAccounts(data.accounts)
            const curName = activeViaRef.current
            const curAcc = data.accounts.find((a) => a.name === curName)
            if (curAcc) {
              const s = curAcc.pageCheckSummary
              const sig = `${curName}|${curAcc.running}|${s?.checked ?? 0}|${s?.admin ?? 0}|${s?.hot ?? 0}|${s?.viewOnly ?? 0}|${s?.missing ?? 0}|${s?.error ?? 0}|${curAcc.savedPagesCount}`
              if (curAcc.running || sig !== lastCheckSigRef.current) {
                lastCheckSigRef.current = sig
                void loadPagesForVia(curName)
              }
            }
          }
          if (typeof data.blockedPagesCount === 'number') {
            void posterApi
              .getBlockedPages()
              .then((b) => {
                const blkList = b.blocked || []
                blockedKeysRef.current = new Set(blkList.map((x) => normalizeKey(x.pageUrl)))
                setBlocked(blkList)
              })
              .catch(() => {})
          }
        },
        onLog: (entry) => {
          setLiveLogs((prev) => [...prev.slice(-300), entry])
          if (
            activeViaRef.current &&
            entry.name === activeViaRef.current &&
            /Hoàn tất kiểm tra|Dòng\s+\d+\s+\|/i.test(entry.text)
          ) {
            void loadPagesForVia(activeViaRef.current)
          }
        }
      })
    })()
    return () => {
      cleanupSse?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (activeViaName) {
      setSelectedPageUrls([])
      void loadPagesForVia(activeViaName)
    }
  }, [activeViaName, loadPagesForVia])

  const activeVia = useMemo(
    () => accounts.find((a) => a.name === activeViaName) ?? null,
    [accounts, activeViaName]
  )

  const filteredPages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase()
    const list = pages.filter((p) => {
      if (pageFilter === 'alive' && (!p.status || isDeadStatus(p.status) || isViewOnlyStatus(p.status))) return false
      if (pageFilter === 'view_only' && !isViewOnlyStatus(p.status)) return false
      if (pageFilter === 'viral' && !isViralPage(p)) return false
      if (pageFilter === 'reach' && !isReachPage(p)) return false
      if (pageFilter === 'dead' && !isDeadStatus(p.status)) return false
      if (pageFilter === 'zero' && (p.maxViews || 0) > 0) return false
      if (!q) return true
      return (
        (p.pageName || '').toLowerCase().includes(q) ||
        (p.label || '').toLowerCase().includes(q) ||
        (p.pageUrl || '').toLowerCase().includes(q) ||
        (p.id || '').toLowerCase().includes(q)
      )
    })

    const out = [...list]
    if (pageSort === 'max_view') out.sort((a, b) => (b.maxViews || 0) - (a.maxViews || 0))
    else if (pageSort === 'followers') out.sort((a, b) => (b.followers ?? -1) - (a.followers ?? -1))
    else if (pageSort === 'oldest') {
      out.sort((a, b) => (b.lastPostHoursAgo ?? -1) - (a.lastPostHoursAgo ?? -1))
    }
    return out
  }, [pages, pageFilter, pageSort, pageQuery])

  const allFilteredChecked =
    filteredPages.length > 0 && filteredPages.every((p) => selectedPageUrls.includes(p.pageUrl))

  const viralCount = useMemo(() => pages.filter(isViralPage).length, [pages])
  const reachCount = useMemo(() => pages.filter(isReachPage).length, [pages])
  const viewOnlyCount = useMemo(() => pages.filter((p) => isViewOnlyStatus(p.status)).length, [pages])
  const aliveCount = useMemo(
    () => pages.filter((p) => p.status && !isDeadStatus(p.status) && !isViewOnlyStatus(p.status)).length,
    [pages]
  )
  const anyRunning = accounts.some((a) => a.running)
  const latestLog = liveLogs[liveLogs.length - 1]

  const handleDeleteSelectedPages = async (): Promise<void> => {
    if (!activeVia || selectedPageUrls.length === 0) return
    const dropSet = new Set(selectedPageUrls)
    const keep = pages.filter((p) => !dropSet.has(p.pageUrl))
    await posterApi.saveAccountPages(
      activeVia.name,
      keep.map((p) => ({ id: p.id, pageUrl: p.pageUrl, label: p.label }))
    )
    setSelectedPageUrls([])
    notify(`Đã xóa ${dropSet.size} Page khỏi "${activeVia.name}".`)
    await refreshAll()
  }

  const handleDeleteDeadOrZero = async (): Promise<void> => {
    if (!activeVia) return
    const bad = pages.filter((p) => isDeadStatus(p.status) || (p.status && (p.maxViews || 0) === 0))
    if (bad.length === 0) return notify('Không có Page Mất/Lỗi hoặc 0 view nào.')
    const badSet = new Set(bad.map((b) => b.pageUrl))
    const keep = pages.filter((p) => !badSet.has(p.pageUrl))
    await posterApi.saveAccountPages(
      activeVia.name,
      keep.map((p) => ({ id: p.id, pageUrl: p.pageUrl, label: p.label }))
    )
    await posterApi.addBlockedPages(
      bad.map((b) => ({ pageUrl: b.pageUrl, name: b.pageName || b.label })),
      'Xóa Mất/0v'
    )
    notify(`Đã xóa & chặn ${bad.length} Page Mất/0 view.`)
    await refreshAll()
  }

  const handleBlockSingle = async (pg: PosterPageRow): Promise<void> => {
    if (!activeVia) return
    await posterApi.addBlockedPages(
      [{ pageUrl: pg.pageUrl, name: pg.pageName || pg.label }],
      'Chặn từ Báo Cáo'
    )
    const keep = pages.filter((p) => p.pageUrl !== pg.pageUrl)
    await posterApi.saveAccountPages(
      activeVia.name,
      keep.map((p) => ({ id: p.id, pageUrl: p.pageUrl, label: p.label }))
    )
    notify(`Đã chặn "${pg.pageName || pg.label || pg.pageUrl}".`)
    await refreshAll()
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#131312] text-[#EFECE6]">
      {/* ==================== TOP HEADER ==================== */}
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
              <Pill tone="copper">v{updaterStatus.currentVersion || '3.0.10'}</Pill>
              <Pill tone={serverReady ? 'sage' : 'brick'}>
                {serverReady ? '● Core Ready' : '○ Connecting...'}
              </Pill>
            </div>
            <div className="truncate text-[10.5px] text-[#9A968E]">
              Lịch sử đã đăng:{' '}
              <strong className="text-[#EFECE6]">{exchange?.localHistoryCount ?? 0}</strong>
              {' • '}
              {exchange?.contentPackExists ? (
                <span className="text-[#4DB896]">content-pack.json ({exchange.contentPackCount ?? 0})</span>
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
                const r = await posterApi.importPack({})
                notify(`Đã nạp gói từ Reel Studio (${r.contents?.length ?? 0} video).`)
                await refreshAll()
              } catch (e) {
                notify(e instanceof Error ? e.message : String(e), 'err')
              }
            }}
          >
            <Upload className="h-3 w-3" /> Nạp Reel Studio
          </button>
          <button
            type="button"
            className="btn-obs"
            onClick={async () => {
              const p = await window.desktop?.pickFile([
                { name: 'JSON / CSV', extensions: ['json', 'csv'] }
              ])
              if (!p) return
              try {
                const r = await posterApi.importPack({ filePath: p })
                notify(`Đã nạp file JSON/CSV (${r.contents?.length ?? 0} video).`)
                await refreshAll()
              } catch (e) {
                notify(e instanceof Error ? e.message : String(e), 'err')
              }
            }}
          >
            <FileJson className="h-3 w-3" /> Nạp JSON/CSV
          </button>
          <button
            type="button"
            className="btn-obs-sage"
            onClick={async () => {
              try {
                const r = await posterApi.exportReport()
                notify(`Đã xuất báo cáo về Studio: ${r.postedReportFile || r.file || 'OK'}`)
              } catch (e) {
                notify(e instanceof Error ? e.message : String(e), 'err')
              }
            }}
          >
            <Check className="h-3 w-3" /> Xuất báo cáo Studio
          </button>
          <button
            type="button"
            className="btn-obs"
            onClick={async () => {
              try {
                const content = await posterApi.downloadReportRaw()
                const saved = await window.desktop.saveJson({
                  defaultName: `9s-fb-report-${new Date().toISOString().slice(0, 10)}.json`,
                  content
                })
                if (saved) notify(`Đã lưu JSON: ${saved}`)
              } catch (e) {
                notify(e instanceof Error ? e.message : String(e), 'err')
              }
            }}
          >
            <Download className="h-3 w-3" /> Tải JSON
          </button>

          <div className="mx-0.5 h-5 w-px bg-[#33312D]" />

          <button type="button" className="btn-obs" onClick={() => void posterApi.openFolder('poster')}>
            <FolderOpen className="h-3 w-3" /> Thư mục Poster
          </button>
          <button type="button" className="btn-obs" onClick={() => void posterApi.openFolder('exchange')}>
            <FolderOpen className="h-3 w-3" /> Trao đổi
          </button>
          <button type="button" className="btn-obs" onClick={() => setProxyTestOpen(true)}>
            <Globe className="h-3 w-3" /> Test Proxy
          </button>
          <button
            type="button"
            className={
              updaterStatus.phase === 'available'
                ? 'btn-obs-primary'
                : updaterStatus.phase === 'downloaded'
                  ? 'btn-obs-sage'
                  : updaterStatus.phase === 'downloading' || updaterStatus.phase === 'checking'
                    ? 'btn-obs-steel'
                    : 'btn-obs'
            }
            onClick={() => {
              setUpdateOpen(true)
              if (
                updaterStatus.phase === 'idle' ||
                updaterStatus.phase === 'not-available' ||
                updaterStatus.phase === 'error'
              ) {
                void window.desktop?.checkForUpdate()
              }
            }}
          >
            {updaterStatus.phase === 'checking' ? (
              <>
                <RefreshCw className="h-3 w-3 animate-spin" /> Đang kiểm tra
              </>
            ) : updaterStatus.phase === 'available' ? (
              <>
                <Download className="h-3 w-3" /> Có v{updaterStatus.availableVersion}
              </>
            ) : updaterStatus.phase === 'downloading' ? (
              <>
                <Download className="h-3 w-3" /> Tải {Math.round(updaterStatus.percent || 0)}%
              </>
            ) : updaterStatus.phase === 'downloaded' ? (
              <>
                <RefreshCw className="h-3 w-3" /> Cài v{updaterStatus.availableVersion}
              </>
            ) : (
              <>
                <RefreshCw className="h-3 w-3" /> Cập nhật
              </>
            )}
          </button>
        </div>
      </header>

      {/* ==================== 2-PANE MAIN WORKSPACE ==================== */}
      <div className="flex min-h-0 flex-1">
        {/* LEFT RAIL: VERTICAL VIA LIST */}
        <aside className="flex w-[308px] shrink-0 flex-col border-r border-[#33312D] bg-[#191917]">
          <div className="space-y-2 border-b border-[#33312D] bg-[#161614] p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A968E]">
                Danh sách VIA ({accounts.length})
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
                onClick={async () => {
                  const targets =
                    checkedViaNames.length > 0 ? checkedViaNames : activeViaName ? [activeViaName] : []
                  if (targets.length === 0) return notify('Hãy tích chọn ít nhất 1 VIA.', 'err')
                  for (const n of targets) {
                    await posterApi.runAccountAction(n, 'check-pages').catch((e) =>
                      notify(`${n}: ${e.message}`, 'err')
                    )
                  }
                  notify(`Đã gửi lệnh Check cho ${targets.length} VIA.`)
                }}
              >
                <Search className="h-3 w-3" /> Check VIA tích
              </button>
              <button
                type="button"
                className="btn-obs-sage"
                onClick={async () => {
                  const targets =
                    checkedViaNames.length > 0 ? checkedViaNames : activeViaName ? [activeViaName] : []
                  if (targets.length === 0) return notify('Hãy tích chọn ít nhất 1 VIA.', 'err')
                  try {
                    const r = await posterApi.runAllSheets(targets)
                    notify(`Đã chạy Sheet: ${r.started.length} VIA (bỏ qua: ${r.skipped.length}).`)
                  } catch (e) {
                    notify(e instanceof Error ? e.message : String(e), 'err')
                  }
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
                onClick={async () => {
                  await posterApi.stopAll()
                  notify('Đã gửi lệnh dừng tất cả VIA.')
                }}
              >
                <Square className="h-3 w-3" /> Dừng tất cả
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
            {accounts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#3A3833] bg-[#201F1D] p-6 text-center text-xs text-[#9A968E]">
                Chưa có VIA nào. Bấm <strong>+ Thêm VIA</strong> để tạo nick Facebook đầu tiên.
              </div>
            ) : (
              accounts.map((acc) => {
                const isActive = acc.name === activeViaName
                const isChecked = checkedViaNames.includes(acc.name)
                const pc = acc.pageCheckSummary
                const prog = acc.sheetProgress
                const pct = prog.total > 0 ? Math.min(100, Math.round((prog.done / prog.total) * 100)) : 0

                const pillTone = acc.running
                  ? 'steel'
                  : acc.hasProfile
                    ? 'sage'
                    : 'amber'
                const pillLabel = acc.running
                  ? acc.runMode || 'Đang chạy'
                  : acc.hasProfile
                    ? '● Chrome OK'
                    : 'Chưa login'

                return (
                  <div
                    key={acc.name}
                    onClick={() => setActiveViaName(acc.name)}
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
                            setCheckedViaNames((prev) =>
                              prev.includes(acc.name)
                                ? prev.filter((x) => x !== acc.name)
                                : [...prev, acc.name]
                            )
                          }
                          aria-label={`Chọn VIA ${acc.name}`}
                        />
                        <span className="truncate">{acc.name}</span>
                        {acc.hasMeoExt && (
                          <span className="rounded bg-[#173028] px-1 py-0.5 text-[9px] font-semibold text-[#4DB896]">
                            Meo
                          </span>
                        )}
                      </div>
                      <Pill tone={pillTone}>{pillLabel}</Pill>
                    </div>

                    <div className="text-[10.5px] leading-relaxed text-[#9A968E]">
                      Page: <strong className="text-[#EFECE6]">{acc.savedPagesCount}</strong> • Nghỉ{' '}
                      <strong className="text-[#EFECE6]">{acc.delaySeconds}s</strong> • Cách{' '}
                      <strong className="text-[#EFECE6]">{acc.minHoursBetweenPosts}h</strong>
                      {pc && (
                        <>
                          <br />
                          Còn: <strong className="text-[#EFECE6]">{pc.admin ?? 0}</strong> •{' '}
                          <span className="text-[#E5A94C]">Reach: {pc.hot ?? 0}</span>
                          {(pc.viewOnly ?? 0) > 0 && (
                            <>
                              {' • '}
                              <span className="text-[#80A9DE]">Xem: {pc.viewOnly}</span>
                            </>
                          )}{' '}
                          •{' '}
                          <span className="text-[#E06262]">
                            Mất/Lỗi: {(pc.missing ?? 0) + (pc.error ?? 0)}
                          </span>
                        </>
                      )}
                    </div>

                    {prog.total > 0 && (
                      <div className="space-y-1">
                        <div className="h-1.5 overflow-hidden rounded-full bg-[#2D2B27]">
                          <div
                            className="h-full rounded-full bg-[#4DB896] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10.5px] font-semibold">
                          <span className="text-[#9A968E]">
                            Đã chạy: <span className="text-[#EFECE6]">{prog.done}</span>
                          </span>
                          <span>
                            <span className="text-[#4DB896]">{prog.done}✓</span> ·{' '}
                            <span className="text-[#E5A94C]">{prog.skipped}⚠</span> ·{' '}
                            <span className="text-[#E06262]">{prog.error}✗</span>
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
                            await posterApi.runAccountAction(acc.name, 'login')
                            notify(`Đã mở cửa sổ Login Chrome cho "${acc.name}".`)
                          } catch (e) {
                            notify(e instanceof Error ? e.message : String(e), 'err')
                          }
                        }}
                      >
                        <KeyRound className="h-3 w-3" /> Login
                      </button>
                      <button
                        type="button"
                        className="btn-obs-amber px-1.5 py-1 text-[10.5px]"
                        onClick={() => setCookieVia(acc)}
                      >
                        <Cookie className="h-3 w-3" /> Cookie
                      </button>
                      <button
                        type="button"
                        className="btn-obs px-1.5 py-1 text-[10.5px]"
                        onClick={async () => {
                          try {
                            await posterApi.runAccountAction(acc.name, 'extensions')
                            notify(`Đã mở cửa sổ cài Extension cho "${acc.name}".`)
                          } catch (e) {
                            notify(e instanceof Error ? e.message : String(e), 'err')
                          }
                        }}
                      >
                        <Puzzle className="h-3 w-3" /> Ext
                      </button>
                      <button
                        type="button"
                        className="btn-obs px-1.5 py-1 text-[10.5px]"
                        onClick={() => {
                          setEditingVia(acc)
                          setEditViaOpen(true)
                        }}
                      >
                        <Pencil className="h-3 w-3" /> Sửa
                      </button>
                      <button
                        type="button"
                        className="btn-obs-steel px-1.5 py-1 text-[10.5px]"
                        onClick={async () => {
                          try {
                            await posterApi.runAccountAction(acc.name, 'check-pages')
                            notify(`Đang Check Page cho "${acc.name}"...`)
                          } catch (e) {
                            notify(e instanceof Error ? e.message : String(e), 'err')
                          }
                        }}
                      >
                        <Search className="h-3 w-3" /> Check
                      </button>
                      <button
                        type="button"
                        className="btn-obs-sage px-1.5 py-1 text-[10.5px]"
                        onClick={() => setReportVia(acc)}
                      >
                        <TrendingUp className="h-3 w-3" /> Báo cáo
                      </button>
                    </div>

                    <div
                      className="flex items-center gap-1 border-t border-dashed border-[#33312D] pt-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {acc.running ? (
                        <button
                          type="button"
                          className="btn-obs-brick flex-1 py-1 text-[11px]"
                          onClick={() => void posterApi.runAccountAction(acc.name, 'stop')}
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
                          onClick={async () => {
                            try {
                              await posterApi.runAccountAction(acc.name, 'run-sheet')
                              notify(`Đã chạy Sheet cho "${acc.name}".`)
                            } catch (e) {
                              notify(e instanceof Error ? e.message : String(e), 'err')
                            }
                          }}
                        >
                          <Play className="h-3 w-3" /> Chạy Sheet
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-obs px-2 py-1 text-[11px]"
                        title="Mở Chrome thường của VIA này (dùng Meofb)"
                        onClick={async () => {
                          try {
                            await posterApi.runAccountAction(acc.name, 'open-chrome')
                            notify(`Đã mở Chrome cho "${acc.name}".`)
                          } catch (e) {
                            notify(e instanceof Error ? e.message : String(e), 'err')
                          }
                        }}
                      >
                        <ExternalLink className="h-3 w-3" /> Mở
                      </button>
                      <button
                        type="button"
                        className="btn-obs-brick px-2 py-1 text-[11px]"
                        title="Xóa VIA"
                        onClick={async () => {
                          try {
                            await posterApi.deleteAccount(acc.name)
                            notify(`Đã xóa VIA "${acc.name}".`)
                            await refreshAll()
                          } catch (e) {
                            notify(e instanceof Error ? e.message : String(e), 'err')
                          }
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>

                    {!acc.running && prog.total > 0 && (
                      <div
                        className="flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {prog.skipped + prog.error > 0 && (
                          <button
                            type="button"
                            className="btn-obs-amber min-w-0 flex-1 py-1 text-[10.5px]"
                            title="Chỉ chạy lại các link lỗi hoặc bỏ qua trước đó (không chạy lại link đã đăng)"
                            onClick={async () => {
                              const failCount = prog.skipped + prog.error
                              try {
                                const r = await posterApi.runAccountAction(acc.name, 'retry-failed')
                                notify(
                                  `Đang chạy lại ${r.count ?? failCount} link lỗi/bỏ qua cho "${acc.name}".`
                                )
                                await refreshAll()
                              } catch (e) {
                                notify(e instanceof Error ? e.message : String(e), 'err')
                              }
                            }}
                          >
                            <RefreshCw className="h-3 w-3 shrink-0" />
                            <span className="truncate">Chạy lại lỗi/bỏ qua ({prog.skipped + prog.error})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className={cn(
                            'btn-obs py-1 text-[10.5px]',
                            prog.skipped + prog.error > 0 ? 'shrink-0 px-2' : 'w-full'
                          )}
                          title="Chỉ reset riêng VIA này về dòng 3 để bấm Chạy Sheet chạy lại từ đầu (không ảnh hưởng VIA khác, giữ nguyên đăng nhập & Page)"
                          onClick={async () => {
                            const ok = window.confirm(
                              `Chỉ reset tiến độ chạy của riêng VIA "${acc.name}" (${prog.done}✓ · ${prog.skipped}⚠ · ${prog.error}✗) về dòng 3?\n\n• Không ảnh hưởng đến các VIA khác.\n• Vẫn giữ nguyên đăng nhập Facebook, danh sách Page và lịch sử đã đăng.\n• Sau đó bấm "Chạy Sheet" để đăng lại từ dòng 3 như lần đầu.`
                            )
                            if (!ok) return
                            try {
                              await posterApi.runAccountAction(acc.name, 'reset-state')
                              notify(
                                `Đã reset riêng "${acc.name}" về dòng 3 — bấm "Chạy Sheet" để chạy lại từ đầu!`
                              )
                              await refreshAll()
                            } catch (e) {
                              notify(e instanceof Error ? e.message : String(e), 'err')
                            }
                          }}
                        >
                          <RotateCcw className="h-3 w-3 shrink-0" />
                          {prog.skipped + prog.error > 0 ? 'Reset' : 'Reset chạy lại từ đầu'}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </aside>

        {/* MAIN FULL-WIDTH PANE: BÁO CÁO (NO right Video pane, NO TB column!) */}
        <section className="flex min-w-0 flex-1 flex-col bg-[#131312]">
          <div className="space-y-2.5 border-b border-[#33312D] bg-[#181816] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h1 className="text-[15px] font-bold text-white">Báo Cáo</h1>
                {activeVia && <Pill tone="copper">{activeVia.name}</Pill>}
                <Pill tone="steel">{pages.length} Page</Pill>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9A968E]">
                <span>
                  Hiển thị: <strong className="text-[#EFECE6]">{filteredPages.length}/{pages.length}</strong>
                </span>
                <span>
                  • Đã chọn: <strong className="text-[#EFECE6]">{selectedPageUrls.length}</strong>
                </span>
                <span className="text-[#4DB896]">• Admin: {aliveCount}</span>
                {viewOnlyCount > 0 && <span className="text-[#80A9DE]">• Xem: {viewOnlyCount}</span>}
                <span className="text-[#F0936E]">• Nổ: {viralCount}</span>
                <span className="text-[#E5A94C]">• Reach: {reachCount}</span>
                <span className="text-[#E06262]">• Chặn: {blocked.length}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={!activeVia || busyAction !== null}
                className="btn-obs-steel"
                onClick={async () => {
                  if (!activeVia) return
                  setBusyAction('sheet')
                  try {
                    const r = await posterApi.importPagesFromSheet(activeVia.name)
                    const details = [
                      r.totalRowsScanned ? `quét ${r.totalRowsScanned} dòng` : '',
                      r.detectedHeaderRow ? `tiêu đề #${r.detectedHeaderRow}` : '',
                      r.duplicateSkipped ? `trùng ${r.duplicateSkipped}` : '',
                      `chặn ${r.blockedSkipped ?? 0}`,
                      r.invalidSkipped ? `bỏ qua lỗi ${r.invalidSkipped}` : ''
                    ]
                      .filter(Boolean)
                      .join(' · ')
                    notify(`Nạp Sheet: ${r.pages?.length ?? 0} Page (${details}).`)
                    await refreshAll()
                  } catch (e) {
                    notify(e instanceof Error ? e.message : String(e), 'err')
                  } finally {
                    setBusyAction(null)
                  }
                }}
              >
                <FileSpreadsheet className="h-3 w-3" /> {busyAction === 'sheet' ? 'Đang nạp...' : 'Nạp Page từ Sheet'}
              </button>
              <button
                type="button"
                disabled={!activeVia || busyAction !== null}
                className="btn-obs-sage"
                onClick={async () => {
                  if (!activeVia) return
                  setBusyAction('via')
                  try {
                    const r = await posterApi.importPagesFromVia(activeVia.name)
                    notify(
                      `Nạp từ VIA: ${r.pages?.length ?? 0} Page (bỏ qua ${r.blockedSkipped ?? 0} Page chặn).`
                    )
                    await refreshAll()
                  } catch (e) {
                    notify(e instanceof Error ? e.message : String(e), 'err')
                  } finally {
                    setBusyAction(null)
                  }
                }}
              >
                <Search className="h-3 w-3" /> {busyAction === 'via' ? 'Đang quét...' : 'Nạp Page từ VIA'}
              </button>
              <button
                type="button"
                disabled={!activeVia}
                className="btn-obs"
                onClick={() => setPasteOpen(true)}
              >
                Dán list Page
              </button>
              <button
                type="button"
                disabled={!activeVia}
                className="btn-obs-amber"
                onClick={() => void handleDeleteDeadOrZero()}
              >
                Xóa Mất/0v
              </button>
              <button type="button" className="btn-obs-brick" onClick={() => setBlocklistOpen(true)}>
                <Ban className="h-3 w-3" /> Chặn ({blocked.length})
              </button>
              {selectedPageUrls.length > 0 && (
                <button
                  type="button"
                  className="btn-obs-brick"
                  onClick={() => void handleDeleteSelectedPages()}
                >
                  <Trash2 className="h-3 w-3" /> Xóa đã tích ({selectedPageUrls.length})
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
                <option value="alive">Admin</option>
                <option value="view_only">Xem</option>
                <option value="viral">Nổ (&gt;100K)</option>
                <option value="reach">Reach (≥150)</option>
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
                <option value="followers">Follow ↓</option>
                <option value="oldest">Cuối cũ nhất</option>
              </select>
              <input
                type="search"
                value={pageQuery}
                onChange={(e) => setPageQuery(e.target.value)}
                placeholder="Tìm tên Page, URL hoặc ID..."
                className="input-obs min-w-[200px] flex-1 py-1 text-[11.5px]"
              />
              <button
                type="button"
                className="btn-obs"
                onClick={() => setSelectedPageUrls(filteredPages.map((p) => p.pageUrl))}
              >
                ✓ Hết (lọc)
              </button>
              <button type="button" className="btn-obs" onClick={() => setSelectedPageUrls([])}>
                Bỏ (lọc)
              </button>
            </div>
          </div>

          {/* Sticky High-Density Báo Cáo Table (NO TB column!) */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Bảng Báo Cáo Fanpages"
            className="table-wrapper flex-1"
          >
            <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="text-[10.5px] font-bold uppercase tracking-wider text-[#B5B0A6]">
                  <th className="w-9 border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allFilteredChecked}
                      onChange={() =>
                        setSelectedPageUrls(
                          allFilteredChecked ? [] : filteredPages.map((p) => p.pageUrl)
                        )
                      }
                      aria-label="Chọn tất cả Page"
                    />
                  </th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">Page</th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">Follow</th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">3 bài gần</th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">Max view</th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">Cuối</th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5">TT</th>
                  <th className="border-b border-[#33312D] bg-[#1D1C1A] px-3 py-2.5 text-right">Video / Chặn</th>
                </tr>
              </thead>
              <tbody>
                {filteredPages.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-14 text-center text-[#9A968E]">
                      {activeVia
                        ? `Chưa có Page nào cho "${activeVia.name}". Bấm "Nạp Page từ Sheet", "Nạp Page từ VIA" hoặc "Dán list Page".`
                        : 'Hãy bấm "+ Thêm VIA" ở cột trái để bắt đầu.'}
                    </td>
                  </tr>
                ) : (
                  filteredPages.map((pg) => {
                    const checked = selectedPageUrls.includes(pg.pageUrl)
                    const viral = isViralPage(pg)
                    const reach = isReachPage(pg)
                    const dead = isDeadStatus(pg.status)
                    const viewOnly = isViewOnlyStatus(pg.status)
                    const statusTone = dead
                      ? 'brick'
                      : viewOnly
                        ? 'steel'
                        : pg.status
                          ? 'sage'
                          : 'muted'
                    const statusLabel = dead
                      ? pg.status === 'missing'
                        ? 'Mất'
                        : 'Lỗi'
                      : viewOnly
                        ? 'Xem'
                        : pg.status
                          ? 'Admin'
                          : '—'
                    const displayName = pg.pageName || pg.label || pg.pageUrl.replace(/^https?:\/\/(www\.)?facebook\.com\//i, '')

                    return (
                      <tr key={pg.pageUrl} className="hover:bg-[#1B1A18]">
                        <td className="border-b border-[#242320] px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedPageUrls((prev) =>
                                prev.includes(pg.pageUrl)
                                  ? prev.filter((x) => x !== pg.pageUrl)
                                  : [...prev, pg.pageUrl]
                              )
                            }
                            aria-label={`Chọn Page ${displayName}`}
                          />
                        </td>
                        <td className="max-w-[290px] border-b border-[#242320] px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => void window.desktop?.openUrl(pg.pageUrl)}
                            className="truncate font-semibold text-[#EFECE6] hover:text-[#F0936E] hover:underline"
                          >
                            {displayName}
                          </button>
                          <div className="truncate font-mono text-[10.5px] text-[#9A968E]" title={pg.pageUrl}>
                            {pg.pageUrl.replace(/^https?:\/\/(www\.)?facebook\.com\//i, '')}
                          </div>
                        </td>
                        <td
                          className="border-b border-[#242320] px-3 py-2.5 font-mono text-[11.5px] whitespace-nowrap"
                          title={
                            pg.followers !== null && pg.followers !== undefined
                              ? `${pg.followers.toLocaleString('vi-VN')} người theo dõi`
                              : undefined
                          }
                        >
                          {pg.followers !== null && pg.followers !== undefined ? (
                            <strong className="text-[#80A9DE]">{formatNumber(pg.followers)}</strong>
                          ) : pg.followersLabel ? (
                            <strong className="text-[#80A9DE]">{pg.followersLabel}</strong>
                          ) : (
                            <span className="text-[#757169]">—</span>
                          )}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 font-mono text-[11.5px] text-[#D4CFC6] whitespace-nowrap">
                          {pg.recentLabels && pg.recentLabels.length > 0
                            ? pg.recentLabels.slice(0, 3).join(' · ')
                            : '—'}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 whitespace-nowrap">
                          {pg.maxViews > 0 ? (
                            <div className="inline-flex items-center gap-1.5">
                              <strong className="font-mono text-[#EFECE6]">
                                {formatNumber(pg.maxViews)}
                              </strong>
                              {viral ? (
                                <Pill tone="copper">
                                  <Flame className="h-2.5 w-2.5" /> Nổ
                                </Pill>
                              ) : reach ? (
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
                          {formatLastHours(pg.lastPostHoursAgo)}
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5" title={pg.note || undefined}>
                          <Pill tone={statusTone}>{statusLabel}</Pill>
                        </td>
                        <td className="border-b border-[#242320] px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              className="btn-obs"
                              onClick={() => setReelsPage(pg)}
                            >
                              <Film className="h-3 w-3" /> Reels
                            </button>
                            <button
                              type="button"
                              className="btn-obs-brick"
                              onClick={() => void handleBlockSingle(pg)}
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
      <footer className="flex h-7 shrink-0 items-center justify-between gap-4 border-t border-[#33312D] bg-[#191917] px-3.5 text-[11px] text-[#9A968E]">
        <div className="truncate">
          Đang làm việc:{' '}
          <strong className="text-[#F0936E]">{activeVia?.name || 'Chưa chọn VIA'}</strong>
          {' • '}
          <span className={anyRunning ? 'text-[#4DB896]' : ''}>
            {latestLog ? `[${latestLog.name}] ${latestLog.text}` : 'Sẵn sàng'}
          </span>
        </div>
        <div className="hidden shrink-0 font-mono text-[10px] sm:block">
          {exchange?.exchangeDir || ''}
        </div>
      </footer>

      {/* ==================== MODALS ==================== */}
      <EditViaModal
        open={editViaOpen}
        account={editingVia}
        onClose={() => setEditViaOpen(false)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <CookieModal
        account={cookieVia}
        onClose={() => setCookieVia(null)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <PastePagesModal
        open={pasteOpen}
        account={activeVia}
        existingPages={pages}
        onClose={() => setPasteOpen(false)}
        onDone={refreshAll}
        onNotify={notify}
      />
      <BlocklistModal
        open={blocklistOpen}
        blocked={blocked}
        onClose={() => setBlocklistOpen(false)}
        onRefresh={refreshAll}
        onNotify={notify}
      />
      <ReelsViewerModal
        page={reelsPage}
        accountName={activeVia?.name || ''}
        onClose={() => setReelsPage(null)}
        onNotify={notify}
      />
      <ViaReportModal
        account={reportVia}
        liveLogs={liveLogs}
        onClose={() => setReportVia(null)}
        onRefresh={refreshAll}
        onNotify={notify}
      />
      <ProxyTestModal
        open={proxyTestOpen}
        onClose={() => setProxyTestOpen(false)}
        onNotify={notify}
      />
      <UpdateModal
        open={updateOpen}
        onClose={() => setUpdateOpen(false)}
        status={updaterStatus}
        hasRunningVia={anyRunning}
        onCheck={async () => {
          try {
            await window.desktop?.checkForUpdate()
          } catch (e) {
            notify(e instanceof Error ? e.message : String(e), 'err')
          }
        }}
        onDownload={async (autoInstall) => {
          try {
            await window.desktop?.downloadUpdate(autoInstall)
          } catch (e) {
            notify(e instanceof Error ? e.message : String(e), 'err')
          }
        }}
        onInstall={async () => {
          try {
            await window.desktop?.quitAndInstallUpdate()
          } catch (e) {
            notify(e instanceof Error ? e.message : String(e), 'err')
          }
        }}
      />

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
