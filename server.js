'use strict';
// Secret Santa — zero-dependency Node server (Node 18+).
// Privacy rule: the draw result (`assign`) lives only on the server. Host endpoints never return it,
// except one pair at a time after the host presses "Reveal day".
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const PUBLIC = path.join(__dirname, 'public');

// ---------- storage ----------
// Supabase (when SUPABASE_SERVICE_KEY is set) or a local JSON file (fallback for quick local trials).
// The service key stays on the server only; the browser never talks to Supabase.
const SB_URL = (process.env.SUPABASE_URL || 'https://qphaharzofprnjrnvafw.supabase.co').replace(/\/$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
async function sb(method, q, body, prefer) {
  const r = await fetch(`${SB_URL}/rest/v1/${q}`, {
    method, signal: AbortSignal.timeout(15000),
    headers: { apikey: SB_KEY, ...(SB_KEY.startsWith('eyJ') ? { authorization: 'Bearer ' + SB_KEY } : {}), 'content-type': 'application/json', ...(prefer ? { prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) { const body = (await r.text()).slice(0, 200); console.error('Supabase error', r.status, body); throw new Error(`supabase ${r.status}: ${body}`); }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const enc = encodeURIComponent;
let store;
if (SB_KEY) {
  store = {
    kind: 'Supabase',
    async getEvent(id) { const r = await sb('GET', `events?id=eq.${enc(id)}&select=data`); return (r[0] && r[0].data) || null; },
    async putEvent(ev) { await sb('POST', 'events?on_conflict=id', [{ id: ev.id, data: ev, updated_at: new Date().toISOString() }], 'resolution=merge-duplicates'); },
    async eventIdForToken(t) { const r = await sb('GET', `tokens?token=eq.${enc(t)}&select=event_id`); return (r[0] && r[0].event_id) || null; },
    async putTokens(ev) { await sb('POST', 'tokens?on_conflict=token', ev.participants.map((p) => ({ token: p.token, event_id: ev.id })), 'resolution=merge-duplicates'); },
  };
} else if (process.env.VERCEL) {
  throw new Error('Set SUPABASE_SERVICE_KEY in Vercel Environment Variables: serverless has no permanent disk.');
} else {
  let db = { events: {}, tokens: {} };
  try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { /* fresh start */ }
  const flush = () => { const tmp = DATA_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, DATA_FILE); };
  store = {
    kind: 'local file (data.json)',
    async getEvent(id) { return db.events[id] || null; },
    async putEvent(ev) { db.events[ev.id] = ev; flush(); },
    async eventIdForToken(t) { return db.tokens[t] || null; },
    async putTokens(ev) { for (const p of ev.participants) db.tokens[p.token] = ev.id; flush(); },
  };
}
const rid = (n = 9) => crypto.randomBytes(n).toString('base64url');

// ---------- helpers ----------
class HttpError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };

async function hostEvent(req, id) {
  const ev = await store.getEvent(id);
  if (!ev || !same(req.headers['x-host-key'] || '', ev.hostKey)) throw new HttpError(403, 'That host link does not look right.');
  return ev;
}
async function personByToken(token) {
  const id = await store.eventIdForToken(token);
  const ev = id && await store.getEvent(id);
  const p = ev && ev.participants.find((x) => x.token === token);
  if (!p) throw new HttpError(404, 'This secret link does not match any gift. Check with your host!');
  return { ev, p };
}
const santaOf = (ev, pid) => Object.keys(ev.assign || {}).find((g) => ev.assign[g] === pid);

// ---------- setup validation ----------
function readSetup(body) {
  const name = clean(body.name, 60);
  const budget = Math.round(Number(body.budget));
  const date = clean(body.date, 20);
  if (!name) throw new HttpError(400, 'Give your event a name.');
  if (!(budget >= 1 && budget <= 10000000)) throw new HttpError(400, 'Enter a gift budget in rupees.');
  const names = [];
  for (const n of Array.isArray(body.names) ? body.names : []) {
    const c = clean(n, 40);
    if (c && !names.some((x) => x.toLowerCase() === c.toLowerCase())) names.push(c);
  }
  if (names.length < 2) throw new HttpError(400, 'Add at least two different names.');
  if (names.length > 60) throw new HttpError(400, 'That is a big party! Keep it to 60 people or fewer.');
  const blocks = [];
  for (const b of Array.isArray(body.blocks) ? body.blocks : []) {
    const [i, j] = (Array.isArray(b) ? b : []).map(Number);
    if (Number.isInteger(i) && Number.isInteger(j) && i !== j && names[i] && names[j]) blocks.push([i, j]);
  }
  return { name, budget, date, names, blocks };
}
function applySetup(ev, s) {
  ev.name = s.name; ev.budget = s.budget; ev.date = s.date;
  ev.participants = s.names.map((n) => { const p = { id: rid(5), token: rid(12), name: n, wishlist: [], opened: false }; return p; });
  ev.blocks = s.blocks.map(([i, j]) => [ev.participants[i].id, ev.participants[j].id]);
}

// ---------- the draw ----------
function runDraw(ev) {
  const ps = ev.participants;
  const blocked = new Set();
  for (const [a, b] of ev.blocks) { blocked.add(a + '|' + b); blocked.add(b + '|' + a); }
  const n = ps.length;
  const options = ps.map((g, i) => shuffle(ps.map((_, j) => j).filter((j) => j !== i && !blocked.has(g.id + '|' + ps[j].id))));

  const stuck = options.findIndex((o) => o.length === 0);
  if (stuck >= 0) {
    throw new HttpError(422, `${ps[stuck].name} is blocked from drawing everyone else, so there is nobody left for them to gift to. Remove one of ${ps[stuck].name}'s blocked pairs and try again.`);
  }

  // bipartite matching (Kuhn), randomised order
  const recvOwner = new Array(n).fill(-1);
  const tryGive = (g, seen) => {
    for (const r of options[g]) {
      if (seen[r]) continue;
      seen[r] = true;
      if (recvOwner[r] < 0 || tryGive(recvOwner[r], seen)) { recvOwner[r] = g; return true; }
    }
    return false;
  };
  let failedGiver = -1;
  for (const g of shuffle([...Array(n).keys()])) {
    if (!tryGive(g, new Array(n).fill(false))) { failedGiver = g; break; }
  }
  if (failedGiver >= 0) {
    // Hall violator: alternating-path reachability from the unmatched giver
    const S = new Set([failedGiver]); const T = new Set(); const queue = [failedGiver];
    while (queue.length) {
      const g = queue.pop();
      for (const r of options[g]) {
        if (T.has(r)) continue;
        T.add(r);
        const o = recvOwner[r];
        if (o >= 0 && !S.has(o)) { S.add(o); queue.push(o); }
      }
    }
    const list = (set) => [...set].map((i) => ps[i].name).join(', ');
    throw new HttpError(422, `${S.size} people (${list(S)}) can only gift to ${T.size} people (${list(T)}) because of the blocked pairs, so someone would be left out. Please remove one of the blocked pairs involving these people and try again.`);
  }
  const assign = {};
  recvOwner.forEach((g, r) => { assign[ps[g].id] = ps[r].id; });
  return assign;
}

// ---------- AI ----------
async function askAI(system, user, maxTokens = 400) {
  const oaBase = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL; // Replit AI Integrations (OpenAI-compatible)
  const oaKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const anKey = process.env.ANTHROPIC_API_KEY;
  const ctl = AbortSignal.timeout(20000);
  if (oaBase && oaKey) {
    const r = await fetch(oaBase.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', signal: ctl,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + oaKey },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'gpt-4o-mini', max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!r.ok) throw new Error('ai ' + r.status);
    return (await r.json()).choices[0].message.content.trim();
  }
  if (anKey) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl,
      headers: { 'content-type': 'application/json', 'x-api-key': anKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    });
    if (!r.ok) throw new Error('ai ' + r.status);
    return (await r.json()).content.map((c) => c.text || '').join('').trim();
  }
  return null; // no AI configured -> caller uses offline fallback
}

const WORD_FALLBACK = [
  (t) => `A little bird in a red hat whispers: ${t} 🤫`,
  (t) => `Psst… from the shadows near the chimney: ${t} 🎅`,
  (t) => `Consider this a riddle wrapped in tinsel: ${t} ✨`,
];
async function wordHint(text) {
  const sys = 'You rewrite anonymous Secret Santa hints. Make the hint funnier, playful and cryptic, in one or two short sentences (max 220 characters). Never reveal or guess the sender: do not add names, gender, job, or any new identifying detail, and remove obvious giveaways from the original if there are any. Reply with ONLY the rewritten hint text, no quotes, no preface.';
  try {
    const out = await askAI(sys, 'Original hint: ' + text, 200);
    if (out) return { text: out.replace(/^["“]|["”]$/g, '').slice(0, 300), ai: true };
  } catch (e) { console.error('AI hint failed:', e.message); }
  return { text: WORD_FALLBACK[crypto.randomInt(WORD_FALLBACK.length)](text).slice(0, 300), ai: false };
}
async function giftIdeas(wishlist, budget, matchName) {
  const sys = 'You suggest Secret Santa gifts in India. Reply with ONLY a JSON array of exactly 3 objects {"idea": string, "why": string}. Each idea must realistically cost no more than the budget in Indian rupees (₹), be a specific purchasable gift, and be inspired by the wishlist. "why" is one short, cheerful sentence.';
  const user = `Budget: ₹${budget}\nWishlist: ${wishlist.length ? wishlist.join('; ') : '(empty - suggest crowd-pleasers)'}`;
  try {
    const out = await askAI(sys, user, 500);
    if (out) {
      const m = out.match(/\[[\s\S]*\]/);
      const arr = JSON.parse(m ? m[0] : out);
      const ideas = arr.slice(0, 3).map((x) => ({ idea: clean(x.idea, 120), why: clean(x.why, 200) })).filter((x) => x.idea);
      if (ideas.length) return { ideas, ai: true };
    }
  } catch (e) { console.error('AI ideas failed:', e.message); }
  const w = wishlist.length ? wishlist : ['something cosy'];
  const ideas = [
    { idea: `A thoughtful twist on "${w[0]}"`, why: `Starts from something they asked for, so it is a safe, happy pick under ₹${budget}.` },
    { idea: `A cosy pack: good chai or coffee, a scented candle and a handwritten note`, why: 'Feels personal and easily fits any budget, just scale it to the amount.' },
    { idea: `A small experience: movie tickets or a favourite snack box`, why: 'Memories beat clutter, and you can keep the cost well under budget.' },
  ];
  return { ideas, ai: false };
}

// ---------- routes ----------
const routes = [];
const route = (method, re, fn) => routes.push({ method, re, fn });

route('POST', /^\/api\/events$/, async (req, res, m, body) => {
  const s = readSetup(body);
  const ev = { id: rid(6), hostKey: rid(16), state: 'setup', blocks: [], participants: [], assign: null, revealOrder: [], revealed: 0, messages: [] };
  applySetup(ev, s);
  await store.putEvent(ev);
  return { id: ev.id, hostKey: ev.hostKey };
});

route('PUT', /^\/api\/host\/([\w-]+)$/, async (req, res, m, body) => {
  const ev = await hostEvent(req, m[1]);
  if (ev.state !== 'setup') throw new HttpError(409, 'The draw has already happened.');
  applySetup(ev, readSetup(body));
  await store.putEvent(ev);
  return { ok: true };
});

route('GET', /^\/api\/host\/([\w-]+)$/, async (req, res, m) => {
  const ev = await hostEvent(req, m[1]);
  const drawn = ev.state === 'drawn';
  const name = (id) => ev.participants.find((p) => p.id === id).name;
  return {
    id: ev.id, name: ev.name, budget: ev.budget, date: ev.date, state: ev.state,
    participants: ev.participants.map((p) => ({ id: p.id, name: p.name, opened: !!p.opened, wishCount: p.wishlist.length, token: drawn ? p.token : undefined })),
    blocks: ev.blocks,
    // Only pairs the host has already revealed on Reveal day:
    revealed: drawn ? ev.revealOrder.slice(0, ev.revealed).map((g) => ({ giver: name(g), receiver: name(ev.assign[g]) })) : [],
    total: ev.participants.length,
  };
});

route('POST', /^\/api\/host\/([\w-]+)\/draw$/, async (req, res, m, body) => {
  const ev = await hostEvent(req, m[1]);
  if (ev.state === 'drawn' && !body.redo) throw new HttpError(409, 'The draw has already happened.');
  ev.assign = runDraw(ev); // throws a plain-words 422 when impossible
  ev.state = 'drawn';
  ev.revealOrder = shuffle(ev.participants.map((p) => p.id));
  ev.revealed = 0;
  ev.messages = [];
  await store.putTokens(ev);
  await store.putEvent(ev);
  return { ok: true };
});

route('POST', /^\/api\/host\/([\w-]+)\/reveal$/, async (req, res, m) => {
  const ev = await hostEvent(req, m[1]);
  if (ev.state !== 'drawn') throw new HttpError(409, 'Run the draw first.');
  if (ev.revealed >= ev.revealOrder.length) throw new HttpError(409, 'Everyone has been revealed already!');
  const g = ev.revealOrder[ev.revealed++];
  await store.putEvent(ev);
  const name = (id) => ev.participants.find((p) => p.id === id).name;
  return { giver: name(g), receiver: name(ev.assign[g]), index: ev.revealed, total: ev.revealOrder.length };
});

function threadFor(ev, giverId) {
  return ev.messages.filter((x) => x.giver === giverId).map((x) => ({ from: x.from, text: x.text, at: x.at }));
}

route('GET', /^\/api\/me\/([\w-]+)$/, async (req, res, m) => {
  const { ev, p } = await personByToken(m[1]);
  if (!p.opened) { p.opened = true; await store.putEvent(ev); }
  const out = { name: p.name, event: { name: ev.name, budget: ev.budget, date: ev.date, state: ev.state }, wishlist: p.wishlist, giving: null, receiving: null };
  if (ev.state === 'drawn') {
    const target = ev.participants.find((x) => x.id === ev.assign[p.id]);
    out.giving = { to: { name: target.name, wishlist: target.wishlist }, thread: threadFor(ev, p.id) };
    out.receiving = { thread: threadFor(ev, santaOf(ev, p.id)) }; // sender's identity is never included
  }
  return out;
});

route('POST', /^\/api\/me\/([\w-]+)\/wishlist$/, async (req, res, m, body) => {
  const { ev, p } = await personByToken(m[1]);
  p.wishlist = (Array.isArray(body.items) ? body.items : []).map((x) => clean(x, 80)).filter(Boolean).slice(0, 3);
  await store.putEvent(ev);
  return { wishlist: p.wishlist };
});

route('POST', /^\/api\/me\/([\w-]+)\/hint$/, async (req, res, m, body) => {
  const { ev, p } = await personByToken(m[1]);
  if (ev.state !== 'drawn') throw new HttpError(409, 'The draw has not happened yet.');
  const text = clean(body.text, 300);
  if (!text) throw new HttpError(400, 'Write a hint first.');
  ev.messages.push({ giver: p.id, from: 'giver', text, at: Date.now() });
  await store.putEvent(ev);
  return { thread: threadFor(ev, p.id) };
});

route('POST', /^\/api\/me\/([\w-]+)\/reply$/, async (req, res, m, body) => {
  const { ev, p } = await personByToken(m[1]);
  const santa = ev.state === 'drawn' && santaOf(ev, p.id);
  if (!santa) throw new HttpError(409, 'The draw has not happened yet.');
  const text = clean(body.text, 300);
  if (!text) throw new HttpError(400, 'Write a reply first.');
  if (!ev.messages.some((x) => x.giver === santa && x.from === 'giver')) throw new HttpError(409, 'Your Secret Santa has not said anything yet.');
  ev.messages.push({ giver: santa, from: 'match', text, at: Date.now() });
  await store.putEvent(ev);
  return { thread: threadFor(ev, santa) };
});

route('POST', /^\/api\/me\/([\w-]+)\/ai\/word$/, async (req, res, m, body) => {
  await personByToken(m[1]);
  const text = clean(body.text, 300);
  if (!text) throw new HttpError(400, 'Type a hint first, then I will help you word it.');
  return wordHint(text);
});

route('POST', /^\/api\/me\/([\w-]+)\/ai\/ideas$/, async (req, res, m) => {
  const { ev, p } = await personByToken(m[1]);
  if (ev.state !== 'drawn') throw new HttpError(409, 'The draw has not happened yet.');
  const target = ev.participants.find((x) => x.id === ev.assign[p.id]);
  return giftIdeas(target.wishlist, ev.budget, target.name);
});

// ---------- server ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 100000) { reject(new HttpError(413, 'Too much data.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { reject(new HttpError(400, 'Bad request.')); } });
    req.on('error', reject);
  });
}

