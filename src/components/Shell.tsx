import { NavLink, Outlet } from 'react-router-dom'
import HomeGate from '@/components/HomeGate'
import clsx from 'clsx'
import Bell from '@/components/Bell'
import FeedbackButton from '@/components/Feedback'
import { BarChart3, Building2, Camera, ClipboardCheck, Grid2x2, IdCard, LogOut, Navigation, ReceiptText, Settings2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useInbox } from '@/lib/claims'
import { useAdvanceInbox } from '@/lib/advances'
import { useDepInbox } from '@/lib/deputation'
import { useVehicleInbox } from '@/lib/vehicles'
import { useVisitSetup } from '@/lib/visits'
import { TONE_TEXT, type Tone } from '@/lib/tones'
import { Logo } from '@/components/Logo'
import ThemeToggle from '@/components/ThemeToggle'
import Avatar from '@/components/Avatar'
import WaitingPhotos from '@/components/WaitingPhotos'

/**
 * The frame every Travel Expense screen sits in — KPI's header, part for
 * part, as in every module: the chrome is common and only the tabs differ.
 */
export default function Shell() {
  const { employee, isAdmin, isDesk, signOut } = useAuth()
  const { data: inbox } = useInbox()
  // Claims and advances of other people's that wait on this person: as manager, coordinator or Travel Desk.
  const { data: advances } = useAdvanceInbox()
  const { data: deputations } = useDepInbox()
  const { data: vehicles } = useVehicleInbox()
  const photos = useVisitSetup().data?.on
  const waiting = (inbox ?? []).filter(c => c.waiting).length + (advances ?? []).filter(a => a.waiting).length + (deputations ?? []).filter(d => d.waiting).length + (vehicles ?? []).filter(v => v.waiting).length
  const manages = (inbox ?? []).length > 0 || (advances ?? []).length > 0 || (deputations ?? []).length > 0 || (vehicles ?? []).length > 0 || isDesk

  const items: Array<{ to: string; label: string; short: string; icon: typeof Navigation; tone: Tone; end?: boolean; badge?: number }> = [
    { to: '/', label: 'Summary', short: 'Summary', icon: BarChart3, tone: 'sky', end: true },
    { to: '/claims', label: 'My claims', short: 'Claims', icon: ReceiptText, tone: 'amber' },
    /*
      Visit photos where the advance was (te_0082; the user, 28 Oct: "better move advance to My profile before
      deputation"), only while SW Admin has them switched on.
    */
    ...(photos ? [{ to: '/photos', label: 'Visit photos', short: 'Photo', icon: Camera, tone: 'rose' as Tone }] : []),
    ...(manages || isAdmin ? [{ to: '/approvals', label: 'Approvals', short: 'Approve', icon: ClipboardCheck, tone: 'green' as Tone, badge: waiting }] : []),
    // Home, cost centre, deputation and saved places (te_0075; the user, 26 Oct: "make about changing my place tab to my details", then "ok then my profile"); after Approvals (2 Dec).
    { to: '/profile', label: 'My profile', short: 'Profile', icon: IdCard, tone: 'teal' },
    // The Travel Desk's MakeMyTrip report (te_0042).
    ...(isDesk || isAdmin ? [{ to: '/bookings', label: 'Bookings', short: 'Bookings', icon: Building2, tone: 'sky' as Tone }] : []),
    ...(isAdmin ? [{ to: '/policy', label: 'Travel policy', short: 'Policy', icon: Settings2, tone: 'violet' as Tone }] : []),
  ]

  const handleSignOut = async () => {
    await signOut()
    // The portal owns the session: the way back is its door.
    window.location.assign('/')
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-ink-200 bg-surface">
        <div className="flex h-14 items-center gap-3 px-4 sm:h-16">
          <a href="/" className="btn-press flex shrink-0 items-center gap-2.5 rounded-lg py-1 pr-1" aria-label="All Cyrix modules" title="All Cyrix modules">
            {/* Its width stated (300 x 92 art): Safari otherwise lays the link out at the picture's own 300 px and the header overflows. */}
            <Logo className="h-9 w-[calc(2.25rem*300/92)] sm:h-11 sm:w-[calc(2.75rem*300/92)]" />
          </a>
          <div className="relative ml-6 hidden min-w-0 flex-1 lg:block">
            <nav className="nav-scroll flex items-center gap-1 overflow-x-auto">
              {items.map(item => (
                <NavLink key={item.to} to={item.to} end={item.end} className="nav-link">
                  <item.icon className={clsx('h-4 w-4', TONE_TEXT[item.tone])} />
                  {item.label}
                  <Badge count={item.badge} />
                </NavLink>
              ))}
              <a href="/" className="nav-link" title="All Cyrix modules">
                <Grid2x2 className="h-4 w-4 text-ink-400" />
                Modules
              </a>
            </nav>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
            {/* Who is signed in: it opens My profile (the user, 26 Oct: "on click my name … it should come to my profile tab"). */}
            <NavLink to="/profile" aria-label="My profile" title="My profile" className="nav-profile flex items-center gap-3 rounded-lg py-1 pl-2 pr-1">
              <span className="hidden text-right lg:block">
                <span className="block text-sm font-medium leading-tight text-ink-900">{employee?.full_name}</span>
                <span className="block text-xs leading-tight text-ink-500">{employee?.ecode}</span>
              </span>
              <Avatar name={employee?.full_name} src={employee?.avatar} size="header" />
            </NavLink>
            <ThemeToggle />
            <FeedbackButton />
            <Bell />
            <button onClick={handleSignOut} className="btn-icon" aria-label="Sign out" title="Sign out">
              <LogOut className="h-4.5 w-4.5 text-cyrixRed-600" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 pb-28 lg:pb-6">
        <WaitingPhotos />
        <HomeGate><Outlet /></HomeGate>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200 bg-surface lg:hidden">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0, 1fr))` }}>
          {items.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => clsx(
                'relative flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium transition-colors',
                isActive ? 'text-[color:var(--page-strong)]' : 'text-ink-400',
              )}
            >
              <span className="relative">
                <item.icon className={clsx('h-5 w-5', TONE_TEXT[item.tone])} />
                {!!item.badge && item.badge > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyrixRed-600 px-1 text-[10px] font-bold text-white">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span className="w-full truncate text-center">{item.short}</span>
            </NavLink>
          ))}
          <a href="/" className="relative flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium text-ink-400 transition-colors">
            <span className="relative"><Grid2x2 className="h-5 w-5" /></span>
            <span className="w-full truncate text-center">Modules</span>
          </a>
        </div>
      </nav>
    </div>
  )
}

/** Red because a badge here always means somebody is waiting on you. */
function Badge({ count }: { count?: number }) {
  if (!count || count <= 0) return null
  return (
    <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-cyrixRed-600 px-1.5 text-[11px] font-bold text-white">
      {count > 99 ? '99+' : count}
    </span>
  )
}
