const pkr = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 })

export function formatPKR(value) {
  return `Rs. ${pkr.format(Number(value))}`
}

/** "14:30:00" -> "2:30 PM" */
export function formatTime(hhmmss) {
  if (!hhmmss) return ''
  const [h, m] = hhmmss.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`
}

export function formatDateTime(iso) {
  return new Date(iso).toLocaleString('en-PK', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  })
}

export function formatClock(iso) {
  return new Date(iso).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' })
}

export function timeAgo(iso) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days} d ago`
  return new Date(iso).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Today's weekday name; weekends fall back to Monday for the timetable. */
export function todayName({ weekendFallback = true } = {}) {
  const name = new Date().toLocaleDateString('en-US', { weekday: 'long' })
  if (weekendFallback && name === 'Sunday') return 'Monday'
  return name
}

/** Stable colour class for a department badge. */
export function departmentColor() {
  return 'badge-neutral'
}

export function initials(name = '') {
  return name
    .replace(/\(.*?\)/g, '')
    .replace(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')
}

// The class running now, or the next one today. Rows come sorted by start time ("HH:MM:SS").
// On Sunday todayName() falls back to Monday, so Monday's first class is next.
export function nextClass(rows, now = new Date()) {
  if (now.getDay() === 0) return rows[0] ? { row: rows[0], now: false, today: false } : null
  const clock = now.toTimeString().slice(0, 8)
  const row = rows.find((r) => r.end_time > clock)
  return row ? { row, now: row.start_time <= clock, today: true } : null
}

/** When each of today's classes should ring: `leadMin` before it starts, or now if that moment passed but the class hasn't started. */
export function reminderTimes(rows, now = new Date(), leadMin = 10) {
  const at = (hhmm) => { const d = new Date(now); d.setHours(Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)), 0, 0); return d }
  return rows
    .map((row) => ({ row, start: at(row.start_time) }))
    .filter(({ start }) => start > now)
    .map(({ row, start }) => ({ row, at: new Date(Math.max(start - leadMin * 60000, now.getTime())) }))
}
