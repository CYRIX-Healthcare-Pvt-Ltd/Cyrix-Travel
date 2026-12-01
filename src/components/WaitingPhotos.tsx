import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CloudUpload, WifiOff } from 'lucide-react'
import { Spinner } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { flushQueue, queued, QUEUE_EVENT } from '@/lib/visits'

/*
  Visit photos taken with no network, on every Travel page until they are in (the user, 1 Dec: "Opening Visit photos
  sends it. so show user to click to add" … "show why like bcz of network error, send now change to add to visit
  photos"). They go by themselves when the signal is back, and with Add to visit photos.
*/
export default function WaitingPhotos() {
  const { employee } = useAuth()
  const qc = useQueryClient()
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const recount = useCallback(async () => {
    if (employee) setCount((await queued(employee.id)).length)
  }, [employee])

  const add = useCallback(async (pressed: boolean) => {
    if (!employee) return
    if (pressed) { setBusy(true); setErr(null) }
    const { sent, refused, left } = await flushQueue(employee.id)
    setCount(left)
    if (sent) { void qc.invalidateQueries({ queryKey: ['te_my_photos'] }); setDone(sent); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setDone(null), 5000) }
    if (refused.length) setErr(refused.join('\n'))
    else if (pressed && left > 0) setErr('Still no network. Try again when you have signal')
    if (pressed) setBusy(false)
  }, [employee, qc])

  useEffect(() => {
    void add(false)
    const online = () => void add(false)
    const changed = () => void recount()
    window.addEventListener('online', online)
    window.addEventListener(QUEUE_EVENT, changed)
    return () => { window.removeEventListener('online', online); window.removeEventListener(QUEUE_EVENT, changed); window.clearTimeout(timer.current) }
  }, [add, recount])

  if (!count && done == null && !err) return null
  return (
    <div className="mb-4 space-y-2">
      {count > 0 && (
        <div className="rounded-xl bg-amber-50 p-3 ring-1 ring-amber-300">
          <div className="flex items-start gap-2.5">
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-amber-900">{count === 1 ? '1 visit photo not sent' : `${count} visit photos not sent`}</p>
              <p className="text-xs text-amber-800">No network when taken · kept on this phone</p>
            </div>
          </div>
          <button type="button" className="mt-2.5 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-amber-700 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-70" disabled={busy} onClick={() => void add(true)}>
            {busy ? <><Spinner className="h-4 w-4" /> Adding {count === 1 ? '1 photo' : `${count} photos`}…</> : <><CloudUpload className="h-4 w-4" /> Add to visit photos</>}
          </button>
          {err && <p role="alert" className="mt-2 whitespace-pre-line text-xs font-medium text-cyrixRed-600">{err}</p>}
        </div>
      )}
      {!count && err && <p role="alert" className="whitespace-pre-line rounded-xl bg-cyrixRed-50 px-3 py-2 text-xs font-medium text-cyrixRed-700 ring-1 ring-cyrixRed-200">{err}</p>}
      {done != null && (
        <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
          <CheckCircle2 className="h-4 w-4" /> {done === 1 ? '1 photo added to Visit photos' : `${done} photos added to Visit photos`}
        </p>
      )}
    </div>
  )
}
