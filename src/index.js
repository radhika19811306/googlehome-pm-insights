'use strict';

require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { getTopPostSummaries } = require('./agent');

const port = process.env.PORT || 3000;

// Built React app is copied here by the Dockerfile (frontend/dist → /app/public)
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

// ─── Static file server (production) ──────────────────────────────────────

const MIME = {
  '.html':  'text/html; charset=utf-8',
  '.js':    'text/javascript',
  '.mjs':   'text/javascript',
  '.css':   'text/css',
  '.json':  'application/json',
  '.png':   'image/png',
  '.jpg':   'image/jpeg',
  '.jpeg':  'image/jpeg',
  '.svg':   'image/svg+xml',
  '.ico':   'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff':  'font/woff',
  '.ttf':   'font/ttf',
};

// Returns true if a file was served, false if nothing matched.
function serveStatic(pathname, res) {
  let target = path.resolve(PUBLIC_DIR, pathname.replace(/^\/+/, '') || 'index.html');

  // Path-traversal guard
  if (!target.startsWith(PUBLIC_DIR + path.sep) && target !== PUBLIC_DIR) {
    json(res, 403, { error: 'Forbidden' });
    return true;
  }

  // SPA fallback — unknown paths return index.html so React Router handles them
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(PUBLIC_DIR, 'index.html');
  }

  if (!fs.existsSync(target)) return false;

  const contentType = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(fs.readFileSync(target));
  return true;
}

// ─── Email HTML builder ────────────────────────────────────────────────────

function buildEmailHtml(posts, fetchedAt) {
  const timestamp = new Date(fetchedAt).toLocaleString('en-US', {
    dateStyle: 'full', timeStyle: 'short',
  });

  const postBlocks = posts.map((post, idx) => {
    const ratio = post.upvoteRatio != null
      ? `${Math.round(post.upvoteRatio * 100)}% upvoted`
      : '';
    const upvotes = (post.ups ?? post.score ?? 0).toLocaleString();
    const keyPointsHtml = (post.summary?.keyPoints ?? [])
      .map(p => `<li style="margin-bottom:9px;font-size:13px;color:#555;line-height:1.65">${p}</li>`)
      .join('');

    return `
    <div style="margin-bottom:32px;padding-bottom:32px;border-bottom:1px solid #eef0f3">
      <p style="margin:0 0 4px;font-size:11px;color:#aaa;text-transform:uppercase;letter-spacing:.5px">Post ${idx + 1}</p>
      <h2 style="font-size:15px;font-weight:700;margin:0 0 10px;line-height:1.4">
        <a href="${post.permalink}" style="color:#1a1a2e;text-decoration:none">${post.title}</a>
      </h2>
      <div style="font-size:12px;color:#999;margin-bottom:16px">
        <strong style="color:#555">${upvotes}</strong> upvotes
        ${ratio ? `&nbsp;·&nbsp;<strong style="color:#555">${ratio}</strong>` : ''}
        &nbsp;·&nbsp;<strong style="color:#555">${post.numComments}</strong> comments
        &nbsp;·&nbsp;<a href="${post.permalink}" style="color:#4285f4;text-decoration:none;font-weight:500">View on Reddit →</a>
      </div>
      <blockquote style="border-left:3px solid #4285f4;margin:0 0 16px;padding:10px 14px;background:#f8f9fc;color:#444;font-size:14px;line-height:1.65;border-radius:0 4px 4px 0">
        ${post.summary?.opening ?? ''}
      </blockquote>
      <ol style="padding-left:20px;margin:0">${keyPointsHtml}</ol>
    </div>`;
  }).join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <div style="max-width:680px;margin:32px auto;border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08)">
    <div style="background:#4285f4;padding:22px 28px">
      <h1 style="margin:0;font-size:19px;font-weight:700;color:#fff">Google Home — r/googlehome Weekly Insights</h1>
      <p style="margin:6px 0 0;font-size:12px;color:rgba(255,255,255,.8)">Top user pain points · Last 7 days · Powered by Claude AI</p>
    </div>
    <div style="background:#fff;padding:28px">
      <p style="color:#bbb;font-size:11px;margin:0 0 28px">Generated: ${timestamp}</p>
      ${postBlocks}
      <p style="font-size:11px;color:#ccc;margin:0;padding-top:16px">
        This digest was generated automatically from r/googlehome top posts.
      </p>
    </div>
  </div>
</body>
</html>`;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

// ─── Server ────────────────────────────────────────────────────────────────

const hasPublic = fs.existsSync(PUBLIC_DIR);

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url, `http://localhost:${port}`);

  // GET /api/summaries
  if (req.method === 'GET' && url.pathname === '/api/summaries') {
    const limit = Math.min(parseInt(url.searchParams.get('limit') || '5', 10), 10);
    try {
      console.log(`[agent] Fetching top ${limit} posts from r/googlehome...`);
      const data = await getTopPostSummaries(limit);
      json(res, 200, { data, fetchedAt: new Date().toISOString() });
    } catch (err) {
      console.error('[agent] Error:', err.message);
      json(res, 500, { error: err.message });
    }
    return;
  }

  // POST /api/send-email
  if (req.method === 'POST' && url.pathname === '/api/send-email') {
    try {
      const { posts, fetchedAt } = await parseBody(req);
      const to = 'radhika.advani@gmail.com';
      if (!posts?.length) throw new Error('No summaries to send');
      if (!process.env.EMAIL_FROM || !process.env.EMAIL_PASSWORD) {
        throw new Error('EMAIL_FROM and EMAIL_PASSWORD must be set');
      }

      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.EMAIL_FROM, pass: process.env.EMAIL_PASSWORD },
      });

      const dateLabel = new Date(fetchedAt).toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
      });

      await transporter.sendMail({
        from: `"Google Home PM Insights" <${process.env.EMAIL_FROM}>`,
        to,
        subject: `r/googlehome Insights — ${dateLabel}`,
        html: buildEmailHtml(posts, fetchedAt),
      });

      console.log(`[email] Sent summary to ${to}`);
      json(res, 200, { ok: true });
    } catch (err) {
      console.error('[email] Error:', err.message);
      json(res, 500, { error: err.message });
    }
    return;
  }

  // In production serve the React SPA for all other GET requests
  if (req.method === 'GET' && hasPublic) {
    if (serveStatic(url.pathname, res)) return;
  }

  // Dev health check (only reached when public/ doesn't exist)
  if (req.method === 'GET' && url.pathname === '/') {
    json(res, 200, {
      service: 'Google Home Reddit Summarization Agent',
      endpoints: {
        summaries: 'GET /api/summaries?limit=5',
        sendEmail: 'POST /api/send-email',
      },
    });
    return;
  }

  json(res, 404, { error: `No route for ${req.method} ${url.pathname}` });
});

server.listen(port, () => {
  console.log(`Server listening on port ${port} (${hasPublic ? 'production' : 'development'})`);
  if (!hasPublic) {
    console.log(`  GET  /api/summaries?limit=5`);
    console.log(`  POST /api/send-email`);
  }
});
