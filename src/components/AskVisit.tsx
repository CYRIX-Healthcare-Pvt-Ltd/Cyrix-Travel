import { useRef, useState } from 'react'
import { CheckCircle2, Copy, Plus, Sunset, Ticket as TicketIcon } from 'lucide-react'
import Dialog from '@/components/Dialog'
import TicketLookup, { isApCentre, isCare360, ticketFor, ticketMismatch } from '@/components/TicketLookup'
import { Spinner } from '@/components/ui'
import { MODES, MODE_ORDER, alphabetical, inkVars, purposeLook, type ModeCode } from '@/lib/claims'
import { TONE_CLASS, TONE_SOFT } from '@/lib/tones'
import { useAskSetup, type PhotoAnswer } from '@/lib/visits'

/*
  Asked as a visit photo is saved (te_0200; the user, 7 Dec: "A is good"; test logins first): how he came and why he is
  there, nothing chosen; a fare for a fare mode, and a service call's ticket IDs ("if service call ticket id should
  show"). From the second visit the last answer is one press ("what if in 5 visit i used 5 modes?"). Answered before it
  closes, no Later and no cross (the user, 7 Dec: "make it mandatory"), so the day fills by itself. At End my day the
  same for the ride that ended it; going home, Home is its purpose.
*/
const withFare = (m: ModeCode) => !MODES[m].perKm && m !== 'walk' && m !== 'with'
const modeName = (m: ModeCode) => MODES[m].short ?? MODES[m].label
export const answerText = (a: PhotoAnswer) => `${modeName(a.mode)} · ${a.purpose}`

