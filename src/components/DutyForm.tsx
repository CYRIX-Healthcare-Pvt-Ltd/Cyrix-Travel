import { toJpegIfHeic } from '../lib/heic'
import { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, FileText, MapPin, Send, ShieldCheck, Upload, X } from 'lucide-react'
import PlacePicker from '@/components/PlacePicker'
import type { Place } from '@/lib/claims'
import Dialog from '@/components/Dialog'
import { useAsk } from '@/components/Ask'
import { Alert, Spinner } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { money, rpc } from '@/lib/claims'
import { depRange, dropLetter, uploadLetter } from '@/lib/deputation'
import type { TeamPerson } from '@/lib/duty'

/* The special duty's form: the engineer asks their manager, or the manager assigns it to people of the team (team given). */
export default function DutyForm({ manager, team, onClose, onSent }: { manager?: string; team?: TeamPerson[]; onClose: () => void; onSent: () => Promise<unknown> }) {
  const ask = useAsk()
  const { employee } = useAuth()
  const assign = !!team
  const [name, setName] = useState('')
  const [place, setPlace] = useState<Place | null>(null)
  const [mapOpen, setMapOpen] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [da, setDa] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [people, setPeople] = useState<TeamPerson[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ text: string; n: number } | null>(null)
  const pick = useRef<HTMLInputElement>(null)
  const xl = useRef<HTMLInputElement>(null)
  const [xlNote, setXlNote] = useState('')
  const readXl = async (f: File) => {
    setXlNote('')
    try {
      const { default: ExcelJS } = await import('exceljs')
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(await f.arrayBuffer())
      const codes = new Set<string>()
      wb.worksheets[0]?.eachRow(row => row.eachCell(c => {
        const v = String(c.text ?? '').trim().toUpperCase()
        if (/^E\d+$/.test(v)) codes.add(v)
      }))
      if (!codes.size) return setXlNote('No E-codes in the file')
      const byCode = new Map((team ?? []).map(p => [p.ecode.toUpperCase(), p]))
      const add = [...codes].map(c => byCode.get(c)).filter((p): p is TeamPerson => !!p)
      const missing = [...codes].filter(c => !byCode.has(c))
      setPeople(x => [...x, ...add.filter(p => !x.some(y => y.id === p.id))])
      if (missing.length) setXlNote(`Not in your team: ${missing.join(', ')}`)
    } catch { setXlNote('Could not read the file') }
  }
  const fail = (text: string) => setErr(x => ({ text, n: (x?.n ?? 0) + 1 }))
  const found = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? (team ?? []).filter(p => !people.some(x => x.id === p.id) && (p.name.toLowerCase().includes(s) || p.ecode.toLowerCase().includes(s))).slice(0, 20) : []
  }, [q, team, people])

  const send = async () => {
    setErr(null)
    const amt = Number(da)
    if (name.trim().length < 3) return fail('Enter the duty name')
    if (!place) return fail('Choose the place on the map')
    if (!from || !to) return fail('Choose the from and to dates')
    if (to < from) return fail('The to date is before the from date')
    if (!amt || amt <= 0) return fail('Enter the DA a day')
    if (!file) return fail('Upload the approval letter')
    if (assign && !people.length) return fail('Choose the people')
    const what = `${name.trim()} · ${depRange(from, to)} · ${money(amt)} a day`
    if (!(await ask.confirm(assign
      ? { title: `Assign ${name.trim()}?`, body: `${people.length} ${people.length === 1 ? 'person' : 'people'} · ${depRange(from, to)} · ${money(amt)} a day`, yes: 'Assign', icon: ShieldCheck, go: true }
      : { title: `Send to ${manager}?`, body: what, yes: 'Send', icon: Send, go: true }))) return
    setBusy(true)
    let path: string | null = null
    try {
      if (file) path = await uploadLetter(employee!.id, file)
      const args = { p_name: name, p_place: place.name, p_lat: place.lat, p_lng: place.lng, p_from: from, p_to: to, p_da: amt, p_path: path, p_letter: file?.name ?? null }
      if (assign) await rpc('te_duty_assign', { p_people: people.map(p => p.id), ...args })
      else await rpc('te_duty_request', args)
      await onSent()
      onClose()
      await ask.alert(assign ? `Assigned to ${people.length} ${people.length === 1 ? 'person' : 'people'}` : `Sent to ${manager}`, what, 'success')
    } catch (e) {
      if (path) await dropLetter(path)
      fail((e as Error).message)
    } finally { setBusy(false) }
  }

  return (
    <Dialog title={assign ? 'Assign special duty' : 'Special duty'} icon={<ShieldCheck className="h-5 w-5 text-violet-600" />} onClose={onClose}>
      <div className="space-y-4">
        <label className="block"><span className="label">Duty name</span><input className="input mt-1 h-11" value={name} placeholder="Sabarimala duty" onChange={e => setName(e.target.value)} /></label>
        <div>
          <span className="label">Place</span>
          <button type="button" onClick={() => setMapOpen(true)}
            className={`input mt-1 flex h-11 w-full items-center gap-2 text-left ${place ? 'text-ink-900' : 'text-ink-400'}`}>
            <MapPin className="h-4 w-4 shrink-0 text-cyrixRed-600" /><span className="min-w-0 flex-1 truncate">{place?.name ?? 'Choose on map'}</span>
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="label">From</span><input type="date" className="input mt-1 h-11" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="block"><span className="label">To</span><input type="date" className="input mt-1 h-11" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="label">DA a day</span>
            <span className="relative mt-1 block">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">₹</span>
              <input type="number" inputMode="numeric" min={1} className="input h-11 w-full pl-7" value={da} placeholder="1000" onChange={e => setDa(e.target.value)} />
            </span>
          </label>
          <div>
            <span className="label">Approval letter</span>
            <input ref={pick} type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void toJpegIfHeic(f).catch(() => f).then(setFile); e.target.value = '' }} />
            <button type="button" onClick={() => pick.current?.click()}
              className={`mt-1 flex h-11 w-full items-center gap-2 rounded-xl border-2 border-dashed px-3 text-left text-sm ${file ? 'border-violet-300 bg-violet-50 text-ink-900' : 'border-ink-300 text-ink-600'}`}>
              {file ? <FileText className="h-4 w-4 shrink-0 text-violet-600" /> : <Upload className="h-4 w-4 shrink-0" />}
              <span className="min-w-0 flex-1 truncate">{file?.name ?? 'Upload'}</span>
            </button>
          </div>
        </div>
        {assign && (
          <div>
            <span className="label">People</span>
            <div className="relative mt-1 flex gap-2">
              <input className="input h-11 min-w-0 flex-1" value={q} placeholder="Name/E-code" onChange={e => setQ(e.target.value)} />
              <button type="button" className="btn-secondary h-11 shrink-0 gap-1.5 px-3" onClick={() => xl.current?.click()}>
                <FileSpreadsheet className="h-4 w-4" />Excel
              </button>
              <input ref={xl} type="file" accept=".xlsx" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readXl(f) }} />
              {found.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-xl border border-ink-200 bg-surface py-1 shadow-lg">
                  {found.map(p => (
                    <button key={p.id} type="button" onPointerDown={e => { e.preventDefault(); setPeople(x => [...x, p]); setQ('') }}
                      className="block w-full px-3 py-2 text-left text-sm text-ink-800 hover:bg-ink-50">{p.name} <span className="text-ink-500">({p.ecode})</span></button>
                  ))}
                </div>
              )}
            </div>
            {xlNote && <p className="mt-1 text-xs text-cyrixRed-700">{xlNote}</p>}
            {people.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {people.map(p => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border border-ink-200 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-ink-900">{p.name} <span className="text-ink-500">({p.ecode})</span></span>
                    <button type="button" className="btn-icon shrink-0" aria-label={`Remove ${p.name}`} onClick={() => setPeople(x => x.filter(y => y.id !== p.id))}><X className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {err && <Alert key={err.n} kind="error">{err.text}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary btn-go" disabled={busy} onClick={() => void send()}>
            {busy ? <Spinner className="h-4 w-4" /> : assign ? <ShieldCheck className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {assign ? `Assign${people.length ? ` to ${people.length}` : ''}` : `Send to ${manager}`}
          </button>
        </div>
      </div>
      {mapOpen && <PlacePicker title="Duty place" start={place} quick={[]} onPick={p => { setPlace(p); setMapOpen(false) }} onClose={() => setMapOpen(false)} />}
    </Dialog>
  )
}
