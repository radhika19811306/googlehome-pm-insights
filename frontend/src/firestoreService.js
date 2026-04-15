import { collection, addDoc, getDocs, query, orderBy, serverTimestamp, limit } from 'firebase/firestore'
import { db } from './firebase'

export async function addMessage(text) {
  const docRef = await addDoc(collection(db, 'messages'), {
    text,
    createdAt: Date.now(),
  })
  return docRef.id
}

export async function getMessages() {
  const q = query(collection(db, 'messages'), orderBy('createdAt', 'desc'))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

// Returns the most recently saved batch, or null if none exists.
export async function getLatestSummaryBatch() {
  const q = query(
    collection(db, 'summaryBatches'),
    orderBy('fetchedAt', 'desc'),
    limit(1)
  )
  const snap = await getDocs(q)
  if (snap.empty) return null
  return snap.docs[0].data()
}

// Saves a full batch of AI-generated summaries from one Refresh cycle.
// Collection: summaryBatches / doc: auto-ID
export async function saveSummaryBatch(posts, fetchedAt) {
  const docRef = await addDoc(collection(db, 'summaryBatches'), {
    fetchedAt: new Date(fetchedAt),
    savedAt: serverTimestamp(),
    postCount: posts.length,
    posts: posts.map(p => ({
      id: p.id,
      title: p.title,
      permalink: p.permalink,
      score: p.score ?? 0,
      ups: p.ups ?? p.score ?? 0,
      upvoteRatio: p.upvoteRatio ?? null,
      numComments: p.numComments ?? 0,
      createdAt: p.createdAt,
      summary: p.summary ?? null,
    })),
  })
  return docRef.id
}
