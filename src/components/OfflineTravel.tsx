import { useEffect, useState } from 'react'
import { Camera, Wifi, WifiOff } from 'lucide-react'
import CyraMark from '@/components/CyraMark'
import ThemeToggle from '@/components/ThemeToggle'
import VisitCamera from '@/components/VisitCamera'
import { useAuth } from '@/contexts/AuthContext'
import { queued } from '@/lib/visits'
import { useOnline } from '@/lib/offline'

/**
 * Travel with no data or Wi-Fi (the user, 19 Dec): the visit camera and nothing else. Photos wait on the phone and
 * go by themselves once Travel is opened with a connection. When it returns, one press opens the full app (never by
 * itself: a photo on the screen is not thrown away).
 */
export default function OfflineTravel() {
  const { employee } = useAuth()
  const online = useOnline()
  const [camera, setCamera] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(0)
  const count = () => { if (employee) void queued(employee.id).then(l => setWaiting(l.length)).catch(() => {}) }
  useEffect(count, [employee])

  return (
    <div className="min-h-screen bg-canvas text-ink-900">
      <header className="flex h-14 items-center justify-between border-b border-ink-200 bg-surface px-4">
        <span className="flex items-center gap-2"><CyraMark /><span className="text-sm font-semibold">Travel</span></span>
        <ThemeToggle />
      </header>
      {online
        ? <button type="button" onClick={() => window.location.reload()} className="flex w-full items-center justify-center gap-1.5 bg-emerald-600 px-4 py-2 text-xs font-semibold text-white"><Wifi className="h-3.5 w-3.5" />Back online · Open Travel</button>
        : <p role="status" className="flex items-center justify-center gap-1.5 bg-ink-200 px-4 py-1.5 text-xs font-semibold text-ink-700"><WifiOff className="h-3.5 w-3.5" />Offline · only Travel photos work</p>}
      <main className="mx-auto max-w-md space-y-3 p-4">
        <h1 className="text-xl font-bold">Hello, {employee?.full_name.split(/\s+/)[0]}</h1>
        <button type="button" onClick={() => { setMsg(null); setCamera(true) }}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-cyrixRed-600 text-base font-semibold text-white">
          <Camera className="h-5 w-5" />Take visit photo
        </button>
        {msg && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{msg}</p>}
        {waiting > 0 && <p className="text-xs text-ink-500">{waiting === 1 ? '1 photo waits' : `${waiting} photos wait`} on this phone</p>}
        {['My claims', 'Rides', 'Approvals'].map(t => (
          <div key={t} className="flex items-center justify-between rounded-xl border border-ink-200 bg-surface px-4 py-3 text-sm text-ink-500">
            <span>{t}</span><span className="text-xs">Needs internet</span>
          </div>
        ))}
      </main>
      {camera && <VisitCamera onClose={() => setCamera(false)} onDone={text => { setCamera(false); setMsg(text); count() }} />}
    </div>
  )
}
