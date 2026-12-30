import React, { useState } from 'react'
import { CheckCircle2, Download, ExternalLink, RefreshCw, RotateCcw, ShieldCheck, AlertTriangle } from 'lucide-react'
import type { UpdaterStatus } from '../../../preload/index.d'
import { NativeModal, Pill } from './ui/shared'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

export function UpdateModal({
  open,
  onClose,
  status,
  hasRunningVia,
  onCheck,
  onDownload,
  onInstall
}: {
  open: boolean
  onClose: () => void
  status: UpdaterStatus
  hasRunningVia: boolean
  onCheck: () => Promise<void>
  onDownload: (autoInstall: boolean) => Promise<void>
  onInstall: () => Promise<void>
}): React.JSX.Element {
  const [autoInstall, setAutoInstall] = useState(true)

  const phase = status.phase
  const percent = Math.max(0, Math.min(100, status.percent || 0))

  return (
    <NativeModal
      open={open}
      onClose={onClose}
      title="Cập nhật ứng dụng trực tiếp"
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4 text-xs text-[#EFECE6]">
        {/* Version summary */}
        <div className="flex items-center justify-between rounded-lg border border-[#33312D] bg-[#191917] px-3 py-2.5">
          <div>
            <div className="text-[10.5px] uppercase tracking-wider text-[#9A968E]">Phiên bản hiện tại</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-white">v{status.currentVersion}</div>
          </div>
          {status.availableVersion ? (
            <div className="text-right">
              <div className="text-[10.5px] uppercase tracking-wider text-[#9A968E]">Bản mới nhất</div>
              <div className="mt-0.5">
                <Pill tone={phase === 'downloaded' ? 'sage' : 'copper'}>v{status.availableVersion}</Pill>
              </div>
            </div>
          ) : (
            <Pill tone={phase === 'not-available' ? 'sage' : phase === 'checking' ? 'steel' : 'muted'}>
              {phase === 'checking'
                ? 'Đang kiểm tra...'
                : phase === 'not-available'
                  ? 'Mới nhất'
                  : phase === 'dev-disabled'
                    ? 'Chế độ Dev'
                    : 'Sẵn sàng'}
            </Pill>
          )}
        </div>

        {/* State body */}
        {phase === 'checking' && (
          <div className="flex items-center gap-2 rounded-lg border border-[#2D4059] bg-[#1C2736] px-3 py-2.5 text-[#C7DCF8]">
            <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
            <span>Đang kiểm tra bản cập nhật mới từ GitHub Releases...</span>
          </div>
        )}

        {phase === 'not-available' && (
          <div className="flex items-center gap-2 rounded-lg border border-[#265043] bg-[#173028] px-3 py-2.5 text-[#B4ECDA]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Bạn đang sử dụng phiên bản mới nhất (v{status.currentVersion}).</span>
          </div>
        )}

        {phase === 'dev-disabled' && (
          <div className="rounded-lg border border-[#543D1E] bg-[#332615] px-3 py-2.5 text-[#F6D69F]">
            Cập nhật trực tiếp chỉ hoạt động trên bản cài đặt Windows (.exe). Trong chế độ phát triển, bạn vẫn có thể mở trang Release để xem phiên bản mới.
          </div>
        )}

        {(phase === 'available' || phase === 'downloading' || phase === 'downloaded') && (
          <div className="space-y-3">
            {phase === 'available' && (
              <div className="rounded-lg border border-[#5E3424] bg-[#362119] px-3 py-2.5 text-[#FAD0BF]">
                Đã có phiên bản mới <strong>v{status.availableVersion}</strong>. Bấm{' '}
                <strong>Tải & tự cập nhật</strong> để app tự tải và cài trực tiếp — không cần mở trình duyệt tải file thủ công.
              </div>
            )}

            {status.releaseNotes && (
              <div className="space-y-1">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9A968E]">
                  Nội dung thay đổi
                </div>
                <div className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#33312D] bg-[#161614] p-2.5 font-mono text-[11px] leading-relaxed text-[#D4CFC6]">
                  {status.releaseNotes}
                </div>
              </div>
            )}

            {phase === 'downloading' && (
              <div className="space-y-1.5 rounded-lg border border-[#2D4059] bg-[#172130] p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#D6E6FC]">
                  <span>Đang tải bản cập nhật v{status.availableVersion}...</span>
                  <span className="font-mono">{percent.toFixed(1)}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0F1620]">
                  <div
                    className="h-full rounded-full bg-[#2B70EB] transition-all duration-200"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[10.5px] text-[#9EBCE6]">
                  <span>
                    {formatBytes(status.transferredBytes)} / {formatBytes(status.totalBytes)}
                  </span>
                  <span>{formatBytes(status.bytesPerSecond)}/s</span>
                </div>
              </div>
            )}

            {phase === 'downloaded' && (
              <div className="flex items-center gap-2 rounded-lg border border-[#265043] bg-[#173028] px-3 py-2.5 text-[#B4ECDA]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Đã tải xong <strong>v{status.availableVersion}</strong>! Bấm{' '}
                  <strong>Khởi động lại & cài đặt</strong> để app tự đóng, cài đặt và mở lại.
                </span>
              </div>
            )}

            {phase === 'available' && (
              <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-[#D4CFC6]">
                <input
                  type="checkbox"
                  checked={autoInstall}
                  onChange={(e) => setAutoInstall(e.target.checked)}
                />
                <span>Tự động khởi động lại & cài đặt ngay khi tải xong</span>
              </label>
            )}

            {hasRunningVia && (phase === 'available' || phase === 'downloaded') && (
              <div className="flex items-start gap-2 rounded-lg border border-[#543D1E] bg-[#332615] px-3 py-2 text-[11px] text-[#F6D69F]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Đang có VIA chạy. Khi cài đặt cập nhật, app sẽ tự dừng các tác vụ đang chạy để tránh khóa file rồi tự mở lại.
                </span>
              </div>
            )}
          </div>
        )}

        {phase === 'error' && (
          <div className="space-y-2 rounded-lg border border-[#5A2B2B] bg-[#361C1C] px-3 py-2.5 text-[#F6BEBE]">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Không thể cập nhật tự động</span>
            </div>
            <div className="break-words font-mono text-[10.5px] text-[#F2A7A7]">{status.error}</div>
          </div>
        )}

        {/* Data safety note */}
        <div className="flex items-center gap-1.5 text-[10.5px] text-[#9A968E]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#4DB896]" />
          <span>Dữ liệu VIA, Cookie, Profile Chrome, danh sách Page và Blocklist được giữ nguyên.</span>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#33312D] pt-3">
          {(phase === 'error' || phase === 'dev-disabled') && (
            <button
              type="button"
              className="btn-obs mr-auto"
              onClick={() => void window.desktop?.openUrl(status.releaseUrl)}
            >
              <ExternalLink className="h-3 w-3" /> Mở GitHub Release
            </button>
          )}

          <button type="button" className="btn-obs" onClick={onClose}>
            Đóng
          </button>

          {(phase === 'idle' || phase === 'not-available' || phase === 'error' || phase === 'dev-disabled') && (
            <button type="button" className="btn-obs-steel" onClick={() => void onCheck()}>
              <RefreshCw className="h-3 w-3" /> Kiểm tra lại
            </button>
          )}

          {phase === 'available' && (
            <button type="button" className="btn-obs-primary" onClick={() => void onDownload(autoInstall)}>
              <Download className="h-3 w-3" /> Tải & tự cập nhật
            </button>
          )}

          {phase === 'downloaded' && (
            <button type="button" className="btn-obs-sage" onClick={() => void onInstall()}>
              <RotateCcw className="h-3 w-3" /> Khởi động lại & cài đặt
            </button>
          )}
        </div>
      </div>
    </NativeModal>
  )
}
