import { useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc } from '@/lib/claims'

/*
  Special duty (te_0188; the user, 3 Dec): a duty such as Sabarimala's peak season with management's own DA a day.
  The engineer asks and the reporting manager approves, or the manager assigns it to their team, approved at once.
  A day inside an approved duty takes its DA.
*/
export interface Duty {
  id: string; employee_id: string; name: string; place: string; from_day: string; to_day: string; da: number
  letter_path: string | null; letter_name: string | null
  status: 'with_manager' | 'approved' | 'returned' | 'withdrawn' | 'cancelled'
  assigned_by: string | null; assigned_name: string | null
  decided_name: string | null; decided_ecode: string | null; decided_at: string | null; note: string | null
  created_at: string; who: string; ecode: string
  /** The engineer's withdraw request (te_0189): from a date, why; or the manager's reason for sending it back. */
  wd_from: string | null; wd_note: string | null; wd_at: string | null; wd_back: string | null
}
export type InboxDuty = Duty & { waiting: boolean }
export interface DutySpan { name: string; place: string; from_day: string; to_day: string; da: number; place_lat?: number | null; place_lng?: number | null; near_km?: number; letter_path?: string | null; letter_name?: string | null; by?: string | null }
export type TeamPerson = { id: string; name: string; ecode: string }

export const DUTY_STATUS: Record<Duty['status'], { label: string; tone: string }> = {
  with_manager: { label: 'With manager', tone: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Approved', tone: 'bg-green-100 text-green-900' },
  returned: { label: 'Sent back', tone: 'bg-cyrixRed-100 text-cyrixRed-900' },
  withdrawn: { label: 'Withdrawn', tone: 'bg-slate-100 text-slate-900' },
  cancelled: { label: 'Cancelled', tone: 'bg-slate-100 text-slate-900' },
}

export const dutyOn = (spans: DutySpan[] | undefined, day: string) => (spans ?? []).find(s => day >= s.from_day && day <= s.to_day) ?? null
/*
  Its DA only on a day near its place (te_0201; the user, 8 Dec: "if any ride comes inside 10km of sabarimala give
  1000", "if inbetween these guys visits sabarimala they should get"): a ride's start or end, a visit photo, or the day's
  start or end within near_km. A duty with no place on the map keeps every day.
*/
export function dutyNear(span: DutySpan | null, points: Array<{ lat: number; lng: number } | null | undefined>) {
  if (!span) return false
  if (span.place_lat == null || span.place_lng == null) return true
  const km = span.near_km ?? 10, R = 6371, rad = (x: number) => (x * Math.PI) / 180
  return points.some(p => {
    if (!p) return false
    const dLat = rad(p.lat - span.place_lat!), dLng = rad(p.lng - span.place_lng!)
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(span.place_lat!)) * Math.cos(rad(p.lat)) * Math.sin(dLng / 2) ** 2
    return 2 * R * Math.asin(Math.sqrt(h)) <= km
  })
}

export const useMyDuties = () => useQuery({ queryKey: ['te_my_duties'], queryFn: () => rpc<{ items: Duty[]; manager: string | null }>('te_my_duties') })
export const useDutyInbox = (enabled = true) => useQuery({ queryKey: ['te_duty_inbox'], enabled, queryFn: () => rpc<{ items: InboxDuty[]; team: TeamPerson[] }>('te_duty_inbox') })
export function useDutyRefresh() {
  const qc = useQueryClient()
  return () => Promise.all(['te_my_duties', 'te_duty_inbox', 'te_claim'].map(k => qc.invalidateQueries({ queryKey: [k] })))
}
