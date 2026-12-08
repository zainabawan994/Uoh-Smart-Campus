import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, MapPin, Siren } from 'lucide-react'
import api, { errorMessage } from '../api/client'
import { ALERT_TYPES, CAMPUS_CENTER } from '../lib/constants'
import { ErrorBanner, Modal, Spinner, StatusBadge } from './ui'

const GPS_TIMEOUT_MS = 10000
const HINTS = {
  medical: 'Injury, fainting or sudden illness',
  security: 'A threat, fight or theft',
  fire: 'Fire or smoke',
  harassment: 'Someone is harassing you',
}

/** Resolve to the browser position, or the campus centre if GPS is denied or unavailable. */
function getLocation() {
  return new Promise((resolve) => {
    const fallback = () => resolve({ latitude: CAMPUS_CENTER[0], longitude: CAMPUS_CENTER[1], accurate: false })
    if (!navigator.geolocation) return fallback()
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accurate: true }),
      fallback,
      { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 30000 },
    )
  })
}

export default function SOSButton() {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState(null)
  const [note, setNote] = useState('')
  const [phase, setPhase] = useState('choose') // choose | locating | sending | sent
  const [error, setError] = useState(null)
  const [alert, setAlert] = useState(null)
  const [gpsAccurate, setGpsAccurate] = useState(true)

  const reset = useCallback(() => {
    setType(null)
    setNote('')
    setPhase('choose')
    setError(null)
    setAlert(null)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    if (phase === 'sent') reset()
  }, [phase, reset])

  const send = async () => {
    if (!type) return
    setError(null)
    setPhase('locating')
    const loc = await getLocation()
    setGpsAccurate(loc.accurate)
    setPhase('sending')
    const cleanNote = note.trim()
    const location_note = loc.accurate ? cleanNote : `${cleanNote} [GPS unavailable: campus centre used]`.trim()
    try {
      const res = await api.post('/api/emergency/sos', {
        alert_type: type,
        latitude: loc.latitude,
        longitude: loc.longitude,
        location_note: location_note.slice(0, 255) || null,
      })
      setAlert(res.data)
      setPhase('sent')
    } catch (err) {
      setError(errorMessage(err, 'Could not send the SOS. Call campus security directly.'))
      setPhase('choose')
    }
  }

  // While the confirmation is open, poll so the student sees "Dispatched" / "Resolved".
  useEffect(() => {
    if (!alert || alert.status === 'resolved' || !open) return
    const timer = setInterval(async () => {
      try {
        const res = await api.get('/api/emergency/my')
        const latest = res.data.find((a) => a.id === alert.id)
        if (latest) setAlert(latest)
      } catch {
        /* keep the last known status */
      }
    }, 8000)
    return () => clearInterval(timer)
  }, [alert, open])

  const busy = phase === 'locating' || phase === 'sending'

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-[900] flex items-center gap-3 rounded-full bg-signal py-2 pr-5 pl-2 text-signal-ink shadow-[var(--shadow-sos)] transition-transform duration-[120ms] hover:-translate-y-0.5 hover:bg-signal-2 active:translate-y-0 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-signal sm:right-6 sm:bottom-6"
        aria-label="Send emergency SOS"
      >
        <span className="sos-ring absolute inset-0 rounded-full" aria-hidden />
        <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-signal-ink text-signal"><Siren className="h-5 w-5" aria-hidden /></span>
        <span className="relative flex flex-col items-start leading-tight">
          <span className="text-lg font-bold">SOS</span>
          <span className="text-xs">Emergency</span>
        </span>
      </button>

      <Modal open={open} onClose={busy ? undefined : close} title={phase === 'sent' ? 'SOS sent' : 'Emergency SOS'}>
        {phase === 'sent' && alert ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-ok" aria-hidden />
            <p className="text-ink">
              Campus security has received your <b>{ALERT_TYPES[alert.alert_type].label}</b> alert.
            </p>
            <div className="flex items-center justify-center gap-2 text-sm text-muted">
              Status: <StatusBadge status={alert.status} />
            </div>
            {!gpsAccurate && (
              <p className="rounded-md border border-rule bg-paper-2 px-3 py-2 text-sm text-ink">
                Your exact GPS location was not available. Stay where you are and keep your phone reachable.
              </p>
            )}
            <button type="button" className="btn btn-ghost w-full" onClick={close}>Close</button>
          </div>
        ) : (

          <div className="space-y-4">
            <ErrorBanner message={error} />
            <p className="text-sm text-ink-2">What is happening? Your location goes to campus security with the alert.</p>
            <div className="overflow-hidden rounded-md border border-rule divide-y divide-rule" role="group" aria-label="Type of emergency">
              {Object.entries(ALERT_TYPES).map(([key, t]) => {
                const Icon = t.icon
                const selected = type === key
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => setType(key)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus disabled:opacity-55 ${
                      selected ? 'bg-signal-wash' : 'bg-paper hover:bg-paper-2'
                    }`}
                    aria-pressed={selected}
                  >
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${selected ? 'bg-signal text-signal-ink' : 'bg-signal-wash text-signal'}`}>
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block font-semibold ${selected ? 'text-signal-2' : 'text-ink'}`}>{t.label}</span>
                      <span className="block text-xs text-muted">{HINTS[key]}</span>
                    </span>
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-signal bg-signal' : 'border-rule'}`} aria-hidden>
                      {selected && <span className="h-2 w-2 rounded-full bg-signal-ink" />}
                    </span>
                  </button>
                )
              })}
            </div>
            <div>
              <label className="label" htmlFor="sos-note">Building / room (optional)</label>
              <input
                id="sos-note"
                className="input"
                maxLength={200}
                placeholder="e.g. CS Block, Room 104"
                value={note}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-danger min-h-12 w-full text-base" disabled={!type || busy} onClick={send}>
              {busy ? <Spinner className="h-5 w-5" /> : <MapPin className="h-5 w-5" />}
              {phase === 'locating' ? 'Getting your location…' : phase === 'sending' ? 'Sending…' : type ? `Send ${ALERT_TYPES[type].label} SOS now` : 'Choose what is happening'}
            </button>
          </div>
        )}
      </Modal>
    </>
  )
}
