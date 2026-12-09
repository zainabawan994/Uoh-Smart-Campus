import { useEffect, useMemo, useState } from 'react'
import { Ban, BellOff, BellRing, CheckCheck, ExternalLink, MapPin, Siren, Truck, Wifi, WifiOff } from 'lucide-react'
import api, { errorMessage } from '../api/client'
import EmergencyMap from '../components/EmergencyMap'
import { EmptyState, ErrorBanner, PageHeader, Spinner, StatusBadge } from '../components/ui'
import { useRealtime } from '../context/WebSocketContext'
import { ALERT_TYPES } from '../lib/constants'
import { formatDateTime, timeAgo } from '../lib/format'

const FILTERS = {
  open: { label: 'Open', test: (a) => a.status !== 'resolved' },
  resolved: { label: 'Resolved', test: (a) => a.status === 'resolved' },
  all: { label: 'All', test: () => true },
}

function ConnectionPill({ status }) {
  const live = status === 'open'
  return (
    <span className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold ${
      live ? 'badge-ok' : 'badge-neutral'}`}>
      {live ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
      {live ? 'Live' : status === 'denied' ? 'Access denied' : 'Reconnecting…'}
    </span>
  )
}

function Stat({ label, value, className }) {
  return (
    <div className="glass px-4 py-3">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-[1.728rem] leading-none font-bold tabular-nums ${className}`}>{value}</p>
    </div>
  )
}

