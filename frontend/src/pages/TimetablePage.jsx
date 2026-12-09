import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, BellOff, FileUp, Pencil, Plus, Trash2 } from 'lucide-react'
import api, { errorMessage } from '../api/client'
import { ErrorBanner, Modal, PageHeader, PageLoader, Spinner } from '../components/ui'
import { remindersOn, setReminders } from '../components/ClassReminders'
import { useAuth } from '../context/AuthContext'
import { DAYS } from '../lib/constants'
import { formatTime, nextClass, todayName } from '../lib/format'

const EMPTY = { department: '', semester: 1, section: 'A', day_of_week: 'Monday', subject_name: '', teacher_name: '', room_no: '', start_time: '08:30', end_time: '10:00' }

function EntryForm({ item, user, onClose, onSaved }) {
  const [form, setForm] = useState(item ? { ...item, start_time: item.start_time.slice(0, 5), end_time: item.end_time.slice(0, 5) } : { ...EMPTY, department: user.department, semester: user.semester, section: user.section })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(null)
    try {
      const payload = { ...form, semester: Number(form.semester), department: form.department.trim(), section: form.section.trim().toUpperCase() }
      const res = item ? await api.put(`/api/timetable/${item.id}`, payload) : await api.post('/api/timetable', payload)
      onSaved(res.data); onClose()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
    <div className="sm:col-span-2"><ErrorBanner message={error} /></div>
    <div className="sm:col-span-2"><label className="label">Department</label><input className="input" required value={form.department} onChange={set('department')} /></div>
    <div><label className="label">Semester</label><input className="input" type="number" min="1" max="12" required value={form.semester} onChange={set('semester')} /></div>
    <div><label className="label">Section</label><input className="input uppercase" maxLength="10" required value={form.section} onChange={set('section')} /></div>
    <div><label className="label">Day</label><select className="input" value={form.day_of_week} onChange={set('day_of_week')}>{DAYS.map((d) => <option key={d}>{d}</option>)}</select></div>
    <div><label className="label">Room</label><input className="input" required value={form.room_no} onChange={set('room_no')} /></div>
    <div className="sm:col-span-2"><label className="label">Subject</label><input className="input" required value={form.subject_name} onChange={set('subject_name')} /></div>
    <div className="sm:col-span-2"><label className="label">Teacher</label><input className="input" required value={form.teacher_name} onChange={set('teacher_name')} /></div>
    <div><label className="label">Start time</label><input className="input" type="time" required value={form.start_time} onChange={set('start_time')} /></div>
    <div><label className="label">End time</label><input className="input" type="time" required value={form.end_time} onChange={set('end_time')} /></div>
    <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Save entry</button></div>
  </form>
}

function CSVUpload({ onClose, onDone }) {
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const submit = async (e) => {
    e.preventDefault(); if (!file) return; setBusy(true); setError(null)
    const form = new FormData(); form.append('file', file)
    try { const res = await api.post('/api/timetable/upload-csv', form, { timeout: 120000 }); setResult(res.data); onDone() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <div className="space-y-4">
    <p className="text-sm text-muted">CSV headers: department, semester, section, day_of_week, subject_name, teacher_name, room_no, start_time, end_time. Use HH:MM times.</p>
    <ErrorBanner message={error} />
    <form onSubmit={submit} className="space-y-3"><input className="input" type="file" accept=".csv,text/csv" required onChange={(e) => setFile(e.target.files?.[0])} />
      <button className="btn btn-primary w-full" disabled={!file || busy}>{busy && <Spinner className="h-4 w-4" />} Upload CSV</button></form>
    {result && <div className="rounded-xl bg-paper-2 p-3 text-sm"><p className="text-ink">Inserted {result.inserted} rows.</p>{result.errors.map((x) => <p key={x} className="mt-1 text-signal">{x}</p>)}</div>}
    <button className="btn btn-ghost w-full" onClick={onClose}>Close</button>
  </div>
}

const BLANK_ROW = { day_of_week: 'Monday', start_time: '08:30', end_time: '10:00', subject_name: '', teacher_name: '', room_no: '' }

// Upload any timetable file, check what was read, fix it, then save it as the student's own timetable.
function MyTimetableUpload({ onClose, onSaved }) {
  const [file, setFile] = useState(null)
  const [rows, setRows] = useState(null)
  const [skipped, setSkipped] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const read = async (e) => {
    e.preventDefault(); if (!file) return; setBusy(true); setError(null)
    const form = new FormData(); form.append('file', file)
    try {
      const res = await api.post('/api/timetable/mine/read', form, { timeout: 130000 }) // photos and PDFs go to Gemini, which can take a minute
      setRows(res.data.rows.map((r) => ({ ...r, start_time: r.start_time.slice(0, 5), end_time: r.end_time.slice(0, 5) })))
      setSkipped(res.data.skipped)
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  const save = async () => {
    setBusy(true); setError(null)
    try { await api.put('/api/timetable/mine', rows); onSaved(); onClose() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  const change = (i, key) => (e) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [key]: e.target.value } : r)))

  if (!rows) return <form onSubmit={read} className="space-y-4">
    <p className="text-sm text-ink-2">Upload your timetable as a PDF, a photo, an Excel sheet or a CSV. You can check and fix every class before it is saved. Only you will see it.</p>
    <ErrorBanner message={error} />
    <input className="input" type="file" required accept=".pdf,.xlsx,.csv,.jpg,.jpeg,.png,.webp,.gif,application/pdf,image/*,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      onChange={(e) => setFile(e.target.files?.[0])} />
    <div className="flex justify-end gap-2">
      <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={!file || busy}>{busy && <Spinner className="h-4 w-4" />} {busy ? 'Reading your timetable…' : 'Read timetable'}</button>
    </div>
  </form>

  return <div className="space-y-4">
    <p className="text-sm text-ink-2">
      Found <span className="tabular-nums">{rows.length}</span> {rows.length === 1 ? 'class' : 'classes'}. Check the days and times, fix anything wrong, then save.
      {skipped > 0 && <> <span className="tabular-nums">{skipped}</span> unreadable {skipped === 1 ? 'row was' : 'rows were'} left out.</>}
    </p>
    <ErrorBanner message={error} />
    <div className="max-h-[55vh] overflow-auto rounded-md border border-rule">
      <table className="w-full min-w-[46rem] text-sm">
        <thead className="sticky top-0 bg-paper-2 text-left text-xs text-ink-2">
          <tr><th className="px-2 py-2 font-semibold">Day</th><th className="px-2 py-2 font-semibold">Start</th><th className="px-2 py-2 font-semibold">End</th><th className="px-2 py-2 font-semibold">Subject</th><th className="px-2 py-2 font-semibold">Teacher</th><th className="px-2 py-2 font-semibold">Room</th><th className="w-10"><span className="sr-only">Remove</span></th></tr>
        </thead>
        <tbody className="divide-y divide-rule">{rows.map((r, i) => (
          <tr key={i}>
            <td className="px-2 py-1.5"><select className="input min-h-9 min-w-[8.5rem] py-1" value={r.day_of_week} onChange={change(i, 'day_of_week')} aria-label={`Day of class ${i + 1}`}>{DAYS.map((d) => <option key={d}>{d}</option>)}</select></td>
            <td className="px-2 py-1.5"><input className="input min-h-9 min-w-[7.5rem] py-1" type="time" required value={r.start_time} onChange={change(i, 'start_time')} aria-label={`Start of class ${i + 1}`} /></td>
            <td className="px-2 py-1.5"><input className="input min-h-9 min-w-[7.5rem] py-1" type="time" required value={r.end_time} onChange={change(i, 'end_time')} aria-label={`End of class ${i + 1}`} /></td>
            <td className="px-2 py-1.5"><input className="input min-h-9 py-1" required maxLength="150" value={r.subject_name} onChange={change(i, 'subject_name')} aria-label={`Subject of class ${i + 1}`} /></td>
            <td className="px-2 py-1.5"><input className="input min-h-9 py-1" maxLength="120" value={r.teacher_name} onChange={change(i, 'teacher_name')} aria-label={`Teacher of class ${i + 1}`} /></td>
            <td className="px-2 py-1.5"><input className="input min-h-9 py-1" maxLength="30" value={r.room_no} onChange={change(i, 'room_no')} aria-label={`Room of class ${i + 1}`} /></td>
            <td className="px-1"><button type="button" className="rounded p-2 text-muted hover:bg-signal-wash hover:text-signal" onClick={() => setRows((list) => list.filter((_, j) => j !== i))} aria-label={`Remove class ${i + 1}`}><Trash2 className="h-4 w-4" /></button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
    <div className="flex flex-wrap justify-between gap-2">
      <button type="button" className="btn btn-ghost" onClick={() => setRows((list) => [...list, { ...BLANK_ROW }])}><Plus className="h-4 w-4" /> Add a class</button>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => setRows(null)}>Choose another file</button>
        <button type="button" className="btn btn-primary" disabled={busy || rows.length === 0} onClick={save}>{busy && <Spinner className="h-4 w-4" />} Save my timetable</button>
      </div>
    </div>
  </div>
}

const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const duration = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)
const ROW = 'grid grid-cols-[5.5rem_minmax(0,1fr)_auto] gap-x-5 sm:grid-cols-[7rem_minmax(0,1fr)_auto]'

// One period of the printed timetable: time on the left, subject and where on the right.
function ClassRow({ entry, mark, showClass, canManage, onEdit, onDelete }) {
  return <li className={`${ROW} relative py-4`}>
    {mark && <span className="absolute inset-y-3 -left-6 w-1 rounded-full bg-accent sm:-left-10" aria-hidden />}
    <div className="tabular-nums"><p className="font-semibold text-ink">{formatTime(entry.start_time)}</p><p className="text-xs text-muted">to {formatTime(entry.end_time)}</p></div>
    <div className="min-w-0">
      {mark && <p className="mb-0.5 text-xs font-semibold text-accent">{mark}</p>}
      <h3 className="max-w-none font-serif text-[1.2rem] leading-snug font-bold text-ink">{entry.subject_name}</h3>
      <p className="mt-0.5 text-sm text-ink-2">{[entry.room_no && `Room ${entry.room_no}`, entry.teacher_name].filter(Boolean).join(', ')}{showClass && <span className="text-muted">, {entry.department} {entry.semester}{entry.section}</span>}</p>
    </div>
    {canManage && <div className="flex items-start gap-1">
      <button type="button" className="rounded p-2 text-muted hover:bg-paper-2 hover:text-ink" onClick={() => onEdit(entry)} aria-label={`Edit ${entry.subject_name}`}><Pencil className="h-4 w-4" /></button>
      <button type="button" className="rounded p-2 text-muted hover:bg-signal-wash hover:text-signal" onClick={() => onDelete(entry)} aria-label={`Delete ${entry.subject_name}`}><Trash2 className="h-4 w-4" /></button>
    </div>}
  </li>
}

export default function TimetablePage() {
  const { user } = useAuth()
  const admin = user.role === 'admin'
  const [options, setOptions] = useState([])
  // Students start on "mine": their own uploaded timetable, or their class timetable when they have none.
  const [selected, setSelected] = useState(admin ? '' : 'mine')
  const [source, setSource] = useState(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [reminders, setRemindersState] = useState(remindersOn)
  const toggleReminders = async () => { await setReminders(!reminders); setRemindersState(!reminders) }
  const [day, setDay] = useState(todayName())
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [csvOpen, setCsvOpen] = useState(false)

  const queryParams = useMemo(() => {
    const [department, semester, section] = selected.split('|')
    return selected ? { department, semester: Number(semester), section, day } : { day }
  }, [selected, day])

  const load = useCallback(() => {
    setLoading(true); setError(null)
    const request = selected === 'mine'
      ? api.get('/api/timetable/mine', { params: { day } }).then((r) => { setSource(r.data.source); return r.data.rows })
      : api.get('/api/timetable', { params: queryParams }).then((r) => r.data)
    return request.then(setEntries)
      .catch((err) => setError(errorMessage(err))).finally(() => setLoading(false))
  }, [selected, day, queryParams])

  useEffect(() => { api.get('/api/timetable/options').then((r) => setOptions(r.data)).catch(() => {}) }, [])
  useEffect(() => { load() }, [load])

  const realToday = new Date().toLocaleDateString('en-US', { weekday: 'long' })
  const next = day === realToday ? nextClass(entries) : null
  const saved = () => { load() }
  const edit = (item) => { setEditing(item); setFormOpen(true) }
  const add = () => { setEditing(null); setFormOpen(true) }
  const useClassTimetable = async () => {
    if (!window.confirm('Delete your uploaded timetable and go back to the class timetable?')) return
    try { await api.delete('/api/timetable/mine'); load() } catch (err) { setError(errorMessage(err)) }
  }
  const remove = async (item) => {
    if (!window.confirm(`Delete ${item.subject_name} on ${item.day_of_week}?`)) return
    try { await api.delete(`/api/timetable/${item.id}`); setEntries((prev) => prev.filter((x) => x.id !== item.id)) }
    catch (err) { setError(errorMessage(err)) }
  }

  return <div>
    <PageHeader title={admin ? 'Timetable Management' : 'Class Timetable'} subtitle={admin ? 'Create, edit and bulk-upload class schedules' : `${user.department}, semester ${user.semester}${user.section}`}
      actions={!admin ? <button type="button" className={`btn ${reminders ? 'btn-primary' : 'btn-ghost'}`} onClick={toggleReminders} aria-pressed={reminders}>
        {reminders ? <Bell className="h-4 w-4" aria-hidden /> : <BellOff className="h-4 w-4" aria-hidden />} {reminders ? 'Class reminders on' : 'Remind me before class'}
      </button> : <><button className="btn btn-ghost" onClick={() => setCsvOpen(true)}><FileUp className="h-4 w-4" /> Upload CSV</button><button className="btn btn-primary" onClick={add}><Plus className="h-4 w-4" /> Add entry</button></>} />
    <ErrorBanner message={error} onClose={() => setError(null)} />
    <div className="mb-5 space-y-3">
      <select className="input w-auto max-w-full" value={selected} onChange={(e) => setSelected(e.target.value)} aria-label="Class">
        {admin ? <option value="">All classes</option> : <option value="mine">My timetable</option>}
        {options.map((o) => { const value = `${o.department}|${o.semester}|${o.section}`; return <option key={value} value={value}>{o.department}, sem {o.semester}{o.section}</option> })}
      </select>
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap" role="group" aria-label="Day">
        {DAYS.map((d) => <button type="button" key={d} className="tab shrink-0" aria-pressed={day === d} onClick={() => setDay(d)}>
          {d}{d === realToday && <span className="ml-1.5 text-xs font-normal">today</span>}
        </button>)}
      </div>
    </div>

    {selected === 'mine' && source && <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-ink-2">
      <p>{source === 'personal' ? 'Showing the timetable you uploaded. Only you can see it.' : `Showing the class timetable for ${user.department}, semester ${user.semester}${user.section}.`}</p>
      <div className="flex gap-2">
        {source === 'personal' && <button type="button" className="btn btn-ghost" onClick={useClassTimetable}>Use class timetable</button>}
        <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}><FileUp className="h-4 w-4" /> {source === 'personal' ? 'Replace my timetable' : 'Upload my timetable'}</button>
      </div>
    </div>}

    <section className="glass px-6 pb-2 sm:px-10">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-ink pt-6 pb-3">
        <h2 className="max-w-none font-serif text-2xl font-bold text-ink">{day}</h2>
        {!loading && entries.length > 0 && <p className="text-sm text-muted tabular-nums">
          {entries.length} {entries.length === 1 ? 'class' : 'classes'}, {formatTime(entries[0].start_time)} to {formatTime(entries.reduce((end, e) => (e.end_time > end ? e.end_time : end), entries[0].end_time))}
        </p>}
      </header>
      {loading ? <PageLoader /> : entries.length === 0 ? <p className="py-10 text-center text-muted">No classes on {day}. Pick another day{admin ? ' or class' : ''}.</p> : (
        <ul className="divide-y divide-rule">{entries.map((entry, i) => {
          const gap = i > 0 && selected ? minutes(entry.start_time) - minutes(entries[i - 1].end_time) : 0
          const mark = next?.today && next.row.id === entry.id ? (next.now ? 'In class now' : 'Next class') : null
          return [
            gap >= 15 && <li key={`gap-${entry.id}`} className={`${ROW} py-2 text-xs text-muted`}><span /><span>Break, {duration(gap)}</span></li>,
            <ClassRow key={entry.id} entry={entry} mark={mark} showClass={!selected} canManage={admin} onEdit={edit} onDelete={remove} />,
          ]
        })}</ul>
      )}
    </section>
    <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit timetable entry' : 'Add timetable entry'} wide>{formOpen && <EntryForm key={editing?.id || 'new'} item={editing} user={user} onClose={() => setFormOpen(false)} onSaved={saved} />}</Modal>
    <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload my timetable" wide>{uploadOpen && <MyTimetableUpload onClose={() => setUploadOpen(false)} onSaved={load} />}</Modal>
    <Modal open={csvOpen} onClose={() => setCsvOpen(false)} title="Bulk upload timetable" wide>{csvOpen && <CSVUpload onClose={() => setCsvOpen(false)} onDone={load} />}</Modal>
  </div>
}
