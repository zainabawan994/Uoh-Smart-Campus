import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, MapPin, Siren } from 'lucide-react'
import api, { errorMessage } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { ALERT_TYPES, DEPARTMENTS } from '../lib/constants'
import { ErrorBanner, Modal, Spinner, StatusBadge } from './ui'

const GPS_TIMEOUT_MS = 15000
const HOLD_MS = 2000 // press and hold to send: stops taps by accident or for a joke
const HINTS = {
  medical: 'Injury, fainting or sudden illness',
  security: 'A threat, fight or theft',
  fire: 'Fire or smoke',
  harassment: 'Someone is harassing you',
}

/** Resolve to the browser position, or null if GPS is denied or unavailable (the server needs a real fix to check the user is on campus). */
function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 0 } // a fresh fix: a cached one can be from somewhere else,
    )
  })
}

export default function SOSButton() {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState(null)
  const { user } = useAuth()
  const [place, setPlace] = useState(DEPARTMENTS.includes(user?.department) ? user.department : '')
  const [note, setNote] = useState('')
  const [phone, setPhone] = useState(user?.phone || '')
  const [phase, setPhase] = useState('choose') // choose | locating | sending | sent
  const [error, setError] = useState(null)
  const [alert, setAlert] = useState(null)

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

  const [holding, setHolding] = useState(false)
  const holdTimer = useRef(null)
  const startHold = () => {
    if (holdTimer.current) return
    setHolding(true)
    holdTimer.current = setTimeout(() => { holdTimer.current = null; setHolding(false); send() }, HOLD_MS)
  }
  const stopHold = () => {
    clearTimeout(holdTimer.current)
    holdTimer.current = null
    setHolding(false)
  }
  useEffect(() => () => clearTimeout(holdTimer.current), [])

  const send = async () => {
    if (!type) return
    setError(null)
    setPhase('locating')
    const loc = await getLocation()
    if (!loc) {
      setError('Turn on location access: reports can only be sent from inside the campus. Or call campus security directly.')
      setPhase('choose')
      return
    }
    setPhase('sending')
    const location_note = `${place}, ${note.trim()}`
    try {
      const res = await api.post('/api/emergency/sos', {
        alert_type: type,
        latitude: loc.latitude,
        longitude: loc.longitude,
        location_note: location_note.slice(0, 255) || null,
        contact_phone: phone.trim() || null,
        accuracy_m: loc.accuracy == null ? null : Math.round(loc.accuracy),
      })
      setAlert(res.data)
      setPhase('sent')
    } catch (err) {
      setError(errorMessage(err, 'Could not send the SOS. Call campus security directly.'))
      setPhase('choose')
    }
  }

  // Opening the SOS button shows a case that is still open, even after a page refresh, so it can be closed.
  useEffect(() => {
    if (!open || alert) return
    api.get('/api/emergency/my').then((res) => {
      const mine = res.data.find((a) => a.status !== 'resolved')
      if (mine) { setAlert(mine); setPhase('sent') }
    }).catch(() => { /* the form still works */ })
  }, [open, alert])

  const closeCase = async () => {
    if (!window.confirm('Close this case? Security will see that you closed it.')) return
    try {
      setAlert((await api.post(`/api/emergency/my/${alert.id}/close`)).data)
    } catch (err) {
      setError(errorMessage(err, 'Could not close the case.'))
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
            <ErrorBanner message={error} />
            {alert.status !== 'resolved' && (
              <button type="button" className="btn btn-danger w-full" onClick={closeCase}>Close my case (I am safe / no longer need help)</button>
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
              <label className="label" htmlFor="sos-place">Department / building</label>
              <select id="sos-place" className="input" value={place} disabled={busy} onChange={(e) => setPlace(e.target.value)}>
                <option value="">Choose where you are</option>
                {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
                <option>Library</option><option>Cafeteria</option><option>Hostel</option><option>Ground / open area</option><option>Parking / gate</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sos-note">Room / exact spot</label>
              <input
                id="sos-note"
                className="input"
                maxLength={150}
                placeholder="e.g. Room 104, first floor, near the stairs"
                value={note}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="sos-phone">Phone number security can call</label>
              <input id="sos-phone" type="tel" className="input" pattern="(\+92|0)3[0-9]{9}" title="Pakistani mobile number, e.g. 03001234567"
                placeholder="03001234567" autoComplete="tel" value={phone} disabled={busy} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <p className="rounded-md border border-signal-rule bg-signal-wash px-3 py-2 text-sm text-signal-2">
              False alerts are recorded with your name and can get you blocked from SOS.
            </p>
            <button
              type="button"
              className="btn btn-danger relative min-h-12 w-full touch-none overflow-hidden text-base select-none"
              disabled={!type || !place || !note.trim() || busy}
              onPointerDown={startHold} onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold}
              onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); startHold() } }}
              onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') stopHold() }}
              onContextMenu={(e) => e.preventDefault()}
            >
              {/* fills left to right while held; it is the countdown, so it stays even with reduced motion */}
              <span aria-hidden className="absolute inset-0 origin-left bg-signal-2" style={{ transform: `scaleX(${holding ? 1 : 0})`, transition: holding ? `transform ${HOLD_MS}ms linear` : 'none' }} />
              <span className="relative flex items-center gap-2">
                {busy ? <Spinner className="h-5 w-5" /> : <MapPin className="h-5 w-5" />}
                {phase === 'locating' ? 'Getting your location…' : phase === 'sending' ? 'Sending…' : !type ? 'Choose what is happening' : !place || !note.trim() ? 'Tell us where you are' : holding ? 'Keep holding…' : `Hold 2 seconds to send ${ALERT_TYPES[type].label} SOS`}
              </span>
            </button>
          </div>
        )}
      </Modal>
    </>
  )
}
