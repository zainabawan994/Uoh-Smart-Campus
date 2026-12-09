import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Bell, CalendarClock, Coffee, House, KeyRound, LogOut, Megaphone, Menu, Newspaper, ShieldCheck, Siren, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useRealtime } from '../context/WebSocketContext'
import { ALERT_TYPES, APP_NAME } from '../lib/constants'
import { formatDateTime } from '../lib/format'
import ChangePassword from './ChangePassword'
import ClassReminders from './ClassReminders'
import SOSButton from './SOSButton'
import { Avatar, Modal, RoleBadge } from './ui'

const ALL = ['student', 'security', 'cafe_manager', 'admin']
export const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: House, roles: ALL, end: true },
  { to: '/security', label: 'Control Room', icon: Siren, roles: ['security', 'admin'] },
  { to: '/feed', label: 'Social Feed', icon: Newspaper, roles: ['student', 'admin'] },
  { to: '/timetable', label: 'Timetable', icon: CalendarClock, roles: ['student', 'admin'] },
  { to: '/cafe', label: 'Cafe Menu', icon: Coffee, roles: ALL },
  { to: '/events', label: 'Events', icon: Megaphone, roles: ALL },
  { to: '/admin', label: 'Administration', icon: ShieldCheck, roles: ['admin'] },
]

// The official UoH lockup (seal and white wordmark) is drawn for a dark ground, so it sits on the navy field.
function Brand({ compact = false }) {
  return <Link to="/" aria-label={`${APP_NAME}, home`} className="side-action block rounded-sm">
    <img src="/uoh-logo.png" alt="The University of Haripur" width="545" height="93" className={compact ? 'h-8 w-auto' : 'h-auto w-full'} />
    {!compact && <p className="mt-3 text-sm font-semibold text-on-navy">{APP_NAME}</p>}
  </Link>
}

