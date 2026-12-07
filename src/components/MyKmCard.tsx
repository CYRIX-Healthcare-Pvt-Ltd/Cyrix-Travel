import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { rpc } from '@/lib/claims'

/*
  My km vs map (te_0191; the user, 3 Dec: "my idea is to bring km % down"): the engineer's own bike and car km over the
  map's for the month, coloured against the 10% allowance (the user, 4 Dec): up to 5% green, 6–8% yellow, 9–10% orange,
  over 10% red. No team comparison: a team over the limit would make an over-limit figure look normal.
*/
type KmVs = { month: string; pct: number } | null

export const BANDS = [
  { upto: 5, text: 'text-green-700', stroke: '#16A34A', edge: 'border-green-500/60', bg: '', title: 'Close to the map' },
  { upto: 8, text: 'text-amber-700', stroke: '#F59E0B', edge: 'border-amber-500/60', bg: '', title: 'A little over' },
  { upto: 10, text: 'text-orange-700', stroke: '#EA580C', edge: 'border-orange-500/70', bg: '', title: 'Near the 10% limit' },
  { upto: Infinity, text: 'text-cyrixRed-700', stroke: '#DC2626', edge: 'border-cyrixRed-500/70', bg: 'bg-red-50', title: 'Over the limit' },
]

/** The band of a % over the map, rounded first (5.6% is 6%, yellow). */
export const bandOf = (pct: number) => BANDS.find(b => Math.round(pct) <= b.upto)!

export default function MyKmCard() {
  const { employee } = useAuth()
  // Everybody since 4 Dec (the user: "open km card for everybody").
  const on = !!employee
  const { data } = useQuery({ queryKey: ['te_my_km_vs_map'], enabled: on, queryFn: () => rpc<KmVs>('te_my_km_vs_map') })
  // The ring fills once on arrival, then stays (no loop); the number counts up with it.
  const [shown, setShown] = useState(0)
  const [ready, setReady] = useState(false)
  useEffect(() => { if (data) { const r = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(r) } }, [data])
  useEffect(() => {
    if (!data) return
    const to = Math.max(0, data.pct), still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (still || to === 0) { setShown(to); return }
    let raf = 0; const t0 = performance.now()
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 900); setShown(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step) }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [data])
  if (!on || !data) return null
  const pct = Math.round(data.pct)
  const look = BANDS.find(b => pct <= b.upto)!
  // How close to the map: a full ring at 0% over, a sliver at 12% or more; it fills from empty once.
  const fill = ready ? (pct >= 12 ? 0.06 : 1 - Math.max(0, pct) / 12) : 0
  const month = new Date(data.month + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long' })
  return (
    <div className={`card flex items-center gap-3 border-2 px-4 py-3 ${look.edge} ${look.bg}`}>
      <span className="relative grid h-14 w-14 shrink-0 place-items-center">
        <svg viewBox="0 0 56 56" className="absolute inset-0 -rotate-90">
          <circle cx="28" cy="28" r="24" fill="none" strokeWidth="5" className="stroke-ink-200" />
          <circle cx="28" cy="28" r="24" fill="none" strokeWidth="5" stroke={look.stroke} strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 24} strokeDashoffset={2 * Math.PI * 24 * (1 - fill)} style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)' }} />
        </svg>
        <span className={`relative text-base font-semibold ${look.text}`}>{shown}%</span>
      </span>
      <div className="min-w-0">
        <p className="text-xs text-ink-500">{month} · km vs map</p>
        <p className={`text-base font-semibold ${look.text}`}>{look.title}</p>
      </div>
    </div>
  )
}
