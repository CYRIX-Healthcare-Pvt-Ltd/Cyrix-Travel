import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { BadgeCheck, CalendarDays, ChevronRight, CornerUpLeft, FileSpreadsheet, Hourglass, Landmark, Search, UserCheck, Users, Wallet, X } from 'lucide-react'
import Dialog from '@/components/Dialog'
import MonthCalendar from '@/components/MonthCalendar'
import { Alert, PageLoader, SortHeader, Spinner } from '@/components/ui'
import { STATUS, inkVars, km, money, rpc, todayIso, useInboxAll } from '@/lib/claims'
import { KIND_LOOK } from '@/pages/Summary'

/*
  Finance (te_0197; the user, 7 Dec: "travel desk managers ... they are the finance managers ... dont need approval
  access ... overall organisation summary, good and easy dashboard"): the whole company's claimed money, view only.
  Where it stands, what it was spent on, each cost centre and each person; a press on a cost centre shows its people.
*/

type Stage = { amount: number; claims: number }
export type FinanceData = {
  total: number; claims: number; people: number; km?: number; extra_pct?: number | null
  stages: { with_manager: Stage; with_coordinator: Stage; with_desk: Stage; approved: Stage; paid: Stage; sent_back: Stage }
  kinds: { travel: number; da: number; hotel: number; other: number }
  centres: Array<{ cc: string; people: number; claims: number; total: number }>
  list: Array<{ ecode: string; name: string; cc: string; claims: number; days: number; km?: number; extra_pct?: number | null; total: number; travel: number; da: number; hotel: number; other: number; pending: number; approved: number; paid: number }>
}

const STAGES = [
  { key: 'with_manager', label: 'With managers', icon: Hourglass, bar: '#F59E0B', tile: 'bg-amber-50 ring-amber-200', badge: 'bg-amber-100 text-amber-700', ink: 'text-amber-800' },
  { key: 'with_coordinator', label: 'With coordinators', icon: UserCheck, bar: '#FB923C', tile: 'bg-orange-50 ring-orange-200', badge: 'bg-orange-100 text-orange-700', ink: 'text-orange-800' },
  { key: 'with_desk', label: 'With Travel Desk', icon: Landmark, bar: '#3B82F6', tile: 'bg-sky-50 ring-sky-200', badge: 'bg-sky-100 text-sky-700', ink: 'text-sky-800' },
  { key: 'approved', label: 'Approved', icon: BadgeCheck, bar: '#22C55E', tile: 'bg-green-50 ring-green-200', badge: 'bg-green-100 text-green-700', ink: 'text-green-800' },
  { key: 'paid', label: 'Paid', icon: Wallet, bar: '#14B8A6', tile: 'bg-teal-50 ring-teal-200', badge: 'bg-teal-100 text-teal-700', ink: 'text-teal-800' },
  { key: 'sent_back', label: 'Sent back', icon: CornerUpLeft, bar: '#EF4444', tile: 'bg-cyrixRed-50 ring-cyrixRed-200', badge: 'bg-cyrixRed-100 text-cyrixRed-700', ink: 'text-cyrixRed-800' },
] as const
const PERIODS = [['this', 'This month'], ['all', 'All time'], ['custom', 'Custom']] as const
type Period = typeof PERIODS[number][0]
type Sort = 'name' | 'cc' | 'claims' | 'km' | 'extra_pct' | 'total'

