import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarPlus, Moon, Sunset } from 'lucide-react'
import Dialog from '@/components/Dialog'
import MonthCalendar from '@/components/MonthCalendar'
import { Spinner } from '@/components/ui'
import { monthName, rpc, todayIso } from '@/lib/claims'
import { StartConfirm } from '@/components/StartDay'
import { useAsk } from '@/components/Ask'
import { shortDay, useMyDay } from '@/lib/dayStart'

/*
  "Add a claim": the button and its calendar, the same on My claims and on Summary (the user, 19 Oct:
  "here also add a 'Add a claim' button, like we have in Revive Lab summary tab").

  Any day can be added (the user, 17 Oct: "show current date, then on click a calendar to select other
  dates, not future"): today by default, back as far as a month can still be claimed. A month already
  sent takes the day into its next part. Earlier months are due by the 5th of the next month, then 10,
  20, 30% off for 1, 2, 3 months late (the user, 17 Oct: "what if I want to claim Aug month?").
*/
export default function AddClaim() {
  const nav = useNavigate()
  const [picking, setPicking] = useState(false)
  const [pickDay, setPickDay] = useState(todayIso())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // The last day worked, not ended (te_0150; the user, 12 Nov): orange; a later day offers End <day> or Continue <day>.
  const { data: myDay } = useMyDay()
  const ask = useAsk()
  const openDay = myDay?.open_day ?? null
  const [ending, setEnding] = useState(false)
  // The dates already claimed, which a new claim cannot take (te_0060; the user, 23 Oct: one claim a day), and those
  // in a claim still open to change, where Continue opens that claim (te_0069; the user, 24 Oct: "24th should be in
  // diff color ie draft" — "selected 24 then continue only need to go to that page"; Edit there opens the day).
  // Those claimed split once more, approved or paid from still waiting, for a colour each (te_0070).
  const [taken, setTaken] = useState<Record<string, string>>({})
  const [approved, setApproved] = useState<Record<string, string>>({})
  const [drafts, setDrafts] = useState<Record<string, { claim: string; name: string }>>({})
  // The first day that can be added (te_0093: within 3 days, today counted), by India's date on the server.
  const [from, setFrom] = useState<string | null>(null)
  const [noProof, setNoProof] = useState<string[]>([])
  // Older days with a Start my day or a visit photo can still be added (te_0214; the user, 15 Dec: "starting phase").
  const [proof, setProof] = useState<string[]>([])
  useEffect(() => {
    if (!picking) return
    void rpc<string | null>('te_claim_from', {}).then(setFrom).catch(() => setFrom(null))
    {
      const back = new Date(); back.setMonth(back.getMonth() - 2, 1)
      const p0 = back.toLocaleDateString('en-CA') > '2026-10-28' ? back.toLocaleDateString('en-CA') : '2026-10-28', p1 = todayIso()
      void Promise.all([rpc<Array<{ day?: string }>>('te_my_starts', { p_from: p0, p_to: p1 }), rpc<Array<{ day: string }>>('te_my_photos', { p_from: p0, p_to: p1 })])
        .then(([s, v]) => setProof([...new Set([...(s ?? []), ...(v ?? [])].map(x => x.day).filter((d): d is string => !!d))])).catch(() => setProof([]))
    }
    void rpc<string[]>('te_my_no_proof_days', {}).then(x => setNoProof(x ?? [])).catch(() => setNoProof([]))
    void rpc<Array<{ day: string; name: string; claim: string; draft: boolean; status: string }>>('te_my_claimed_days', {}).then(list => {
      const done = (s: string) => s === 'approved' || s === 'paid'
      setTaken(Object.fromEntries((list ?? []).filter(x => !x.draft && !done(x.status)).map(x => [x.day, x.name])))
      setApproved(Object.fromEntries((list ?? []).filter(x => !x.draft && done(x.status)).map(x => [x.day, x.name])))
      setDrafts(Object.fromEntries((list ?? []).filter(x => x.draft).map(x => [x.day, { claim: x.claim, name: x.name }])))
    }).catch(() => { setTaken({}); setApproved({}); setDrafts({}) })
  }, [picking])
  const claimedIn = taken[pickDay] ?? approved[pickDay]
  const openDraft = (d: string) => { setPicking(false); nav(`/claim/${drafts[d].claim}`) }
  const now = new Date()
  const minDay = from ?? new Date(now.getFullYear(), now.getMonth() - 3, 1).toLocaleDateString('en-CA')
  const iso = (d: Date) => d.toLocaleDateString('en-CA').slice(0, 7) + '-01'
  const earlier = [1, 2, 3, 4].map(k => {
    const m = new Date(now.getFullYear(), now.getMonth() - k, 1)
    const due = new Date(m.getFullYear(), m.getMonth() + 1, 5)
    let late = 0
    if (now > due) {
      const months = (now.getFullYear() - due.getFullYear()) * 12 + now.getMonth() - due.getMonth() - (now.getDate() < due.getDate() ? 1 : 0)
      late = months + 1
    }
    return { month: iso(m), pct: late === 0 ? 0 : [10, 20, 30][late - 1] ?? null }
  }).filter(x => x.pct !== null)
  const add = async (day = pickDay) => {
    if (!day || day > todayIso()) return
    if (drafts[day]) { openDraft(day); return }
    setBusy(true); setErr(null)
    // The date goes with it, so a draft left before a day is saved is still known by it (te_0069).
    try { const id = await rpc<string>('te_open_month', { p_month: day.slice(0, 8) + '01', p_day: day }); setPicking(false); nav(`/claim/${id}?add=${day}`) }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const late = earlier.find(x => x.month === pickDay.slice(0, 8) + '01')
  return (
    <>
      <button type="button" className="btn-primary" disabled={busy} onClick={() => { setPickDay(todayIso()); setErr(null); setPicking(true) }}><CalendarPlus className="h-4 w-4" /> Add a claim</button>
      {picking && (
        <Dialog title="Add a claim" icon={<CalendarPlus className="h-5 w-5 text-amber-600" />} onClose={() => setPicking(false)}>
          <div className="mt-3 space-y-3">
            <MonthCalendar value={claimedIn ? '' : pickDay} onChange={setPickDay} min={minDay} proof={proof} max={todayIso()} legend
              taken={taken} approved={approved} drafts={Object.fromEntries(Object.entries(drafts).map(([d, x]) => [d, x.name]))} openDay={openDay} noProof={noProof} />
            {claimedIn
              ? <p className="text-sm font-semibold text-amber-800">{new Date(pickDay + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} is already claimed in {claimedIn}</p>
              : drafts[pickDay]
                ? <p className="text-sm font-semibold text-blue-800">{new Date(pickDay + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} is in your {drafts[pickDay].name}</p>
                : <p className="text-sm text-ink-600">{new Date(pickDay + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
            {late?.pct ? <p className="text-sm text-amber-800">{monthName(late.month)} is late: {late.pct}% comes off that month's claim.</p> : null}
            {err && <p className="text-xs text-cyrixRed-700">{err}</p>}
            {openDay && pickDay > openDay && !claimedIn ? (
              // Continue first, End beside it, as Visit of <day> | End <day> on the Photo tab (the user, 12 Nov: "swap buttons").
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="h-11 rounded-xl bg-indigo-600 px-3 text-sm font-semibold text-white hover:bg-indigo-700" disabled={busy} onClick={() => void add(openDay)}>
                  <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">{busy ? <Spinner className="h-4 w-4" /> : <Moon className="h-4 w-4" />} Continue {shortDay(openDay)}</span>
                </button>
                <button type="button" className="h-11 rounded-xl border border-orange-300 bg-orange-50 px-3 text-sm font-semibold text-orange-800 hover:bg-orange-100" disabled={busy} onClick={() => setEnding(true)}>
                  <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap"><Sunset className="h-4 w-4" /> End {shortDay(openDay)}</span>
                </button>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={() => setPicking(false)}>Cancel</button>
                <button type="button" className="btn-primary" disabled={!pickDay || pickDay > todayIso() || (pickDay < minDay && !proof.includes(pickDay)) || !!claimedIn || busy} onClick={() => void add()}>{busy && <Spinner className="h-4 w-4" />} Continue</button>
              </div>
            )}
            {ending && openDay && <StartConfirm end day={openDay} onClose={() => setEnding(false)} onStarted={() => {
              // Said, then the picked day opens (the user, 12 Nov: "a popup … that 11 nov ended, 12th is open").
              const ended = openDay, next = pickDay
              void ask.alert(`${shortDay(ended)} ended`, `${shortDay(next)} opens now`, 'success').then(() => add(next))
            }} />}
          </div>
        </Dialog>
      )}
    </>
  )
}
