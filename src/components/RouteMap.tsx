import { useEffect, useRef, useState } from 'react'
import { useBackCloses } from '@/lib/useBackCloses'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { MODES, MODE_ORDER, km, money, rideAmount, roadKm, shortExtra, takenRoute, type Day, type Rule } from '@/lib/claims'
import { googleFor, googleRoutesOn, setGoogleRoutes } from '@/lib/googleRoutes'
import { RoadsButton, RoutePick, seedRoads } from '@/components/RoadChoice'
import { isTestLogin, roadsFor } from '@/lib/routeShots'
import RouteProof from '@/components/RouteProof'
import { shotDay, type Band, type RouteShot } from '@/lib/routeShots'

/*
  "See on map" (the user, 17 Oct): the day's rides on OpenStreetMap along the real roads, each in its
  mode's colour with its mode, km and cost. Hovering a ride (its road, its label or its row) lifts it
  and dims the rest; clicking a pin lifts only that pin, with its name beside it.
*/
const PIN = { home: '#1D9E75', change: '#888780', hospital: '#E24B4A', hotel: '#7F77DD' }

export default function RouteMap({ days, rule, title, focus, onClose, shots, band = { every: 10, extra: 1 }, claimId, ecode, onShots, onRoad }: {
  days: Day[]; rule: Rule | undefined; title: string
  /** The claim's Google Maps screenshots, the km over the map that asks for one, and — while it can be changed — adding them (te_0140). */
  shots?: RouteShot[]; band?: Band; ecode?: string | null; claimId?: string; onShots?: () => void
  /** While the day can be changed: Google's road picked here becomes the ride's map km (18 Nov). */
  onRoad?: (rideId: string, km: number, own: number | null) => void
  /** One ride of the days shown alone, its stops keeping the numbers they have on the whole map. */
  focus?: string
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<import('leaflet').Map | null>(null)
  const [rows, setRows] = useState<Array<{ label: string; mode: keyof typeof MODES; claimed: number | null; map: number | null; cost: number; ends: [number, number] }>>([])
  const [total, setTotal] = useState<number | null>(null)
  const [roadsOf, setRoadsOf] = useState<string | null>(null)
  const lift = useRef<(k: number | null) => void>(() => {})
  useBackCloses(onClose)
  // Google's roads when every day shown is Google's (from 19 Nov; a test login's any day).
  setGoogleRoutes(days.length > 0 && days.every(x => googleFor(isTestLogin(ecode), x.day)))

  /*
    The stops are numbered over all the rides opened, so a ride seen alone keeps the numbers it has on its
    day's map (the user, 21 Oct: "when looking at one it shows 1 → 2, but it should be the number in the full map").
  */
  // Rides of days from 10 Nov, where the screenshot is asked for; an earlier one shows only one already added.
  const shotRides = new Set(days.filter(d => shotDay(d.day, ecode)).flatMap(d => d.rides.map(r => r.id)))
  // Rides whose day has Other routes (roadsFor: everybody's from 20 Nov, a test login's any day).
  const roadRides = new Set(days.filter(d => roadsFor(ecode, d.day)).flatMap(d => d.rides.map(r => r.id)))
  const all = days.flatMap(d => d.rides).filter(r => r.from_lat != null && r.to_lat != null)
  const stops: Array<{ name: string; lat: number; lng: number }> = []
  const ends: Array<[number, number]> = []
  all.forEach((r, i) => {
    if (i === 0 || all[i - 1].to_name !== r.from_name) stops.push({ name: r.from_name ?? '', lat: r.from_lat!, lng: r.from_lng! })
    const a = stops.length - 1
    stops.push({ name: r.to_name ?? '', lat: r.to_lat!, lng: r.to_lng! })
    ends.push([a, stops.length - 1])
  })
  const shown = all.map((_, i) => i).filter(i => !focus || all[i].id === focus)
  const rides = shown.map(i => all[i])
  // Drawn again when a road is picked here: the ride's line and km follow (18 Nov).
  const drawn = rides.map(r => `${r.id}:${r.map_km ?? ''}:${r.claimed_km ?? ''}`).join('|')

  /*
    On a phone the rides' list can be pulled down to a strip, giving the map the screen; a press on the
    list brings it back (the user, 21 Oct).
  */
  const [low, setLow] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const y0 = useRef(0), top0 = useRef(0)

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  useEffect(() => {
    let map: import('leaflet').Map | null = null
    let alive = true
    void (async () => {
      const L = (await import('@/lib/leaflet')).default
      if (!box.current || !alive) return
      map = L.map(box.current)
      mapRef.current = map
      // The box can still be settling its size (full screen on a computer): measured again once laid out.
      window.setTimeout(() => map?.invalidateSize(), 250)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map)
      const seen = [...new Set(shown.flatMap(i => ends[i]))].sort((a, b) => a - b)
      const pts: [number, number][] = seen.map(i => [stops[i].lat, stops[i].lng])
      if (pts.length) map.fitBounds(pts, { padding: [40, 40] })
      const kind = (n: string, i: number): keyof typeof PIN => /home/i.test(n) ? 'home' : /hotel|lodge/i.test(n) ? 'hotel' : /hospital|clinic|medical|lab/i.test(n) || i === stops.length - 1 ? 'hospital' : 'change'
      const pins = seen.map(i => L.marker([stops[i].lat, stops[i].lng], {
        icon: L.divIcon({ className: '', html: `<div class="rm-pin" style="background:${PIN[kind(stops[i].name, i)]}">${i + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
      }).addTo(map!).bindTooltip(stops[i].name, { direction: 'right', offset: [14, 0], className: 'rm-tip' }))
      let solo: number | null = null
      pins.forEach((m, i) => {
        m.on('mouseover', () => { m.getElement()?.querySelector('.rm-pin')?.classList.add('solo'); m.openTooltip() })
        m.on('mouseout', () => { if (solo !== i) { m.getElement()?.querySelector('.rm-pin')?.classList.remove('solo'); m.closeTooltip() } })
      })
      pins.forEach((m, i) => m.on('click', () => {
        pins.forEach((p, j) => { const on = j === i && solo !== i; p.getElement()?.querySelector('.rm-pin')?.classList.toggle('solo', on); if (on) p.openTooltip(); else p.closeTooltip() })
        solo = solo === i ? null : i
      }))
      const parts: Array<{ line: import('leaflet').Polyline; edge: import('leaflet').Polyline; label: import('leaflet').Marker }> = []
      lift.current = (k) => parts.forEach((p, i) => {
        const on = i === k, any = k !== null
        p.line.setStyle({ weight: on ? 10 : 6 }); p.edge.setStyle({ weight: on ? 15 : 0, opacity: on ? 1 : 0 })
        p.line.getElement()?.classList.toggle('up', on); p.line.getElement()?.classList.toggle('dim', any && !on)
        p.label.getElement()?.querySelector('.rm-km')?.classList.toggle('up', on); p.label.getElement()?.classList.toggle('dim', any && !on)
        if (on) p.line.bringToFront()
      })
      let sum = 0
      const out: typeof rows = []
      for (let k = 0; k < shown.length; k++) {
        const r = rides[k], m = MODES[r.mode]
        seedRoads(r)
        const road = await roadKm({ name: '', lat: r.from_lat!, lng: r.from_lng! }, { name: '', lat: r.to_lat!, lng: r.to_lng! }, r.mode, { known: true })
        if (!alive || !map) return
        // The Google route the ride took, when it chose one (test logins, 18 Nov).
        const took = takenRoute(road?.alts, r.map_km)
        const line = took?.line ?? road?.line ?? [[r.from_lat!, r.from_lng!], [r.to_lat!, r.to_lng!]]
        // The km the ride has (Google's when it was asked), our own map's only when it has none.
        const roadKmNow = took?.km ?? r.map_km ?? road?.km
        pts.push(...line)
        sum += roadKmNow ?? r.map_km ?? 0
        const edge = L.polyline(line, { color: '#fff', weight: 0, opacity: 0 }).addTo(map)
        const pl = L.polyline(line, { color: m.color, weight: 6, opacity: 0.95, className: 'rm-line' }).addTo(map)
        const mid = line[Math.floor(line.length / 2)]
        const label = L.marker(mid, { icon: L.divIcon({ className: '', html: `<div class="rm-km" style="background:${m.bg};color:${m.fg}">${m.label} · ${km(roadKmNow ?? r.map_km)} · ${money(rideAmount(r, rule))}</div>`, iconSize: undefined }) }).addTo(map)
        parts.push({ line: pl, edge, label })
        for (const t of [pl, label]) { t.on('mouseover', () => lift.current(k)); t.on('mouseout', () => lift.current(null)) }
        out.push({ label: `${r.from_name ?? ''} → ${r.to_name ?? ''}`, mode: r.mode, claimed: r.claimed_km, map: roadKmNow ?? r.map_km, cost: rideAmount(r, rule), ends: ends[shown[k]] })
      }
      if (pts.length) map.fitBounds(pts, { padding: [30, 30] })
      setRows(out); setTotal(sum)
    })()
    return () => { alive = false; map?.remove(); mapRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn])

  const used = MODE_ORDER.filter(c => rides.some(r => r.mode === c))
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-shade/70 sm:items-center sm:p-4 lg:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-full w-full flex-col overflow-hidden bg-surface sm:h-[90vh] sm:max-w-3xl sm:rounded-2xl lg:h-full lg:max-w-none" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 p-4">
          <div>
            <h2 className="text-base font-semibold text-ink-900">{title}</h2>
            <p className="text-sm text-ink-500">{total == null ? 'Working out the road…' : `${km(total)} by road · ${money(rides.reduce((t, r) => t + rideAmount(r, rule), 0))} travel`}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="btn-icon"><X className="h-5 w-5" /></button>
        </div>
        {/* On a computer the map fills the screen and the rides sit beside it (the user, 19 Oct); on a phone, under it. */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div ref={box} className="min-h-[200px] w-full flex-1 lg:min-h-0" />
        <div className={`flex min-h-0 shrink-0 flex-col transition-[height] duration-300 lg:!h-auto lg:w-[420px] lg:border-l lg:border-ink-100 ${low ? 'overflow-hidden' : ''}`}
          style={{ height: low ? '6rem' : '45%' }}
          onTransitionEnd={() => mapRef.current?.invalidateSize()}
          onClick={() => { if (low) setLow(false) }}
          onTouchStart={e => { y0.current = e.touches[0].clientY; top0.current = listRef.current?.scrollTop ?? 0 }}
          onTouchEnd={e => {
            const dy = e.changedTouches[0].clientY - y0.current
            // Pulled down from the top of the list, not a scroll back up through it.
            if (!low && dy > 40 && top0.current <= 0) setLow(true)
            else if (low && dy < -30) setLow(false)
          }}>
        <button type="button" className="block w-full shrink-0 pb-1 pt-2 lg:hidden" aria-label={low ? 'Show the rides' : 'Make the map bigger'}
          onClick={e => { e.stopPropagation(); setLow(v => !v) }}><span className="mx-auto block h-1.5 w-10 rounded-full bg-ink-300" /></button>
        <div className="flex flex-wrap gap-1.5 px-4 pt-1 lg:pt-3">
          {used.map(c => (
            <span key={c} className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold" style={{ background: MODES[c].bg, color: MODES[c].fg }}>
              <i className="inline-block h-1 w-3.5 rounded" style={{ background: MODES[c].color }} />{MODES[c].label}
            </span>
          ))}
        </div>
        <div ref={listRef} className={`min-h-0 flex-1 px-4 pb-4 pt-2 ${low ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border-t border-ink-100 px-1.5 py-2 text-sm hover:bg-ink-100/60"
              onMouseEnter={() => lift.current(i)} onMouseLeave={() => lift.current(null)}>
              <span className="text-ink-500">{r.ends[0] + 1} → {r.ends[1] + 1}</span>
              <span className="text-ink-900">{r.label}</span>
              <span className="rounded-md px-2 py-0.5 text-xs font-semibold" style={{ background: MODES[r.mode].bg, color: MODES[r.mode].fg }}>{MODES[r.mode].label}</span>
              <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs text-ink-700">
                {r.claimed != null ? `Claimed ${km(r.claimed)} · ` : ''}Map {km(r.map)}{rides[i] && roadRides.has(rides[i].id) && MODES[rides[i].mode].perKm && shortExtra({ ...rides[i], map_km: r.map, claimed_km: r.claimed }) && <b className="font-semibold text-cyrixRed-700"> · {shortExtra({ ...rides[i], map_km: r.map, claimed_km: r.claimed })!.pct}% · {km(shortExtra({ ...rides[i], map_km: r.map, claimed_km: r.claimed })!.km)} more</b>}
              </span>
              <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs text-ink-700">{money(r.cost)}</span>
              {/* Google's roads to pick from, here too (the user, 18 Nov); the screenshot only once they are off. */}
              {rides[i] && onRoad && roadRides.has(rides[i].id) && MODES[rides[i].mode].perKm && (
                <span className="ml-auto"><RoadsButton ride={rides[i]} onlyUnknown open={roadsOf === rides[i].id} onOpen={() => setRoadsOf(roadsOf === rides[i].id ? null : rides[i].id)} /></span>
              )}
              {/* Open from the start when the roads are known (the user, 18 Nov: "here defaultly expand it"); asked only on a press. */}
              {rides[i] && onRoad && roadRides.has(rides[i].id) && MODES[rides[i].mode].perKm && (
                <RoutePick ride={rides[i]} ask={roadsOf === rides[i].id} className="w-full" onPick={(k, own) => onRoad(rides[i].id, k, own)} />
              )}
              {rides[i] && shots && ((shotRides.has(rides[i].id) && !googleRoutesOn() && !roadRides.has(rides[i].id)) || shots.some(x => x.ride_id === rides[i].id)) && <RouteProof ride={rides[i]} shot={shots?.find(x => x.ride_id === rides[i].id)} band={band} claimId={claimId} onChange={onShots} />}
            </div>
          ))}
        </div>
        </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
