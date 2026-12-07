import { useState } from 'react'
import { Ban, Check, CornerUpLeft, FileText, Plus, ShieldCheck } from 'lucide-react'
import BillView from '@/components/BillView'
import DutyForm from '@/components/DutyForm'
import DutyWithdraw from '@/components/DutyWithdraw'
import { useAsk } from '@/components/Ask'
import { Alert, PageLoader, Spinner } from '@/components/ui'
import { money, rpc, todayIso } from '@/lib/claims'
import { depDays, depRange, letterUrl } from '@/lib/deputation'
import { DUTY_STATUS, useDutyInbox, useDutyRefresh, type InboxDuty } from '@/lib/duty'

/* Special duties for the manager (te_0188): requests to approve, Assign for the team, and the approved ones. */
const TABS = [['waiting', 'To approve'], ['done', 'Approved'], ['returned', 'Sent back']] as const
type Tab = typeof TABS[number][0]
const EMPTY: Record<Tab, string> = { waiting: 'No special duty for you to approve.', done: 'Nothing approved yet.', returned: 'Nothing sent back.' }
const COUNT: Record<Tab, string> = { waiting: 'bg-cyrixRed-600 text-white', done: 'bg-green-600 text-white', returned: 'bg-ink-600 text-white' }

export default function DutyApprovals() {
  const { data, isLoading, error } = useDutyInbox()
  const refresh = useDutyRefresh()
  const [tab, setTab] = useState<Tab>('waiting')
  const [form, setForm] = useState(false)
  if (isLoading) return <PageLoader />
  const all = data?.items ?? []
  const lists: Record<Tab, InboxDuty[]> = {
    waiting: all.filter(d => d.waiting),
    done: all.filter(d => d.status === 'approved'),
    returned: all.filter(d => d.status === 'returned' || d.status === 'cancelled'),
  }
  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{(error as Error).message}</Alert>}
      {(data?.team.length ?? 0) > 0 && (
        <div className="flex justify-end">
          <button type="button" className="btn-primary !py-1.5 text-sm" onClick={() => setForm(true)}><Plus className="h-4 w-4" /> Assign special duty</button>
        </div>
      )}
      <div className="flex border-b border-ink-200" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 pb-2.5 pt-1 text-sm font-semibold sm:flex-none sm:px-4 ${tab === k ? 'border-ink-900 text-ink-900' : 'border-transparent text-ink-500 hover:text-ink-800'}`}>
            {l}
            <span className={`min-w-[1.25rem] rounded-full px-1.5 py-0.5 text-center text-xs font-bold ${lists[k].length > 0 ? COUNT[k] : 'bg-ink-100 text-ink-700'}`}>{lists[k].length}</span>
          </button>
        ))}
      </div>
      {lists[tab].length
        ? <div className="card divide-y divide-ink-100 overflow-hidden">{lists[tab].map(d => <Row key={d.id} d={d} />)}</div>
        : <div className="card p-6 text-center text-sm text-ink-500">{EMPTY[tab]}</div>}
      {form && <DutyForm team={data?.team ?? []} onClose={() => setForm(false)} onSent={refresh} />}
    </div>
  )
}

function Row({ d }: { d: InboxDuty }) {
  const ask = useAsk()
  const refresh = useDutyRefresh()
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState<{ url: string; name: string } | null>(null)
  const [err, setErr] = useState<{ text: string; n: number } | null>(null)
  const first = d.who.split(' ')[0]
  const what = `${d.name} · ${depRange(d.from_day, d.to_day)} · ${money(d.da)} a day`
  const s = DUTY_STATUS[d.status]
  const [ending, setEnding] = useState(false)
  const wd = d.status === 'approved' && !!d.wd_at
  const act = async (action: 'approve' | 'return' | 'wd_approve' | 'wd_return') => {
    let note: string | null = null
    if (action === 'approve' || action === 'wd_approve') {
      if (!(await ask.confirm({ title: action === 'approve' ? `Approve ${first}'s special duty?` : `Approve ${first}'s withdraw?`, body: action === 'approve' ? what : `${d.name} · from ${d.wd_from} · ${d.wd_note ?? ''}`, yes: 'Approve', icon: Check, go: true }))) return
    } else {
      note = await ask.prompt({ title: action === 'return' ? `Send ${first}'s special duty back?` : `Send ${first}'s withdraw back?`, body: what, label: 'Why is it going back?', yes: 'Send back' })
      if (!note) return
    }
    setBusy(true); setErr(null)
    try {
      await rpc('te_duty_decide', { p_id: d.id, p_action: action, p_note: note })
      await refresh()
      await ask.alert(action === 'approve' ? 'Special duty approved' : action === 'wd_approve' ? 'Withdraw approved' : 'Sent back', `${d.who} · ${what}`, action.endsWith('approve') ? 'success' : 'info')
    } catch (e) { setErr(x => ({ text: (e as Error).message, n: (x?.n ?? 0) + 1 })) }
    finally { setBusy(false) }
  }
  const openLetter = async () => {
    const url = d.letter_path ? await letterUrl(d.letter_path) : null
    if (url) setViewing({ url, name: d.letter_name ?? 'Approval letter' })
    else setErr(x => ({ text: 'The letter could not be opened', n: (x?.n ?? 0) + 1 }))
  }
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-ink-900">{d.who} <span className="text-xs text-ink-500">{d.ecode}</span></p>
          <p className="flex items-center gap-1.5 text-sm text-ink-800"><ShieldCheck className="h-4 w-4 shrink-0 text-violet-600" /><span className="min-w-0 truncate"><b>{d.name}</b> · {d.place}</span></p>
          <p className="text-xs text-ink-500">{depRange(d.from_day, d.to_day)} · {depDays(d.from_day, d.to_day)} days · DA {money(d.da)} a day</p>
        </div>
        {d.letter_path && <button type="button" className="btn-secondary shrink-0 !py-1.5 text-sm" onClick={() => void openLetter()}><FileText className="h-4 w-4" /> Letter</button>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
        <span className={`badge whitespace-nowrap ${s.tone}`}>{s.label}</span>
        {d.assigned_name ? <span>Assigned by {d.assigned_name}</span> : d.decided_name && d.status !== 'with_manager' && <span>{s.label} by {d.decided_name} ({d.decided_ecode})</span>}
        {d.note && <span className={d.status === 'approved' ? '' : 'text-cyrixRed-700'}>“{d.note}”</span>}
      </div>
      {wd && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{first} asks to withdraw from {d.wd_from}: “{d.wd_note}”</p>}
      {d.waiting && !wd && (
        <div className="grid grid-cols-2 gap-2 pt-1 sm:flex">
          <button type="button" className="btn-secondary !border-amber-300 !bg-amber-50 !py-1.5 text-sm !text-amber-800 hover:!bg-amber-100" disabled={busy} onClick={() => void act('return')}><CornerUpLeft className="h-4 w-4" /> Send back</button>
          <button type="button" className="btn-primary btn-go !py-1.5 text-sm" disabled={busy} onClick={() => void act('approve')}>{busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />} Approve</button>
        </div>
      )}
      {d.waiting && wd && (
        <div className="grid grid-cols-2 gap-2 pt-1 sm:flex">
          <button type="button" className="btn-secondary !py-1.5 text-sm" disabled={busy} onClick={() => void act('wd_return')}><CornerUpLeft className="h-4 w-4" /> Send back</button>
          <button type="button" className="btn-primary btn-go !py-1.5 text-sm" disabled={busy} onClick={() => void act('wd_approve')}><Check className="h-4 w-4" /> Approve withdraw</button>
        </div>
      )}
      {d.status === 'approved' && !wd && d.to_day >= todayIso() && (
        <button type="button" className="btn-secondary !py-1.5 text-xs" disabled={busy} onClick={() => setEnding(true)}><Ban className="h-3.5 w-3.5" /> Withdraw duty</button>
      )}
      {ending && <DutyWithdraw d={d} title={`Withdraw ${first}'s special duty`} yes="Withdraw" onClose={() => setEnding(false)}
        onSend={async (from, why) => { await rpc('te_duty_decide', { p_id: d.id, p_action: 'withdraw', p_note: why, p_from: from }); await refresh(); await ask.alert('Special duty withdrawn', `${d.who} · ${d.name}`, 'info') }} />}
      {err && <Alert key={err.n} kind="error">{err.text}</Alert>}
      {viewing && <BillView url={viewing.url} name={viewing.name} onClose={() => setViewing(null)} />}
    </div>
  )
}
