import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Link2, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import api, { errorMessage } from '../api/client'
import { EmptyState, ErrorBanner, Modal, PageLoader, Spinner, PageHeader } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { formatDateTime } from '../lib/format'

const PAGE_SIZE = 18

// Keys match backend app/scraper.py CATEGORIES (+ "news" for everything else).
const CATEGORIES = {
  workshop: { label: 'Workshops' },
  seminar: { label: 'Seminars & Talks' },
  competition: { label: 'Competitions' },
  sports: { label: 'Sports' },
  cultural: { label: 'Cultural' },
  career: { label: 'Jobs & Careers' },
  admissions: { label: 'Admissions' },
  tender: { label: 'Tenders' },
  news: { label: 'News' },
}
const PLATFORMS = {
  uoh: 'uoh.edu.pk', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', manual: 'Added by admin', web: 'Website',
}

const whenOf = (event) => event.event_date || `Posted ${new Date(event.scraped_at).toLocaleDateString('en-PK', { day: 'numeric', month: 'long', year: 'numeric' })}`

// Events arrive newest first; consecutive ones on the same date share one heading.
function byDay(events) {
  const days = []
  for (const event of events) {
    const when = whenOf(event)
    if (days.at(-1)?.when === when) days.at(-1).items.push(event)
    else days.push({ when, items: [event] })
  }
  return days
}

// One notice: the headline, then its kind and source on one quiet line. A photo only when the source has one.
function EventRow({ event, onDelete }) {
  const category = CATEGORIES[event.category] || CATEGORIES.news
  const [imageOk, setImageOk] = useState(Boolean(event.image_url))
  return (
    <li className="flex gap-6 py-5">
      <div className="min-w-0 flex-1">
        <h3 className="max-w-none font-serif text-[1.2rem] leading-snug font-normal text-ink">
          {event.platform === 'manual' ? event.title
            : <a href={event.source_url} target="_blank" rel="noopener noreferrer" className="rounded-sm decoration-1 underline-offset-4 hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus">{event.title}</a>}
        </h3>
        {event.summary && event.summary !== event.event_date && <p className="mt-1.5 line-clamp-3 whitespace-pre-line max-w-[65ch] text-sm leading-6 text-ink-2">{event.summary}</p>}
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted" title={`Found ${formatDateTime(event.scraped_at)}`}>
          <span className="badge-neutral rounded-sm px-1.5 py-0.5 font-semibold">{category.label}</span>
          {event.society && <span className="font-semibold text-accent">{event.society}</span>}
          {event.platform === 'manual' ? PLATFORMS.manual : `via ${PLATFORMS[event.platform] || 'Website'}`}
          {onDelete && <button type="button" onClick={() => onDelete(event)} className="ml-auto rounded p-1 text-muted hover:bg-signal-wash hover:text-signal" aria-label={`Delete ${event.title}`}><Trash2 className="h-4 w-4" /></button>}
        </p>
      </div>
      {imageOk && <img src={event.image_url} alt="" width="144" height="96" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageOk(false)} className="h-24 w-36 shrink-0 rounded-md object-cover max-sm:h-16 max-sm:w-20" />}
    </li>
  )
}