const firstOf = (back: number) => { const t = new Date(todayIso() + 'T00:00:00'); return new Date(t.getFullYear(), t.getMonth() - back, 1).toLocaleDateString('en-CA') }
const dayLong = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const monthLong = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const EARLIEST = firstOf(24)
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}%`)

export default function Finance() {
  const [period, setPeriod] = useState<Period>('this')
  const [custom, setCustom] = useState<[string, string]>([firstOf(0), todayIso()])
  const [choosing, setChoosing] = useState<0 | 1 | null>(null)
  const [centre, setCentre] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('total')
  const [asc, setAsc] = useState(false)
  // Names and cost centres A to Z first, figures highest first.
  const onSort = (k: Sort) => { if (k === sort) setAsc(!asc); else { setSort(k); setAsc(k === 'name' || k === 'cc') } }
  const go = useNavigate()
  const [all, setAll] = useState(false)
  // A press on a stage lists its claims, each opening view only (the user, 7 Dec: "how to see all requests?").
  const [stage, setStage] = useState<typeof STAGES[number]['key'] | null>(null)
  const [cq, setCq] = useState('')
  const [allClaims, setAllClaims] = useState(false)
  const [saving, setSaving] = useState(false)
  const [fail, setFail] = useState<string | null>(null)
  const [from, to] = period === 'all' ? [null, null] : period === 'custom' ? custom : [firstOf(0), todayIso()]
  // Every claim in the dates, not the newest 200 (te_0206; the user, 10 Dec).
  const { data: inbox, isLoading: inboxLoading } = useInboxAll(from, to, null, stage !== null)
  const where = !from ? 'All time' : period === 'this' ? monthLong(from) : from === to ? dayLong(from) : `${dayLong(from)} – ${dayLong(to!)}`
  const { data, isLoading, error } = useQuery({ queryKey: ['te_finance', from, to], queryFn: () => rpc<FinanceData>('te_finance', { p_from: from, p_to: to }) })

  const people = useMemo(() => {
    const s = q.trim().toLowerCase()
    const l = (data?.list ?? []).filter(p => (!centre || p.cc === centre) && (!s || p.name.toLowerCase().includes(s) || p.ecode.toLowerCase().includes(s)))
    const d = asc ? 1 : -1
    return [...l].sort((a, b) => d * (sort === 'name' || sort === 'cc' ? a[sort].localeCompare(b[sort]) : Number(a[sort] ?? -999) - Number(b[sort] ?? -999)))
  }, [data, centre, q, sort, asc])
  const shown = all || q.trim() ? people : people.slice(0, 10)
  const claims = useMemo(() => {
    if (!stage) return []
    const s = cq.trim().toLowerCase()
    const at = (st: string) => stage === 'sent_back' ? st === 'returned' || st === 'recalled' : st === stage
    return (inbox ?? []).filter(c => at(c.status) && !/^E(6666|7777|8888|9999)$/.test(c.ecode) && !/- test/i.test(c.name)
      && (!from || (!!c.first_day && c.first_day <= to! && (c.last_day ?? c.first_day) >= from))
      && (!s || c.name.toLowerCase().includes(s) || c.ecode.toLowerCase().includes(s) || (c.number ?? '').toLowerCase().includes(s)))
      .sort((a, b) => Number(b.total) - Number(a.total))
  }, [inbox, stage, cq, from, to])
  const pickStage = (k: typeof STAGES[number]['key']) => { setStage(stage === k ? null : k); setCq(''); setAllClaims(false) }

  const download = async () => {
    if (!data) return
    setSaving(true); setFail(null)
    try { const { exportFinance } = await import('@/lib/exportFinance'); await exportFinance(data, `Travel finance · ${where}`, STAGES.map(s => [s.key, s.label])) }
    catch (e) { setFail((e as Error).message) }
    finally { setSaving(false) }
  }
  const kinds = data ? ([['Travel', data.kinds.travel], ['DA', data.kinds.da], ['Room stay', data.kinds.hotel], ['Other', data.kinds.other]] as const) : []
  const top = data?.centres[0]?.total || 1

  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold text-ink-900"><Landmark className="h-5 w-5 text-violet-600" /> Finance</h1>

      {/* Excel in the date row (the user, 7 Dec). */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-3 overflow-hidden rounded-lg border border-ink-200 sm:flex-none">
          {PERIODS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setPeriod(k); setCentre(null) }}
              className={`h-10 px-2 text-sm font-semibold sm:px-4 ${period === k ? 'bg-ink-900 text-[color:rgb(var(--surface))]' : 'text-ink-700 hover:bg-ink-100'}`}>{l}</button>
          ))}
        </div>
        <button type="button" onClick={() => void download()} disabled={!data || saving}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-green-600 px-3 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60 sm:order-last sm:ml-auto">
          {saving ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />} Excel
        </button>
        {period === 'custom' && (
          <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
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
        {choosing !== null && (
          <Dialog title={choosing === 0 ? 'From' : 'To'} icon={<CalendarDays className="h-5 w-5 text-sky-600" />} onClose={() => setChoosing(null)}>
            <div className="mt-3">
              <MonthCalendar value={custom[choosing]} min={choosing === 0 ? EARLIEST : custom[0]} max={choosing === 0 ? custom[1] : todayIso()}
                onChange={v => { setCustom(choosing === 0 ? [v, custom[1]] : [custom[0], v]); setChoosing(null) }} />
            </div>
          </Dialog>
        )}
      </div>

      {fail && <p className="text-right text-xs text-cyrixRed-600">{fail}</p>}
      {error && <Alert kind="error">{(error as Error).message}</Alert>}
      {isLoading || !data ? <PageLoader /> : (
        <>
          <div className="card space-y-4 p-4">
            <div>
              <p className="text-sm text-ink-500">Claimed · {where}</p>
              <p className="text-4xl font-semibold tabular-nums text-ink-900 sm:text-5xl">{money(data.total)}</p>
              <p className="mt-1 text-sm text-ink-500">{[`${data.claims} claims`, `${data.people} people`, data.km != null ? km(data.km) : '', data.extra_pct != null ? `${pct(data.extra_pct)} extra km` : ''].filter(Boolean).join(' · ')}</p>
            </div>
            {data.total > 0 && (
              <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-ink-100">
                {STAGES.filter(s => data.stages[s.key].amount > 0).map(s => (
                  <span key={s.key} className="h-full" title={`${s.label} ${money(data.stages[s.key].amount)}`} style={{ background: s.bar, width: `${(data.stages[s.key].amount / data.total) * 100}%` }} />
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {STAGES.map(s => {
                const I = s.icon, v = data.stages[s.key]
                return (
                  <button key={s.key} type="button" onClick={() => pickStage(s.key)} aria-pressed={stage === s.key}
                    className={clsx('flex items-center gap-2.5 rounded-xl p-2.5 text-left ring-1', s.tile, v.claims === 0 && 'opacity-60', stage === s.key && 'ring-2 ring-ink-900 dark:ring-white')}>
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${s.badge}`}><I className="h-4 w-4" /></span>
                    <div className="min-w-0">
                      <p className={`truncate text-xs font-medium ${s.ink}`}>{s.label}</p>
                      <p className="text-base font-semibold tabular-nums text-ink-900">{money(v.amount)}</p>
                      <p className="text-[11px] text-ink-500">{v.claims} claims</p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {stage && (
            <section>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-ink-700">{STAGES.find(x => x.key === stage)!.label} · {claims.length} claims</h2>
                <button type="button" onClick={() => setStage(null)} className="btn-icon ml-auto" aria-label="Close"><X className="h-4 w-4" /></button>
              </div>
              <label className="relative mb-2 block">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input className="input !pl-8" placeholder="Name, E-code or claim no" value={cq} onChange={e => setCq(e.target.value)} />
              </label>
              {inboxLoading ? <PageLoader /> : (
                <div className="card divide-y divide-ink-100 overflow-hidden">
                  {claims.length === 0 && <p className="px-4 py-3 text-sm text-ink-500">No claim.</p>}
                  {(allClaims || cq.trim() ? claims : claims.slice(0, 20)).map(c => (
                    <Link key={c.id} to={`/claim/${c.id}`} state={{ from: 'finance' }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-ink-100/60">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink-900">{c.name} <span className="text-xs font-normal text-ink-500">{c.ecode}</span></span>
                        <span className="block truncate text-xs text-ink-500">{[c.number, c.cost_centre, `${c.days} days`, km(c.km), STATUS[c.status]?.label].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">{money(c.total)}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" />
                    </Link>
                  ))}
                </div>
              )}
              {!allClaims && !cq.trim() && claims.length > 20 && (
                <button type="button" onClick={() => setAllClaims(true)} className="mt-2 w-full rounded-lg border border-ink-200 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-100">Show all {claims.length}</button>
              )}
            </section>
          )}

          {data.total > 0 && (
            <div className="card p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-500">Expense type</p>
              <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {kinds.map(([l, v]) => {
                  const k = KIND_LOOK[l], I = k.icon, pct = Math.round((v / data.total) * 100)
                  return (
                    <div key={l} className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: k.color + '1F' }}><I className="mode-ink h-[18px] w-[18px]" style={inkVars(k)} /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-medium text-ink-800">{l}</span>
                          <span className="text-sm font-semibold tabular-nums text-ink-900">{money(v)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: k.color + '26' }}>
                            <span className="mode-bg block h-full rounded-full" style={{ ...inkVars(k), width: `${pct}%`, minWidth: v > 0 ? 4 : 0 }} />
                          </span>
                          <span className="mode-ink w-9 text-right text-xs font-semibold tabular-nums" style={inkVars(k)}>{pct}%</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {data.centres.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-ink-700">Cost centres</h2>
              <div className="card divide-y divide-ink-100 overflow-hidden">
                {data.centres.map(c => (
                  <button key={c.cc} type="button" onClick={() => { setCentre(centre === c.cc ? null : c.cc); setAll(false) }}
                    className={clsx('block w-full px-4 py-2.5 text-left hover:bg-ink-100/60', centre === c.cc && 'bg-violet-50')}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-sm font-medium text-ink-900">{c.cc} <span className="text-xs font-normal text-ink-500">· {c.people} people · {c.claims} claims</span></span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">{money(c.total)}</span>
                    </span>
                    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-ink-100"><span className="block h-full rounded-full bg-violet-500" style={{ width: `${(c.total / top) * 100}%` }} /></span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink-700"><Users className="h-4 w-4" /> People</h2>
              {centre && (
                <button type="button" onClick={() => setCentre(null)} className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-800">
                  {centre} <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <label className="relative mb-2 block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input className="input !pl-8" placeholder="Name or E-code" value={q} onChange={e => setQ(e.target.value)} />
            </label>
            {/* Columns that sort, in place of a sort box (the user, 7 Dec: "show this data in columns also, so sort button enough"). */}
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[38rem] text-sm">
                <thead className="border-b border-ink-100 bg-ink-50 text-xs">
                  <tr>
                    <th className="w-8 py-2.5 pl-4 text-left font-medium text-ink-400">#</th>
                    <SortHeader label="Person" col="name" className="text-left" sortKey={sort} asc={asc} onSort={onSort} />
                    <SortHeader label="Cost centre" col="cc" className="text-left" sortKey={sort} asc={asc} onSort={onSort} />
                    <SortHeader label="Claims" col="claims" align="right" sortKey={sort} asc={asc} onSort={onSort} />
                    <SortHeader label="Km" col="km" align="right" sortKey={sort} asc={asc} onSort={onSort} />
                    <SortHeader label="Extra km" col="extra_pct" align="right" sortKey={sort} asc={asc} onSort={onSort} />
                    <SortHeader label="Total" col="total" align="right" sortKey={sort} asc={asc} onSort={onSort} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {shown.length === 0 && <tr><td colSpan={7} className="px-4 py-3 text-ink-500">No one.</td></tr>}
                  {shown.map((p, i) => (
                    <tr key={p.ecode} onClick={() => go(`/approvals/person/${p.ecode}?tab=pending`, { state: { from: 'finance' } })} className="cursor-pointer hover:bg-ink-100/60">
                      <td className="py-2.5 pl-4 text-xs tabular-nums text-ink-400">{i + 1}</td>
                      <td className="max-w-[14rem] px-4 py-2.5"><span className="block truncate font-medium text-ink-900">{p.name} <span className="text-xs font-normal text-ink-500">{p.ecode}</span></span></td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-ink-700">{p.cc}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{p.claims}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-ink-700">{p.km != null ? km(p.km) : ''}</td>
                      {/* Bike and car km claimed against the map's (te_0199): red over 10%, amber over 0. */}
                      <td className={clsx('whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums', p.extra_pct == null ? 'text-ink-400' : p.extra_pct > 10 ? 'text-cyrixRed-600' : p.extra_pct > 0 ? 'text-amber-600' : 'text-ink-700')}>{pct(p.extra_pct)}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-ink-900">{money(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!all && !q.trim() && people.length > 10 && (
              <button type="button" onClick={() => setAll(true)} className="mt-2 w-full rounded-lg border border-ink-200 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-100">Show all {people.length}</button>
            )}
          </section>
        </>
      )}
    </div>
  )
}