function sendJSON(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function serveStatic(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' });
    res.end(data);
  });
}

const handler = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // On Vercel, rewrites deliver every request as /api/index?__p=<original path>.
  if (url.pathname === '/api/index' && url.searchParams.has('__p')) url.pathname = '/' + url.searchParams.get('__p').replace(/^\/+/, '');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        const m = r.method === req.method && url.pathname.match(r.re);
        if (m) {
          const body = req.method === 'GET' ? {} : await readBody(req);
          return sendJSON(res, 200, await r.fn(req, res, m, body));
        }
      }
      throw new HttpError(404, 'Not found.');
    }
    const file = path.join(PUBLIC, path.normalize(url.pathname));
    if (url.pathname !== '/' && file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return serveStatic(res, file);
    return serveStatic(res, path.join(PUBLIC, 'index.html')); // /, /host/:id, /p/:token
  } catch (e) {
    if (e instanceof HttpError) return sendJSON(res, e.status, { error: e.message });
    console.error(e);
    sendJSON(res, 500, { error: 'Something went wrong on our side. Please try again.', detail: String(e && e.message).slice(0, 250) });
  }
};

module.exports = handler; // used by Vercel (api/index.js)
if (require.main === module) {
  http.createServer(handler).listen(PORT, '0.0.0.0', () => console.log(`🎅 Secret Santa running on http://localhost:${PORT}\n   Storage: ${store.kind}`));
}
