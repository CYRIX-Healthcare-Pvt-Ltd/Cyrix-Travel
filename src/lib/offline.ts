import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { SESSION_KEY } from './supabase'
import type { Employee } from '@/contexts/AuthContext'

/*
  Travel with no data or Wi-Fi (the user, 19 Dec: "it can load, but a status bar shows offline, so they can choose
  travel module and camera"). The page comes from the copy app.cyrix.in/push-sw.js?offline=1 keeps; the person is the
  one the last online visit kept; only the visit camera works, and its photos wait on the phone. Test logins first.
*/
const TEST = new Set(['E6666', 'E7777', 'E8888', 'E9999'])
export const offlineOn = (ecode?: string | null) => !!ecode && TEST.has(ecode.toUpperCase())

const KEY = 'cyrix.offline.travel'
type Kept = { uid: string; employee: Employee }

/** After each online visit: who this is, for the offline screen (no photo, it is large); anyone else forgotten. */
export function rememberEmployee(uid: string, e: Employee) {
  try {
    if (offlineOn(e.ecode)) localStorage.setItem(KEY, JSON.stringify({ uid, employee: { ...e, avatar: null } } satisfies Kept))
    else localStorage.removeItem(KEY)
  } catch { /* storage refused */ }
}

/** The session this browser holds and the person kept for it, read with no network; null unless both are there and match. */
export function offlineStart(): { session: Session; employee: Employee } | null {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null
    let kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null
    // Travel not opened online since: the person the portal kept (cyrix.offline.portal, with the employee id).
    if (!kept) {
      const p = JSON.parse(localStorage.getItem('cyrix.offline.portal') ?? 'null') as { uid: string; id?: string; ecode: string; full_name: string } | null
      if (p?.id) kept = { uid: p.uid, employee: { id: p.id, ecode: p.ecode, full_name: p.full_name, designation: null, avatar: null } as Employee }
    }
    if (!session?.user?.id || !kept || kept.uid !== session.user.id || !offlineOn(kept.employee.ecode)) return null
    return { session, employee: kept.employee }
  } catch { return null }
}

/** Whether the phone has a connection; changes as it comes and goes. */
export function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine !== false)
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

/** The worker at "/" with the offline copy for those it is for (as the portal does); the copy renewed now. */
export async function offlineWorker(ecode: string | null | undefined) {
  try {
    if (!('serviceWorker' in navigator) || navigator.onLine === false) return
    const cur = await navigator.serviceWorker.getRegistration('/')
    const script = cur?.active?.scriptURL ?? cur?.waiting?.scriptURL ?? cur?.installing?.scriptURL ?? ''
    const has = script.includes('offline=1')
    if (offlineOn(ecode)) {
      const reg = has && cur ? cur : await navigator.serviceWorker.register('/push-sw.js?offline=1', { scope: '/' })
      reg.active?.postMessage({ type: 'offline-warm' })
    } else if (has) {
      await navigator.serviceWorker.register('/push-sw.js', { scope: '/' })
    }
  } catch { /* the app works as before without it */ }
}
