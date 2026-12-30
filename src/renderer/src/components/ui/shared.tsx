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

export function formatHoursAgo(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return '—'
  const hours = (Date.now() - d.getTime()) / 3_600_000
  if (hours < 0.05) return 'Vừa đăng'
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}p`
  if (hours < 72) return `${hours.toFixed(1)}h`
  return `${Math.round(hours / 24)}d`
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

export function Pill({
  children,
  tone = 'muted'
}: {
  children: React.ReactNode
  tone?: 'muted' | 'sage' | 'amber' | 'brick' | 'steel' | 'copper'
}): React.JSX.Element {
  const styles: Record<string, string> = {
    muted: 'bg-[#282724] text-[#9A968E] border-[#3A3833]',
    sage: 'bg-[#173028] text-[#4DB896] border-[#265043]',
    amber: 'bg-[#332615] text-[#E5A94C] border-[#543D1E]',
    brick: 'bg-[#361C1C] text-[#E06262] border-[#5A2B2B]',
    steel: 'bg-[#1C2736] text-[#80A9DE] border-[#2D4059]',
    copper: 'bg-[#362119] text-[#F0936E] border-[#5E3424]'
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap',
        styles[tone]
      )}
    >
      {children}
    </span>
  )
}

export function NativeModal({
  open,
  title,
  onClose,
  maxWidthClass = 'max-w-lg',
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
        'w-[94vw] rounded-xl border border-[#423F39] bg-[#201F1D] p-0 text-[#EFECE6] shadow-2xl',
        maxWidthClass
      )}
    >
      <div className="flex items-center justify-between border-b border-[#33312D] bg-[#1B1A18] px-4 py-3">
        <h2 id={headingId} className="text-sm font-bold text-[#EFECE6]">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="rounded-md p-1 text-[#9A968E] hover:bg-[#2C2A27] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[82vh] overflow-y-auto p-4">{children}</div>
    </dialog>
  )
}
