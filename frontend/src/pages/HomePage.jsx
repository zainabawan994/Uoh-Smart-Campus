import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useRealtime } from '../context/WebSocketContext'
import { CAFE_CATEGORIES, ROLES } from '../lib/constants'
import { formatPKR, formatTime, nextClass, todayName } from '../lib/format'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// One column of the sheet: a small head, a link out, then hairline rows.
function Column({ title, to, linkLabel, children }) {
  return <section className="min-w-0 px-6 py-5 first:pl-0 last:pr-0 max-md:px-0 md:[&:not(:first-child)]:border-l md:border-rule">
    <div className="mb-1 flex items-baseline justify-between gap-3">
      <h2 className="font-sans text-sm font-semibold text-ink-2">{title}</h2>
      <Link to={to} className="link text-sm">{linkLabel}</Link>
    </div>
    <ul className="divide-y divide-rule">{children}</ul>
  </section>
}

function Lead({ label, children, to, action, danger }) {
  return <section className="grid gap-x-8 gap-y-3 border-b border-rule py-7 md:grid-cols-[9rem_minmax(0,1fr)_auto] md:items-baseline">
    <p className={`text-sm font-semibold ${danger ? 'text-signal' : 'text-muted'}`}>{label}</p>
    <div className="min-w-0">{children}</div>
    {to && <Link to={to} className={`btn ${danger ? 'btn-danger' : 'btn-ghost'} justify-self-start`}>{action}</Link>}
  </section>
}

export default function HomePage() {
  const { user } = useAuth()
  const { emergency } = useRealtime()
  const [preview, setPreview] = useState({ timetable: [], menu: [], events: [] })
  const isStudent = user.role === 'student'

  useEffect(() => {
    let cancelled = false
    const requests = [
      isStudent ? api.get('/api/timetable/mine', { params: { day: todayName() } }).then((r) => ({ data: r.data.rows })) : Promise.resolve({ data: [] }),
      api.get('/api/cafe/menu', { params: { available_only: true } }),
      api.get('/api/events', { params: { limit: 3 } }),
    ]
    Promise.allSettled(requests).then((results) => {
      if (cancelled) return
      const data = results.map((r) => (r.status === 'fulfilled' ? r.value.data : []))
      setPreview({ timetable: data[0], menu: data[1], events: data[2] })
    })
    return () => { cancelled = true }
  }, [isStudent])

  const role = ROLES[user.role]
  const activeAlerts = emergency.alerts.filter((a) => a.status === 'active').length
  const firstName = user.full_name.split(' ').find((w) => !/^(dr|mr|mrs|ms|prof|engr|sir)\.?$/i.test(w)) || user.full_name
  const dateline = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const next = isStudent ? nextClass(preview.timetable) : null

  return (
    <article className="glass px-6 sm:px-10">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 border-b-2 border-ink pt-8 pb-5">
        <div className="min-w-0">
          <p className="text-sm text-muted">{dateline}</p>
          <h1 className="mt-1 max-w-none font-serif text-[2.074rem] leading-tight font-bold text-ink sm:text-[2.488rem]">{greeting()}, {firstName}</h1>
        </div>
        <p className="text-sm text-muted">
          {role.label}, {user.department}, <span className="tabular-nums">{user.reg_no}</span>{isStudent ? `, semester ${user.semester}${user.section}` : ''}
        </p>
      </header>

      {isStudent && (next ? (
        <Lead label={next.now ? 'In class now' : next.today ? 'Next class' : `Next class, ${todayName()}`}
          to="/timetable" action="Full timetable">
          <p className="font-serif text-[1.728rem] leading-tight font-bold text-ink">
            <span className="tabular-nums">{formatTime(next.row.start_time)}</span>, {next.row.subject_name}
          </p>
          <p className="mt-1 text-muted">{[next.row.room_no && `Room ${next.row.room_no}`, next.row.teacher_name, 'until '].filter(Boolean).join(', ')}<span className="tabular-nums">{formatTime(next.row.end_time)}</span></p>
        </Lead>
      ) : (
        <Lead label="Classes" to="/timetable" action="Full timetable">
          <p className="font-serif text-[1.728rem] leading-tight font-bold text-ink">No more classes today.</p>
        </Lead>
      ))}
      {(user.role === 'security' || user.role === 'admin') && (
        <Lead label="Emergency" danger={activeAlerts > 0} to="/security" action="Open Control Room">
          <p className={`font-serif text-[1.728rem] leading-tight font-bold ${activeAlerts ? 'text-signal' : 'text-ink'}`}>
            {activeAlerts ? <><span className="tabular-nums">{activeAlerts}</span> active SOS {activeAlerts === 1 ? 'alert' : 'alerts'}</> : 'All clear on campus.'}
          </p>
        </Lead>
      )}
      {user.role === 'cafe_manager' && (
        <Lead label="Cafe" to="/cafe" action="Manage menu">
          <p className="font-serif text-[1.728rem] leading-tight font-bold text-ink"><span className="tabular-nums">{preview.menu.length}</span> items available now</p>
        </Lead>
      )}

      <div className={`grid grid-cols-[minmax(0,1fr)] pb-3 md:grid-cols-2 ${isStudent ? 'xl:grid-cols-3' : ''}`}>
        {isStudent && (
          <Column title={`Today, ${todayName()}`} to="/timetable" linkLabel="Timetable">
            {preview.timetable.length ? preview.timetable.map((t) => (
              <li key={t.id} className={`flex gap-4 py-3 text-sm ${next?.row.id === t.id ? 'font-semibold' : ''}`}>
                <span className="w-16 shrink-0 tabular-nums text-ink">{formatTime(t.start_time)}</span>
                <div className="min-w-0"><p className="truncate text-ink">{t.subject_name}</p><p className="text-xs font-normal text-muted">{t.room_no}</p></div>
              </li>
            )) : <li className="py-3 text-sm text-muted">No classes scheduled for {todayName()}.</li>}
          </Column>
        )}
        <Column title="Cafe now" to="/cafe" linkLabel="Full menu">
          {preview.menu.slice(0, 5).map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3 py-3 text-sm">
              <div className="min-w-0"><p className="truncate text-ink">{item.item_name}</p><p className="text-xs text-muted">{CAFE_CATEGORIES[item.category]?.label}</p></div>
              <span className="shrink-0 tabular-nums text-ink">{formatPKR(item.price)}</span>
            </li>
          ))}
        </Column>
        <Column title="University notices" to="/events" linkLabel="All events">
          {preview.events.map((event) => (
            <li key={event.id}>
              <a href={event.source_url} target="_blank" rel="noreferrer" className="group block rounded-sm py-3 text-sm focus-visible:outline-2 focus-visible:outline-focus">
                <p className="line-clamp-2 text-ink group-hover:text-accent group-hover:underline">{event.title}</p>
                <p className="mt-1 text-xs text-muted">{event.event_date || 'University update'}</p>
              </a>
            </li>
          ))}
        </Column>
      </div>
    </article>
  )
}
