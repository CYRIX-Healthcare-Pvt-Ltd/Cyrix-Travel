import { useState } from 'react'

/* My profile → How to claim (the user, 2 Dec 2026): the Travel Expense cartoon, one per language. */
const LANGS = [['en', 'English'], ['ml', 'മലയാളം'], ['hi', 'हिन्दी'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ'], ['ta', 'தமிழ்']] as const

export default function HowToVideo() {
  const [lang, setLang] = useState<(typeof LANGS)[number][0]>('en')
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1 sm:flex sm:gap-2">
        {LANGS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setLang(k)}
            className={`rounded-full px-1 py-1 text-[11px] font-semibold whitespace-nowrap sm:px-4 sm:py-1.5 sm:text-sm ${lang === k ? 'bg-cyrixRed-600 text-white' : 'border border-ink-200 text-ink-700 hover:bg-ink-50'}`}>{l}</button>
        ))}
      </div>
      <video key={lang} src={`${import.meta.env.BASE_URL}videos/travel-${lang}.mp4#t=1`} controls playsInline preload="metadata"
        className="mx-auto block max-h-[75vh] w-full max-w-sm rounded-xl bg-black" />
    </div>
  )
}
