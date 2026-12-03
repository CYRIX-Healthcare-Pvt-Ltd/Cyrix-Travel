import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { money } from '@/lib/claims'
import { MODES, type ModeCode } from '@/lib/claims'

type Person = { id: string; name: string; ecode: string }
type Mine = { name: string; ecode: string; state: 'matched' | 'waiting' | 'none'; mode: ModeCode | null; amount: number | null }
type Check = { mine: Record<string, Mine>; riders: Record<string, Array<{ name: string; ecode: string }>> }

const first = (n: string) => n.split(' ')[0]

/** te_0186: who rode along and whose claim has the ride, for the whole claim at once (saved rides only). */
export function useWithCheck(claimId: string) {
  return useQuery({
    queryKey: ['te_with_check', claimId],
    queryFn: async () => { const { data, error } = await supabase.rpc('te_with_check', { p_claim: claimId }); if (error) throw error; return (data ?? { mine: {}, riders: {} }) as Check },
    staleTime: 0,
  })
}

/** The colleague who paid the ride: a name to pick, searched by name or E-code. */
export function WithPicker({ value, onPick }: { value: string | null | undefined; onPick: (id: string | null) => void }) {
  const people = useQuery({
    queryKey: ['te_with_people'],
    queryFn: async () => { const { data, error } = await supabase.rpc('te_with_people'); if (error) throw error; return (data ?? []) as Person[] },
    staleTime: 10 * 60_000,
  })
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  // Someone picked before who is not in the list now (no Travel module): their name all the same.
  const inList = !!people.data?.some(p => p.id === value)
  const known = useQuery({
    queryKey: ['te_with_name', value], enabled: !!value && !!people.data && !inList, staleTime: Infinity,
    queryFn: async () => { const { data } = await supabase.rpc('te_with_match', { p_with: value, p_day: null, f_lat: null, f_lng: null, t_lat: null, t_lng: null }); return data as Mine | null },
  }).data
  const chosen = people.data?.find(p => p.id === value) ?? (value && known?.name ? { id: value, name: known.name, ecode: known.ecode } : undefined)
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? (people.data ?? []).filter(p => p.name.toLowerCase().includes(s) || p.ecode.toLowerCase().includes(s)).slice(0, 30) : []
  }, [q, people.data])
  if (chosen && !open) return (
    <button type="button" onClick={() => { setOpen(true); setQ(chosen.name) }} className="inline-flex h-10 min-w-0 flex-1 items-center truncate rounded-lg border border-ink-200 px-3 text-left text-sm font-semibold text-ink-800">
      <span className="truncate">{chosen.name}</span>
    </button>
  )
  return (
    <div className="relative min-w-0 flex-1">
      <input className={`input h-10 w-full px-2 text-sm placeholder:text-xs ${!value ? '!border-amber-400' : ''}`} aria-label="Colleague" placeholder="Name/E-code"
        value={q} onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={e => { setOpen(true); e.target.select() }} autoFocus={!!chosen}
        onBlur={() => setTimeout(() => { setOpen(false); setQ('') }, 200)} />
      {open && list.length > 0 && (
        <div className="absolute right-0 z-20 mt-1 w-full min-w-[16rem] max-h-64 overflow-auto rounded-xl border border-ink-200 bg-surface py-1 shadow-lg">
          {list.map(p => (
            <button key={p.id} type="button" onPointerDown={e => { e.preventDefault(); onPick(p.id); setOpen(false); setQ('') }}
              className="block w-full px-3 py-2 text-left text-sm text-ink-800 hover:bg-ink-50">{p.name} <span className="text-ink-500">({p.ecode})</span></button>
          ))}
        </div>
      )}
    </div>
  )
}

/** One line under the ride: whose claim has it (checked as it is typed), or who rode along on it. */
export function WithLine({ rideId, check, live }: { rideId: string; check: Check | undefined; live?: { with_id?: string | null; day?: string | null; from_lat: number | null; from_lng: number | null; to_lat: number | null; to_lng: number | null } }) {
  const ok = !!live?.with_id && !!live.day && live.from_lat != null && live.to_lat != null
  const now = useQuery({
    queryKey: ['te_with_match', live?.with_id, live?.day, live?.from_lat, live?.from_lng, live?.to_lat, live?.to_lng],
    enabled: ok,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('te_with_match', { p_with: live!.with_id, p_day: live!.day, f_lat: live!.from_lat, f_lng: live!.from_lng, t_lat: live!.to_lat, t_lng: live!.to_lng })
      if (error) throw error
      return data as Mine | null
    },
    staleTime: 0,
  })
  const m = live ? (ok ? now.data ?? undefined : undefined) : check?.mine[rideId], riders = check?.riders[rideId]
  if (m) {
    const n = first(m.name)
    if (m.state === 'matched') return <p className="mt-1.5 text-xs font-semibold text-green-700">{n} claimed this ride · {MODES[m.mode!]?.label ?? m.mode} {money(m.amount ?? 0)}</p>
    return <p className="mt-1.5 text-xs font-semibold text-amber-800">{m.state === 'waiting' ? `Waiting for ${n}'s claim` : `No matching ride on ${n}'s claim`}</p>
  }
  if (riders?.length) return <p className="mt-1.5 text-xs text-ink-600">{riders.map(r => first(r.name)).join(', ')} rode with you</p>
  return null
}
