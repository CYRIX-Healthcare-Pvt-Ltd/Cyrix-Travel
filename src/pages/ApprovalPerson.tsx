import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, CheckCheck, Gauge, House, MapPin, Target, ReceiptIndianRupee, FileSpreadsheet, History, ReceiptText, Route, ShieldAlert, TriangleAlert, Wallet } from 'lucide-react'
import ApproveAll from '@/components/ApproveAll'
import { exportApprovals } from '@/lib/exportApprovals'
import { initialsOf } from '@/components/Avatar'
import { useAsk } from '@/components/Ask'
import { PageLoader } from '@/components/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MODES, STATUS, claimName, dayRange, km, money, rideAmount, rpc, useClaimAction, useInboxAll, type ClaimData } from '@/lib/claims'
import { TABS, useClaimsData } from '@/pages/Inbox'
import { claimIssues } from '@/pages/ClaimPage'

/*
  One person's claims in Approvals (te_0080; the user, 27 Oct: "on click it should go the tab, instead of expanding
  down"): who and the cost centre, a short summary, each claim with its number, km, where it started and ended and its
  amount, View for the claim itself, and Approve all for this person's claims waiting on whoever looks.
*/
export default function ApprovalPerson() {
  const { id } = useParams()
  const ask = useAsk()
  const go = useNavigate()
  // From Finance (te_0197): its claims open with the way back to this page and on to Finance.
  const here = useLocation()
  const fin = (here.state as { from?: string } | null)?.from === 'finance'
  // Back from the claim comes to this person's page, from Approvals too (the user, 17 Dec: it went to the main list).
  const openClaim = (claim: string) => go(`/claim/${claim}`, { state: { from: fin ? 'finance' : 'approvals', person: here.pathname + here.search, name: all[0]?.name ?? 'Back' } })
  // All the person's claims, not only among the newest 200 (te_0206); by employee code from Summary, everyone's.
  const { data, isLoading } = useInboxAll(null, null, id && /^[0-9a-f-]{36}$/i.test(id) ? id : null)
  const qc = useQueryClient()
  // The tab the person was opened from in Approvals.
  const asked = useSearchParams()[0].get('tab')
  const tab = TABS.find(([k]) => k === asked)?.[0] ?? 'waiting'
  const [approving, setApproving] = useState(false)
  const act = useClaimAction()
  const [fail, setFail] = useState<string | null>(null)
  const failRef = useRef<HTMLParagraphElement>(null)
  // By id from Approvals, by employee code from Summary (the user, 21 Nov: Sunil's row opened Approvals, not Sunil).
  const all = (data ?? []).filter(c => c.employee_id === id || c.ecode === id)
  const list = all.filter(c => (tab === 'waiting' ? c.waiting : tab === 'pending' ? !c.waiting && c.status !== 'paid' : !c.waiting && c.status === 'paid'))
  // Each claim whole, opened out under its row (the user, 29 Oct: the director found it "very blank").
  const full = useClaimsData(list.map(c => c.id))
  // Days whose first ride started outside the home circle, a claim each (te_0180; the user, 1 Dec).
  const awayIds = list.map(c => c.id)
  const { data: away } = useQuery({ queryKey: ['te_claims_away', awayIds], enabled: awayIds.length > 0, queryFn: () => rpc<Record<string, number>>('te_claims_away', { p_claims: awayIds }) })
  const issues = Object.fromEntries(list.filter(c => c.waiting && full[c.id]).map(c => [c.id, claimIssues(full[c.id]!)]))
  if (isLoading) return <PageLoader />
  const who = all[0]
  const sum = (k: 'total' | 'km' | 'travel' | 'da' | 'hotel' | 'other') => list.reduce((t, c) => t + Number(c[k] ?? 0), 0)
  const red = list.filter(c => issues[c.id]?.some(i => i.level === 'approve')).length
  // Every claim waiting on this person, at whichever step: manager, coordinator or Travel Desk (the user, 27 Oct: "whr is approval all?").
  const managerOnes = list.filter(c => c.waiting && !c.asks && ['with_manager', 'with_coordinator', 'with_desk'].includes(c.status))
  const tabName = TABS.find(([k]) => k === tab)?.[1] ?? ''
  // Each claim on its own: asks first (claim · person · amount, and what is out of policy), then approves (the user, 26 Oct: decisions ask first).
  const approveOne = async (c: typeof list[number], why: string[]) => {
    setFail(null)
    const what = c.number ?? claimName(c.month, c.part)
    if (!(await ask.confirm({ title: `Approve ${what}?`, body: [`${c.name} · ${money(c.total)}`, ...why].join('\n'), yes: 'Approve', icon: Check, go: true }))) return
    try {
      await act.mutateAsync({ fn: 'te_decide', args: { p_claim: c.id, p_approve: true, p_note: '' } })
      await ask.alert('Claim approved', `${what} · ${c.name} approved.`, 'success')
    } catch (e) { setFail((e as Error).message); window.setTimeout(() => failRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50) }
  }
  // By purpose: days and rupees, from each day's purpose; and the places most gone to, home and office aside.
  const short = (x: string | null) => (x ? x.split(',')[0].trim() : '')
  const byPurpose = new Map<string, { days: number; amount: number }>(), visits = new Map<string, number>()
  for (const c of list) {
    const d = full[c.id]; if (!d) continue
    for (const x of d.days) {
      const k = x.purpose || 'Not given'
      const amt = x.rides.reduce((t, r) => t + rideAmount(r, d.rule), 0) + Number(x.da_amount) + x.expenses.reduce((t, e) => t + Number(e.amount), 0) + (x.hotel && !x.room_by ? Number(x.hotel.amount) : 0)
      const v = byPurpose.get(k) ?? { days: 0, amount: 0 }; byPurpose.set(k, { days: v.days + 1, amount: v.amount + amt })
      for (const r of x.rides) { const to = short(r.to_name); if (to && !/^home$/i.test(to) && !/^cyrix/i.test(to)) visits.set(to, (visits.get(to) ?? 0) + 1) }
    }
  }
  const purposes = [...byPurpose].sort((a, b) => b[1].amount - a[1].amount)
  const topPlaces = [...visits].sort((a, b) => b[1] - a[1]).slice(0, 3)
  /*
    The summary as coloured tiles, each with its picture (the user, 27 Oct: "show total km also beautifully", "looks
    very plain"); hotel after the other expenses, as in the day.
  */
  // Km, then the claim with what it is made of, small inside it (the user, 27 Oct: "add km then claim ie travel + da inside as small").
  const parts = [
    { label: 'Travel', v: sum('travel'), dot: 'bg-sky-500' }, { label: 'DA', v: sum('da'), dot: 'bg-emerald-500' },
    { label: 'Other', v: sum('other'), dot: 'bg-amber-500' }, { label: 'Room stay', v: sum('hotel'), dot: 'bg-violet-500' },
  ].filter(p => p.v > 0)
  // This person's claims before these, as far as Approvals has them: the last three.
  const firstMonth = list.reduce((m, c) => (c.month < m ? c.month : m), list[0]?.month ?? '')
  const earlier = all.filter(c => !list.includes(c) && c.month < firstMonth).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 3)
  const avg = earlier.length ? earlier.reduce((t, c) => t + Number(c.total), 0) / earlier.length : 0
  const per = list.length ? sum('total') / list.length : 0
  const change = avg > 0 ? `This claim ${per >= avg ? '+' : '−'}${Math.round(Math.abs(per - avg) / avg * 100)}%` : undefined
  // What the person was given in advance and no claim has taken yet (te_0063).
  const box = list.map(c => full[c.id]?.claim.advance_box).find(Boolean)
  const open = box ? Math.max(0, Number(box.given) - Number(box.before) - list.reduce((t, c) => t + Number(full[c.id]?.claim.advance ?? 0), 0)) : 0
  /*
    Km claimed over the map's on bike and car rides (the user, 1 Dec: "above grid data
    show 2,4").
  */
  let kmClaimed = 0, kmMap = 0
  for (const c of list) {
    const d = full[c.id]; if (!d) continue
    for (const x of d.days) {
      for (const r of x.rides) if (MODES[r.mode]?.perKm && r.claimed_km != null && r.map_km) { kmClaimed += Number(r.claimed_km); kmMap += Number(r.map_km) }
    }
  }
  const overPct = kmMap > 0 ? Math.round((kmClaimed - kmMap) / kmMap * 100) : 0
  const awayDays = list.reduce((t, c) => t + (away?.[c.id] ?? 0), 0), allDays = list.reduce((t, c) => t + Number(c.days ?? 0), 0)
  const tiles: Array<{ label: string; value: string; sub?: string; show: boolean; icon: typeof Route; tone: string; wide: boolean }> = [
    // In the user's order (1 Dec): claim, km, km over map, average, out of policy, away from home; the rest after.
    { label: 'Claim', value: money(sum('total')), show: true, icon: ReceiptText, tone: 'sky', wide: true },
    { label: 'Km', value: km(sum('km')), show: sum('km') > 0, icon: Route, tone: 'ink', wide: false },
    { label: 'Km over map', value: overPct === 0 ? 'Same as map' : `${overPct > 0 ? '+' : ''}${overPct}%`, sub: `bike & car ${km(kmClaimed)} · map ${km(kmMap)}`, show: kmMap > 0, icon: Gauge, tone: overPct >= 10 ? 'amber' : 'ink', wide: false },
    { label: 'Average per claim', value: money(per), sub: `${list.length} ${list.length === 1 ? 'claim' : 'claims'}`, show: list.length > 0, icon: ReceiptIndianRupee, tone: 'ink', wide: false },
    { label: 'Out of policy', value: `${red} ${red === 1 ? 'claim' : 'claims'}`, show: red > 0, icon: ShieldAlert, tone: 'cyrixRed', wide: false },
    // Days started away from home, summed (te_0180; the user, 1 Dec).
    { label: 'Started away from home', value: `${awayDays} of ${allDays} ${allDays === 1 ? 'day' : 'days'}`, show: away != null, icon: House, tone: awayDays ? 'amber' : 'ink', wide: false },
    { label: earlier.length === 1 ? 'Last claim' : `Last ${earlier.length} claims, average`, value: money(avg), sub: change, show: earlier.length > 0, icon: History, tone: 'ink', wide: false },
    { label: 'Advance not settled', value: money(open), show: open > 0, icon: Wallet, tone: 'amber', wide: false },
  ].filter(t => t.show)
  // Written out whole, so Tailwind keeps them.
  const TONE: Record<string, { tile: string; dot: string; ink: string }> = {
    // Km in grey, apart from the rupees (teal beside the DA's green read as one).
    ink: { tile: 'bg-ink-50 ring-ink-200', dot: 'bg-ink-100 text-ink-700', ink: 'text-ink-700' },
    sky: { tile: 'bg-sky-50 ring-sky-200', dot: 'bg-sky-100 text-sky-700', ink: 'text-sky-800' },
    amber: { tile: 'bg-amber-50 ring-amber-200', dot: 'bg-amber-100 text-amber-700', ink: 'text-amber-800' },
    cyrixRed: { tile: 'bg-cyrixRed-50 ring-cyrixRed-200', dot: 'bg-cyrixRed-100 text-cyrixRed-700', ink: 'text-cyrixRed-800' },
  }

  return (
    <div className="space-y-4">
      {/* Opened from Finance, back goes to Finance (the user, 7 Dec). */}
      {fin
        ? <Link to="/finance" className="inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-900"><ArrowLeft className="h-4 w-4" /> Finance</Link>
        : <Link to="/approvals" state={{ tab }} className="inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-900"><ArrowLeft className="h-4 w-4" /> Approvals</Link>}
      {!who ? <div className="card p-6 text-center text-sm text-ink-500">Nothing here now.</div> : <>
        <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-semibold text-teal-800">{initialsOf(who.name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-ink-900">{who.name} <span className="text-xs font-normal text-ink-500">{who.ecode}</span></p>
            <p className="truncate text-xs text-ink-500">{who.cost_centre ?? 'No cost centre'} · {list.length} {list.length === 1 ? 'claim' : 'claims'} {tabName.toLowerCase()}</p>
          </div>
          <span className="text-right text-lg font-semibold text-ink-900">{money(sum('total'))}</span>
          {/* Excel small, Approve all beside it on one line (the user, 2 Dec). */}
          <div className="flex w-full gap-2 sm:w-auto">
          <button type="button" className="btn-lift inline-flex items-center justify-center gap-2 rounded-lg border border-green-600/40 px-3 text-sm font-semibold text-green-700 hover:bg-green-50 h-10 shrink-0" disabled={!all.length}
            onClick={async () => {
              // Every claim of the person, approved or not, its status in its column (the user, 10 Dec).
              const whole: Record<string, ClaimData | null> = { ...full }
              const missing = all.filter(c => whole[c.id] === undefined).map(c => c.id)
              for (let i = 0; i < missing.length; i += 6) await Promise.all(missing.slice(i, i + 6).map(async x => {
                try { whole[x] = await qc.fetchQuery({ queryKey: ['te_claim', x], queryFn: () => rpc<ClaimData>('te_claim', { p_claim: x }), staleTime: 60_000 }) } catch { whole[x] = null }
              }))
              await exportApprovals({ file: `${who.ecode} ${who.name} - Travel claims`, heading: `${who.name} (${who.ecode}) · Travel claims`, rows: all, full: whole })
            }}>
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </button>
          {/* At the top, not under a hundred claims (the user, 27 Oct: "why approve all down? what if 100 entries?"). */}
          {managerOnes.length > 0 && (
            <button type="button" className="btn-primary btn-go min-w-0 flex-1 sm:flex-none" onClick={() => setApproving(true)}>
              <CheckCheck className="h-4 w-4" /> Approve all {managerOnes.length} · {money(managerOnes.reduce((t, c) => t + Number(c.total), 0))}
            </button>
          )}
          </div>
          {/* The summary in the same card, small, so the claims start high on the page (the user, 30 Oct: "compact this and move summary up"). */}
          {list.length > 0 && (
            /*
              One row of tiles under the name (the user, 1 Dec: "merge it into 2 rows"): the figures as wide as they
              need, then By purpose and Most visited as two more tiles sharing what is left, long names cut short.
            */
            // Two fixed lines whatever the zoom (the user, 1 Dec: "why zooming out make by purpose up?").
            // Phones: no figures, the claims first (the user, 2 Dec: "in phone dont show that summary").
            <div className="hidden w-full gap-1.5 border-t border-ink-100 pt-3 sm:grid">
            <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
              {tiles.map((t, k) => {
                const I = t.icon, c = TONE[t.tone]
                const lone = k === tiles.length - 1 && tiles.length % 2 === 1
                return (
                  <div key={t.label} className={`min-w-0 shrink-0 rounded-lg sm:grow px-2.5 py-1.5 ring-1 ${c.tile}${(t.wide && parts.length > 1) || lone ? ' col-span-2' : ''}`}>
                    <p className={`flex items-center gap-1 truncate text-[11px] font-medium ${c.ink}`}><I className="h-3.5 w-3.5 shrink-0" />{t.label}</p>
                    {/* The claim's parts beside its amount, so every tile is two lines (the user, 1 Dec: "making row height more"). */}
                    <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm font-semibold tabular-nums text-ink-900"><span className="truncate">{t.value}</span>{t.sub && <span className="text-[11px] font-normal text-ink-500">{t.sub}</span>}
                      {t.label === 'Claim' && parts.map(p => <span key={p.label} className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-normal text-ink-600"><span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} />{p.label} {money(p.v)}</span>)}
                    </p>
                  </div>
                )
              })}
            </div>
            <div className="grid gap-1.5 md:grid-cols-2">
              {purposes.length > 0 && (
                <div className="min-w-0 rounded-lg bg-violet-50 px-2.5 py-1.5 ring-1 ring-violet-200" title={purposes.map(([n, v]) => `${n} · ${v.days} ${v.days === 1 ? 'day' : 'days'} · ${money(v.amount)}`).join('\n')}>
                  <p className="flex items-center gap-1 truncate text-[11px] font-medium text-violet-800"><Target className="h-3.5 w-3.5 shrink-0" />By purpose</p>
                  <p className="flex min-w-0 flex-wrap gap-x-3 text-xs">
                    {purposes.slice(0, 4).map(([name, v]) => (
                      <span key={name} className="inline-flex min-w-0 max-w-full items-baseline gap-1">
                        <span className="max-w-[12rem] truncate font-medium text-ink-900">{name}</span>
                        <span className="shrink-0 text-ink-500">{v.days} {v.days === 1 ? 'day' : 'days'}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-violet-800">{money(v.amount)}</span>
                      </span>
                    ))}
                  </p>
                </div>
              )}
              {topPlaces.length > 0 && (
                <div className="min-w-0 rounded-lg bg-rose-50 px-2.5 py-1.5 ring-1 ring-rose-200" title={topPlaces.map(([n, v]) => `${n} · ${v} ${v === 1 ? 'visit' : 'visits'}`).join('\n')}>
                  <p className="flex items-center gap-1 truncate text-[11px] font-medium text-cyrixRed-800"><MapPin className="h-3.5 w-3.5 shrink-0" />Most visited</p>
                  <p className="flex min-w-0 flex-wrap gap-x-3 text-xs">
                    {topPlaces.map(([name, n], i) => (
                      <span key={name} className="inline-flex min-w-0 max-w-full items-baseline gap-1">
                        <span className="shrink-0 font-bold text-rose-700">{i + 1}</span>
                        <span className="max-w-[12rem] truncate font-medium text-ink-900">{name}</span>
                        <span className="shrink-0 text-ink-500">{n} {n === 1 ? 'visit' : 'visits'}</span>
                      </span>
                    ))}
                  </p>
                </div>
              )}
            </div>
            </div>
          )}
        </div>

        {/* One line a claim, as in the Excel, with its own Approve at the end (the user, 29 Oct). */}
        {list.length === 0 ? <div className="card p-6 text-center text-sm text-ink-500">Nothing {tabName.toLowerCase()} for {who.name.split(' ')[0]}.</div> : (
          <>
          {/* Phones: one card a claim instead of the wide table (the user, 2 Dec). */}
          <div className="space-y-2 sm:hidden">
            {list.map(c => {
              const s = STATUS[c.status] ?? STATUS.draft
              const found = issues[c.id] ?? [], bad = found.some(i => i.level === 'approve'), I = bad ? ShieldAlert : TriangleAlert
              const mine = c.waiting && !c.asks && ['with_manager', 'with_coordinator', 'with_desk'].includes(c.status)
              const other = Number(c.other ?? 0) + Number(c.hotel ?? 0)
              const parts = [Number(c.travel) > 0 && `Travel ${money(c.travel)}`, Number(c.da) > 0 && `DA ${money(c.da)}`, other > 0 && `Other ${money(other)}`].filter(Boolean).join(' · ')
              const tags = (away?.[c.id] || (tab === 'waiting' && found.length > 0)) as boolean
              return (
                <div key={c.id} role="link" tabIndex={0} className="card cursor-pointer p-3"
                  onClick={() => openClaim(c.id)} onKeyDown={e => { if (e.key === 'Enter') openClaim(c.id) }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate"><b className="font-semibold text-ink-900">{c.number}</b> <span className="text-xs text-ink-500">{claimName(c.month, c.part)}</span></span>
                    <b className="shrink-0 font-semibold tabular-nums text-ink-900">{money(c.total)}</b>
                  </div>
                  <div className="mt-0.5 text-xs text-ink-600">{dayRange(c.first_day, c.last_day)}{c.km > 0 && ` · ${km(c.km)}`}</div>
                  {parts && <div className="text-xs text-ink-600">{parts}</div>}
                  {(tags || mine || c.asks || tab !== 'waiting') && (
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {away?.[c.id] ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800"><TriangleAlert className="h-3.5 w-3.5" />{away[c.id]} {away[c.id] === 1 ? 'day' : 'days'} away</span> : null}
                        {tab !== 'waiting' ? <span className={`badge ${s.tone}`}>{s.label}</span> : found.length > 0 && (
                          <button type="button" onClick={e => { e.stopPropagation(); void ask.alert(`${c.number ?? ''} · ${bad ? 'Out of policy' : 'To check'}`, found.map(i => i.title).join('\n'), bad ? 'warn' : 'info') }}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${bad ? 'bg-cyrixRed-100 text-cyrixRed-700' : 'bg-ink-100 text-ink-700 ring-1 ring-ink-200'}`}>
                            <I className={`h-3.5 w-3.5 ${bad ? '' : 'text-amber-600'}`} />{found.length}
                          </button>
                        )}
                      </span>
                      <span className="shrink-0">
                        {c.asks && <span className="badge bg-orange-100 text-orange-900">{c.asks === 'edit' ? 'Asks to edit' : 'Asks to delete'}</span>}
                        {mine && (
                          <button type="button" className="btn-primary btn-go !px-3 !py-1.5 text-xs" disabled={act.isPending} onClick={e => { e.stopPropagation(); void approveOne(c, found.map(i => i.title)) }}>
                            <Check className="h-3.5 w-3.5" /> Approve
                          </button>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div className="card hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="whitespace-nowrap border-b border-ink-100 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                  <th className="px-3 py-2">Claim</th><th className="px-3 py-2">Dates</th><th className="px-3 py-2 text-right">Km</th><th className="px-3 py-2">From home</th>
                  <th className="px-3 py-2 text-right">Travel</th><th className="px-3 py-2 text-right">DA</th><th className="px-3 py-2 text-right">Other</th>
                  <th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2" /><th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {list.map(c => {
                  const s = STATUS[c.status] ?? STATUS.draft
                  const found = issues[c.id] ?? [], bad = found.some(i => i.level === 'approve'), I = bad ? ShieldAlert : TriangleAlert
                  const mine = c.waiting && !c.asks && ['with_manager', 'with_coordinator', 'with_desk'].includes(c.status)
                  const other = Number(c.other ?? 0) + Number(c.hotel ?? 0)
                  return (
                    <tr key={c.id} role="link" tabIndex={0} className="cursor-pointer whitespace-nowrap transition-colors hover:bg-ink-50"
                      onClick={() => openClaim(c.id)} onKeyDown={e => { if (e.key === 'Enter') openClaim(c.id) }}>
                      <td className="px-3 py-2.5"><b className="font-semibold text-ink-900">{c.number}</b> <span className="text-xs text-ink-500">{claimName(c.month, c.part)}</span></td>
                      <td className="px-3 py-2.5 text-ink-700">{dayRange(c.first_day, c.last_day)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-700">{c.km > 0 ? km(c.km) : '—'}</td>
                      <td className="px-3 py-2.5">{away?.[c.id] ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800"><TriangleAlert className="h-3.5 w-3.5" />{away[c.id]} {away[c.id] === 1 ? 'day' : 'days'} away</span> : <span className="text-ink-300">—</span>}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-700">{Number(c.travel) > 0 ? money(c.travel) : '—'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-700">{Number(c.da) > 0 ? money(c.da) : '—'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink-700">{other > 0 ? money(other) : '—'}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-ink-900">{money(c.total)}</td>
                      <td className="px-3 py-2.5">
                        {tab !== 'waiting' ? <span className={`badge ${s.tone}`}>{s.label}</span> : found.length > 0 && (
                          <button type="button" title={found.map(i => i.title).join(', ')} onClick={e => { e.stopPropagation(); void ask.alert(`${c.number ?? ''} · ${bad ? 'Out of policy' : 'To check'}`, found.map(i => i.title).join('\n'), bad ? 'warn' : 'info') }}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${bad ? 'bg-cyrixRed-100 text-cyrixRed-700' : 'bg-ink-100 text-ink-700 ring-1 ring-ink-200'}`}>
                            <I className={`h-3.5 w-3.5 ${bad ? '' : 'text-amber-600'}`} />{found.length}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {c.asks && <span className="badge bg-orange-100 text-orange-900">{c.asks === 'edit' ? 'Asks to edit' : 'Asks to delete'}</span>}
                        {mine && (
                          <button type="button" className="btn-primary btn-go !px-3 !py-1.5 text-xs" disabled={act.isPending} onClick={e => { e.stopPropagation(); void approveOne(c, found.map(i => i.title)) }}>
                            <Check className="h-3.5 w-3.5" /> Approve
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {fail && <p ref={failRef} className="rounded-lg bg-cyrixRed-50 px-3 py-2 text-xs text-cyrixRed-700 ring-1 ring-cyrixRed-200">{fail}</p>}

        {approving && <ApproveAll list={managerOnes} onClose={() => setApproving(false)} />}
      </>}
    </div>
  )
}
