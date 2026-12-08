import { useEffect, useState } from 'react'
import { BellRing, X } from 'lucide-react'
import api from '../api/client'
import { formatTime, reminderTimes } from '../lib/format'
import { playChime, unlockAudio } from '../lib/siren'

const KEY = 'uoh.classReminders'
const EVENT = 'uoh:reminders'
const LEAD_MIN = 10

export const remindersOn = () => localStorage.getItem(KEY) === 'on'

/** Must be called from a click: browsers block sound and the notification prompt until the user interacts. */
export async function setReminders(on) {
  localStorage.setItem(KEY, on ? 'on' : 'off')
  if (on) {
    unlockAudio()
    if ('Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission() } catch { /* not supported */ }
    }
  }
  window.dispatchEvent(new Event(EVENT))
}

// Rings LEAD_MIN minutes before each of today's classes while the app is open in a tab.
// shortcut: needs an open tab; reminders with the app closed need web push (a service worker and a push server).
export default function ClassReminders() {
  const [on, setOn] = useState(remindersOn)
  const [due, setDue] = useState(null)

  useEffect(() => {
    const sync = () => setOn(remindersOn())
    window.addEventListener(EVENT, sync)
    return () => window.removeEventListener(EVENT, sync)
  }, [])

  useEffect(() => {
    if (!on) return
    // After a reload sound is locked again; the first click anywhere unlocks it.
    const unlock = () => unlockAudio()
    document.addEventListener('pointerdown', unlock, { once: true })
    let timers = []
    const schedule = async () => {
      timers.forEach(clearTimeout)
      timers = []
      const day = new Date().toLocaleDateString('en-US', { weekday: 'long' })
      let rows = []
      try { rows = (await api.get('/api/timetable/mine', { params: { day } })).data.rows } catch { return }
      for (const { row, at } of reminderTimes(rows, new Date(), LEAD_MIN)) {
        timers.push(setTimeout(() => {
          setDue(row)
          playChime()
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(`${row.subject_name} at ${formatTime(row.start_time)}`, {
              body: row.room_no ? `Room ${row.room_no}` : 'Your next class', tag: `class-${row.id}-${day}`,
            })
          }
        }, at - Date.now()))
      }
    }
    schedule()
    const refresh = setInterval(schedule, 30 * 60 * 1000) // picks up a new day and timetable changes
    return () => { timers.forEach(clearTimeout); clearInterval(refresh); document.removeEventListener('pointerdown', unlock) }
  }, [on])

  if (!due) return null
  return <div role="alert" className="glass-strong fixed bottom-4 left-4 z-[900] flex max-w-sm items-start gap-3 p-4 lg:left-68">
    <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
    <div className="min-w-0 flex-1">
      <p className="font-semibold text-ink">{due.subject_name}</p>
      <p className="text-sm text-ink-2">Starts at <span className="tabular-nums">{formatTime(due.start_time)}</span>{due.room_no && `, Room ${due.room_no}`}</p>
    </div>
    <button type="button" onClick={() => setDue(null)} className="rounded p-1 text-muted hover:bg-paper-2 hover:text-ink" aria-label="Dismiss reminder"><X className="h-4 w-4" /></button>
  </div>
}
