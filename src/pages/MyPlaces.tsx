import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useSearchParams } from 'react-router-dom'
import { Briefcase, Building2, House, IdCard, LocateFixed, Map as MapIcon, MapPin, Pencil, Play, Plus, Route, Trash2 } from 'lucide-react'
import Dialog from '@/components/Dialog'
import PlacePicker from '@/components/PlacePicker'
import PlaceMapDialog from '@/components/PlaceMapDialog'
import Deputations from '@/components/Deputations'
import Duties from '@/components/Duties'
import { isTestLogin } from '@/lib/routeShots'
import VehicleApprovals from '@/components/VehicleApprovals'
import Advances from '@/pages/Advances'
import HowToVideo from '@/components/HowToVideo'
import { useAsk } from '@/components/Ask'
import { Alert, PageLoader, Spinner } from '@/components/ui'
import { supabase } from '@/lib/supabase'
import { placeName, whereAmI } from '@/lib/geo'
import { useAuth } from '@/contexts/AuthContext'
import { distanceKm, km, rpc, type Place } from '@/lib/claims'
import { useHomeChanges } from '@/lib/travel'

/*
  My places (the user, 17 Oct): the places this person named — home, an office, a hospital they visit
  often — to pick with one tap in any place picker. Added on the map, moved on it and renamed, removed.

  My profile since te_0075 (the user, 26 Oct: "make about changing my place tab to my details", then "my profile"):
  the home, the cost centre and the saved places, each with its own colour ("all icon are green not good"); the
  deputation in a tab of its own ("better add sub tab?"), opened by ?tab=deputation from the bell.
*/
const TILE = 'grid h-9 w-9 shrink-0 place-items-center rounded-xl'
export interface SavedPlace extends Place { id: string }
export const useMyPlaces = () => useQuery({ queryKey: ['te_places'], queryFn: () => rpc<SavedPlace[]>('te_places') })

