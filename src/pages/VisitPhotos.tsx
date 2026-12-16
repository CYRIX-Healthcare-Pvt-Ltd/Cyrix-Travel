import { useCallback, useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, LayoutGrid, MapPin, Moon, Trash2, X } from 'lucide-react'
import VisitCamera from '@/components/VisitCamera'
import { EndDayButton, RestartDayButton, StartArt, StartDayButton, startPreview, startTitle, useDayReady, useMyEnds, useMyStarts } from '@/components/StartDay'
import { openPreview, shortDay, startName, useMyDay, type DayStart } from '@/lib/dayStart'
import { useAsk } from '@/components/Ask'
import { Alert, PageLoader } from '@/components/ui'
import { answerPhoto, clock, clockOf, deletePhoto, keepLast, keptLast, nightOf, lateBy, useAskSetup, useMyPhotos, usePhotoUrls, useVisitSetup, type PhotoAnswer, type VisitPhoto } from '@/lib/visits'
import AskVisit, { answerText } from '@/components/AskVisit'
import { useAuth } from '@/contexts/AuthContext'
import { lineKm } from '@/lib/geo'
import { MODES, purposeLook, todayIso } from '@/lib/claims'
import { TONE_TEXT } from '@/lib/tones'
import { isTestLogin } from '@/lib/routeShots'

/*
  Visit photos (te_0082): a photo of each hospital reached, taken here in the app's camera; a ride for a purpose that
  needs one picks it up by itself when it is the same day and near where the ride went. This month, or From – To
  (the user, 28 Oct: "Never need last month, custom").
*/
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const now = new Date(), today = ymd(now)
const thisMonth = { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: today }
// Last month too (the user, 1 Dec: "in visit photos add last month before custom").
const lastMonth = { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) }
/*
  Photos per row, 2 to 5, kept on this phone (the user, 30 Oct: "add photo grid size option also ie 2 per row, 3,4,5").
  From 4 a row the photo carries only its time; a press opens it with the place.
*/
const COLS = { 2: 'grid-cols-2 gap-2', 3: 'grid-cols-3 gap-2', 4: 'grid-cols-4 gap-1.5', 5: 'grid-cols-5 gap-1' } as const
type Cols = keyof typeof COLS
const COLS_KEY = 'te.photoCols'
const keptCols = (): Cols => { try { const n = Number(localStorage.getItem(COLS_KEY)); return n in COLS ? (n as Cols) : 2 } catch { return 2 } }

