import { useState } from 'react'
import { Wrench } from 'lucide-react'
import Dialog from '@/components/Dialog'

/*
  "How to fix" for location and camera (the user, 3 Dec: "many having this issue … on that error link on click popup this
  instructions"; Android with the screenshots, the user's own). One popup for both, since one visit to Site settings fixes both.
*/
const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
const ios = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Mac OS/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))

const ANDROID: Array<[string, string | null]> = [
  ['In Chrome press ⋮ (top right), then Settings', '/travel/help/android-1-menu.jpg'],
  ['Press Site settings', '/travel/help/android-2-settings.jpg'],
  ['Press Location (then come back for Camera)', '/travel/help/android-3-site-settings.jpg'],
  ['Choose Sites can ask for your location. Do the same in Camera', '/travel/help/android-4-location.jpg'],
  ['Phone Settings › Apps › Chrome › Permissions: Location Allow + Use precise location on; Camera Allow', null],
]
const IOS = [
  'Phone Settings › Privacy & Security › Location Services: on',
  'In that list press Safari Websites (or Chrome): While Using + Precise Location on',
  'Phone Settings › Safari (or Chrome) › Camera and Location: Allow',
  'Come back here and press Try again',
]

export default function FixAccess({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={`mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-cyrixRed-600 text-sm font-semibold text-white ${className}`}>
        <Wrench className="h-4 w-4" /> How to fix
      </button>
      {open && (
        <Dialog title="Turn on location and camera" icon={<Wrench className="h-5 w-5 text-cyrixRed-600" />} onClose={() => setOpen(false)}>
          <ol className="mt-2 space-y-3 text-sm text-ink-800">
            {(android ? ANDROID : (ios ? IOS : ANDROID.map(([t]) => t)).map(t => [t, null] as [string, string | null])).map(([t, img], n) => (
              <li key={n}>
                <p className="flex items-start gap-2.5">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-sky-100 text-xs font-semibold text-sky-800">{n + 1}</span>
                  <span>{t}</span>
                </p>
                {img && <img src={img} alt="" loading="lazy" className="mx-auto mt-2 max-h-80 rounded-lg border border-ink-200" />}
              </li>
            ))}
          </ol>
          <button type="button" className="btn-primary mt-4 h-11 w-full justify-center" onClick={() => setOpen(false)}>Done, try again</button>
        </Dialog>
      )}
    </>
  )
}
