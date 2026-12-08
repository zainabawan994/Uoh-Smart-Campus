import { useState } from 'react'
import { CalendarDays, Coffee, Eye, EyeOff, MessagesSquare, ShieldAlert } from 'lucide-react'
import { APP_NAME } from '../lib/constants'

const FEATURES = [
  [ShieldAlert, 'One-tap SOS with your GPS location to campus security'],
  [MessagesSquare, 'Campus feed and lost & found'],
  [CalendarDays, 'Your timetable, workshops and university events'],
  [Coffee, 'Live cafe menu with prices and availability'],
]

/** Password field with a show/hide toggle. */
export function PasswordInput({ id, ...props }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input id={id} type={show ? 'text' : 'password'} className="input pr-10" {...props} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
        className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1.5 text-muted hover:bg-paper-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

/** Shared frame for the login and registration screens: the university's own lockup on its navy, the form on paper. */
export default function AuthShell({ title, subtitle, children, footer, wide = false }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-2 px-4 py-8">
      <div className={`grid w-full overflow-hidden rounded-lg border border-rule bg-paper lg:grid-cols-[1fr_1.1fr] ${wide ? 'max-w-5xl' : 'max-w-4xl'}`}>
        <aside className="sidebar flex flex-col p-7 lg:p-10">
          <img src="/uoh-logo.png" alt="The University of Haripur" width="545" height="93" className="h-auto w-full max-w-[18rem]" />
          <p className="mt-3 text-sm text-on-navy-2">{APP_NAME}, Khyber Pakhtunkhwa</p>
          <h1 className="mt-10 hidden max-w-none font-serif text-[2.074rem] leading-tight font-bold text-on-navy lg:block">Everything on campus,<br />in one place.</h1>
          <ul className="mt-6 hidden space-y-3.5 lg:block">
            {FEATURES.map(([Icon, text]) => (
              <li key={text} className="flex items-start gap-3 text-sm text-on-navy-2">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-on-navy" aria-hidden /> {text}
              </li>
            ))}
          </ul>
        </aside>
        <main className="p-7 sm:p-10">
          <h2 className="font-serif text-[1.728rem] font-bold text-ink">{title}</h2>
          {subtitle && <p className="mt-1.5 mb-6 text-sm text-muted">{subtitle}</p>}
          {children}
          {footer && <div className="mt-6 border-t border-rule pt-5 text-center text-sm text-ink-2">{footer}</div>}
        </main>
      </div>
    </div>
  )
}
