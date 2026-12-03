import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Play, X } from 'lucide-react'
import { rpc, todayIso, type Summary } from '@/lib/claims'

/*
  Summary → "How to claim travel" (the user, 2 Dec 2026): everybody sees it through December 2026, then only
  people with no claim yet. It stays until the cross is pressed (the user, 2 Dec: watching must not hide it).
*/
const SEEN = 'te.howto.closed'
const seen = () => { try { return localStorage.getItem(SEEN) === '1' } catch { return false } }
const markSeen = () => { try { localStorage.setItem(SEEN, '1') } catch { /* a convenience only */ } }

export default function HowToBanner({ slim = false }: { slim?: boolean }) {
  const [hidden, setHidden] = useState(seen)
  const launch = todayIso() <= '2026-12-31'
  const { data } = useQuery({ queryKey: ['te_summary', null, null], queryFn: () => rpc<Summary>('te_summary', { p_from: null, p_to: null }), enabled: !hidden && !launch })
  if (hidden || (!launch && (!data || data.mine.claims > 0))) return null
  const close = () => { markSeen(); setHidden(true) }
  return (
    <div className={`relative flex flex-col gap-2 rounded-xl border border-cyrixRed-200 bg-cyrixRed-50 sm:flex-row sm:items-center sm:gap-3 ${slim ? 'h-10 !flex-row items-center px-3' : 'p-3'}`}>
      <button type="button" onClick={close} aria-label="Close" className="absolute right-2 top-2 rounded-md p-1 text-ink-500 hover:bg-ink-100 sm:static sm:order-last"><X className="h-4 w-4" /></button>
      <p className="pr-8 text-sm font-semibold text-ink-900 sm:flex-1 sm:pr-0">How to claim travel <span className="font-normal text-ink-500">· 3 min</span></p>
      <Link to="/profile?tab=video"
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyrixRed-600 px-4 text-sm font-semibold text-white hover:brightness-110 ${slim ? 'py-1' : 'py-2'}`}>
        <Play className="h-4 w-4" /> Watch
      </Link>
    </div>
  )
}
