import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Link2, RefreshCw, Search } from 'lucide-react'
import api, { errorMessage } from '../api/client'
import { EmptyState, ErrorBanner, PageLoader, Spinner, PageHeader } from '../components/ui'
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
  uoh: 'uoh.edu.pk', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', web: 'Website',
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
function EventRow({ event }) {
  const category = CATEGORIES[event.category] || CATEGORIES.news
  const [imageOk, setImageOk] = useState(Boolean(event.image_url))
  return (
    <li className="flex gap-6 py-5">
      <div className="min-w-0 flex-1">
        <h3 className="max-w-none font-serif text-[1.2rem] leading-snug font-normal text-ink">
          <a href={event.source_url} target="_blank" rel="noopener noreferrer" className="rounded-sm decoration-1 underline-offset-4 hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus">{event.title}</a>
        </h3>
        {event.summary && event.summary !== event.event_date && <p className="mt-1.5 line-clamp-2 max-w-[65ch] text-sm leading-6 text-ink-2">{event.summary}</p>}
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted" title={`Found ${formatDateTime(event.scraped_at)}`}>
          <span className="badge-neutral rounded-sm px-1.5 py-0.5 font-semibold">{category.label}</span>
          via {PLATFORMS[event.platform] || 'Website'}
        </p>
      </div>
      {imageOk && <img src={event.image_url} alt="" width="144" height="96" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageOk(false)} className="h-24 w-36 shrink-0 rounded-md object-cover max-sm:h-16 max-sm:w-20" />}
    </li>
  )
}

function Chip({ active, onClick, children }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className="tab inline-flex shrink-0 items-center gap-1.5">
    {children}
  </button>
}

export default function EventsPage() {
  const { user } = useAuth()
  const isAdmin = user.role === 'admin'
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [platform, setPlatform] = useState('')
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [link, setLink] = useState('')
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async (skip = 0) => {
    const params = { search: search || undefined, category: category || undefined, platform: platform || undefined, skip, limit: PAGE_SIZE }
    return (await api.get('/api/events', { params })).data
  }, [search, category, platform])

  const reload = useCallback(async () => {
    const data = await load()
    setEvents(data); setMore(data.length === PAGE_SIZE)
  }, [load])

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
      const res = await api.post('/api/events/import', { url: link.trim() })
      setNotice(`Added: ${res.data.title}`); setLink('')
      await reload()
    } catch (err) { setError(errorMessage(err)) } finally { setImporting(false) }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Events & Opportunities"
        subtitle="Workshops, seminars, competitions, sports, jobs and notices from uoh.edu.pk, Facebook, Instagram and LinkedIn in one place."
        actions={isAdmin && <button type="button" className="btn btn-primary" onClick={sync} disabled={syncing}>
          {syncing ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} Find new events
        </button>} />

      {isAdmin && <form onSubmit={importLink} className="glass mb-5 flex flex-wrap gap-2 p-3">
        <div className="relative min-w-60 flex-1"><Link2 className="absolute top-2.5 left-3 h-4 w-4 text-muted" />
          <input className="input pl-9" type="url" required placeholder="Paste a public Facebook, Instagram or LinkedIn post link…" value={link} onChange={(e) => setLink(e.target.value)} />
        </div>
        <button className="btn btn-primary" disabled={importing}>{importing && <Spinner className="h-4 w-4" />} Add event</button>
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
        <EmptyState icon={CalendarDays} title="No events found">{category || platform || search ? 'Try another filter.' : 'Ask an admin to find new events.'}</EmptyState>
      ) : (
        <>
          <div className="glass px-6 py-2 sm:px-10">{byDay(events).map(({ when, items }, i) => (
            <section key={`${i}-${when}`} className="pt-6 pb-1">
              <h2 className="max-w-none border-b-2 border-ink pb-2 font-sans text-sm font-semibold text-ink">{when}</h2>
              <ul className="divide-y divide-rule">{items.map((event) => <EventRow key={event.id} event={event} />)}</ul>
            </section>
          ))}</div>
          {more && <button type="button" className="btn btn-ghost mt-6 w-full" onClick={loadMore}>Load more</button>}
        </>
      )}
    </div>
  )
}
