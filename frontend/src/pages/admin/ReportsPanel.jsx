import { useEffect, useMemo, useState } from 'react'
import api, { errorMessage } from '../../api/client'
import { ErrorBanner, PageLoader, StatusBadge } from '../../components/ui'
import { ALERT_TYPES } from '../../lib/constants'
import { formatDateTime } from '../../lib/format'

// Same cut-off as the help notifications: a case nobody closed within a day counts as expired.
const EXPIRE_MS = 24 * 60 * 60 * 1000
const isExpired = (a) => a.status !== 'resolved' && Date.now() - new Date(a.created_at) > EXPIRE_MS
const FILTERS = {
  all: { label: 'All', test: () => true },
  open: { label: 'Open', test: (a) => a.status !== 'resolved' && !isExpired(a) },
  resolved: { label: 'Closed', test: (a) => a.status === 'resolved' },
  expired: { label: 'Expired', test: isExpired },
  reporter: { label: 'Closed by reporter', test: (a) => a.closed_by_reporter },
  false: { label: 'False alarms', test: (a) => a.false_alarm },
}
const when = (iso) => (iso ? formatDateTime(iso) : '—')

/** Full SOS history for admins: who reported, when it was sent, dispatched, closed or expired, and by whom. */
export default function ReportsPanel() {
  const [alerts, setAlerts] = useState([])
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.get('/api/emergency/alerts', { params: { limit: 500 } })
      .then((res) => setAlerts(res.data))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  // How many reports each user sent, to spot spam.
  const perUser = useMemo(() => alerts.reduce((m, a) => m.set(a.user.id, (m.get(a.user.id) || 0) + 1), new Map()), [alerts])
  const visible = alerts.filter(FILTERS[filter].test)

  return <section className="mt-10">
    <h2 className="mb-3 text-lg font-semibold text-ink">SOS reports</h2>
    <ErrorBanner message={error} />
    <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter reports">
      {Object.entries(FILTERS).map(([key, f]) => <button key={key} type="button" className="tab" aria-pressed={filter === key} onClick={() => setFilter(key)}>
        {f.label} <span className="tabular-nums">({alerts.filter(f.test).length})</span>
      </button>)}
    </div>
    {loading ? <PageLoader /> : visible.length === 0 ? <div className="glass p-10 text-center text-muted">No reports.</div> : (
      <div className="glass overflow-x-auto">
        <table className="w-full min-w-[1100px] text-left text-sm">
          <thead className="border-b border-rule bg-paper-2 text-muted"><tr>
            <th className="px-4 py-3">Reporter</th><th className="px-4 py-3">Type / place</th><th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Reported</th><th className="px-4 py-3">Dispatched</th><th className="px-4 py-3">Closed</th><th className="px-4 py-3">Closed by</th>
          </tr></thead>
          <tbody className="divide-y divide-rule">{visible.map((a) => <tr key={a.id} className="align-top hover:bg-paper-2">
            <td className="px-4 py-3">
              <p className="font-medium text-ink">{a.user.full_name}</p>
              <p className="text-xs text-muted">{a.user.reg_no}, {a.user.department}, sem {a.user.semester}{a.user.section}</p>
              <p className="text-xs text-muted">{a.user.email}{a.contact_phone ? `, ${a.contact_phone}` : ''}</p>
              <p className="text-xs text-muted">{perUser.get(a.user.id)} report(s){a.user.sos_blocked ? <b className="text-signal">, blocked from SOS</b> : ''}</p>
            </td>
            <td className="px-4 py-3">
              <p className="text-ink">{ALERT_TYPES[a.alert_type]?.label}</p>
              {a.location_note && <p className="text-xs text-muted">{a.location_note}</p>}
              <a className="link text-xs" href={`https://www.google.com/maps?q=${a.latitude},${a.longitude}`} target="_blank" rel="noopener noreferrer">{a.latitude.toFixed(5)}, {a.longitude.toFixed(5)}</a>{a.accuracy_m != null && <span className="text-xs text-muted"> ±{a.accuracy_m} m</span>}
            </td>
            <td className="px-4 py-3">{a.false_alarm ? <span className="rounded-md border px-2 py-0.5 text-xs font-semibold badge-signal">False alarm</span> : isExpired(a) ? <span className="rounded-md border px-2 py-0.5 text-xs font-semibold badge-signal">Expired</span> : <StatusBadge status={a.status} />}</td>
            <td className="px-4 py-3 text-muted">{when(a.created_at)}</td>
            <td className="px-4 py-3 text-muted">{when(a.dispatched_at)}</td>
            <td className="px-4 py-3 text-muted">{isExpired(a) ? `Expired ${when(new Date(new Date(a.created_at).getTime() + EXPIRE_MS).toISOString())}` : when(a.resolved_at)}</td>
            <td className="px-4 py-3 text-muted">{a.closed_by || (a.closed_by_reporter ? 'Reporter' : '—')}</td>
          </tr>)}</tbody>
        </table>
      </div>
    )}
  </section>
}
