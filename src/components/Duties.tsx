import { useState } from 'react'
import { DoorOpen, FileText, Plus, ShieldCheck, Undo2 } from 'lucide-react'
import BillView from '@/components/BillView'
import DutyForm from '@/components/DutyForm'
import DutyWithdraw from '@/components/DutyWithdraw'
import { useAsk } from '@/components/Ask'
import { Alert, Spinner } from '@/components/ui'
import { money, rpc, todayIso } from '@/lib/claims'
import { depDays, depRange, letterUrl } from '@/lib/deputation'
import { DUTY_STATUS, useDutyInbox, useDutyRefresh, useMyDuties, type Duty } from '@/lib/duty'

/* Special duty, a tab of My profile (te_0188): ask for one, or see the ones the manager assigned. */
export default function Duties() {
  const ask = useAsk()
  const refresh = useDutyRefresh()
  const { data, isLoading } = useMyDuties()
  const [form, setForm] = useState<'ask' | 'assign' | null>(null)
  // A manager assigns from here too (the user, 3 Dec).
  const inbox = useDutyInbox().data
  const team = inbox?.team ?? []
  // The duties assigned to the team, one row a batch (the user, 5 Dec: "show assigned list in my profile too").
  const assigned = (() => {
    const g = new Map<string, { d: Duty; people: string[] }>()
    for (const d of inbox?.items ?? []) {
      if (!d.assigned_by || d.status !== 'approved') continue
      const k = [d.name, d.from_day, d.to_day, d.da, d.assigned_by].join('|')
      const x = g.get(k) ?? { d, people: [] }
      x.people.push(d.who)
      g.set(k, x)
    }
    return [...g.values()].sort((a, b) => b.d.from_day.localeCompare(a.d.from_day))
  })()
  const [quit, setQuit] = useState<Duty | null>(null)
  const [viewing, setViewing] = useState<{ url: string; name: string } | null>(null)
  const [err, setErr] = useState<{ id: string; text: string; n: number } | null>(null)
  const today = todayIso()
  const manager = data?.manager?.split(' ')[0] ?? 'manager'
  const fail = (id: string, text: string) => setErr(x => ({ id, text, n: (x?.n ?? 0) + 1 }))
  const errAt = (id: string) => err?.id === id && <div className="mt-2"><Alert key={err.n} kind="error">{err.text}</Alert></div>
  const items = (data?.items ?? []).filter(d => d.status !== 'withdrawn')

  const openLetter = async (d: Duty) => {
    const url = d.letter_path ? await letterUrl(d.letter_path) : null
    if (url) setViewing({ url, name: d.letter_name ?? 'Approval letter' })
    else fail(d.id, 'The letter could not be opened')
  }
  const withdraw = async (d: Duty) => {
    if (!(await ask.confirm({ title: 'Withdraw the request?', body: `${d.name} · ${depRange(d.from_day, d.to_day)}`, yes: 'Withdraw', icon: Undo2 }))) return
    setErr(null)
    try { await rpc('te_duty_withdraw', { p_id: d.id }); await refresh(); await ask.alert('Request withdrawn') }
    catch (e) { fail(d.id, (e as Error).message) }
  }
  const btn = 'btn-secondary !gap-1 !px-2.5 !py-1.5 text-xs whitespace-nowrap'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        {team.length > 0 && <button type="button" className="btn-secondary !py-1.5 text-sm" onClick={() => setForm('assign')}><ShieldCheck className="h-4 w-4" /> Assign to team</button>}
        <button type="button" className="btn-primary !py-1.5 text-sm" onClick={() => setForm('ask')}><Plus className="h-4 w-4" /> Add special duty</button>
      </div>
      {isLoading ? <div className="card grid place-items-center p-8"><Spinner className="h-5 w-5" /></div>
        : !items.length ? <div className="card p-8 text-center text-sm text-ink-500">No special duty now.</div>
        : <div className="card divide-y divide-ink-100 overflow-hidden">{items.map(d => {
            const over = d.status === 'approved' && d.to_day < today
            const now = d.status === 'approved' && d.from_day <= today && today <= d.to_day
            const days = depDays(d.from_day, d.to_day)
            const s = DUTY_STATUS[d.status]
            return (
              <div key={d.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${now ? 'bg-violet-100 text-violet-700' : 'bg-ink-100 text-ink-500'}`}><ShieldCheck className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink-900">{now && <span className="mr-1.5 text-xs font-semibold text-violet-700">Now</span>}{d.name}</p>
                    <p className="truncate text-xs text-ink-500">{d.place} · {depRange(d.from_day, d.to_day)} · {days} {days === 1 ? 'day' : 'days'} · DA {money(d.da)} a day</p>
                  </div>
                  <span className={`badge shrink-0 whitespace-nowrap ${over ? 'bg-slate-100 text-slate-900' : s.tone}`}>{over ? 'Ended' : d.status === 'with_manager' ? `With ${manager}` : s.label}</span>
                  <div className="flex w-full gap-1.5 sm:w-auto">
                    {d.letter_path && <button type="button" className={btn} onClick={() => void openLetter(d)}><FileText className="h-3.5 w-3.5" /> Letter</button>}
                    {d.status === 'with_manager' && <button type="button" className={btn} onClick={() => void withdraw(d)}><Undo2 className="h-3.5 w-3.5" /> Withdraw</button>}
                    {d.status === 'approved' && !over && !d.wd_at && <button type="button" className={btn} onClick={() => setQuit(d)}><DoorOpen className="h-3.5 w-3.5" /> Ask to withdraw</button>}
                  </div>
                </div>
                {d.wd_at && d.wd_from && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Withdraw from {depRange(d.wd_from, d.wd_from).split(' – ')[1]} asked · with {manager}</p>}
                {d.wd_back && <p className="mt-2 rounded-lg bg-cyrixRed-50 px-3 py-2 text-xs text-cyrixRed-800">Withdraw sent back: “{d.wd_back}”</p>}
                {d.assigned_name && <p className="mt-1.5 text-xs text-ink-600">Assigned by {d.assigned_name}</p>}
                {(d.status === 'returned' || d.status === 'cancelled') && d.note && <p className="mt-2 rounded-lg bg-cyrixRed-50 px-3 py-2 text-xs text-cyrixRed-800">{d.status === 'returned' ? 'Sent back' : 'Cancelled'} by {d.decided_name ?? manager}: “{d.note}”</p>}
                {errAt(d.id)}
              </div>
            )
          })}</div>}
      {assigned.length > 0 && <>
        <h3 className="pt-2 text-sm font-semibold text-ink-700">Assigned to my team</h3>
        <div className="card divide-y divide-ink-100 overflow-hidden">{assigned.map(({ d, people }) => {
          const over = d.to_day < today
          const now = d.from_day <= today && today <= d.to_day
          const days = depDays(d.from_day, d.to_day)
          return (
            <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${now ? 'bg-violet-100 text-violet-700' : 'bg-ink-100 text-ink-500'}`}><ShieldCheck className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink-900">{now && <span className="mr-1.5 text-xs font-semibold text-violet-700">Now</span>}{d.name} · {people.length} {people.length === 1 ? 'person' : 'people'}</p>
                <p className="truncate text-xs text-ink-500">{d.place} · {depRange(d.from_day, d.to_day)} · {days} {days === 1 ? 'day' : 'days'} · DA {money(d.da)} a day</p>
                <p className="truncate text-xs text-ink-600">{people.join(', ')}</p>
              </div>
              <span className={`badge shrink-0 whitespace-nowrap ${over ? 'bg-slate-100 text-slate-900' : 'bg-green-100 text-green-900'}`}>{over ? 'Ended' : 'Approved'}</span>
              {d.letter_path && <button type="button" className={btn} onClick={() => void openLetter(d)}><FileText className="h-3.5 w-3.5" /> Letter</button>}
            </div>
          )
        })}</div>
      </>}
      {form && <DutyForm manager={manager} team={form === 'assign' ? team : undefined} onClose={() => setForm(null)} onSent={refresh} />}
      {quit && <DutyWithdraw d={quit} title="Ask to withdraw" yes={`Send to ${manager}`} onClose={() => setQuit(null)}
        onSend={async (from, why) => { await rpc('te_duty_ask_withdraw', { p_id: quit.id, p_from: from, p_note: why }); await refresh(); await ask.alert(`Sent to ${manager}`, quit.name, 'success') }} />}
      {viewing && <BillView url={viewing.url} name={viewing.name} onClose={() => setViewing(null)} />}
    </div>
  )
}
