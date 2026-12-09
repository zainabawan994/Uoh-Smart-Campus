import { useEffect, useRef, useState } from 'react'
import { Heart, MessageCircle, Trash2 } from 'lucide-react'
import api, { errorMessage, mediaUrl } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { POST_CATEGORIES } from '../lib/constants'
import { departmentColor, formatDateTime, timeAgo } from '../lib/format'
import CommentThread from './CommentThread'
import { Avatar, Spinner } from './ui'

const COMMENTS_POLL_MS = 4000

function sameComments(a, b) {
  if (!a || !b || a.length !== b.length) return false
  return a.every((c, i) => c.id === b[i].id && c.comment_text === b[i].comment_text)
}

export default function PostCard({ post, onChange, onDelete }) {
  const { user } = useAuth()
  const [showComments, setShowComments] = useState(false)
  const [comments, setComments] = useState(null) // fetched when the thread is opened and refreshed while open
  const [commentsError, setCommentsError] = useState(null)
  const [liking, setLiking] = useState(false)
  const postRef = useRef(post)
  postRef.current = post
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const category = POST_CATEGORIES[post.category]
  const canDelete = post.user.id === user.id || user.role === 'admin'

  const toggleLike = async () => {
    if (liking) return
    setLiking(true)
    // Optimistic update, then reconcile with the server's count.
    const before = post
    onChange({ ...post, liked_by_me: !post.liked_by_me, likes_count: post.likes_count + (post.liked_by_me ? -1 : 1) })
    try {
      const res = await api.post(`/api/posts/${post.id}/like`)
      onChange({ ...before, liked_by_me: res.data.liked, likes_count: res.data.likes_count })
    } catch {
      onChange(before)
    } finally {
      setLiking(false)
    }
  }

  useEffect(() => {
    if (!showComments) return
    let cancelled = false
    let inFlight = false

    const loadComments = async (initial) => {
      if (cancelled || inFlight || (!initial && document.hidden)) return
      inFlight = true
      if (initial) setCommentsError(null)
      try {
        const res = await api.get(`/api/posts/${post.id}/comments`)
        if (cancelled) return
        const fresh = res.data
        setComments((prev) => (sameComments(prev, fresh) ? prev : fresh))
        if (fresh.length !== postRef.current.comments_count) {
          onChangeRef.current({ ...postRef.current, comments_count: fresh.length })
        }
      } catch (err) {
        if (!cancelled && initial) setCommentsError(errorMessage(err))
      } finally {
        inFlight = false
      }
    }

    loadComments(true)
    const timer = setInterval(() => loadComments(false), COMMENTS_POLL_MS)
    const onVisible = () => {
      if (!document.hidden) loadComments(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [showComments, post.id])

  const commentsChanged = (next) => {
    onChange({ ...post, comments_count: post.comments_count + next.length - comments.length })
    setComments(next)
  }

  const remove = async () => {
    if (!window.confirm('Delete this post?')) return
    try {
      await api.delete(`/api/posts/${post.id}`)
      onDelete(post.id)
    } catch (err) {
      window.alert(errorMessage(err))
    }
  }

  return (
    <article className={`glass p-5 ${post.category === 'announcement' ? 'border-rule' : ''}`}>
      <header className="flex items-start gap-3">
        <Avatar name={post.user.full_name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{post.user.full_name}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] ${departmentColor(post.user.department)}`}>{post.user.department}</span>
          </div>
          <p className="text-xs text-muted" title={formatDateTime(post.created_at)}>
            {post.user.reg_no}, {timeAgo(post.created_at)}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${category.className}`}>{category.label}</span>
        {canDelete && (
          <button onClick={remove} className="rounded-lg p-1.5 text-muted hover:bg-signal-wash hover:text-signal" aria-label="Delete post">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </header>

      <div className="mt-3">
        {post.title && <h3 className="mb-1 text-lg font-semibold text-ink">{post.title}</h3>}
        <p className="break-words whitespace-pre-wrap text-ink">{post.content}</p>
        {post.image_url && (
          <img src={mediaUrl(post.image_url)} alt={post.title || 'Post image'} loading="lazy"
            className="mt-3 max-h-[480px] w-full rounded-xl border border-rule object-cover" />
        )}
      </div>

      <footer className="mt-4 flex items-center gap-2">
        <button onClick={toggleLike} aria-pressed={post.liked_by_me}
          className={`btn px-3 py-1.5 ${post.liked_by_me ? 'bg-signal-wash text-signal' : 'btn-ghost'}`}>
          <Heart className={`h-4 w-4 ${post.liked_by_me ? 'fill-current' : ''}`} /> {post.likes_count}
        </button>
        <button onClick={() => setShowComments((s) => !s)} className="btn btn-ghost px-3 py-1.5">
          <MessageCircle className="h-4 w-4" /> {post.comments_count} {post.comments_count === 1 ? 'comment' : 'comments'}
        </button>
      </footer>

      {showComments && (
        <div className="mt-3">
          {comments ? <CommentThread postId={post.id} comments={comments} onChange={commentsChanged} />
            : commentsError ? <p className="text-sm text-signal">{commentsError}</p>
            : <Spinner className="h-4 w-4" />}
        </div>
      )}
    </article>
  )
}
