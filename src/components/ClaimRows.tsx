import { useEffect, useState, type ReactNode } from 'react'
import { CalendarDays, ListFilter, MapPin, Search, X } from 'lucide-react'
import { monthLong } from '@/components/Budget'
import Dialog from '@/components/Dialog'
import MonthCalendar from '@/components/MonthCalendar'
import { MODES, STATUS, claimName, dayRange, todayIso, type ModeCode } from '@/lib/claims'

/*
  What My claims and Approvals share (the user, 21 Oct: "only the claim number is not good, we need a place
  name, it will be tough to know; and add a search bar, in that anything can be searched; same for the
  manager in approvals"; "need custom date filter also"): the places on each row, one box that finds a claim
  by any of its words, and the days to look at — all time, this month, or any two dates on a calendar.
*/
export interface Findable {
  number: string | null; month: string; part: number; status: string; total: number
  first_day: string | null; last_day: string | null; places?: string[]; find?: string; name?: string; ecode?: string; modes?: ModeCode[]
}

/** Every word typed must be somewhere in the claim: its places, tickets, rides, hotels, remarks, number, month, dates, amount, modes or person. */
export function matches(c: Findable, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [c.find, c.number, c.name, c.ecode, STATUS[c.status]?.label, claimName(c.month, c.part), monthLong(c.month),
    dayRange(c.first_day, c.last_day), String(Math.round(c.total)), Math.round(c.total).toLocaleString('en-IN'), ...(c.modes ?? []).map(m => MODES[m]?.label)]
    .filter(Boolean).join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}

const PERIODS = [['all', 'All time'], ['this', 'This month'], ['custom', 'Custom']] as const
type Period = typeof PERIODS[number][0]
const firstOf = (back: number) => { const t = new Date(todayIso() + 'T00:00:00'); return new Date(t.getFullYear(), t.getMonth() - back, 1).toLocaleDateString('en-CA') }
const dayLong = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const EARLIEST = firstOf(24)
const kept = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback } }
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* the choice is only a convenience */ } }