// Admins type in an event that was never posted online, such as a society meeting.
function AddEventForm({ societies, mySociety, onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', event_date: '', society: mySociety || '', summary: '', link: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setError(null)
    try {
      const res = await api.post('/api/events', { ...form, link: form.link.trim() || null })
      onSaved(res.data); onClose()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <form onSubmit={save} className="space-y-3">
    <ErrorBanner message={error} />
    <label className="block text-sm font-medium text-ink">Event name<input className="input mt-1" required minLength="3" maxLength="500" value={form.title} onChange={set('title')} /></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-medium text-ink">Date and time<input className="input mt-1" maxLength="100" placeholder="12 December, 2:00 PM" value={form.event_date} onChange={set('event_date')} /></label>
      <label className="block text-sm font-medium text-ink">Society<input className="input mt-1" list="society-names" maxLength="100" placeholder="Computing Society" readOnly={!!mySociety} value={form.society} onChange={set('society')} /></label>
    </div>
    <label className="block text-sm font-medium text-ink">Details<textarea className="input mt-1 min-h-24" maxLength="3000" placeholder="Venue, who can join, how to register" value={form.summary} onChange={set('summary')} /></label>
    <label className="block text-sm font-medium text-ink">Link (optional)<input className="input mt-1" type="url" pattern="https://.*" maxLength="1000" placeholder="https://forms.gle/…" value={form.link} onChange={set('link')} /></label>
    <datalist id="society-names">{societies.map((s) => <option key={s} value={s} />)}</datalist>
    <div className="flex justify-end gap-2">
      <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Add event</button>
    </div>
  </form>
}

function Chip({ active, onClick, children }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className="tab inline-flex shrink-0 items-center gap-1.5">
    {children}
  </button>
}

export default function EventsPage() {
  const { user } = useAuth()
  const isAdmin = user.role === 'admin'
  const canAdd = isAdmin || !!user.society  // society reps add their own society's events
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [platform, setPlatform] = useState('')
  const [society, setSociety] = useState('')
  const [societies, setSocieties] = useState([])
  const [linkSociety, setLinkSociety] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [link, setLink] = useState('')
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async (skip = 0) => {
    const params = { search: search || undefined, category: category || undefined, platform: platform || undefined, society: society || undefined, skip, limit: PAGE_SIZE }
    return (await api.get('/api/events', { params })).data
  }, [search, category, platform, society])

  const reload = useCallback(async () => {
    const data = await load()
    setEvents(data); setMore(data.length === PAGE_SIZE)
    api.get('/api/events/societies').then((r) => setSocieties(r.data)).catch(() => {})
  }, [load])
  useEffect(() => { api.get('/api/events/societies').then((r) => setSocieties(r.data)).catch(() => {}) }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true); setError(null)
    load().then((data) => { if (!cancelled) { setEvents(data); setMore(data.length === PAGE_SIZE) } })
      .catch((err) => !cancelled && setError(errorMessage(err))).finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [load])

  const loadMore = async () => {
    try {
      const data = await load(events.length)
      setEvents((prev) => [...prev, ...data.filter((x) => !prev.some((p) => p.id === x.id))])
      setMore(data.length === PAGE_SIZE)
    } catch (err) { setError(errorMessage(err)) }
  }
  const sync = async () => {
    setSyncing(true); setError(null); setNotice(null)
    try {
      const res = await api.post('/api/events/sync')
      setNotice(`Checked all sources: ${res.data.inserted} new events added.`)
      await reload()
    } catch (err) { setError(errorMessage(err)) } finally { setSyncing(false) }
  }
  const importLink = async (e) => {
    e.preventDefault()
    setImporting(true); setError(null); setNotice(null)
    try {
      const res = await api.post('/api/events/import', { url: link.trim(), society: linkSociety.trim() || null })
      setNotice(`Added: ${res.data.title}`); setLink('')
      await reload()
    } catch (err) { setError(errorMessage(err)) } finally { setImporting(false) }
  }

  const remove = async (event) => {
    if (!window.confirm(`Delete "${event.title}"?`)) return
    try { await api.delete(`/api/events/${event.id}`); setEvents((list) => list.filter((x) => x.id !== event.id)) }
    catch (err) { setError(errorMessage(err)) }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Events & Opportunities"
        subtitle="Workshops, seminars, competitions, sports, jobs and notices from uoh.edu.pk, Facebook, Instagram and LinkedIn in one place."
        actions={canAdd && <div className="flex flex-wrap gap-2">
          {isAdmin && <button type="button" className="btn btn-ghost" onClick={sync} disabled={syncing}>
            {syncing ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} Find new events
          </button>}
          <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add an event</button>
        </div>} />
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add an event">
        {addOpen && <AddEventForm societies={societies} mySociety={isAdmin ? null : user.society} onClose={() => setAddOpen(false)} onSaved={(e) => { setNotice(`Added: ${e.title}`); reload() }} />}
      </Modal>

      {isAdmin && <form onSubmit={importLink} className="glass mb-5 flex flex-wrap gap-2 p-3">
        <div className="relative min-w-60 flex-1"><Link2 className="absolute top-2.5 left-3 h-4 w-4 text-muted" />
          <input className="input pl-9" type="url" required placeholder="Paste a public Facebook, Instagram or LinkedIn post link…" value={link} onChange={(e) => setLink(e.target.value)} />
        </div>
        <input className="input w-48" list="society-names-link" maxLength="100" placeholder="Society (optional)" aria-label="Society" value={linkSociety} onChange={(e) => setLinkSociety(e.target.value)} />
        <datalist id="society-names-link">{societies.map((s) => <option key={s} value={s} />)}</datalist>
        <button className="btn btn-primary" disabled={importing}>{importing && <Spinner className="h-4 w-4" />} Add from link</button>
      </form>}

      <ErrorBanner message={error} onClose={() => setError(null)} />
      {notice && <div className="mb-4 rounded-md border border-rule bg-paper-2 px-4 py-2 text-sm text-ink">{notice}</div>}

      <div className="mb-6 space-y-3">
        <form onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()) }} className="flex gap-2">
          <div className="relative flex-1"><Search className="absolute top-2.5 left-3 h-4 w-4 text-muted" /><input className="input pl-9" placeholder="Search events…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <select className="input w-auto shrink-0" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Source">
            <option value="">All sources</option>
            {Object.entries(PLATFORMS).filter(([key]) => key !== 'web').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          {societies.length > 0 && <select className="input w-auto shrink-0" value={society} onChange={(e) => setSociety(e.target.value)} aria-label="Society">
            <option value="">All societies</option>
            {societies.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>}
          <button type="submit" className="btn btn-ghost">Search</button>
          {search && <button type="button" className="btn btn-ghost" onClick={() => { setQuery(''); setSearch('') }}>Clear</button>}
        </form>
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          <Chip active={!category} onClick={() => setCategory('')}>All types</Chip>
          {Object.entries(CATEGORIES).filter(([key]) => key !== 'news').map(([key, c]) => {
            return <Chip key={key} active={category === key} onClick={() => setCategory(key)}>{c.label}</Chip>
          })}
        </div>
      </div>

      {loading ? <PageLoader /> : events.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No events found">{category || platform || society || search ? 'Try another filter.' : 'Ask an admin to find new events.'}</EmptyState>
      ) : (
        <>
          <div className="glass px-6 py-2 sm:px-10">{byDay(events).map(({ when, items }, i) => (
            <section key={`${i}-${when}`} className="pt-6 pb-1">
              <h2 className="max-w-none border-b-2 border-ink pb-2 font-sans text-sm font-semibold text-ink">{when}</h2>
              <ul className="divide-y divide-rule">{items.map((event) => <EventRow key={event.id} event={event} onDelete={isAdmin || (user.society && event.society === user.society) ? remove : null} />)}</ul>
            </section>
          ))}</div>
          {more && <button type="button" className="btn btn-ghost mt-6 w-full" onClick={loadMore}>Load more</button>}
        </>
      )}
    </div>
  )
}