export default function VisitPhotos() {
  const ask = useAsk()
  const qc = useQueryClient()
  const { data: setup, isLoading: loadingSetup } = useVisitSetup()
  const [period, setPeriod] = useState<'this' | 'last' | 'custom'>('this')
  const custom = period === 'custom'
  const [span, setSpan] = useState({ from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: today })
  const { from, to } = custom ? (span.from <= span.to ? span : { from: span.to, to: span.from }) : period === 'last' ? lastMonth : thisMonth
  const { data, isLoading } = useMyPhotos(from, to)
  const urls = usePhotoUrls((data ?? []).map(p => p.path)).data ?? {}
  const smallUrls = usePhotoUrls((data ?? []).map(p => p.path), true).data ?? {}
  // Start my day (te_0104): pressed first each day, then the camera; the day's start is its first tile, drawn.
  const { data: myDay } = useMyDay()
  const { data: savedStarts } = useMyStarts(from, to)
  const { data: ends } = useMyEnds(from, to)
  const [tried, setTried] = useState<DayStart | null>(null)
  const starts = [...(savedStarts ?? []), ...(tried && !(savedStarts ?? []).some(s => s.day === tried.day) ? [tried] : [])]
  const mustStart = (!!myDay?.open_day && openPreview) || ((startPreview || !!myDay?.required) && !starts.some(s => s.day === today) && !myDay?.start)
  // false, true (today), or the day before for a visit of its trip after midnight (te_0108).
  const [camera, setCamera] = useState<boolean | string>(false)
  const lateDay = mustStart ? myDay?.late_day ?? null : null
  // The last day worked, not ended: ended before Start my day shows (te_0150; the user, 12 Nov: "dont show start my day if not ended 11 nov").
  const openDay = mustStart ? myDay?.open_day ?? null : null
  const tripDay = lateDay ?? openDay
  // Today started and not ended: End my day (te_0109). Ended: no more photos today.
  const ended = !!myDay?.end || (ends ?? []).some(e => e.day === today)
  const [note, setNote] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null)
  const [open, setOpen] = useState<VisitPhoto | null>(null)
  const [cols, setCols] = useState<Cols>(keptCols)
  // Asked as each photo is saved (te_0200): test logins first.
  const { employee } = useAuth()
  // Everybody from 8 Dec (the user, 7 Dec: "questions also for all from 2mrw"); the ticket lookup stays test logins only.
  const tester = isTestLogin(employee?.ecode)
  const askOn = tester || todayIso() >= '2026-12-08'
  // The questions' lists ready before the camera, so they show at once (and with no signal).
  useAskSetup(askOn)
  const dayReady = useDayReady()
  // Photo button above the bottom bar on phones: test logins now, everybody from 8 Dec (the user, 7 Dec).
  const photoLow = askOn
  const [asking, setAsking] = useState<{ path: string; day: string; title: string; last: PhotoAnswer | null } | null>(null)
  const photoDone = (text: string, q: boolean, at?: { lat: number; lng: number; place: string | null; path?: string }) => {
    const day = typeof camera === 'string' ? camera : todayIso()
    setCamera(false); setNote({ kind: q ? 'info' : 'success', text }); void refresh()
    if (!askOn || !at?.path) return
    const before = (data ?? []).filter(p => p.day === day).sort((a, b) => Date.parse(b.shot_at) - Date.parse(a.shot_at))
    // A second photo where the last one was answered is the same visit: not asked again.
    if (before[0]?.answer && lineKm(before[0], at) * 1000 <= (setup?.near_m ?? 300)) return
    setAsking({ path: at.path, day, title: (at.place ?? '').split(',')[0].trim() || 'Visit photo', last: keptLast(day) ?? before.find(p => p.answer)?.answer ?? null })
  }
  const pickCols = (n: Cols) => { setCols(n); try { localStorage.setItem(COLS_KEY, String(n)) } catch { /* kept for this visit only */ } }

  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ['te_my_photos'] }), [qc])
  // What waited for a signal is sent by the bar on every page (WaitingPhotos).

  if (loadingSetup) return <PageLoader />
  if (!setup?.on) return <Navigate to="/" replace />

  const remove = async (p: VisitPhoto) => {
    if (!(await ask.confirm({ title: 'Delete this photo?', body: `${p.place ?? 'Visit photo'} · ${clock(p.shot_at)}`, yes: 'Delete', danger: true }))) return
    try { await deletePhoto(p.id); setOpen(null); await refresh() } catch (e) { await ask.alert('Not deleted', (e as Error).message, 'warn') }
  }
  const days = [...new Set([...(data ?? []).map(p => p.day), ...starts.map(s => s.day!), ...(ends ?? []).map(e => e.day!)])].sort().reverse()

  return (
    <div className="space-y-4">
      <EndDayCue />
      <h1 className="flex items-center gap-2 text-xl font-semibold text-ink-900"><Camera className="h-5 w-5 text-rose-600" /> Visit photos</h1>
      {/* After midnight, the day before's trip, if not ended: a visit of it, or its end (the user, 4 Nov). */}
      {tripDay && (
        <div className="rounded-2xl bg-indigo-50 p-2 ring-1 ring-indigo-200 sm:inline-block">
          <p className="px-1 pb-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-800">{shortDay(tripDay)} trip</p>
          <div className="grid grid-cols-1 gap-2">
            <EndDayButton day={tripDay} onEnded={dayReady.on ? dayReady.ended : undefined} />
          </div>
        </div>
      )}
      {/* Nothing until te_my_day has answered: a slow or failed answer showed the camera before Start my day (te_0156). */}
      {!myDay ? null : mustStart ? !openDay && <StartDayButton onStarted={s => setTried(s)} /> : !ended && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {/* On a phone the photo sits above the bottom bar, under the thumb, and stays while the list scrolls (the user, 7 Dec). */}
          <div className={photoLow ? 'fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-20 px-4 lg:static lg:z-auto lg:px-0' : 'contents'}>
            <button type="button" className={photoLow ? 'photo-fab btn-primary btn-go h-12 w-full rounded-full text-base shadow-lg lg:w-auto lg:rounded-xl lg:px-6 lg:shadow-none' : 'btn-primary btn-go h-12 w-full text-base sm:w-auto sm:px-6'} onClick={() => { setNote(null); setCamera(true) }}>
              <Camera className="h-5 w-5" /> Take visit photo
            </button>
          </div>
          {(myDay?.required || startPreview) && <EndDayButton onEnded={dayReady.on ? dayReady.ended : undefined} />}
        </div>
      )}
      {/*
        After midnight, the day before's camera is the day's own camera with its date (the user, 14 Dec: a moon button at the
        top "they are not feeling it is camera").
      */}
      {lateDay && (
        <div className={photoLow ? 'fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-20 px-4 lg:static lg:z-auto lg:px-0' : ''}>
          <button type="button" className={photoLow ? 'photo-fab btn-primary btn-go h-12 w-full rounded-full text-base shadow-lg lg:w-auto lg:rounded-xl lg:px-6 lg:shadow-none' : 'btn-primary btn-go h-12 w-full text-base sm:w-auto sm:px-6'} onClick={() => { setNote(null); setCamera(lateDay) }}>
            <Camera className="h-5 w-5" /> Take visit photo · {shortDay(lateDay)}
          </button>
        </div>
      )}
      {myDay && !mustStart && ended && !tripDay && <RestartDayButton />}
      {note && <Alert kind={note.kind}>{note.text}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-ink-100 p-1" role="tablist">
          {([['this', 'This month'], ['last', 'Last month'], ['custom', 'Custom']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold sm:px-4 ${period === k ? 'bg-surface text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}>{l}</button>
          ))}
        </div>
        <div className="inline-flex items-center rounded-xl bg-ink-100 p-1" role="group" aria-label="Photos per row">
          <LayoutGrid className="mx-1.5 h-4 w-4 text-ink-500" aria-hidden />
          {([2, 3, 4, 5] as const).map(n => (
            <button key={n} type="button" aria-pressed={cols === n} aria-label={`${n} photos per row`} onClick={() => pickCols(n)}
              className={`h-8 w-8 rounded-lg text-sm font-semibold ${cols === n ? 'bg-surface text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}>{n}</button>
          ))}
        </div>
      </div>
      {custom && (
        <div className="grid max-w-md grid-cols-2 gap-2">
          <label className="block"><span className="label">From</span>
            <input type="date" className="input mt-1" max={today} value={span.from} onChange={e => e.target.value && setSpan({ ...span, from: e.target.value })} /></label>
          <label className="block"><span className="label">To</span>
            <input type="date" className="input mt-1" max={today} value={span.to} onChange={e => e.target.value && setSpan({ ...span, to: e.target.value })} /></label>
        </div>
      )}

      {isLoading ? <PageLoader /> : days.length === 0 ? (
        <div className="card p-6 text-center text-sm text-ink-500">No visit photos {custom ? 'in these dates' : period === 'last' ? 'last month' : 'this month'}.</div>
      ) : days.map(day => {
        // Oldest first, between the start and the end (the user, 4 Nov: "the visit order not correct").
        const list = (data ?? []).filter(p => p.day === day).sort((a, b) => Date.parse(a.shot_at) - Date.parse(b.shot_at)), st = starts.find(s => s.day === day), en = (ends ?? []).find(e => e.day === day)
        return (
          <section key={day} className="space-y-2">
            <h2 className="text-sm font-semibold text-ink-700">
              {new Date(day + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
              {list.length > 0 && <span className="ml-2 text-xs font-normal text-ink-500">{list.length} {list.length === 1 ? 'photo' : 'photos'}</span>}
            </h2>
            <div className={`grid ${COLS[cols]} ${list.some(p => p.answer) ? 'gap-y-4 pt-2' : ''}`}>
              {/* The day's start: a drawn picture, its place and time, nothing to change or delete. */}
              {st && (
                <div className={`card overflow-hidden text-left ${cols >= 4 ? '!rounded-lg' : ''}`}>
                  <div className={`relative ${cols >= 4 ? 'aspect-square' : 'aspect-[4/3]'}`}>
                    <StartArt home={startName(st) === 'Home'} />
                    {cols >= 4 && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-medium leading-4 text-white">{clock(st.at)}</span>}
                  </div>
                  {cols < 4 && <div className={`space-y-0.5 ${cols === 3 ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}>
                    <p className="truncate text-sm font-semibold text-ink-900">{startTitle(st)}</p>
                    <p className="text-xs text-ink-500">Day started · {clock(st.at)}</p>
                  </div>}
                </div>
              )}
              {list.map(p => {
                const late = lateBy(p)
                // How he came and why (te_0200): the mode on the card's top edge, the purpose under the place.
                const a = p.answer, m = a ? MODES[a.mode] : null, MI = m?.icon, look = a ? purposeLook(a.purpose) : null
                return (
                  <div key={p.id} className="relative">
                  {m && MI && (
                    <span className="pointer-events-none absolute -top-2.5 left-2 z-10 inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] font-semibold leading-4" style={{ background: m.bg, color: m.fg, boxShadow: `0 0 0 1px ${m.color}` }}>
                      <MI className="h-3 w-3" />{cols < 4 && <>{m.short ?? m.label}{a?.fare ? ` · ₹${Math.round(a.fare)}` : ''}</>}
                    </span>
                  )}
                  <button type="button" className={`card w-full overflow-hidden text-left ${cols >= 4 ? '!rounded-lg' : ''}`} style={m ? { boxShadow: `0 0 0 1.5px ${m.color}` } : undefined} onClick={() => setOpen(p)}>
                    <div className={`relative bg-ink-100 ${cols >= 4 ? 'aspect-square' : 'aspect-[4/3]'}`}>
                      {p.path && smallUrls[p.path] ? <img src={smallUrls[p.path]} alt={p.place ?? 'Visit photo'} className="h-full w-full object-cover" loading="lazy" /> : <div className="grid h-full place-items-center p-1 text-center text-xs text-ink-400">{p.path ? '' : cols >= 4 ? '' : 'Removed after payment'}</div>}
                      {cols >= 4 && <span className={`absolute bottom-1 left-1 rounded px-1 text-[10px] font-medium leading-4 text-white ${nightOf(p) ? 'bg-indigo-700/90' : 'bg-black/60'}`}>{nightOf(p) && <Moon className="mr-0.5 inline h-2.5 w-2.5" />}{clock(p.shot_at)}</span>}
                    </div>
                    {cols < 4 && <div className={`space-y-0.5 ${cols === 3 ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}>
                      <p className="truncate text-sm font-semibold text-ink-900">{p.place ?? 'Place not named'}</p>
                      {a && look && <p className={`truncate text-xs font-semibold ${TONE_TEXT[look.tone]}`}>{a.purpose}{a.tickets?.length ? ` · ${a.tickets.join(', ')}` : ''}</p>}
                      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-500">
                        {nightOf(p) ? <span className="inline-flex items-center gap-1 font-semibold text-indigo-700"><Moon className="h-3 w-3" />{clockOf(p)}</span> : clock(p.shot_at)}
                        {p.on && <span className={`rounded px-1.5 py-px font-semibold ${p.on === 'draft' ? 'bg-ink-100 text-ink-700' : 'bg-sky-100 text-sky-800'}`}>{p.on === 'draft' ? 'On a draft' : `On ${p.on}`}</span>}
                        {late && <span className="font-semibold text-amber-700">{late}</span>}
                      </p>
                    </div>}
                  </button>
                  </div>
                )
              })}
              {/* The day's end (te_0109): last, drawn, nothing to change or delete. */}
              {en && (
                <div className={`card overflow-hidden text-left ${cols >= 4 ? '!rounded-lg' : ''}`}>
                  <div className={`relative ${cols >= 4 ? 'aspect-square' : 'aspect-[4/3]'}`}>
                    <StartArt end home={startName(en) === 'Home'} />
                    {cols >= 4 && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-medium leading-4 text-white">{clockOf({ day, shot_at: en.at })}</span>}
                  </div>
                  {cols < 4 && <div className={`space-y-0.5 ${cols === 3 ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}>
                    <p className="truncate text-sm font-semibold text-ink-900">{startTitle(en)}</p>
                    <p className="text-xs text-ink-500">Day ended · {clockOf({ day, shot_at: en.at })}</p>
                  </div>}
                </div>
              )}
            </div>
          </section>
        )
      })}

      {open && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3" role="dialog" aria-label="Visit photo" onClick={() => setOpen(null)}>
          <div className="flex items-center justify-between gap-2 text-white" onClick={e => e.stopPropagation()}>
            <p className="min-w-0 truncate text-sm font-semibold"><MapPin className="mr-1 inline h-4 w-4" />{open.place ?? 'Place not named'} · {clockOf(open)}</p>
            <span className="flex shrink-0 gap-2">
              {(!open.on || open.on === 'draft') && <button type="button" className="grid h-9 w-9 place-items-center rounded-full bg-white/15" aria-label="Delete this photo" onClick={() => void remove(open)}><Trash2 className="h-4 w-4" /></button>}
              <button type="button" className="grid h-9 w-9 place-items-center rounded-full bg-white/15" aria-label="Close" onClick={() => setOpen(null)}><X className="h-4 w-4" /></button>
            </span>
          </div>
          {open.path && urls[open.path] && <img src={urls[open.path]} alt={open.place ?? 'Visit photo'} className="mt-3 min-h-0 flex-1 object-contain" />}
        </div>
      )}

      {/* Room under the last photos for the photo button above the bottom bar. */}
      {photoLow && myDay && (lateDay || (!mustStart && !ended)) && <div className="h-20 lg:hidden" aria-hidden="true" />}
      {camera && <VisitCamera forDay={typeof camera === 'string' ? camera : null} onClose={() => setCamera(false)} onDone={photoDone} />}
      {dayReady.popup}
      {asking && <AskVisit title={asking.title} day={asking.day} last={asking.last} ticketLook={tester}
        onSave={async a => {
          await answerPhoto(asking.path, a)
          keepLast(asking.day, a); setAsking(null)
          setNote({ kind: 'success', text: `Photo saved · ${answerText(a)}` }); void refresh()
        }} />}
    </div>
  )
}

/**
 * Came from a claim's "End my day for 12 Nov first" (?end=1): the End button scrolled into view and pulsed twice
 * (the user, 12 Nov). The person still presses it and confirms.
 */
function EndDayCue() {
  const [params, setParams] = useSearchParams()
  const want = params.get('end') === '1'
  useEffect(() => {
    if (!want) return
    let tries = 0
    const t = setInterval(() => {
      const el = document.querySelector<HTMLElement>('[data-end-day]')
      if (!el && ++tries < 20) return
      clearInterval(t)
      setParams(p => { p.delete('end'); return p }, { replace: true })
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.animate(
        [{ boxShadow: '0 0 0 0 rgba(249,115,22,0.7)' }, { boxShadow: '0 0 0 12px rgba(249,115,22,0)' }],
        { duration: 900, iterations: 2, delay: 300 },
      )
    }, 150)
    return () => clearInterval(t)
  }, [want, setParams])
  return null
}