/** The search and the days for one list; the days chosen are remembered on this phone for that list. The bar takes a button for its right end. */
export function useClaimFilter(key: string) {
  const [q, setQ] = useState('')
  const [period, setPeriod] = useState<Period>(() => { const p = kept<string>(`${key}.period`, 'all'); return PERIODS.some(([k]) => k === p) ? (p as Period) : 'all' })
  const [custom, setCustom] = useState<[string, string]>(() => kept<[string, string]>(`${key}.dates`, [firstOf(0), todayIso()]))
  const [choosing, setChoosing] = useState<0 | 1 | null>(null)
  const [open, setOpen] = useState(false)
  // A press anywhere outside the filter closes it (the user, 2 Dec); not while a calendar is open.
  useEffect(() => {
    if (!open || choosing !== null) return
    const shut = (e: PointerEvent) => { if (!(e.target as Element)?.closest?.('[data-filter]')) setOpen(false) }
    document.addEventListener('pointerdown', shut)
    return () => document.removeEventListener('pointerdown', shut)
  }, [open, choosing])
  const [from, to] = period === 'all' ? [null, null] : period === 'this' ? [firstOf(0), todayIso()] : custom[0] <= custom[1] ? custom : [custom[1], custom[0]]
  const pick = (p: Period) => { setPeriod(p); keep(`${key}.period`, p) }
  const setRange = (next: [string, string]) => { setCustom(next); keep(`${key}.dates`, next) }

  // A claim is in the days when any of its days is; one with no days yet only under All time.
  const test = (c: Findable) => matches(c, q) && (!from || (!!c.first_day && c.first_day <= to! && (c.last_day ?? c.first_day) >= from))
  const empty = q.trim() ? `No claim has “${q.trim()}”${from ? ' in these days' : ''}.` : 'No claim in these days.'
  const label = period === 'all' ? 'All time' : period === 'this' ? new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : `${dayLong(from!)} – ${dayLong(to!)}`
  const count = (q.trim() ? 1 : 0) + (period !== 'all' ? 1 : 0)
  const clear = () => { setQ(''); pick('all') }
  /* Phones and tablets: one Filter button opens the search and days; red with a count while on (the user, 2 Dec). */
  const toggle = (cls = '') => (
    <button type="button" data-filter onClick={() => setOpen(o => !o)} aria-expanded={open}
      className={`btn-lift inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold lg:hidden ${count ? 'bg-cyrixRed-600 text-white' : 'border border-ink-200 text-ink-700 hover:bg-ink-100'} ${cls}`}>
      <ListFilter className="h-4 w-4" /> Filter{count ? ` · ${count}` : ''}
    </button>
  )
  const bar = (end?: ReactNode) => (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      {end !== undefined && <div className="flex gap-2 lg:hidden">{toggle('flex-1')}{end}</div>}
      {count > 0 && !open && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-cyrixRed-50 px-3 py-1.5 text-xs text-cyrixRed-700 ring-1 ring-cyrixRed-200 lg:hidden">
          <span className="min-w-0 truncate">{[period !== 'all' && label, q.trim() && `“${q.trim()}”`].filter(Boolean).join(' · ')}</span>
          <button type="button" onClick={clear} className="inline-flex shrink-0 items-center gap-1 font-semibold"><X className="h-3.5 w-3.5" /> Clear</button>
        </div>
      )}
      <div data-filter className={`${open ? 'flex' : 'hidden'} flex-col gap-2 lg:flex lg:min-w-0 lg:flex-1 lg:flex-row lg:items-center`}>
      <div className="flex min-w-0 gap-2 lg:flex-1">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input className="input pl-9 pr-9" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search place, ticket, claim no" aria-label="Search claims" />
        {q && <button type="button" className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-ink-500 hover:bg-ink-100" aria-label="Clear the search" onClick={() => setQ('')}><X className="h-4 w-4" /></button>}
      </div>
      <span className="hidden lg:contents">{end}</span>
      </div>
      <div className="grid w-full grid-cols-3 overflow-hidden rounded-lg border border-ink-200 lg:w-auto">
        {PERIODS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => pick(k)}
            className={`h-10 whitespace-nowrap px-2 text-sm font-semibold lg:px-4 ${period === k ? 'bg-ink-900 text-[color:rgb(var(--surface))]' : 'text-ink-700 hover:bg-ink-100'}`}>{l}</button>
        ))}
      </div>
      {period === 'custom' && (
        <div className="grid w-full grid-cols-2 gap-2 lg:w-auto">
          {(['From', 'To'] as const).map((l, i) => (
            <button key={l} type="button" onClick={() => setChoosing(i as 0 | 1)}
              className="btn-lift flex h-10 items-center gap-2 rounded-lg border border-ink-200 px-3 text-left text-sm hover:bg-ink-100">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-500">{l}</span>
              <span className="min-w-0 flex-1 truncate font-semibold text-ink-900">{dayLong(custom[i])}</span>
              <CalendarDays className="h-4 w-4 shrink-0 text-ink-400" />
            </button>
          ))}
        </div>
      )}
      </div>
      {choosing !== null && (
        <Dialog title={choosing === 0 ? 'From' : 'To'} icon={<CalendarDays className="h-5 w-5 text-sky-600" />} onClose={() => setChoosing(null)}>
          <div className="mt-3">
            <MonthCalendar value={custom[choosing]} min={choosing === 0 ? EARLIEST : custom[0]} max={choosing === 0 ? custom[1] : todayIso()}
              onChange={v => { setRange(choosing === 0 ? [v, custom[1]] : [custom[0], v]); setChoosing(null) }} />
          </div>
        </Dialog>
      )}
    </div>
  )
  return { test, bar, toggle, count, empty, label, from, to, active: !!q.trim() || !!from }
}

/*
  The hospitals of a claim on one line, however many (the user, 23 Oct: "what if he went to 5 hospitals?"): two at
  the most, then how many more (the user, 23 Oct: "2 is max, then show +"), cut short only when they do not fit; all on hover and
  on the claim.
*/
export function PlaceChips({ places }: { places?: string[] }) {
  if (!places?.length) return null
  return (
    <span className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-hidden" title={places.join(' · ')}>
      {places.slice(0, 2).map(p => (
        <span key={p} className="inline-flex min-w-0 shrink items-center gap-1 rounded-md bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-800">
          <MapPin className="h-3 w-3 shrink-0 text-cyrixRed-600" /><span className="truncate">{p}</span>
        </span>
      ))}
      {places.length > 2 && <span className="shrink-0 rounded-md bg-ink-100 px-1.5 py-0.5 text-xs font-semibold text-ink-600">+{places.length - 2}</span>}
    </span>
  )
}
