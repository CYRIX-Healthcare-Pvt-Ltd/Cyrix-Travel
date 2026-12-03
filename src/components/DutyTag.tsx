import { useState } from 'react'
import { FileText, ShieldCheck } from 'lucide-react'
import BillView from '@/components/BillView'
import { money } from '@/lib/claims'
import { depRange, letterUrl } from '@/lib/deputation'
import type { DutySpan } from '@/lib/duty'

/* A claim with special-duty days (te_0189): the duty, its DA, who approved it, and its letter for the Travel Desk. */
export default function DutyTag({ duties, days }: { duties?: DutySpan[]; days: string[] }) {
  const [view, setView] = useState<{ url: string; name: string } | null>(null)
  const list = (duties ?? []).filter(s => !days.length || days.some(d => d >= s.from_day && d <= s.to_day))
  if (!list.length) return null
  return (
    <div className="mt-2 space-y-1.5">
      {list.map(s => (
        <div key={s.name + s.from_day} className="flex items-center gap-2.5 rounded-xl bg-violet-50 px-3 py-2 text-violet-900">
          <ShieldCheck className="h-5 w-5 shrink-0 text-violet-600" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{s.name} · {money(s.da)} a day</p>
            <p className="truncate text-xs">{depRange(s.from_day, s.to_day)}{s.by ? ` · approved by ${s.by}` : ''}</p>
          </div>
          {s.letter_path && (
            <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-800"
              onClick={async () => { const u = await letterUrl(s.letter_path!); if (u) setView({ url: u, name: s.letter_name ?? 'Approval letter' }) }}>
              <FileText className="h-3.5 w-3.5" />Letter
            </button>
          )}
        </div>
      ))}
      {view && <BillView url={view.url} name={view.name} onClose={() => setView(null)} />}
    </div>
  )
}
