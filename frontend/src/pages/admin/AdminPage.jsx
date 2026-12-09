import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, Trash2, Users } from 'lucide-react'
import api, { errorMessage } from '../../api/client'
import { Avatar, ErrorBanner, PageHeader, PageLoader, RoleBadge } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { ROLES } from '../../lib/constants'
import { formatDateTime } from '../../lib/format'
import ReportsPanel from './ReportsPanel'

const roleOrder = ['student', 'security', 'cafe_manager', 'admin']

export default function AdminPage() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState([])
  const [stats, setStats] = useState({})
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [list, counts] = await Promise.all([
        api.get('/api/users', { params: { search: query.trim() || undefined, role: role || undefined, limit: 200 } }),
        api.get('/api/users/stats'),
      ])
      setUsers(list.data); setStats(counts.data)
    } catch (err) { setError(errorMessage(err)) } finally { setLoading(false) }
  }, [query, role])

  useEffect(() => {
    const timer = setTimeout(load, 250)
    return () => clearTimeout(timer)
  }, [load])

  const total = useMemo(() => Object.values(stats).reduce((a, b) => a + b, 0), [stats])
  const changeRole = async (account, newRole) => {
    if (newRole === account.role) return
    if (!window.confirm(`Change ${account.full_name}'s role to ${ROLES[newRole].label}?`)) return
    setBusyId(account.id)
    try {
      const res = await api.patch(`/api/users/${account.id}/role`, { role: newRole })
      setUsers((prev) => prev.map((u) => u.id === account.id ? res.data : u))
      const counts = (await api.get('/api/users/stats')).data; setStats(counts)
    } catch (err) { setError(errorMessage(err)) } finally { setBusyId(null) }
  }
  const setSociety = async (account) => {
    const name = window.prompt(`Society ${account.full_name} represents (leave empty to remove):`, account.society || '')
    if (name === null) return
    setBusyId(account.id)
    try {
      const res = await api.patch(`/api/users/${account.id}/society`, { society: name.trim() || null })
      setUsers((prev) => prev.map((u) => u.id === account.id ? res.data : u))
    } catch (err) { setError(errorMessage(err)) } finally { setBusyId(null) }
  }
  const toggleSosBlock = async (account) => {
    const blocked = !account.sos_blocked
    if (!window.confirm(blocked ? `Block ${account.full_name} from sending SOS alerts (spam)?` : `Allow ${account.full_name} to send SOS alerts again?`)) return
    setBusyId(account.id)
    try {
      const res = await api.patch(`/api/users/${account.id}/sos-block`, { blocked })
      setUsers((prev) => prev.map((u) => u.id === account.id ? res.data : u))
    } catch (err) { setError(errorMessage(err)) } finally { setBusyId(null) }
  }
  const remove = async (account) => {
    if (!window.confirm(`Permanently delete ${account.full_name} and their posts, comments and alerts?`)) return
    setBusyId(account.id)
    try {
      await api.delete(`/api/users/${account.id}`)
      setUsers((prev) => prev.filter((u) => u.id !== account.id))
      setStats((s) => ({ ...s, [account.role]: Math.max(0, (s[account.role] || 1) - 1) }))
    } catch (err) { setError(errorMessage(err)) } finally { setBusyId(null) }
  }

  return <div>
    <PageHeader title="Administration" subtitle="Manage campus users, roles and access" />
    <ErrorBanner message={error} onClose={() => setError(null)} />
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div className="glass p-4"><p className="text-sm text-muted">All users</p><p className="mt-1 text-[1.728rem] leading-none font-bold tabular-nums text-ink">{total}</p></div>
      {roleOrder.map((r) => <div key={r} className="glass p-4"><p className="text-sm text-muted">{ROLES[r].label}</p><p className="mt-1 text-[1.728rem] leading-none font-bold tabular-nums text-ink">{stats[r] || 0}</p></div>)}
    </div>
    <div className="glass mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_220px]">
      <label className="relative"><Search className="absolute top-2.5 left-3 h-4 w-4 text-muted" /><input className="input pl-9" placeholder="Search name, registration ID or email…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <select className="input" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{roleOrder.map((r) => <option key={r} value={r}>{ROLES[r].label}</option>)}</select>
    </div>

    {loading ? <PageLoader /> : users.length === 0 ? <div className="glass p-10 text-center text-muted"><Users className="mx-auto mb-2 h-9 w-9" />No matching users.</div> : (
      <div className="glass overflow-x-auto">
        <table className="w-full min-w-[850px] text-left text-sm">
          <thead className="border-b border-rule bg-paper-2 text-sm text-muted"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Class</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Society rep</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
          <tbody className="divide-y divide-rule">{users.map((account) => {
            const self = account.id === currentUser.id
            return <tr key={account.id} className="hover:bg-paper-2">
              <td className="px-4 py-3"><div className="flex items-center gap-3"><Avatar name={account.full_name} /><div><p className="font-medium text-ink">{account.full_name}</p><p className="text-xs text-muted">{account.reg_no}, {account.email}{account.phone ? `, ${account.phone}` : ''}</p></div></div></td>
              <td className="px-4 py-3 text-ink">{account.department}</td>
              <td className="px-4 py-3 text-muted">Sem {account.semester}{account.section}</td>
              <td className="px-4 py-3 text-muted">{formatDateTime(account.created_at)}</td>
              <td className="px-4 py-3">{self ? <RoleBadge role={account.role} /> : <select className="input min-w-36 py-1.5" value={account.role} disabled={busyId === account.id} onChange={(e) => changeRole(account, e.target.value)}>{roleOrder.map((r) => <option key={r} value={r}>{ROLES[r].label}</option>)}</select>}</td>
              <td className="px-4 py-3"><button type="button" className="rounded-sm text-sm text-accent underline-offset-4 hover:underline disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-focus" disabled={busyId === account.id} onClick={() => setSociety(account)}>{account.society || 'Make rep'}</button></td>
              <td className="px-4 py-3 text-right whitespace-nowrap"><button type="button" className={`mr-2 rounded-sm text-sm underline-offset-4 hover:underline disabled:opacity-30 ${account.sos_blocked ? 'font-semibold text-signal' : 'text-accent'}`} disabled={self || busyId === account.id} onClick={() => toggleSosBlock(account)}>{account.sos_blocked ? 'SOS blocked: unblock' : 'Block SOS'}</button><button className="rounded-lg p-2 text-muted hover:bg-signal-wash hover:text-signal disabled:opacity-30" disabled={self || busyId === account.id} onClick={() => remove(account)} title={self ? 'You cannot delete your own account' : 'Delete user'}><Trash2 className="h-4 w-4" /></button></td>
            </tr>
          })}</tbody>
        </table>
      </div>
    )}
    <ReportsPanel />
  </div>
}