function SideNav({ role, onNavigate, activeAlerts }) {
  return <nav aria-label="Main" className="flex flex-col gap-0.5">{NAV_ITEMS.filter((item) => item.roles.includes(role)).map(({ to, label, icon: Icon, end }) =>
    <NavLink key={to} to={to} end={end} onClick={onNavigate} className={({ isActive }) => `nav-link relative flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-semibold ${isActive ? 'nav-active' : ''}`}>
      {({ isActive }) => <>
      {isActive && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r bg-on-navy" aria-hidden />}
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="flex-1">{label}</span>
      {to === '/security' && activeAlerts > 0 && <span className="badge-signal rounded-sm px-1.5 py-0.5 text-xs font-bold tabular-nums" aria-label={`${activeAlerts} active SOS`}>{activeAlerts}</span>}
      </>}
    </NavLink>)}</nav>
}

function NewAlertBanner() {
  const { emergency } = useRealtime(); const location = useLocation(); const alert = emergency.latestAlert
  if (!alert || location.pathname === '/security') return null
  return <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-md border border-signal-rule border-l-4 border-l-signal bg-signal-wash px-4 py-3 text-signal-2">
    <Siren className="h-5 w-5 shrink-0" aria-hidden /><span className="flex-1 text-sm"><b>New {ALERT_TYPES[alert.alert_type]?.label} SOS</b> from {alert.user.full_name} ({alert.user.reg_no}){alert.location_note ? `, ${alert.location_note}` : ''}</span>
    <Link to="/security" onClick={emergency.dismissLatest} className="btn btn-danger">Open Control Room</Link>
    <button type="button" onClick={emergency.dismissLatest} className="rounded p-1 hover:bg-signal-rule focus-visible:outline-2 focus-visible:outline-signal" aria-label="Dismiss"><X className="h-4 w-4" /></button>
  </div>
}

// Open SOS alerts for everyone who is not security staff, so people nearby can go and help.
// Dismissed ids are kept in localStorage so they stay hidden after a refresh; alerts older than a day are not shown.
const DISMISSED_KEY = 'dismissed-help-alerts'
const MAX_BANNERS = 3
const MAX_AGE_MS = 24 * 60 * 60 * 1000

function HelpBanner() {
  const { help } = useRealtime()
  const [hidden, setHidden] = useState(() => { try { return JSON.parse(localStorage.getItem(DISMISSED_KEY)) || [] } catch { return [] } })
  const dismiss = (id) => setHidden((h) => {
    const next = [...h, id].slice(-200) // shortcut: keeps the last 200 ids, plenty for open alerts
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
    return next
  })
  const recent = help.filter((a) => Date.now() - new Date(a.created_at) < MAX_AGE_MS)
  const banners = recent.filter((a) => !hidden.includes(a.id)).slice(0, MAX_BANNERS)
  const inBox = recent.filter((a) => !banners.includes(a))
  if (!recent.length) return null
  const text = (a) => <><b>Someone needs help: {ALERT_TYPES[a.alert_type]?.label || 'Emergency'}</b>{a.location_note ? `, ${a.location_note}` : ''}{a.status === 'dispatched' ? '. Security is on the way.' : ''} <time dateTime={a.created_at} className="whitespace-nowrap opacity-80">({formatDateTime(a.created_at)})</time></>
  const mapLink = (a) => <a href={`https://www.google.com/maps?q=${a.latitude},${a.longitude}`} target="_blank" rel="noopener noreferrer" className="btn btn-danger">Show location</a>
  return <div className="mb-6 space-y-2">
    {banners.map((a) => <div key={a.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-signal-rule border-l-4 border-l-signal bg-signal-wash px-4 py-3 text-signal-2">
      <Siren className="h-5 w-5 shrink-0" aria-hidden /><span className="flex-1 text-sm">{text(a)}</span>
      {mapLink(a)}
      <button type="button" onClick={() => dismiss(a.id)} className="rounded p-1 hover:bg-signal-rule focus-visible:outline-2 focus-visible:outline-signal" aria-label="Dismiss"><X className="h-4 w-4" /></button>
    </div>)}
    {inBox.length > 0 && <details className="rounded-md border border-rule bg-paper px-4 py-2">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink"><Bell className="h-4 w-4" aria-hidden /> Notifications ({inBox.length})</summary>
      <ul className="mt-2 divide-y divide-rule">{inBox.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-3 py-2 text-sm text-ink"><span className="flex-1">{text(a)}</span>{mapLink(a)}</li>)}</ul>
    </details>}
  </div>
}

export default function Layout() {
  const { user, logout } = useAuth(); const { emergency } = useRealtime(); const [menuOpen, setMenuOpen] = useState(false); const [passwordOpen, setPasswordOpen] = useState(false); const location = useLocation()
  const activeAlerts = emergency.alerts.filter((a) => a.status === 'active').length
  useEffect(() => setMenuOpen(false), [location.pathname])
  const sidebar = <div className="flex h-full flex-col gap-7 overflow-y-auto px-4 py-6"><div className="px-1"><Brand /></div><SideNav role={user.role} activeAlerts={activeAlerts} onNavigate={() => setMenuOpen(false)} />
    <div className="mt-auto border-t border-navy-3 px-1 pt-5">
      <div className="flex items-center gap-3"><Avatar name={user.full_name} className="h-9 w-9 text-sm bg-navy-2! text-on-navy!" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-on-navy">{user.full_name}</p><p className="truncate text-xs tabular-nums">{user.reg_no}</p></div><RoleBadge role={user.role} /></div>
      <div className="mt-4 flex items-center justify-between gap-2">
        <button type="button" onClick={() => setPasswordOpen(true)} className="side-action flex min-h-8 items-center gap-1.5 rounded-sm text-xs font-semibold"><KeyRound className="h-3.5 w-3.5" aria-hidden /> Change password</button>
        <button type="button" onClick={logout} className="side-action flex min-h-8 items-center gap-1.5 rounded-sm text-xs font-semibold"><LogOut className="h-3.5 w-3.5" aria-hidden /> Log out</button>
      </div>
    </div></div>
  return <div className="min-h-screen lg:pl-64">
    <aside className="sidebar fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>
    <header className="sidebar sticky top-0 z-40 flex items-center justify-between px-4 py-3 lg:hidden"><Brand compact /><button type="button" onClick={() => setMenuOpen(true)} className="side-action rounded p-2" aria-label="Open menu"><Menu className="h-6 w-6" /></button></header>
    {menuOpen && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-ink/55" onClick={() => setMenuOpen(false)} /><aside className="sidebar absolute inset-y-0 left-0 w-72"><button type="button" onClick={() => setMenuOpen(false)} className="side-action absolute top-4 right-4 z-10 rounded p-1" aria-label="Close menu"><X className="h-5 w-5" /></button>{sidebar}</aside></div>}
    <main className={`mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-10 ${user.role === 'student' ? 'pb-28' : 'pb-8'}`}>{user.role === 'security' || user.role === 'admin' ? <NewAlertBanner /> : <HelpBanner />}<Outlet /></main>
    {user.role === 'student' && <><SOSButton /><ClassReminders /></>}
    <Modal open={passwordOpen} onClose={() => setPasswordOpen(false)} title="Change password">
      {passwordOpen && <ChangePassword onClose={() => setPasswordOpen(false)} />}
    </Modal>
  </div>
}
