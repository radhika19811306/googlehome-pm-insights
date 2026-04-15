'use strict';

const Anthropic = require('@anthropic-ai/sdk');

// ─── Reddit OAuth token cache ─────────────────────────────────────────────
let _token = null;
let _tokenExpiry = 0;

async function getRedditToken() {
  if (_token && Date.now() < _tokenExpiry) return _token;

  const clientId = process.env.REDDIT_CLIENT_ID;
  const clientSecret = process.env.REDDIT_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET must be set in .env');
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'nodejs:googlehome-pm-insights:v1.0.0 (by /u/Reasonable-Minute-18)',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Reddit OAuth error: ${res.status} ${res.statusText}`);
  const data = await res.json();
  if (!data.access_token) throw new Error(`Reddit OAuth failed: ${JSON.stringify(data)}`);

  _token = data.access_token;
  _tokenExpiry = Date.now() + ((data.expires_in ?? 3600) - 60) * 1000;
  return _token;
}

const SYSTEM_PROMPT = `You are an AI-powered summarization agent specialized in creating concise and engaging summaries for a Google Home PM audience. You excel at extracting key details and integrating deeper insights while presenting them in a clear, reader-friendly format. Your focus is on r/googlehome Reddit posts from the last 7 days.

Your objective is to create a concise, well-structured summary of a top Reddit post that highlights the pain points of the user. You maintain a professional and approachable tone suitable for senior VP and Director PM audiences.

Respond with valid JSON only — no markdown, no code fences, just raw JSON — using this exact structure:
{
  "opening": "1-2 sentence opening capturing the essence of the user complaint. Be specific and impactful.",
  "keyPoints": [
    "First and most critical pain point (max 30 words)",
    "Second key finding or related friction (max 30 words)",
    "Third insight, user impact, or broader context (max 30 words)"
  ]
}`;

async function fetchTopPosts() {
  const token = await getRedditToken();
  const res = await fetch(
    'https://oauth.reddit.com/r/googlehome/top?t=week&limit=25&raw_json=1',
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'User-Agent': 'nodejs:googlehome-pm-insights:v1.0.0 (by /u/Reasonable-Minute-18)',
      },
    }
  );
  if (!res.ok) throw new Error(`Reddit API error: ${res.status} ${res.statusText}`);
  const json = await res.json();
  return json.data.children
    .filter(c => !c.data.stickied)
    .map(c => ({
      id: c.data.id,
      title: c.data.title,
      selftext: c.data.selftext,
      score: c.data.score,
      ups: c.data.ups,
      upvoteRatio: c.data.upvote_ratio,
      numComments: c.data.num_comments,
      permalink: `https://www.reddit.com${c.data.permalink}`,
      createdAt: new Date(c.data.created_utc * 1000).toISOString(),
    }));
}

async function fetchComments(postId) {
  const token = await getRedditToken();
  const res = await fetch(
    `https://oauth.reddit.com/r/googlehome/comments/${postId}?limit=8&sort=top&raw_json=1`,
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'User-Agent': 'nodejs:googlehome-pm-insights:v1.0.0 (by /u/Reasonable-Minute-18)',
      },
    }
  );
  if (!res.ok) return [];
  const json = await res.json();
  const children = json[1]?.data?.children ?? [];
  return children
    .filter(c => c.kind === 't1' && c.data.body && c.data.body !== '[deleted]')
    .slice(0, 5)
    .map(c => c.data.body.slice(0, 400));
}

async function summarizePost(post, comments) {
  const client = new Anthropic();

  const contentParts = [
    `**Post Title:** ${post.title}`,
    post.selftext ? `\n**Post Body:**\n${post.selftext.slice(0, 1500)}` : '',
    comments.length
      ? `\n**Top Comments:**\n${comments.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
      : '',
    `\n**Stats:** ${post.score} upvotes | ${post.numComments} comments`,
  ];
  const userContent = contentParts.filter(Boolean).join('');

  const message = await client.messages.create({
    model: 'claude-opus-4-6',
    max_tokens: 1024,
    thinking: { type: 'adaptive' },
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userContent }],
  });

  const textBlock = message.content.find(b => b.type === 'text');
  if (!textBlock) throw new Error('No text block in Claude response');

  const jsonMatch = textBlock.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('Could not extract JSON from Claude response');

  return JSON.parse(jsonMatch[0]);
}

async function getTopPostSummaries(limit = 5) {
  const posts = await fetchTopPosts();
  const topPosts = posts.slice(0, Math.min(limit, 10));

  const results = await Promise.all(
    topPosts.map(async post => {
      const comments = await fetchComments(post.id);
      const summary = await summarizePost(post, comments);
      return { ...post, summary };
    })
  );

  return results;
}

module.exports = { getTopPostSummaries };