export default function AskVisit({ title, home = false, day, last, ticketLook = false, onSave }: {
  title: string
  /** The ride home at End my day: Home is its purpose, not asked. */
  home?: boolean
  day: string
  /** The day's last answer, offered as one press. */
  last?: PhotoAnswer | null
  /** A test login: the ticket is looked up under its box. */
  ticketLook?: boolean
  onSave: (a: PhotoAnswer) => Promise<void>
}) {
  const { data: setup, isLoading } = useAskSetup(true)
  const [mode, setMode] = useState<ModeCode | null>(null)
  const [fare, setFare] = useState('')
  const [purpose, setPurpose] = useState<string | null>(null)
  const [tickets, setTickets] = useState<string[]>([''])
  // The box being typed in: its ticket is looked up once it is left (as on the day).
  const [typing, setTyping] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const fareBox = useRef<HTMLInputElement>(null)
  const ticketBox = useRef<HTMLInputElement>(null)
  const saveRow = useRef<HTMLDivElement>(null)
  // On a phone the Save (and a ticket box) sit below the fold: bring them up once the purpose is picked.
  const showSave = () => window.setTimeout(() => saveRow.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 60)
  const project = setup?.project ?? null
  const purposes = alphabetical(setup?.purposes ?? [], p => p)
  const homePurpose = purposes.find(p => /home/i.test(p)) ?? null
  const why = home ? homePurpose : purpose
  const ticketed = (p: string | null) => !!p && (setup?.tickets ?? []).includes(p)
  const numeric = isApCentre(project) || isCare360(project)

  const check = (m: ModeCode | null, p: string | null, f: string, t: string[]): PhotoAnswer | string => {
    if (!m) return home ? 'Choose how you went' : 'Choose how you came'
    if (!p) return 'Choose why you are here'
    const fareN = f.trim() === '' ? null : Number(f)
    if (withFare(m) && (fareN == null || !(fareN >= 0))) return 'Enter the fare'
    const ids = ticketed(p) ? t.map(x => ticketFor(x, project)).filter(Boolean) : []
    if (ticketed(p) && !ids.length) return 'Enter the ticket ID'
    const wrong = ids.map(x => ticketMismatch(x, project)).find(Boolean)
    if (wrong) return wrong
    return { mode: m, purpose: p, fare: withFare(m) ? fareN : null, tickets: ids }
  }
  const save = async (a: PhotoAnswer | string) => {
    if (typeof a === 'string') { setErr(a); return }
    setBusy(true); setErr(null)
    try { await onSave(a) } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  // The last answer: saved at once when nothing more is asked, else its fare or ticket box is next.
  const same = () => {
    if (!last) return
    const p = home ? homePurpose : last.purpose
    setMode(last.mode); if (!home) setPurpose(last.purpose); setErr(null)
    const a = check(last.mode, p, '', [''])
    if (typeof a !== 'string') { void save(a); return }
    window.setTimeout(() => (withFare(last.mode) ? fareBox : ticketBox).current?.focus(), 50)
  }

  return (
    <Dialog title={title} icon={home ? <Sunset className="h-5 w-5 text-orange-500" /> : <CheckCircle2 className="h-5 w-5 text-emerald-600" />} onClose={() => undefined} cross={false}>
      <div className="space-y-4">
        {isLoading ? <div className="grid h-40 place-items-center"><Spinner className="h-6 w-6" /></div> : <>
          {last && (
            <button type="button" disabled={busy} onClick={same}
              className="flex h-12 w-full items-center gap-2 rounded-xl border border-violet-300 bg-violet-50 px-3 text-left text-sm font-semibold text-violet-900 hover:bg-violet-100">
              <Copy className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">{home ? `${modeName(last.mode)}, as before` : `Same as last visit · ${answerText(last)}`}</span>
            </button>
          )}
          <div>
            <p className="label">{home ? 'How did you go home?' : 'How did you come here?'}</p>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {MODE_ORDER.map(code => {
                const m = MODES[code], I = m.icon, on = mode === code
                return (
                  <button key={code} type="button" aria-pressed={on} onClick={() => { setMode(code); setErr(null) }}
                    className={`flex h-11 items-center gap-1.5 rounded-lg border px-2 text-left text-xs font-semibold leading-tight ${on ? 'border-transparent' : 'border-ink-200 text-ink-800 hover:bg-ink-100'}`}
                    style={on ? { background: m.bg, color: m.fg, boxShadow: `0 0 0 2px ${m.color}` } : inkVars(m)}>
                    <I className={`h-4 w-4 shrink-0 ${on ? '' : 'mode-ink'}`} /><span className="min-w-0">{modeName(code)}</span>
                  </button>
                )
              })}
            </div>
            {mode && withFare(mode) && (
              <label className="relative mt-2 block">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink-500">₹</span>
                <input ref={fareBox} className="input h-11 w-full pl-7 text-base" inputMode="decimal" aria-label="Fare" placeholder="Fare"
                  value={fare} onChange={e => { setFare(e.target.value.replace(/[^\d.]/g, '')); setErr(null) }} />
              </label>
            )}
          </div>
          {!home && (
            <div>
              <p className="label">Why are you here?</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {purposes.map(p => {
                  const look = purposeLook(p), I = look.icon, on = purpose === p
                  return (
                    <button key={p} type="button" aria-pressed={on} onClick={() => { setPurpose(p); setErr(null); showSave() }}
                      className={`flex h-11 items-center gap-2 rounded-lg border px-2 text-left text-sm font-semibold leading-tight ${on ? `border-transparent ${TONE_CLASS[look.tone]}` : 'border-ink-200 text-ink-800 hover:bg-ink-100'}`}
                      style={on ? { boxShadow: '0 0 0 2px currentColor' } : undefined}>
                      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${TONE_SOFT[look.tone]}`}><I className="h-3.5 w-3.5" /></span>
                      <span className="min-w-0 truncate">{p}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          {ticketed(why) && (
            <div className="space-y-2">
              {tickets.map((t, k) => {
                const id = ticketFor(t, project), wrong = ticketMismatch(id, project)
                return (
                  <div key={k}>
                    <label className="relative block">
                      <TicketIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                      <input ref={k === 0 ? ticketBox : undefined} className={`input h-11 w-full pl-9 text-base ${wrong ? '!border-cyrixRed-400' : ''}`} inputMode={numeric ? 'numeric' : 'text'}
                        aria-label={k ? `Ticket ID ${k + 1}` : 'Ticket ID'} placeholder={k ? `Ticket ID ${k + 1}` : 'Ticket ID'} value={t}
                        onFocus={() => setTyping(k)}
                        onChange={e => { const v = e.target.value; setTickets(x => x.map((y, i) => (i === k ? v : y))); setErr(null) }}
                        onBlur={() => { setTyping(null); if (id !== t) setTickets(x => x.map((y, i) => (i === k ? id : y))); showSave() }} />
                    </label>
                    {wrong && <p className="mt-1 text-xs font-medium text-cyrixRed-700">{wrong}</p>}
                    {ticketLook && typing !== k && !wrong && id && <TicketLookup ticket={id} day={day} project={project} />}
                  </div>
                )
              })}
              {tickets.every(t => t.trim()) && tickets.length < 10 && (
                <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-sky-700 hover:underline" onClick={() => setTickets(x => [...x, ''])}>
                  <Plus className="h-4 w-4" /> Another ticket
                </button>
              )}
            </div>
          )}
        </>}
        <div ref={saveRow} className="flex items-center gap-3 pt-1">
          <span className="min-w-0 flex-1 text-right text-xs font-medium text-cyrixRed-700">{err}</span>
          <button type="button" className="btn-primary btn-go h-11 shrink-0 px-6 text-base" disabled={busy || isLoading} onClick={() => void save(check(mode, why, fare, tickets))}>
            {busy && <Spinner className="h-4 w-4" />} Save
          </button>
        </div>
      </div>
    </Dialog>
  )
}