export default function MyPlaces() {
  const qc = useQueryClient()
  const ask = useAsk()
  const { data, isLoading, error } = useMyPlaces()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<SavedPlace | null>(null)
  const [fail, setFail] = useState<string | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['te_places'] })
  /*
    The home (te_0041, te_0053): marked by standing there and pressing, or set on the map (the user, 21 Oct:
    "home setting is tough, I cannot mark it on the map"). A move, and a home set on the map, are shown to the
    approvers ("showing to approver is enough"). A claim no longer asks for it (te_0054): this page says it is missing.
  */
  const { employee } = useAuth()
  const { data: home } = useQuery({
    queryKey: ['te_home', employee?.id], enabled: !!employee,
    queryFn: async () => (await supabase.from('travel_homes').select('lat, lng, set_at, how').eq('employee_id', employee!.id).maybeSingle()).data as { lat: number; lng: number; set_at: string; how: 'here' | 'map' } | null,
  })
  // Work, a second home (te_0085; the user, 30 Oct): home to work and back claims nothing.
  const { data: work } = useQuery({
    queryKey: ['te_work', employee?.id], enabled: !!employee,
    queryFn: async () => (await supabase.from('travel_works').select('lat, lng, set_at, how').eq('employee_id', employee!.id).maybeSingle()).data as { lat: number; lng: number; set_at: string; how: 'here' | 'map' } | null,
  })
  const { data: workName } = useQuery({ queryKey: ['place', work?.lat, work?.lng], enabled: !!work, staleTime: Infinity, queryFn: () => placeName(work!) })
  const [markingWork, setMarkingWork] = useState(false)
  const [workOnMap, setWorkOnMap] = useState(false)
  // Engineers set it by mistake as "where I work today" (E2223, E2472; the user, 2 Dec): a first work location asks
  // whether they work at an office; one who travels to hospitals is told they need none, in red.
  const [gate, setGate] = useState<null | 'here' | 'map' | 'field'>(null)
  const setWorkAt = async (at: { lat: number; lng: number }, how: 'here' | 'map', name: string) => {
    if (!(await ask.confirm({ title: work ? 'Change your office?' : 'Set this place as your office?', body: `${name} · Home to office rides are not paid.`, yes: work ? 'Change office' : 'Set office' }))) return
    const { error: e } = await supabase.rpc('travel_set_work', { p_lat: at.lat, p_lng: at.lng, p_how: how })
    if (e) throw new Error(e.message)
    await qc.invalidateQueries({ queryKey: ['te_work'] })
  }
  const clearWork = async () => {
    if (!(await ask.confirm({ title: 'Remove your work location?', body: workName ?? undefined, yes: 'Remove' }))) return
    setFail(null)
    const { error: e } = await supabase.rpc('travel_clear_work')
    if (e) { setFail(e.message); return }
    await qc.invalidateQueries({ queryKey: ['te_work'] })
  }
  const markWork = async () => {
    setMarkingWork(true); setFail(null)
    try { const at = await whereAmI(); await setWorkAt(at, 'here', (await placeName(at)) ?? `${at.lat.toFixed(4)}, ${at.lng.toFixed(4)}`) }
    catch (e) { setFail((e as Error).message) } finally { setMarkingWork(false) }
  }
  const { data: homeName } = useQuery({ queryKey: ['place', home?.lat, home?.lng], enabled: !!home, staleTime: Infinity, queryFn: () => placeName(home!) })
  const { data: costCentre } = useQuery({
    queryKey: ['te_cost_centre', employee?.id], enabled: !!employee,
    queryFn: async () => ((await supabase.from('employees').select('function_name').eq('id', employee!.id).maybeSingle()).data?.function_name as string | null)?.trim() || null,
  })
  // Sent here to set a home first, as an advance is from it (te_0063).
  const need = (useLocation().state as { need?: string } | null)?.need
  const [params, setParams] = useSearchParams()
  const tab = (['advance', 'deputation', 'vehicle', 'duty', 'video'] as const).find(k => k === params.get('tab')) ?? 'home'
  const [marking, setMarking] = useState(false)
  const [homeOnMap, setHomeOnMap] = useState(false)
  const setHomeAt = async (at: { lat: number; lng: number }, how: 'here' | 'map') => {
    const { error: e } = await supabase.rpc('travel_set_home', { p_lat: at.lat, p_lng: at.lng, p_how: how })
    if (e) throw new Error(e.message)
    await Promise.all(['te_home', 'te_home_changes'].map(k => qc.invalidateQueries({ queryKey: [k] })))
  }
  const changes = useHomeChanges()
  /*
    A change of home says from where to where before it is saved (the user, 21 Oct: "if changing home show an
    alert that home location will be changed from this to that"). The phone's own wobble (under 200 m) is no change.
  */
  const coords = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`
  const changeHome = (to: { lat: number; lng: number }, toName: string, how: 'here' | 'map') => ask.confirm({
    title: 'Change your home?',
    body: `From: ${homeName ?? coords(home!)}\nTo: ${toName} · ${km(distanceKm(home!, to))} away\n\nYour approvers will see this move${how === 'map' ? ', set on the map' : ''}.${changes ? `

Changes left this month: ${Math.max(changes.limit - changes.used, 0)} of ${changes.limit}` : ''}`,
    yes: 'Change home',
  })
  const markHome = async () => {
    setMarking(true); setFail(null)
    try {
      const at = await whereAmI()
      if (home && distanceKm(home, at) >= 0.2 && !(await changeHome(at, (await placeName(at)) ?? coords(at), 'here'))) return
      await setHomeAt(at, 'here')
    } catch (e) { setFail((e as Error).message) } finally { setMarking(false) }
  }
  // Use my location in the map, the pin left there, is a home set at home (the user, 3 Nov).
  const homeFromMap = async (p: Place, gps = false) => {
    const how = gps ? 'here' : 'map'
    setHomeOnMap(false)
    // The same spot chosen again leaves a home marked by standing there as it was.
    if (home && Math.abs(p.lat - home.lat) < 1e-6 && Math.abs(p.lng - home.lng) < 1e-6) return
    const name = p.name && p.name !== '…' ? p.name : coords(p)
    if (!(await (home ? changeHome(p, name, how)
      : ask.confirm({ title: 'Set your home here?', body: how === 'map' ? `${name}\n\nYour approvers will see that it was set on the map.` : name, yes: 'Set home' })))) return
    setFail(null)
    try { await setHomeAt(p, how) } catch (e) { setFail((e as Error).message) }
  }
  const remove = async (p: SavedPlace) => {
    if (!(await ask.confirm({ title: `Remove ${p.name}?`, body: 'It comes off your saved places. Claims that used it keep it.', yes: 'Remove', danger: true }))) return
    try { await rpc('te_delete_place', { p_id: p.id }); await refresh() } catch (e) { setFail((e as Error).message) }
  }
  if (isLoading) return <PageLoader />
  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold text-ink-900"><IdCard className="h-5 w-5 text-teal-600" /> My profile</h1>
      {/* Five tabs: a grid of three on a phone so none hide off screen; one row from sm (How to claim added 2 Dec). */}
      <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl bg-ink-100 p-1.5 sm:inline-flex sm:w-auto" role="tablist">
        {/* My advance before the deputation (the user, 28 Oct: "better move advance to My profile before deputation"). */}
        {/* Advance, Vehicle, Deputation, Special duty (the user, 3 Dec); Special duty for the test logins first. */}
        {([['home', 'Home & places'], ['advance', 'Advance'], ['vehicle', 'Vehicle'], ['deputation', 'Deputation'], ...(isTestLogin(employee?.ecode) ? [['duty', 'Special duty']] as const : [])] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams(k === 'home' ? {} : { tab: k }, { replace: true })}
            className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold sm:px-4 sm:text-sm ${tab === k ? 'bg-surface text-ink-900 shadow-sm ring-1 ring-ink-300' : 'bg-ink-200/50 text-ink-600 ring-1 ring-ink-200 hover:text-ink-800'}`}>
            {k === 'home' ? <><span className="sm:hidden">Home</span><span className="hidden sm:inline">{l}</span></> : l}
          </button>
        ))}
        <button type="button" role="tab" aria-selected={tab === 'video'} onClick={() => setParams({ tab: 'video' }, { replace: true })}
          className={`${isTestLogin(employee?.ecode) ? '' : 'col-span-2 '}inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold text-white sm:px-4 sm:text-sm bg-cyrixRed-600 ${tab === 'video' ? 'shadow-sm ring-2 ring-white/70' : 'hover:brightness-110'}`}>
          <Play className="h-3.5 w-3.5" /> How to claim
        </button>
      </div>
      {tab === 'video' ? <HowToVideo /> : tab === 'advance' ? <Advances inProfile /> : tab === 'deputation' ? <Deputations /> : tab === 'vehicle' ? <VehicleApprovals /> : tab === 'duty' ? <Duties /> : <>
      {(fail || error) && <Alert kind="error">{fail ?? (error as Error).message}</Alert>}
      {home === null && <Alert kind="warning">{need ?? 'Home location is not yet set'}</Alert>}
      {/* Home and cost centre side by side from a tablet (the user, 26 Oct: "in desktop can we make home, cost center
          and deputation in same row?"). */}
      {/* One column on a phone that cannot grow past the screen: Safari widened it to the whole address and the cards ran off the right (the user, 30 Oct, iPhone). */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="card flex min-w-0 flex-wrap content-start items-center gap-3 px-4 py-3">
        <span className={`${TILE} bg-emerald-100 text-emerald-700`}><House className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink-900">Home</p>
          {home && <p className="truncate text-xs text-ink-500">{homeName ?? `${home.lat.toFixed(4)}, ${home.lng.toFixed(4)}`} · since {new Date(home.set_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{home.how === 'map' ? ' · set on the map' : ''}</p>}
        </div>
        <div className="flex w-full gap-2">
          <button type="button" className={`${home ? 'btn-secondary' : 'btn-primary'} flex-1`} disabled={marking} onClick={() => void markHome()}>
            {marking ? <Spinner className="h-4 w-4" /> : <LocateFixed className="h-4 w-4" />} I'm at home
          </button>
          <button type="button" className="btn-secondary flex-1" onClick={() => setHomeOnMap(true)}><MapIcon className="h-4 w-4" /> On the map</button>
        </div>
      </div>
      <div className="card flex min-w-0 flex-wrap content-start items-center gap-3 px-4 py-3">
        <span className={`${TILE} bg-indigo-100 text-indigo-700`}><Briefcase className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink-900">Work</p>
          {work && <p className="truncate text-xs text-ink-500">{workName ?? `${work.lat.toFixed(4)}, ${work.lng.toFixed(4)}`} · since {new Date(work.set_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{work.how === 'map' ? ' · set on the map' : ''}</p>}
        </div>
        {work && <button type="button" className="btn-icon text-cyrixRed-600" aria-label="Remove work location" title="Remove" onClick={() => void clearWork()}><Trash2 className="h-4 w-4" /></button>}
        <div className="flex w-full gap-2">
          <button type="button" className={`${work ? 'btn-secondary' : 'btn-primary'} flex-1`} disabled={markingWork} onClick={() => (work ? void markWork() : setGate('here'))}>
            {markingWork ? <Spinner className="h-4 w-4" /> : <LocateFixed className="h-4 w-4" />} I'm at work
          </button>
          <button type="button" className="btn-secondary flex-1" onClick={() => (work ? setWorkOnMap(true) : setGate('map'))}><MapIcon className="h-4 w-4" /> On the map</button>
        </div>
      </div>
      <div className="card flex min-w-0 items-start gap-3 px-4 py-3">
        <span className={`${TILE} bg-sky-100 text-sky-700`}><Building2 className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink-900">Cost centre</p>
          <p className="truncate text-xs text-ink-500">{costCentre ?? 'Not mapped'}</p>
        </div>
      </div>
      </div>
      <div className="flex items-center justify-between gap-3 pt-2">
        <h2 className="text-sm font-semibold text-ink-800">Saved places</h2>
        <button type="button" className="btn-primary !py-1.5 text-sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add a place</button>
      </div>
      {!data?.length ? (
        <div className="card p-8 text-center text-sm text-ink-500">No saved places yet.</div>
      ) : (
        <div className="card divide-y divide-ink-100 overflow-hidden">
          {data.map(p => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3">
              <span className={`${TILE} bg-amber-100 text-amber-700`}><MapPin className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-900">{p.name}</p>
                <p className="text-xs text-ink-500">{p.lat.toFixed(4)}, {p.lng.toFixed(4)}</p>
              </div>
              <button type="button" className="btn-icon" aria-label="Edit" title="Edit" onClick={() => setEditing(p)}><Pencil className="h-4 w-4" /></button>
              <button type="button" className="btn-icon text-cyrixRed-600" aria-label="Remove" title="Remove" onClick={() => void remove(p)}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}
      </>}
      {adding && (
        <PlacePicker title="Add a place" start={null} quick={[]} askName
          onPick={async (p, name) => {
            setAdding(false)
            try { await rpc('te_save_place', { p_id: null, p_name: name || p.name.split(',')[0], p_lat: p.lat, p_lng: p.lng }); await refresh() } catch (e) { setFail((e as Error).message) }
          }}
          onClose={() => setAdding(false)} />
      )}
      {gate && (
        <Dialog bare title="Where do you work each day?" onClose={() => setGate(null)}>
          {gate === 'field' ? (
            <div className="text-center">
              <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-cyrixRed-50 text-cyrixRed-600"><Route className="h-6 w-6" /></span>
              <h2 className="text-lg font-semibold text-cyrixRed-700">You don't need a work location</h2>
              <p className="mt-1 text-sm text-ink-600">Start your day from home.</p>
              <button type="button" className="btn-primary mt-5 w-full" onClick={() => setGate(null)}>OK</button>
            </div>
          ) : (
            <>
              <h2 className="mb-4 text-center text-lg font-semibold text-ink-900">Where do you work each day?</h2>
              <button type="button" className="btn-press mb-3 flex w-full items-center gap-3 rounded-2xl border-2 border-indigo-300 bg-indigo-50/60 px-4 py-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-100/70 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20"
                onClick={() => { const g = gate; setGate(null); if (g === 'map') setWorkOnMap(true); else void markWork() }}>
                <Building2 className="h-5 w-5 shrink-0 text-indigo-600" />
                <span><b className="block text-ink-900">At an office</b><span className="text-xs text-ink-500">HO team or project office</span></span>
              </button>
              <button type="button" className="btn-press flex w-full items-center gap-3 rounded-2xl border-2 border-cyrixRed-300 bg-cyrixRed-50/40 px-4 py-3 text-left transition-colors hover:border-cyrixRed-500 hover:bg-cyrixRed-100/60"
                onClick={() => setGate('field')}>
                <Route className="h-5 w-5 shrink-0 text-cyrixRed-600" />
                <span><b className="block text-ink-900">I travel to hospitals</b><span className="text-xs text-ink-500">Field engineer</span></span>
              </button>
            </>
          )}
        </Dialog>
      )}
      {workOnMap && (
        <PlacePicker title="Your work" start={work ? { name: workName ?? 'Work', lat: work.lat, lng: work.lng } : null} quick={[]} plain yes={work ? 'Move work here' : 'Set as work'}
          onPick={p => { setWorkOnMap(false); setFail(null); void setWorkAt(p, 'map', p.name && p.name !== '…' ? p.name : `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`).catch(e => setFail((e as Error).message)) }}
          onClose={() => setWorkOnMap(false)} />
      )}
      {homeOnMap && (
        <PlacePicker title="Your home" start={home ? { name: homeName ?? 'Home', lat: home.lat, lng: home.lng } : null} quick={[]} plain yes={home ? 'Move home here' : 'Set as home'}
          onPick={(p, _n, _named, gps) => void homeFromMap(p, gps)} onClose={() => setHomeOnMap(false)} />
      )}
      {editing && (
        <PlaceMapDialog place={editing} onClose={() => setEditing(null)}
          onSave={async p => { await rpc('te_save_place', { p_id: editing.id, p_name: p.name, p_lat: p.lat, p_lng: p.lng }); setEditing(null); await refresh() }} />
      )}
    </div>
  )
}
