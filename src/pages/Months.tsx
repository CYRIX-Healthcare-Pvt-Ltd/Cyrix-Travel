import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BriefcaseBusiness, ChevronRight, FileSpreadsheet, Paperclip, Pencil, ReceiptText, Send, Trash2, Undo2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAsk } from '@/components/Ask'
import { Alert, PageLoader, Spinner } from '@/components/ui'
import { STATUS, STATUS_HUE, claimName, dayRange, editable, km, money, rpc, useMyClaims, type ClaimData } from '@/lib/claims'
import AddClaim from '@/components/AddClaim'
import MyKmCard from '@/components/MyKmCard'
import { TICKET_TEST, copyTicketReports } from '@/components/TicketLookup'
import { PlaceChips, useClaimFilter } from '@/components/ClaimRows'

/*
  The person's claims, a month each (the user, 17 Oct: report periods are calendar months). This
  month's is opened, or made, with one press; last month's too while it can still be sent.
*/
export default function Months() {
  const nav = useNavigate()
  const { data, isLoading, error } = useMyClaims()
  const qc = useQueryClient()
  const ask = useAsk()
  const [err, setErr] = useState<string | null>(null)
  const find = useClaimFilter('te.claims')
  // Deleting a claim (the user, 17 Oct): at once while it is a draft or recalled; otherwise the manager approves (claim page).
  // The days on it are named (the user, 15 Dec: E1476 deleted "today's claim" and the day before, saved in the same draft, went too).
  const remove = async (id: string, label: string, days: string) => {
    if (!(await ask.confirm({ title: 'Delete this claim?', body: `The ${label} claim${days ? ` with ${days}` : ''} and everything on it will be deleted.`, yes: 'Delete claim', danger: true }))) return
    setErr(null)
    try {
      // The bills first: once the claim is gone, storage has nothing left to allow removing them.
      const paths = (await rpc<ClaimData>('te_claim', { p_claim: id })).bills.map(b => b.path)
      if (paths.length) await supabase.storage.from('te-bills').remove(paths)
      await rpc('te_delete_claim', { p_claim: id })
      await qc.invalidateQueries({ queryKey: ['te_my_claims'] })
    } catch (e) { setErr((e as Error).message) }
  }
  /*
    The claims shown, as Excel (the user, 2 Nov: "user want download excel in my claims … based on the date filters selected …
    all in single sheet … and a summary sheet too"): each one whole, four at a time.
  */
  const [xl, setXl] = useState<'busy' | string | null>(null)
  const download = async (list: Array<{ id: string }>) => {
    setXl('busy')
    try {
      const full: ClaimData[] = []
      for (let i = 0; i < list.length; i += 4) full.push(...await Promise.all(list.slice(i, i + 4).map(c => rpc<ClaimData>('te_claim', { p_claim: c.id }))))
      const days = full.filter(d => d.days.length)
      if (!days.length) { setXl('No days on these claims yet.'); return }
      const { exportClaims } = await import('@/lib/exportClaim')
      await exportClaims(days, find.label)
      setXl(null)
    } catch (e) { setXl((e as Error).message) }
  }
  /*
    Send all (the user, 15 Dec): every claim not sent yet that has days goes to the manager in one press, each through
    te_submit as Send does; one that cannot go yet is named with why, and the rest still go.
  */
  const [sending, setSending] = useState(false)
  const ready = (data ?? []).filter(c => editable(c.status) && c.days > 0)
  const nameOf = (c: (typeof ready)[number]) => {
    const d0 = c.first_day ? Number(c.first_day.slice(8, 10)) : 0, d1 = c.last_day ? Number(c.last_day.slice(8, 10)) : 0
    return `${d0 ? (d0 === d1 ? `${ordinal(d0)} ` : `${ordinal(d0)}–${ordinal(d1)} `) : ''}${claimName(c.month, c.part)}`
  }
  const sendAll = async () => {
    setErr(null)
    if (!(await ask.confirm({ title: ready.length > 1 ? `Send all ${ready.length} claims?` : 'Send this claim?', body: ready.map(c => `${nameOf(c)} · ${money(c.total)}`).join('\n'), yes: ready.length > 1 ? 'Send all' : 'Send', icon: Send, go: true }))) return
    setSending(true)
    const sent: string[] = [], failed: string[] = []
    for (const c of ready) {
      if (c.bills_missing > 0) { failed.push(`${nameOf(c)}: ${c.bills_missing} bill${c.bills_missing > 1 ? 's' : ''} needed`); continue }
      try {
        const full = await rpc<ClaimData>('te_claim', { p_claim: c.id })
        // The BEMP service reports saved with the claim first, as Send does (test accounts).
        if (TICKET_TEST.has((full.claim.ecode ?? '').toUpperCase())) await copyTicketReports(c.id, full.days.flatMap(d => d.tickets.map(t => ({ ...t, project: d.rides.find(r => r.id === t.ride_id)?.project ?? null }))), full.bills)
        const no = await rpc<string>('te_submit', { p_claim: c.id })
        sent.push(typeof no === 'string' ? no : nameOf(c))
      } catch (e) { failed.push(`${nameOf(c)}: ${(e as Error).message}`) }
    }
    setSending(false)
    await qc.invalidateQueries({ queryKey: ['te_my_claims'] })
    const body = [sent.length && `Sent: ${sent.join(', ')}`, failed.length && `Not sent:\n${failed.join('\n')}`].filter(Boolean).join('\n\n')
    void ask.alert(failed.length ? (sent.length ? `${sent.length} sent, ${failed.length} not sent` : 'Not sent') : `${sent.length} claims sent`, body, failed.length ? 'warn' : 'success')
  }
  if (isLoading) return <PageLoader />
  const shown = (data ?? []).filter(find.test)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold text-ink-900"><ReceiptText className="h-5 w-5 text-amber-600" /> My claims</h1>
        <div className="flex flex-wrap gap-2">
          <AddClaim />
        </div>
      </div>
      <MyKmCard />
      {(err || error) && <Alert kind="error">{err ?? (error as Error).message}</Alert>}
      {(data?.length ?? 0) > 0 && find.bar(
        <button type="button" disabled={xl === 'busy' || !shown.length} onClick={() => void download(shown)}
          className="btn-lift inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-green-600/40 px-3 lg:px-4 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50 lg:w-auto">
          {xl === 'busy' ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />} Excel
        </button>,
      )}
      {ready.length > 0 && (
        <button type="button" disabled={sending} onClick={() => void sendAll()} className="btn-primary h-11 w-full justify-center text-sm font-semibold sm:ml-auto sm:flex sm:w-auto">
          {sending ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} {`Send ${ready.length} claim${ready.length > 1 ? 's' : ''} to manager`}
        </button>
      )}
      {xl && xl !== 'busy' && <Alert kind="error">{xl}</Alert>}
      {!data?.length ? (
        <div className="card p-8 text-center text-sm text-ink-500">No claims yet. Start this month's, then add each day you travelled.</div>
      ) : !shown.length ? (
        <div className="card p-8 text-center text-sm text-ink-500">{find.empty}</div>
      ) : (
        /* Phones: each claim its own card with a gap (the user, 2 Dec); one table-like card from sm. */
        <div className="space-y-2 sm:card sm:space-y-0 sm:divide-y sm:divide-ink-100 sm:overflow-hidden">
          {shown.map(c => {
            const s = STATUS[c.status] ?? STATUS.draft
            const acts = (<>
                {(editable(c.status) || c.status === 'with_manager') && (
                  <button type="button" className="btn-icon text-violet-700" aria-label="Edit claim" title={c.status === 'with_manager' ? 'Recall to edit' : 'Edit'}
                    onClick={async e => {
                      e.preventDefault(); e.stopPropagation()
                      if (c.status === 'with_manager') {
                        if (!(await ask.confirm({ title: 'Recall to edit?', body: `${c.number ?? 'This claim'} comes back from your manager so you can change bills or km. Send it again when done.`, yes: 'Recall', icon: Undo2 }))) return
                        try { await rpc('te_recall', { p_claim: c.id }); await qc.invalidateQueries({ queryKey: ['te_my_claims'] }) } catch (x) { setErr((x as Error).message); return }
                      }
                      nav(`/claim/${c.id}?edit=1`)
                    }}><Pencil className="h-4 w-4" /></button>
                )}
                {(c.status === 'draft' || c.status === 'recalled') && (
                  <button type="button" className="btn-icon text-cyrixRed-600" aria-label="Delete claim" title="Delete claim"
                    onClick={e => { e.preventDefault(); e.stopPropagation(); void remove(c.id, claimName(c.month, c.part), c.first_day ? `${dayRange(c.first_day, c.last_day)}${c.days > 1 ? ` (${c.days} days)` : ''}` : '') }}><Trash2 className="h-4 w-4" /></button>
                )}
            </>)
            const d0 = c.first_day ? Number(c.first_day.slice(8, 10)) : 0, d1 = c.last_day ? Number(c.last_day.slice(8, 10)) : 0
            const title = `${c.number ? `${c.number} · ` : ''}${d0 ? (d0 === d1 ? `${ordinal(d0)} ` : `${ordinal(d0)}–${ordinal(d1)} `) : ''}${claimName(c.month, c.part)}${c.number ? '' : ' claim'}`
            return (
              /* One grid for every row (the user, 18 Oct: "doesn't look uniform"): on a phone the number and
                 amount on top, the status and buttons under; on a computer one line in fixed columns. */
              <Link key={c.id} to={`/claim/${c.id}`} style={{ borderLeft: `4px solid ${STATUS_HUE[c.status] ?? STATUS_HUE.draft}` }} className="card block !rounded-xl px-3 py-2.5 hover:bg-ink-100/60 sm:!rounded-none sm:!border-0 sm:!shadow-none sm:grid sm:items-center sm:gap-x-3 sm:gap-y-2 sm:px-4 sm:py-3 sm:grid-cols-[minmax(0,1fr)_11rem_6rem_7.5rem] lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_11rem_6rem_7.5rem]">
                {/* Phones: "1st Dec-26 claim" + status, places under, total and icons right (the user, 2 Dec). */}
                <div className="flex items-center gap-2 sm:hidden">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm font-bold text-ink-900">{title}</span><span className={`badge w-[5.75rem] shrink-0 justify-center whitespace-nowrap !px-1 !py-0 text-center !text-[10px] ${s.tone}`}>{s.label}</span></p>
                    <p className="truncate text-xs text-ink-600">{c.places?.length ? c.places.join(' · ') : dayRange(c.first_day, c.last_day)}</p>
                    {c.bills_missing > 0 && <p className="text-xs font-semibold text-cyrixRed-700">{c.bills_missing} bill{c.bills_missing > 1 ? 's' : ''} needed</p>}
                  </div>
                  <span className="flex w-16 shrink-0 flex-col items-end"><b className="text-base font-semibold text-ink-900">{money(c.total)}</b>{c.km > 0 && <span className="text-[11px] text-ink-500">{km(c.km)}</span>}</span>
                </div>
                <div className="hidden min-w-0 sm:block">
                  <p className="flex items-baseline gap-2 whitespace-nowrap">
                    <span className="text-base font-bold text-ink-900">{c.number ?? 'Not sent yet'}</span>
                    <span className="text-sm text-ink-500">{claimName(c.month, c.part)}</span>
                  </p>
                  <p className="truncate text-xs text-ink-600">{dayRange(c.first_day, c.last_day)}{c.days > 1 ? ` · ${c.days} days` : ''}{c.km > 0 ? ` · ${km(c.km)}` : ''}</p>
                  {/* What is still missing and where it stands; no mode icons (the user, 23 Oct, as on Approvals). */}
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                    {c.deputation && <span title={c.deputation} className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800"><BriefcaseBusiness className="h-3 w-3" />Deputation</span>}
                    {c.bills_missing > 0 && <span className="inline-flex items-center gap-1 font-semibold text-cyrixRed-700"><Paperclip className="h-3.5 w-3.5" />{c.bills_missing} bill{c.bills_missing > 1 ? 's' : ''} needed</span>}
                    {c.status === 'returned' || c.status === 'recalled' ? (c.returned_at && <span className="text-ink-500">{c.status === 'returned' ? 'Sent back' : 'Recalled'} {shortDay(c.returned_at)}</span>)
                      : c.submitted_at && c.status !== 'draft' && <span className="text-ink-500">Sent {shortDay(c.submitted_at)}</span>}
                  </p>
                </div>
                <span className="hidden text-right text-base font-semibold text-ink-900 sm:order-3 sm:inline">{money(c.total)}</span>
                {/* The places, in the middle on a computer, under the claim on a phone (the user, 21 Oct). */}
                <span className={`col-span-2 min-w-0 max-sm:!hidden sm:order-5 sm:col-span-4 lg:order-1 lg:col-span-1 ${c.places?.length ? '' : 'hidden lg:block'}`}><PlaceChips places={c.places} /></span>
                <span className="hidden justify-self-start sm:order-2 sm:inline"><span className={`badge whitespace-nowrap ${s.tone}`}>{s.label}</span></span>
                <span className="hidden min-h-9 items-center justify-end gap-1 sm:order-4 sm:flex">
                {acts}
                <ChevronRight className="ml-1 h-4 w-4 shrink-0 text-ink-400" />
                </span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`