function AlertCard({ alert, selected, onSelect, onStatus, busy }) {
  const type = ALERT_TYPES[alert.alert_type]
  const Icon = type.icon
  const mapsUrl = `https://www.google.com/maps?q=${alert.latitude},${alert.longitude}`
  return (
    <div
      onClick={() => onSelect(alert.id)}
      className={`cursor-pointer rounded-lg border p-4 transition-colors duration-[120ms] ${
        selected ? 'border-accent bg-paper-2' : 'border-rule bg-paper hover:border-muted'
      } ${alert.status === 'active' ? 'border-l-4 border-l-signal' : ''}`}
    >
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${alert.status === 'active' ? 'text-signal' : 'text-muted'}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-ink">{type.label}</p>
            <StatusBadge status={alert.status} />
            <span className="ml-auto text-xs text-muted" title={formatDateTime(alert.created_at)}>{timeAgo(alert.created_at)}</span>
          </div>
          <p className="mt-1 text-sm text-ink">{alert.user.full_name}, <span className="tabular-nums">{alert.user.reg_no}</span></p>
          <p className="text-xs text-muted">{alert.user.department}, semester {alert.user.semester} {alert.user.section}</p>
          <p className="text-xs text-muted">
            {alert.contact_phone && <a href={`tel:${alert.contact_phone}`} onClick={(e) => e.stopPropagation()} className="link tabular-nums">{alert.contact_phone}</a>}
            {alert.user.phone && alert.user.phone !== alert.contact_phone && <> · account <span className="tabular-nums">{alert.user.phone}</span></>}
            {' · '}{alert.user.email}
          </p>
          {alert.user.sos_blocked && <p className="mt-1 text-xs font-semibold text-signal">Reporter is now blocked from SOS</p>}
          {alert.false_alarm && <p className="mt-1 text-xs font-semibold text-signal">Marked as a false alarm</p>}
          {alert.closed_by_reporter && <p className="mt-1 text-xs font-semibold text-muted">Closed by the reporter</p>}
          {alert.location_note && <p className="mt-2 flex items-start gap-1 text-sm text-ink"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />{alert.location_note}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span className="font-mono tabular-nums">{alert.latitude.toFixed(5)}, {alert.longitude.toFixed(5)}</span>
            {alert.accuracy_m != null && <span className={alert.accuracy_m > 100 ? 'font-semibold text-signal' : ''}>GPS ±{alert.accuracy_m} m{alert.accuracy_m > 100 ? ', go by the room above' : ''}</span>}
            <a href={mapsUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
              className="link flex items-center gap-1">Directions <ExternalLink className="h-3 w-3" /></a>
            {alert.resolved_at && <span>Resolved {timeAgo(alert.resolved_at)}</span>}
          </div>
        </div>
      </div>
      {alert.status !== 'resolved' && (
        <div className="mt-3 flex gap-2" onClick={(e) => e.stopPropagation()}>
          {alert.status === 'active' && (
            <button type="button" className="btn btn-primary flex-1" disabled={busy} onClick={() => onStatus(alert, 'dispatched')}>
              <Truck className="h-4 w-4" /> Dispatch
            </button>
          )}
          <button type="button" className="btn btn-ghost flex-1" disabled={busy} onClick={() => onStatus(alert, 'resolved')}>
            <CheckCheck className="h-4 w-4" /> Resolve
          </button>
          <button type="button" className="btn btn-ghost flex-1" disabled={busy} onClick={() => onStatus(alert, 'resolved', true)}>
            <Ban className="h-4 w-4" /> False alarm
          </button>
        </div>
      )}
    </div>
  )
}

export default function SecurityDashboard() {
  const { emergency } = useRealtime()
  const { alerts, upsertAlerts, latestAlert, dismissLatest } = emergency
  const [filter, setFilter] = useState('open')
  const [selectedId, setSelectedId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState(null)
  const [, setTick] = useState(0)

  // Load history (including resolved alerts); the socket adds live changes on top.
  useEffect(() => {
    api.get('/api/emergency/alerts', { params: { limit: 200 } })
      .then((res) => upsertAlerts(res.data))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [upsertAlerts])

  // Focus the newest SOS as soon as it arrives.
  useEffect(() => {
    if (!latestAlert) return
    setSelectedId(latestAlert.id)
    setFilter('open')
    dismissLatest()
  }, [latestAlert, dismissLatest])

  // Refresh the "x min ago" labels.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [])

  const visible = useMemo(() => alerts.filter(FILTERS[filter].test), [alerts, filter])
  const today = new Date().toDateString()
  const stats = {
    active: alerts.filter((a) => a.status === 'active').length,
    dispatched: alerts.filter((a) => a.status === 'dispatched').length,
    resolvedToday: alerts.filter((a) => a.status === 'resolved' && new Date(a.resolved_at).toDateString() === today).length,
  }

  const changeStatus = async (alert, status, falseAlarm = false) => {
    const ask = falseAlarm
      ? `Mark ${alert.user.full_name}'s alert as a FALSE ALARM? It goes on their record; a second one blocks them from SOS.`
      : `Mark ${alert.user.full_name}'s alert as resolved?`
    if (status === 'resolved' && !window.confirm(ask)) return
    setBusyId(alert.id)
    setError(null)
    try {
      const res = await api.patch(`/api/emergency/alerts/${alert.id}/status`, { status, false_alarm: falseAlarm })
      upsertAlerts([res.data])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <PageHeader
        title="Emergency Control Room"
        subtitle="Live SOS alerts from students across campus"
        actions={
          <>
            <ConnectionPill status={emergency.status} />
            {emergency.soundOn ? (
              <button type="button" className="btn btn-ghost" onClick={emergency.disableSound}><BellRing className="h-4 w-4" /> Siren on</button>
            ) : (
              <button type="button" className="btn btn-danger" onClick={emergency.enableSound}><BellOff className="h-4 w-4" /> Enable siren</button>
            )}
          </>
        }
      />
      {!emergency.soundOn && (
        <p className="mb-4 text-sm text-ink">
          Browsers block sound until you click. Press <b>Enable siren</b> once so new SOS alerts play an audio alarm.
        </p>
      )}
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Active" value={stats.active} className={stats.active ? 'text-signal' : 'text-ink'} />
        <Stat label="Dispatched" value={stats.dispatched} className="text-ink" />
        <Stat label="Resolved today" value={stats.resolvedToday} className="text-ink" />
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <EmergencyMap alerts={visible} selectedId={selectedId} onSelect={setSelectedId} className="h-[360px] xl:h-[640px]" />
        </div>
        <div className="xl:col-span-2">
          <div className="mb-3 flex gap-2">
            {Object.entries(FILTERS).map(([key, f]) => (
              <button type="button" key={key} onClick={() => setFilter(key)} aria-pressed={filter === key} className="tab">
                {f.label} <span className="tabular-nums">({alerts.filter(f.test).length})</span>
              </button>
            ))}
          </div>
          <div className="max-h-[600px] space-y-3 overflow-y-auto pr-1">
            {loading ? <div className="flex justify-center py-10"><Spinner className="h-7 w-7" /></div>
              : visible.length === 0 ? <EmptyState icon={CheckCheck} title="No alerts here">All clear on campus.</EmptyState>
              : visible.map((a) => (
                <AlertCard key={a.id} alert={a} selected={a.id === selectedId} onSelect={setSelectedId}
                  onStatus={changeStatus} busy={busyId === a.id} />
              ))}
          </div>
        </div>
      </div>
    </div>
  )
}
