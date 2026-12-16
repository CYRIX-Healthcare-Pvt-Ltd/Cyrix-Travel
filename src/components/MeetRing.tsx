/*
  Cyrix Meet incoming call (the user, 15 Dec: "if im in kpi app, even if they call, a floating should come").
  Test logins only. Joins the portal's call lobby so the person shows "Signed in" there, and drops a call bar
  from the top when somebody rings; Answer opens Cyrix Meet on the portal, which picks the call up at once.
  The same file lives in KPI, Travel and My Task.
*/
import { useEffect, useRef, useState } from 'react'
import { Phone, PhoneOff } from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'

const MEET_TEST = ['E6666', 'E7777', 'E8888', 'E9999']
type Msg = { to: string; from: string; name: string; type: string }

export default function MeetRing({ ecode, name }: { ecode?: string | null; name?: string | null }) {
  const me = String(ecode ?? '').toUpperCase()
  const [ring, setRing] = useState<{ ecode: string; name: string } | null>(null)
  const ch = useRef<RealtimeChannel | null>(null)
  useEffect(() => {
    if (!MEET_TEST.includes(me)) return
    const c = supabase.channel('cyrix-meet-demo', { config: { presence: { key: me }, broadcast: { self: false } } })
    c.on('broadcast', { event: 'm' }, ({ payload }) => {
      const m = payload as Msg
      if (m.to !== me) return
      if (m.type === 'ring') setRing({ ecode: m.from, name: m.name })
      if (m.type === 'end' || m.type === 'decline') setRing(r => (r?.ecode === m.from ? null : r))
    })
    c.subscribe(s => { if (s === 'SUBSCRIBED') void c.track({ name: (name ?? me).trim(), busy: false, where: 'app' }) })
    ch.current = c
    return () => { void c.unsubscribe(); ch.current = null }
  }, [me, name])
  if (!ring) return null
  const decline = () => {
    void ch.current?.send({ type: 'broadcast', event: 'm', payload: { to: ring.ecode, from: me, name: (name ?? me).trim(), type: 'decline' } })
    setRing(null)
  }
  const initials = ring.name.split(/\s+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase()
  const round = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition hover:brightness-110 active:scale-95'
  return (
    <div role="alertdialog" aria-label="Incoming call"
      className="fixed inset-x-2 top-2 z-[100] mx-auto flex max-w-md items-center gap-3 rounded-3xl bg-[#111318] px-3 py-2.5 text-white shadow-2xl"
      style={{ top: 'calc(env(safe-area-inset-top) + 8px)', animation: 'meetDrop .35s cubic-bezier(.2,.9,.3,1.2)' }}>
      <style>{'@keyframes meetDrop{from{transform:translateY(-120%);opacity:0}to{transform:none;opacity:1}}'}</style>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#3C3489] text-sm font-semibold">{initials || '?'}</span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-sm font-semibold">{ring.name}</span>
        <span className="block text-xs opacity-70">Cyrix Meet · calling…</span>
      </span>
      <button type="button" className={`${round} bg-red-600`} onClick={decline} aria-label="Decline"><PhoneOff size={18} /></button>
      <a className={`${round} bg-green-600`} href={`/meet?answer=${encodeURIComponent(ring.ecode)}&name=${encodeURIComponent(ring.name)}`} aria-label="Answer"><Phone size={18} /></a>
    </div>
  )
}
