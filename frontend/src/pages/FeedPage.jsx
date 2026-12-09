import { useCallback, useEffect, useRef, useState } from 'react'
import api, { errorMessage } from '../api/client'
import CreatePost from '../components/CreatePost'
import PostCard from '../components/PostCard'
import { EmptyState, ErrorBanner, PageHeader, PageLoader, Spinner } from '../components/ui'

const PAGE_SIZE = 10
const FEED_POLL_MS = 5000

function samePosts(a, b) {
  if (a.length !== b.length) return false
  return a.every(
    (p, i) =>
      p.id === b[i].id &&
      p.likes_count === b[i].likes_count &&
      p.comments_count === b[i].comments_count &&
      p.liked_by_me === b[i].liked_by_me,
  )
}
const TABS = [
  { key: '', label: 'All' },
  { key: 'lost_and_found', label: 'Lost & Found' },
  { key: 'study_help', label: 'Study Help' },
  { key: 'general', label: 'General' },
  { key: 'announcement', label: 'Announcements' },
]

export default function FeedPage() {
  const [category, setCategory] = useState('')
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState(null)
  const countRef = useRef(PAGE_SIZE)
  countRef.current = posts.length

  const fetchPage = useCallback(
    (before, limit = PAGE_SIZE) =>
      api.get('/api/posts', { params: { category: category || undefined, before, limit } }).then((r) => r.data),
    [category],
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchPage()
      .then((data) => {
        if (cancelled) return
        setPosts(data)
        setHasMore(data.length === PAGE_SIZE)
      })
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [fetchPage])

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    const syncLatest = async () => {
      if (cancelled || inFlight || document.hidden) return
      inFlight = true
      try {
        const limit = Math.min(100, Math.max(PAGE_SIZE, countRef.current))
        const fresh = await fetchPage(undefined, limit)
        if (cancelled) return
        setPosts((prev) => {
          const next =
            prev.length <= limit
              ? fresh
              : [...fresh, ...prev.slice(limit).filter((p) => !new Set(fresh.map((x) => x.id)).has(p.id))]
          return samePosts(prev, next) ? prev : next
        })
      } catch {
        /* ignore transient background refresh errors */
      } finally {
        inFlight = false
      }
    }

    const timer = setInterval(syncLatest, FEED_POLL_MS)
    const onVisible = () => {
      if (!document.hidden) syncLatest()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', syncLatest)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', syncLatest)
    }
  }, [fetchPage])

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const data = await fetchPage(posts.at(-1)?.created_at)
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        return [...prev, ...data.filter((p) => !seen.has(p.id))]
      })
      setHasMore(data.length === PAGE_SIZE)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoadingMore(false)
    }
  }

  const created = (post) => {
    if (!category || category === post.category) setPosts((prev) => [post, ...prev])
  }
  const changed = (post) => setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)))
  const deleted = (id) => setPosts((prev) => prev.filter((p) => p.id !== id))

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Campus Feed" subtitle="Lost & found, study help and campus updates" />
      <CreatePost onCreated={created} />

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button type="button" key={t.key} onClick={() => setCategory(t.key)} aria-pressed={category === t.key} className="tab">
            {t.label}
          </button>
        ))}
      </div>

      <ErrorBanner message={error} onClose={() => setError(null)} />
      {loading ? <PageLoader /> : posts.length === 0 ? (
        <EmptyState title="No posts yet">Be the first to post in this category.</EmptyState>
      ) : (
        <div className="space-y-4">
          {posts.map((p) => <PostCard key={p.id} post={p} onChange={changed} onDelete={deleted} />)}
          {hasMore && (
            <button className="btn btn-ghost w-full" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? <Spinner className="h-4 w-4" /> : null} Load more
            </button>
          )}
        </div>
      )}
    </div>
  )
}
