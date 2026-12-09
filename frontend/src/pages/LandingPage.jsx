import { Link, Navigate } from 'react-router-dom'
import { CalendarDays, Coffee, Megaphone, MessagesSquare, Siren } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ALERT_TYPES, APP_NAME } from '../lib/constants'

const SOS_STEPS = [
  ['Choose what is happening', 'Medical, security, fire or harassment.'],
  ['Say where you are', 'Your department, the room, and a fresh GPS fix from your phone.'],
  ['Security answers', 'The control room sees your name, phone and spot, and sends someone.'],
  ['Close it yourself', 'Safe now? Close your own case from the same button.'],
]

const DAY = [
  [CalendarDays, 'Timetable', 'Your classes for today, with a reminder before each one.'],
  [MessagesSquare, 'Campus feed', 'Notices, lost and found, and what your class is talking about.'],
  [Coffee, 'Cafe menu', 'Today’s prices and what is still available.'],
  [Megaphone, 'Events', 'Workshops and society events from across the university.'],
]

/** The app's own SOS sheet, drawn as a still picture of the real screen (not interactive). */
function SosSheet() {
  return (
    <figure className="m-0 min-w-0">
      <div inert className="rounded-lg border border-rule bg-paper p-5 text-ink shadow-[var(--shadow-modal)] sm:p-6" role="img" aria-label="The SOS screen: choose an emergency, give the room, send.">
        <p className="font-semibold">Emergency SOS</p>
        <div className="mt-4 divide-y divide-rule overflow-hidden rounded-md border border-rule">
          {Object.entries(ALERT_TYPES).map(([key, t], i) => {
            const Icon = t.icon
            const on = i === 0
            return <div key={key} className={`flex items-center gap-3 px-4 py-2.5 ${on ? 'bg-signal-wash' : 'bg-paper'}`}>
              <span className={`flex h-8 w-8 items-center justify-center rounded-full ${on ? 'bg-signal text-signal-ink' : 'bg-signal-wash text-signal'}`}><Icon className="h-4 w-4" aria-hidden /></span>
              <span className={`flex-1 text-sm font-semibold ${on ? 'text-signal-2' : ''}`}>{t.label}</span>
            </div>
          })}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <p className="m-0 rounded-md border border-rule px-3 py-2">Computer Science</p>
          <p className="m-0 rounded-md border border-rule px-3 py-2">Room 104, first floor</p>
        </div>
        <p className="btn btn-danger mt-4 min-h-12 w-full text-base"><Siren className="h-5 w-5" aria-hidden /> Send Medical SOS now</p>
      </div>
      <figcaption className="mt-3 text-sm text-on-navy-2">The SOS screen students see, one tap from every page.</figcaption>
    </figure>
  )
}

export default function LandingPage() {
  const { user } = useAuth()
  if (user) return <Navigate to="/" replace />

  const wrap = 'mx-auto w-full max-w-6xl px-5 sm:px-8'
  const navLink = 'side-action rounded-sm text-sm font-semibold'

  return <div className="min-h-screen bg-paper">
    <section className="sidebar">
      <header className={`${wrap} flex items-center justify-between gap-4 py-5`}>
        <img src="/uoh-logo.png" alt="The University of Haripur" width="545" height="93" className="h-9 w-auto" />
        <nav aria-label="Account" className="flex items-center gap-5">
          <Link to="/login" className={`${navLink} whitespace-nowrap`}>Sign in</Link>
          <Link to="/register" className="btn btn-ghost hidden whitespace-nowrap sm:inline-flex">Create an account</Link>
        </nav>
      </header>

      <div className={`${wrap} grid items-center gap-12 pt-10 pb-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:pt-16`}>
        <div className="min-w-0">
          <p className="text-sm text-on-navy-2">{APP_NAME}</p>
          <h1 className="mt-4 font-serif text-[clamp(2.4rem,5vw,3.8rem)] leading-[1.05] font-bold tracking-[var(--tracking-display)] text-on-navy [overflow-wrap:break-word]">
            Campus help, one tap away.
          </h1>
          <p className="mt-5 max-w-[34rem] text-lg text-on-navy-2">SOS, timetable, feed and cafe menu for University of Haripur students.</p>
          <div className="mt-8 flex flex-wrap items-center gap-5">
            <Link to="/register" className="btn btn-ghost min-h-12 px-6 text-base">Create an account</Link>
            <Link to="/login" className={navLink}>I already have one, sign in</Link>
          </div>
        </div>
        <SosSheet />
      </div>
    </section>

    <section className={`${wrap} py-20 lg:py-28`} aria-labelledby="sos-head">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="min-w-0">
          <h2 id="sos-head" className="font-serif text-[2.074rem] leading-tight font-bold text-ink">How an SOS works</h2>
          <p className="mt-4 max-w-[26rem] text-ink-2">It only sends from inside the University of Haripur campus, so security knows every alert is close by.</p>
        </div>
        <ol className="m-0 list-none divide-y divide-rule border-y border-rule p-0">
          {SOS_STEPS.map(([head, body], i) => <li key={head} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-4 py-6">
            <span className="font-serif text-[2.074rem] leading-none font-bold text-signal tabular-nums">{i + 1}</span>
            <div><h3 className="font-semibold text-ink">{head}</h3><p className="mt-1 text-ink-2">{body}</p></div>
          </li>)}
        </ol>
      </div>
    </section>

    <section className="border-y border-rule bg-paper-2" aria-labelledby="day-head">
      <div className={`${wrap} py-20 lg:py-28`}>
        <h2 id="day-head" className="font-serif text-[2.074rem] leading-tight font-bold text-ink">The rest of your day</h2>
        <ul className="m-0 mt-10 grid list-none gap-x-8 gap-y-10 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {DAY.map(([Icon, head, body]) => <li key={head} className="min-w-0">
            <Icon className="h-6 w-6 text-accent" aria-hidden />
            <h3 className="mt-4 font-semibold text-ink">{head}</h3>
            <p className="mt-1 text-ink-2">{body}</p>
          </li>)}
        </ul>
      </div>
    </section>

    <section className={`${wrap} flex flex-wrap items-center justify-between gap-6 py-16`} aria-labelledby="join-head">
      <div>
        <h2 id="join-head" className="font-serif text-[1.728rem] leading-tight font-bold text-ink">Join with your registration ID</h2>
        <p className="mt-2 text-ink-2">Students sign up in a minute. Staff accounts come from the admin.</p>
      </div>
      <Link to="/register" className="btn btn-primary min-h-12 px-6 text-base">Create an account</Link>
    </section>

    <footer className="sidebar">
      <div className={`${wrap} flex flex-wrap items-center justify-between gap-6 py-8`}>
        <div className="flex items-center gap-3">
          <img src="/uoh-seal.png" alt="" width="40" height="40" className="h-10 w-10" />
          <p className="text-sm text-on-navy-2">The University of Haripur, Khyber Pakhtunkhwa</p>
        </div>
        <nav aria-label="Footer" className="flex gap-5">
          <Link to="/login" className={navLink}>Sign in</Link>
          <Link to="/register" className={navLink}>Create an account</Link>
        </nav>
      </div>
    </footer>
  </div>
}
