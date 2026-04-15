import React, { useEffect, useState } from 'react'
import { saveSummaryBatch, getLatestSummaryBatch } from './firestoreService'

// ─── Styles ───────────────────────────────────────────────────────────────

const s = {
  page: { fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif', background: '#f4f6f9', minHeight: '100vh', color: '#1a1a2e' },
  header: { background: '#fff', borderBottom: '1px solid #e2e6ea', padding: '16px 32px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', position: 'sticky', top: 0, zIndex: 10 },
  headerLeft: { flex: 1, minWidth: 220 },
  headerTitle: { margin: 0, fontSize: 17, fontWeight: 700 },
  headerSub: { margin: '3px 0 0', fontSize: 11, color: '#999' },
  headerRight: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  emailInput: { border: '1px solid #d0d5dd', borderRadius: 7, padding: '7px 12px', fontSize: 13, width: 220, outline: 'none', color: '#1a1a2e' },
  btnPrimary: { background: '#4285f4', color: '#fff', border: 'none', borderRadius: 7, padding: '8px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' },
  btnSecondary: { background: '#f0f4ff', color: '#4285f4', border: '1px solid #c5d5fb', borderRadius: 7, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' },
  content: { maxWidth: 820, margin: '0 auto', padding: '28px 20px' },
  meta: { fontSize: 11, color: '#aaa', margin: '0 0 20px' },
  toast: (ok) => ({ background: ok ? '#f0fdf4' : '#fff3f3', border: `1px solid ${ok ? '#86efac' : '#fca5a5'}`, color: ok ? '#166534' : '#b91c1c', borderRadius: 8, padding: '10px 16px', marginBottom: 20, fontSize: 13 }),
  emptyState: { textAlign: 'center', color: '#999', padding: '80px 0' },
  emptyTitle: { fontSize: 15, margin: '0 0 6px', fontWeight: 600 },
  emptyHint: { fontSize: 12, margin: 0 },
  card: { background: '#fff', border: '1px solid #e2e6ea', borderRadius: 12, padding: '22px 26px', marginBottom: 18, boxShadow: '0 1px 5px rgba(0,0,0,.04)' },
  cardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, gap: 14 },
  postTitle: { fontSize: 15, fontWeight: 700, color: '#1a1a2e', textDecoration: 'none', flex: 1, lineHeight: 1.45 },
  stats: { display: 'flex', gap: 10, flexShrink: 0, fontSize: 12, color: '#999', whiteSpace: 'nowrap', marginTop: 2, flexDirection: 'column', alignItems: 'flex-end' },
  statItem: { display: 'flex', gap: 4, alignItems: 'center' },
  opening: { fontSize: 14, lineHeight: 1.65, color: '#444', margin: '0 0 16px', paddingLeft: 14, borderLeft: '3px solid #4285f4' },
  keyPoints: { listStyle: 'none', margin: 0, padding: 0 },
  keyPointItem: { display: 'flex', gap: 10, marginBottom: 9 },
  bullet: { flexShrink: 0, width: 21, height: 21, background: '#e8f0fe', color: '#4285f4', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, marginTop: 2 },
  keyPointText: { fontSize: 13, lineHeight: 1.6, color: '#555', margin: 0 },
  cardFooter: { marginTop: 16, paddingTop: 12, borderTop: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  cardDate: { fontSize: 11, color: '#bbb' },
  cardLink: { fontSize: 11, color: '#4285f4', textDecoration: 'none', fontWeight: 500 },
}

// ─── SummaryCard ──────────────────────────────────────────────────────────

function SummaryCard({ post }) {
  const date = new Date(post.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const ratio = post.upvoteRatio != null ? `${Math.round(post.upvoteRatio * 100)}% upvoted` : null
  const upvotes = (post.ups ?? post.score ?? 0).toLocaleString()

  return (
    <div style={s.card}>
      <div style={s.cardHeader}>
        <a href={post.permalink} target="_blank" rel="noopener noreferrer" style={s.postTitle}>
          {post.title}
        </a>
        <div style={s.stats}>
          <span style={s.statItem}><strong>{upvotes}</strong>&nbsp;upvotes</span>
          {ratio && <span style={{ ...s.statItem, color: '#6b7280' }}>{ratio}</span>}
          <span style={s.statItem}><strong>{post.numComments}</strong>&nbsp;comments</span>
        </div>
      </div>

      {post.summary && (
        <>
          <p style={s.opening}>{post.summary.opening}</p>
          <ul style={s.keyPoints}>
            {post.summary.keyPoints.map((pt, i) => (
              <li key={i} style={s.keyPointItem}>
                <span style={s.bullet}>{i + 1}</span>
                <p style={s.keyPointText}>{pt}</p>
              </li>
            ))}
          </ul>
        </>
      )}

      <div style={s.cardFooter}>
        <span style={s.cardDate}>{date}</span>
        <a href={post.permalink} target="_blank" rel="noopener noreferrer" style={s.cardLink}>
          View thread on Reddit →
        </a>
      </div>
    </div>
  )
}

// ─── App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [summaries, setSummaries] = useState([])
  const [fetchedAt, setFetchedAt] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [fromCache, setFromCache] = useState(false)

  const [emailStatus, setEmailStatus] = useState(null) // null | 'sending' | { ok, msg }

  function isSameDay(date) {
    const today = new Date()
    return (
      date.getFullYear() === today.getFullYear() &&
      date.getMonth()    === today.getMonth()    &&
      date.getDate()     === today.getDate()
    )
  }

  async function load(forceRefresh = false) {
    setLoading(true)
    setLoadError(null)
    setEmailStatus(null)
    setFromCache(false)

    try {
      // ── Check Firestore cache unless user explicitly refreshed ───────────
      if (!forceRefresh) {
        try {
          const cached = await getLatestSummaryBatch()
          if (cached) {
            // fetchedAt is stored as a Firestore Timestamp — call .toDate() if available
            const cachedDate = cached.fetchedAt?.toDate?.() ?? new Date(cached.fetchedAt)
            if (isSameDay(cachedDate)) {
              setSummaries(cached.posts)
              setFetchedAt(cachedDate.toISOString())
              setFromCache(true)
              setLoading(false)
              return  // skip Reddit + Claude entirely
            }
          }
        } catch (err) {
          // Firebase may not be configured yet — fall through to fresh fetch
          console.warn('[firestore] Cache check skipped:', err.message)
        }
      }

      // ── Fresh fetch from Reddit + Claude ─────────────────────────────────
      const res = await fetch('/api/summaries?limit=5')
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || `Server error ${res.status}`)
      }
      const json = await res.json()
      setSummaries(json.data)
      setFetchedAt(json.fetchedAt)

      // Save to Firestore (non-blocking)
      saveSummaryBatch(json.data, json.fetchedAt).catch(err =>
        console.warn('[firestore] Save skipped:', err.message)
      )

      // Auto-email the report to radhika.advani@gmail.com
      setEmailStatus('sending')
      const emailRes = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ posts: json.data, fetchedAt: json.fetchedAt }),
      })
      const emailBody = await emailRes.json()
      if (!emailRes.ok) throw new Error(emailBody.error || `Email error ${emailRes.status}`)
      setEmailStatus({ ok: true, msg: 'Report emailed to radhika.advani@gmail.com' })
    } catch (err) {
      setLoadError(err.message)
      setEmailStatus(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  return (
    <div style={s.page}>
      {/* ── Header ── */}
      <header style={s.header}>
        <div style={s.headerLeft}>
          <h1 style={s.headerTitle}>Google Home — r/googlehome Weekly Insights</h1>
          <p style={s.headerSub}>Top user pain points · Last 7 days · Summarized by Claude AI</p>
        </div>

        <div style={s.headerRight}>
          <button
            style={{ ...s.btnPrimary, opacity: loading ? 0.6 : 1, cursor: loading ? 'not-allowed' : 'pointer' }}
            onClick={() => load(true)}
            disabled={loading}
          >
            {loading ? 'Analyzing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {/* ── Content ── */}
      <main style={s.content}>
        {fetchedAt && !loading && (
          <p style={s.meta}>
            {fromCache ? 'Loaded from cache' : 'Freshly generated'}{' · '}
            {new Date(fetchedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
            {!fromCache && ' · Saved to Firestore'}
          </p>
        )}

        {loadError && <div style={s.toast(false)}>{loadError}</div>}

        {emailStatus && emailStatus !== 'sending' && (
          <div style={s.toast(emailStatus.ok)}>{emailStatus.msg}</div>
        )}

        {loading && summaries.length === 0 && (
          <div style={s.emptyState}>
            <p style={s.emptyTitle}>Analyzing r/googlehome with Claude AI…</p>
            <p style={s.emptyHint}>Fetching top posts and comments — typically 20–40 seconds</p>
          </div>
        )}

        {summaries.map(post => <SummaryCard key={post.id} post={post} />)}
      </main>
    </div>
  )
}
