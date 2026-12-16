import { useEffect } from 'react'
import MeetRing from '@/components/MeetRing'
import { Outlet } from 'react-router-dom'
import HomeGate from '@/components/HomeGate'
import Bell from '@/components/Bell'
import FeedbackButton from '@/components/Feedback'
import { BarChart3, Building2, Camera, ClipboardCheck, IdCard, Landmark, ReceiptText, Settings2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useInbox } from '@/lib/claims'
import { useAdvanceInbox } from '@/lib/advances'
import { useDepInbox } from '@/lib/deputation'
import { useVehicleInbox } from '@/lib/vehicles'
import { useVisitSetup } from '@/lib/visits'
import type { Tone } from '@/lib/tones'
import AppFrame, { type NavItem } from '@/components/AppFrame'
import WaitingPhotos from '@/components/WaitingPhotos'

/**
 * The frame every Travel Expense screen sits in: the shared Cyrix frame
 * (AppFrame, cyrix-nav-kit: Cyra mark, side menu, profile card, Ctrl+K,
 * phone tabs), the same as every module. Only the pages, their counts and
 * Travel's own bell and feedback buttons are Travel's.
 */
const MANAGES_KEY = 'te.manages'
const keptManages = () => { try { return localStorage.getItem(MANAGES_KEY) === '1' } catch { return false } }

export default function Shell() {
  const { employee, isAdmin, isDesk, isFinance, signOut } = useAuth()
  const { data: inbox } = useInbox()
  // Claims and advances of other people's that wait on this person: as manager, coordinator or Travel Desk.
  const { data: advances } = useAdvanceInbox()
  const { data: deputations } = useDepInbox()
  const { data: vehicles } = useVehicleInbox()
  const photos = useVisitSetup().data?.on
  const waiting = (inbox ?? []).filter(c => c.waiting).length + (advances ?? []).filter(a => a.waiting).length + (deputations ?? []).filter(d => d.waiting).length + (vehicles ?? []).filter(v => v.waiting).length
  const loaded = inbox !== undefined && advances !== undefined && deputations !== undefined && vehicles !== undefined
  const managesNow = (inbox ?? []).length > 0 || (advances ?? []).length > 0 || (deputations ?? []).length > 0 || (vehicles ?? []).length > 0 || isDesk
  // Until the lists answer, the last visit's answer: the phone bar showed six tabs, then jumped to four and More (the user, 8 Dec).
  const manages = loaded ? managesNow : managesNow || keptManages()
  useEffect(() => { if (loaded) { try { localStorage.setItem(MANAGES_KEY, managesNow ? '1' : '0') } catch { /* this visit only */ } } }, [loaded, managesNow])

  const items: NavItem[] = [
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
    ...(isFinance || isAdmin ? [{ to: '/finance', label: 'Finance', short: 'Finance', icon: Landmark, tone: 'violet' as Tone }] : []),
    ...(isAdmin ? [{ to: '/policy', label: 'Travel policy', short: 'Policy', icon: Settings2, tone: 'violet' as Tone }] : []),
  ]

  const handleSignOut = async () => {
    await signOut()
    // The portal owns the session: the way back is its door.
    window.location.assign('/')
  }

  return (
    <AppFrame
      app="Travel Expense"
      items={items}
      user={{ name: employee?.full_name, code: employee?.ecode, avatar: employee?.avatar }}
      onSignOut={handleSignOut}
      profileTo="/profile"
      phoneBar={photos ? ['/', '/claims', '/photos', '/approvals'] : ['/', '/claims', '/approvals', '/profile']}
      actions={<><FeedbackButton /><Bell /></>}
    >
      <WaitingPhotos />
      <MeetRing ecode={employee?.ecode} name={employee?.full_name} />
      <HomeGate><Outlet /></HomeGate>
    </AppFrame>
  )
}
