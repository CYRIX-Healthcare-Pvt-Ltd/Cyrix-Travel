import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { rpc } from '@/lib/claims'
import { isTestLogin } from '@/lib/routeShots'

/*
  My km vs map (te_0191; the user, 3 Dec: "my idea is to bring km % down"): the engineer's own bike and car km over the
  map's for the month, and how it stands against the team — never the team's figure. Test logins first.
*/
type KmVs = { month: string; pct: number; vs: 'better' | 'same' | 'higher' | null } | null

const LOOK = {
  better: { ring: 'border-green-600', text: 'text-green-700', stroke: '#16A34A', edge: 'border-green-500/60', title: 'Better than your team', line: 'Your km are closer to the map. Keep it up' },
  same: { ring: 'border-amber-500', text: 'text-amber-700', stroke: '#F59E0B', edge: 'border-amber-500/60', title: 'About the same as your team', line: "Take the map's road to get ahead" },
  higher: { ring: 'border-cyrixRed-600', text: 'text-cyrixRed-700', stroke: '#DC2626', edge: 'border-cyrixRed-500/60', title: 'Higher than your team', line: 'Most of your team claim less over the map' },
}

export default function MyKmCard() {
  const { employee } = useAuth()
  // Test logins, and anyone on localhost to try it (the user, 3 Dec).
  const on = isTestLogin(employee?.ecode) || location.hostname === 'localhost'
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
  // Alone in the team: the % only, coloured by itself (up to 5% green, up to 10% amber).
  const look = LOOK[data.vs ?? (data.pct <= 5 ? 'better' : data.pct <= 10 ? 'same' : 'higher')]
  // How close to the map: a full ring at 0% over, empty at 20% or more; it fills from empty once.
  const fill = ready ? (data.pct >= 20 ? 0.06 : 1 - Math.max(0, data.pct) / 20) : 0
  const month = new Date(data.month + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long' })
  return (
    <div className={`card flex items-center gap-3 border-2 px-4 py-3 ${look.edge}`}>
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
        {data.vs ? <>
          <p className={`text-base font-semibold ${look.text}`}>{look.title}</p>
          <p className="text-sm text-ink-600">{look.line}</p>
        </> : <p className={`text-base font-semibold ${look.text}`}>{data.pct <= 5 ? 'Your km match the map' : 'Over the map'}</p>}
      </div>
    </div>
  )
}
