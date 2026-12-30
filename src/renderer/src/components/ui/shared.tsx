import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: (string | undefined | null | false)[]): string {
  return twMerge(clsx(inputs))
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return n.toLocaleString('vi-VN')
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60_000)
  if (diffMin < 1) return 'Vừa xong'
  if (diffMin < 60) return `${diffMin} phút trước`
  const diffH = Math.floor(diffMin / 60)
  if (diffH < 24) return `${diffH} giờ trước`
  const diffD = Math.floor(diffH / 24)
  if (diffD < 30) return `${diffD} ngày trước`
  return formatDateTime(iso)
}

export function Badge({
  children,
  tone = 'slate'
}: {
  children: React.ReactNode
  tone?: 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'purple'
}): React.JSX.Element {
  const styles: Record<string, string> = {
    slate: 'bg-slate-800 text-slate-300 border-slate-700',
    blue: 'bg-blue-950/70 text-blue-300 border-blue-800/70',
    green: 'bg-emerald-950/70 text-emerald-300 border-emerald-800/70',
    amber: 'bg-amber-950/70 text-amber-300 border-amber-800/70',
    red: 'bg-rose-950/70 text-rose-300 border-rose-800/70',
    purple: 'bg-purple-950/70 text-purple-300 border-purple-800/70'
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        styles[tone]
      )}
    >
      {children}
    </span>
  )
}

/**
 * Native <dialog> modal adhering to Modern Web Guidance (built-in top layer,
 * Esc dismissal, inert backdrop, focus return — no manual role="dialog" or focus trap).
 */
export function NativeModal({
  open,
  title,
  onClose,
  maxWidthClass = 'max-w-xl',
  children
}: {
  open: boolean
  title: string
  onClose: () => void
  maxWidthClass?: string
  children: React.ReactNode
}): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const headingId = useId()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) {
      el.showModal()
    } else if (!open && el.open) {
      el.close()
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      onClose={() => {
        if (ref.current) ref.current.returnValue = ''
        onClose()
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={cn(
        'w-[94vw] rounded-xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl',
        maxWidthClass
      )}
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
        <h2 id={headingId} className="text-base font-semibold text-white">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[80vh] overflow-y-auto p-5">{children}</div>
    </dialog>
  )
}
