import { useState } from 'react'
import { Undo2 } from 'lucide-react'
import Dialog from '@/components/Dialog'
import { Alert, Spinner } from '@/components/ui'
import { todayIso } from '@/lib/claims'
import type { Duty } from '@/lib/duty'

/* Withdraw a special duty from a date, with why: the manager does it, the engineer asks for it (te_0189). */
export default function DutyWithdraw({ d, title, yes, onSend, onClose }: { d: Duty; title: string; yes: string; onSend: (from: string, why: string) => Promise<void>; onClose: () => void }) {
  const today = todayIso()
  const [from, setFrom] = useState(d.from_day > today ? d.from_day : today)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ text: string; n: number } | null>(null)
  const fail = (text: string) => setErr(x => ({ text, n: (x?.n ?? 0) + 1 }))
  const send = async () => {
    setErr(null)
    if (!from) return fail('Choose the date')
    if (why.trim().length < 3) return fail('Write why')
    setBusy(true)
    try { await onSend(from, why.trim()); onClose() } catch (e) { fail((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={title} icon={<Undo2 className="h-5 w-5 text-amber-600" />} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink-700">{d.name} · {d.place}</p>
        <label className="block"><span className="label">Withdraw from</span>
          <input type="date" className="input mt-1 h-11" value={from} min={d.from_day} max={d.to_day} onChange={e => setFrom(e.target.value)} /></label>
        <label className="block"><span className="label">Why</span>
          <input className="input mt-1 h-11" value={why} placeholder="Reason" onChange={e => setWhy(e.target.value)} /></label>
        {err && <Alert key={err.n} kind="error">{err.text}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void send()}>{busy ? <Spinner className="h-4 w-4" /> : <Undo2 className="h-4 w-4" />} {yes}</button>
        </div>
      </div>
    </Dialog>
  )
}
