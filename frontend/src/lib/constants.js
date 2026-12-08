import {
  Flame, HeartPulse, ShieldAlert, UserX,
  UtensilsCrossed, Soup, Cookie, CupSoda,
} from 'lucide-react'

export const APP_NAME = 'UoH Smart Campus'
export const UNIVERSITY = 'The University of Haripur, Khyber Pakhtunkhwa'
export const CAMPUS_CENTER = [33.9946, 72.9106]

// Colours live in index.css (@theme). These point at those tokens for inline styles.
export const COLORS = { signal: 'var(--color-signal)' }

// Resolved token value, for places that cannot read var() (Leaflet SVG attributes).
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export const ROLES = {
  student: { label: 'Student', className: 'badge-neutral' },
  security: { label: 'Security', className: 'badge-neutral' },
  cafe_manager: { label: 'Cafe Manager', className: 'badge-neutral' },
  admin: { label: 'Admin', className: 'badge-neutral' },
}

export const ALERT_TYPES = {
  medical: { label: 'Medical', icon: HeartPulse, color: COLORS.signal, className: 'badge-signal' },
  security: { label: 'Security', icon: ShieldAlert, color: COLORS.signal, className: 'badge-signal' },
  fire: { label: 'Fire', icon: Flame, color: COLORS.signal, className: 'badge-signal' },
  harassment: { label: 'Harassment', icon: UserX, color: COLORS.signal, className: 'badge-signal' },
}

export const ALERT_STATUS = {
  active: { label: 'Active', className: 'badge-signal' },
  dispatched: { label: 'Dispatched', className: 'badge-neutral' },
  resolved: { label: 'Resolved', className: 'badge-neutral' },
}

export const POST_CATEGORIES = {
  general: { label: 'General', className: 'badge-neutral' },
  lost_and_found: { label: 'Lost & Found', className: 'badge-neutral' },
  study_help: { label: 'Study Help', className: 'badge-neutral' },
  announcement: { label: 'Announcement', className: 'badge-neutral' },
}

export const CAFE_CATEGORIES = {
  fast_food: { label: 'Fast Food', icon: UtensilsCrossed },
  desi: { label: 'Desi', icon: Soup },
  snacks: { label: 'Snacks', icon: Cookie },
  beverages: { label: 'Beverages', icon: CupSoda },
}

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export const DEPARTMENTS = [
  'Computer Science', 'Information Technology', 'Software Engineering', 'Artificial Intelligence',
  'Data Science', 'Cyber Security', 'Telecommunication & Networking', 'Robotics & Intelligent Systems', 'Agriculture',
  'Environmental Sciences', 'Forestry & Wildlife Management', 'Food Science & Technology',
  'Microbiology', 'Medical Laboratory Technology', 'Radiology', 'Chemistry', 'Physics', 'Mathematics',
  'Management Sciences', 'Business Administration', 'Accounting & Finance', 'Banking & Finance', 'Business Analytics',
  'Public Administration & Governance', 'Tourism & Hospitality Management', 'Mathematics (M.Phil/Ph.D)', 'Statistics (M.Phil)',
  'Economics', 'English', 'Education', 'Psychology', 'Law',
  'Islamic & Religious Studies',
]

