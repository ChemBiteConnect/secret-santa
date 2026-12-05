'use strict';
const app = document.getElementById('app');

/* ---------- tiny helpers (all user text goes through textContent) ---------- */
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'value') e.value = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) { if (kid == null || kid === false) continue; e.append(kid.nodeType ? kid : document.createTextNode(kid)); }
  return e;
}
const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };
const money = (n) => '₹' + Number(n).toLocaleString('en-IN');
const niceDate = (d) => { const x = d && new Date(d + 'T00:00'); return x && !isNaN(x) ? x.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let toastT;
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
}
async function api(method, url, body, hostKey) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(hostKey ? { 'x-host-key': hostKey } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let d = {}; try { d = await r.json(); } catch { /* ignore */ }
  if (!r.ok) { const e = new Error(d.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; }
  return d;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied! 🎄'); return; } catch { /* fall through */ }
  const ta = el('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select();
  try { document.execCommand('copy'); toast('Copied! 🎄'); } catch { toast('Could not copy. Press and hold the link instead.'); }
  ta.remove();
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

/* ---------- background: snow + lights ---------- */
(function ambience() {
  const lights = document.getElementById('lights');
  for (let i = 0; i < 22; i++) lights.append(el('i', { style: `animation-delay:${(i * 0.37) % 2.2}s` }));
  const c = document.getElementById('snow'), x = c.getContext('2d');
  let w, h, flakes = [];
  const resize = () => { w = c.width = innerWidth; h = c.height = innerHeight; };
  resize(); addEventListener('resize', resize);
  const n = Math.min(110, Math.floor(innerWidth / 5));
  for (let i = 0; i < n; i++) flakes.push({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 3, s: 0.4 + Math.random() * 1.2, d: Math.random() * Math.PI * 2 });
  (function tick() {
    x.clearRect(0, 0, w, h); x.fillStyle = 'rgba(255,255,255,.85)';
    for (const f of flakes) {
      f.y += f.s; f.d += 0.015; f.x += Math.sin(f.d) * 0.6;
      if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; }
      x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.283); x.fill();
    }
    requestAnimationFrame(tick);
  })();
})();

/* ---------- sound: drumroll ---------- */
let actx;
function drumroll(ms) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const len = actx.sampleRate * 0.06, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const t0 = actx.currentTime; let t = 0, gap = 0.12;
    while (t < ms / 1000) {
      const s = actx.createBufferSource(), g = actx.createGain(); s.buffer = buf;
      g.gain.value = 0.25 + 0.5 * (t / (ms / 1000)); s.connect(g).connect(actx.destination); s.start(t0 + t);
      t += gap; gap = Math.max(0.03, gap * 0.94);
    }
    // cymbal crash
    const cl = actx.sampleRate * 1.2, cb = actx.createBuffer(1, cl, actx.sampleRate), cd = cb.getChannelData(0);
    for (let i = 0; i < cl; i++) cd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / cl, 3);
    const cs = actx.createBufferSource(), cg = actx.createGain(), hp = actx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
    cs.buffer = cb; cg.gain.value = 0.35; cs.connect(hp).connect(cg).connect(actx.destination); cs.start(t0 + ms / 1000);
  } catch { /* sound is optional */ }
}

/* ---------- routing ---------- */
const path = location.pathname;
let m;
if ((m = path.match(/^\/p\/([\w-]+)$/))) participantPage(m[1]);
else if ((m = path.match(/^\/host\/([\w-]+)$/))) hostPage(m[1]);
else homePage();

/* ====================================================================== */
/*                               HOST: HOME                               */
/* ====================================================================== */
function parseNames(text) {
  const out = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const n = raw.replace(/\s+/g, ' ').trim();
    if (n && !out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n);
  }
  return out;
}

function wizard(init, submitLabel, onSubmit) {
  const st = { step: 1, name: init.name || '', budget: init.budget || '', date: init.date || '', namesText: init.namesText || '', blocks: init.blocks || [] };
  const box = el('div');
  function render() {
    clear(box);
    const names = parseNames(st.namesText);
    st.blocks = st.blocks.filter(([a, b]) => names.includes(a) && names.includes(b));
    const steps = el('div', { class: 'steps' }, [1, 2, 3].map((i) => el('b', { class: i <= st.step ? 'on' : '' })));
    const card = el('div', { class: 'card' }, steps);
    if (st.step === 1) {
      const n = el('input', { value: st.name, placeholder: 'Office Secret Santa 2026', maxlength: 60, oninput: (e) => (st.name = e.target.value) });
      const b = el('input', { type: 'number', inputmode: 'numeric', min: 1, value: st.budget, placeholder: '500', oninput: (e) => (st.budget = e.target.value) });
      const d = el('input', { type: 'date', value: st.date, oninput: (e) => (st.date = e.target.value) });
      card.append(el('h2', null, 'The big night'), el('label', null, 'Event name'), n, el('label', null, 'Gift budget (₹)'), b, el('label', null, 'Gift day'), d,
        el('button', { class: 'btn', onclick: () => { if (!st.name.trim()) return toast('Give the event a name 🎄'); if (!(Number(st.budget) >= 1)) return toast('Add a budget in rupees 💰'); st.step = 2; render(); } }, 'Next: who is playing? →'));
    } else if (st.step === 2) {
      const ta = el('textarea', { placeholder: 'Asha\nRohan\nMeera\nKabir', oninput: (e) => { st.namesText = e.target.value; count.textContent = countText(); } });
      ta.value = st.namesText;
      const countText = () => { const k = parseNames(st.namesText).length; return k + (k === 1 ? ' person' : ' people') + ' so far'; };
      const count = el('p', { class: 'muted' }, countText());
      card.append(el('h2', null, 'Who is in?'), el('p', { class: 'muted' }, 'Paste the names, one per line or separated by commas.'), ta, count,
        el('button', { class: 'btn', onclick: () => { if (parseNames(st.namesText).length < 2) return toast('Add at least two names 👥'); st.step = 3; render(); } }, 'Next: any no-match pairs? →'),
        el('button', { class: 'btn ghost', onclick: () => { st.step = 1; render(); } }, '← Back'));
    } else {
      const opt = (v) => el('option', { value: v }, v);
      const a = el('select', null, el('option', { value: '' }, 'Pick a person'), names.map(opt));
      const b = el('select', null, el('option', { value: '' }, 'Pick the other person'), names.map(opt));
      const chips = el('div');
      const showChips = () => {
        clear(chips);
        st.blocks.forEach(([x, y], i) => chips.append(el('span', { class: 'chip' }, `${x} ✕ ${y}`, el('button', { 'aria-label': 'Remove', onclick: () => { st.blocks.splice(i, 1); showChips(); } }, '×'))));
        if (!st.blocks.length) chips.append(el('p', { class: 'muted' }, 'No blocked pairs yet. That is fine!'));
      };
      showChips();
      card.append(el('h2', null, 'Keep these two apart'), el('p', { class: 'muted' }, 'Couples, teammates, siblings: pick two people who must not draw each other.'),
        el('label', null, 'Person'), a, el('label', null, 'Must not draw'), b,
        el('button', { class: 'btn green', onclick: () => {
          if (!a.value || !b.value) return toast('Pick two people');
          if (a.value === b.value) return toast('Pick two different people');
          if (st.blocks.some(([x, y]) => (x === a.value && y === b.value) || (x === b.value && y === a.value))) return toast('Already blocked!');
          st.blocks.push([a.value, b.value]); a.value = b.value = ''; showChips();
        } }, '+ Block this pair'), chips);
      const go = el('button', { class: 'btn', onclick: async () => {
        go.disabled = true;
        try { await onSubmit({ name: st.name, budget: Number(st.budget), date: st.date, names, blocks: st.blocks.map(([x, y]) => [names.indexOf(x), names.indexOf(y)]), namesText: st.namesText, blockNames: st.blocks }); }
        catch (e) { toast(e.message); go.disabled = false; }
      } }, submitLabel);
      card.append(go, el('button', { class: 'btn ghost', onclick: () => { st.step = 2; render(); } }, '← Back'));
    }
    box.append(card);
  }
  render();
  return box;
}

function homePage() {
  const saved = (() => { try { return JSON.parse(store.get('ss_events') || '[]'); } catch { return []; } })();
  app.append(el('h1', null, 'Secret Santa'), el('p', { class: 'tag' }, 'Shhh… 🤫 A fair, private draw. Everyone gets their own secret link.'));
  if (saved.length) {
    app.append(el('div', { class: 'card dark' }, el('h3', null, 'Your events'),
      saved.map((s) => el('div', { class: 'person' }, el('span', { class: 'nm' }, s.name), el('a', { class: 'btn small', href: `/host/${s.id}`, onclick: (e) => { e.preventDefault(); location.href = `/host/${s.id}#${store.get('ss_key_' + s.id) || ''}`; } }, 'Open')))));
  }
  app.append(wizard({}, 'Create the event 🎅', async (data) => {
    const r = await api('POST', '/api/events', { name: data.name, budget: data.budget, date: data.date, names: data.names, blocks: data.blocks });
    store.set('ss_key_' + r.id, r.hostKey);
    store.set('ss_events', JSON.stringify([{ id: r.id, name: data.name }, ...saved].slice(0, 10)));
    location.href = `/host/${r.id}#${r.hostKey}`;
  }));
}

/* ====================================================================== */
/*                            HOST: DASHBOARD                             */
/* ====================================================================== */
async function hostPage(id) {
  const hashKey = location.hash.slice(1);
  if (hashKey) { store.set('ss_key_' + id, hashKey); history.replaceState(null, '', location.pathname); }
  const key = store.get('ss_key_' + id);
  let ev, drawError = null, editing = false;

  async function load() {
    try { ev = await api('GET', `/api/host/${id}`, null, key); }
    catch (e) { clear(app).append(el('h1', null, 'Oops'), el('div', { class: 'card' }, el('p', null, e.message), el('p', { class: 'muted' }, 'Open the host link you were given when you created the event.'), el('a', { class: 'btn', href: '/' }, 'Start a new event'))); return false; }
    return true;
  }
  const origin = location.origin;
  const link = (t) => `${origin}/p/${t}`;

  async function runDraw(redo) {
    const ov = el('div', { class: 'overlay' }, el('h2', null, 'Shaking the stockings…'), el('div', { class: 'shuffle' }, ev.participants.map((p) => el('span', null, p.name))), el('p', null, 'Mixing everyone up. No peeking! 🙈'));
    document.body.append(ov); drumroll(2400);
    let err = null;
    try { await Promise.all([api('POST', `/api/host/${id}/draw`, { redo }, key), sleep(2800)]); } catch (e) { err = e; await sleep(1200); }
    ov.remove();
    drawError = err ? err.message : null;
    if (!err) toast('The draw is done! 🎁');
    if (await load()) render();
  }

  async function reveal() {
    const ov = el('div', { class: 'overlay' }, el('div', { class: 'drum' }, '🥁'), el('h2', null, 'Drumroll…'));
    document.body.append(ov); drumroll(2600);
    let r, err;
    try { [r] = await Promise.all([api('POST', `/api/host/${id}/reveal`, {}, key), sleep(2700)]); } catch (e) { err = e; }
    if (err) { ov.remove(); toast(err.message); return; }
    clear(ov).append(el('div', { style: 'font-size:70px' }, '🎉'), el('div', { class: 'pairbig' }, el('em', null, r.giver), el('span', { class: 'arrow' }, '🎁 gives to'), el('em', null, r.receiver)),
      el('p', { class: 'muted' }, `${r.index} of ${r.total}`), el('button', { class: 'btn', onclick: async () => { ov.remove(); if (await load()) render(); } }, r.index >= r.total ? 'That is everyone! 🎄' : 'Wonderful!'));
  }

  function render() {
    clear(app).append(el('h1', null, ev.name), el('div', { class: 'hero-sub' }, el('span', { class: 'pill gold' }, `Budget ${money(ev.budget)}`), ev.date && el('span', { class: 'pill' }, niceDate(ev.date)), el('span', { class: 'pill' }, `${ev.total} people`)));
    if (editing) {
      const names = ev.participants.map((p) => p.name), nameOf = (pid) => ev.participants.find((p) => p.id === pid).name;
      app.append(wizard({ name: ev.name, budget: ev.budget, date: ev.date, namesText: names.join('\n'), blocks: ev.blocks.map(([a, b]) => [nameOf(a), nameOf(b)]) }, 'Save changes ✔', async (d) => {
        await api('PUT', `/api/host/${id}`, { name: d.name, budget: d.budget, date: d.date, names: d.names, blocks: d.blocks }, key);
        editing = false; drawError = null; if (await load()) render();
      }), el('button', { class: 'btn ghost', onclick: () => { editing = false; render(); } }, 'Cancel'));
      return;
    }
    if (ev.state === 'setup') {
      const nameOf = (pid) => ev.participants.find((p) => p.id === pid).name;
      app.append(el('div', { class: 'card' }, el('h2', null, 'Ready when you are'),
        el('p', null, 'Everyone gives to one person and gets from one person. Nobody draws themselves.'),
        el('div', null, ev.participants.map((p) => el('span', { class: 'chip' }, p.name))),
        el('p', { class: 'muted' }, ev.blocks.length ? 'Blocked pairs:' : 'No blocked pairs.'),
        el('div', null, ev.blocks.map(([a, b]) => el('span', { class: 'chip' }, `${nameOf(a)} ✕ ${nameOf(b)}`))),
        drawError && el('div', { class: 'err' }, el('b', null, 'No valid draw possible 😕'), drawError, el('p', { class: 'muted' }, 'Relax a rule to keep going.')),
        el('button', { class: 'btn', onclick: () => runDraw(false) }, 'Run the draw 🎁'),
        el('button', { class: 'btn ghost', onclick: () => { editing = true; render(); } }, drawError ? 'Edit names & rules' : 'Edit names & blocked pairs')));
      return;
    }
    // drawn
    const list = el('div');
    ev.participants.forEach((p) => list.append(el('div', { class: 'person' }, el('span', { class: 'nm' }, p.name), el('span', { class: 'badge' + (p.opened ? ' ok' : '') }, p.opened ? 'Opened ✓' : 'Not opened'), el('button', { class: 'btn small green', onclick: () => copyText(link(p.token)) }, 'Copy link'))));
    app.append(el('div', { class: 'card' }, el('h2', null, 'The draw is done! 🎁'),
      el('p', null, 'Send each person their own link. Only they can see their match. Even you cannot see who drew whom here.'), list,
      el('button', { class: 'btn', onclick: () => copyText(ev.participants.map((p) => `${p.name}: ${link(p.token)}`).join('\n')) }, 'Copy all links')));
    const done = ev.revealed.length >= ev.total;
    const rev = el('div', { class: 'card dark' }, el('h2', null, 'Reveal day 🥁'),
      el('p', null, 'On the gift day, unveil who gave to whom, one pair at a time.'),
      ev.revealed.map((r) => el('div', { class: 'rev', style: 'border-color:rgba(255,244,220,.3)' }, el('span', null, r.giver), el('span', { class: 'ar' }, '🎁→'), el('span', { style: 'text-align:right' }, r.receiver))),
      el('button', { class: 'btn', disabled: done, onclick: reveal }, done ? 'Everyone revealed 🎉' : ev.revealed.length ? `Reveal the next pair (${ev.revealed.length}/${ev.total})` : 'Start the reveal!'));
    app.append(rev);
    let armed = false;
    const redo = el('button', { class: 'btn ghost small', style: 'margin:auto;display:block;color:var(--cream)', onclick: () => {
      if (!armed) { armed = true; redo.textContent = 'Tap again: this resets hints & reveals'; setTimeout(() => { armed = false; redo.textContent = 'Redo the draw'; }, 4000); } else runDraw(true);
    } }, 'Redo the draw');
    app.append(redo);
  }

  if (!key) { clear(app).append(el('h1', null, 'Host only'), el('div', { class: 'card' }, el('p', null, 'This device does not have the host key for this event. Open the original host link.'))); return; }
  if (await load()) render();
}

/* ====================================================================== */
/*                         PARTICIPANT: PRIVATE PAGE                      */
/* ====================================================================== */
async function participantPage(token) {
  const base = `/api/me/${token}`;
  let me;
  try { me = await api('GET', base); }
  catch (e) { app.append(el('h1', null, 'Hmm… 🤔'), el('div', { class: 'card' }, el('p', null, e.message))); return; }

  const seenKey = 'ss_seen_' + token;
  let wishInputs, giveNotes, getNotes, matchWish, ideasBox, lastSig = '';

  function noteEl(n, mine) {
    return el('div', { class: 'note' + (mine ? ' me' : '') }, n.text, el('small', null, new Date(n.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })));
  }
  const fillNotes = (box, thread, mineFrom, emptyText) => {
    const prev = box.childElementCount, old = box.dataset.n | 0;
    clear(box);
    if (!thread.length) box.append(el('p', { class: 'empty' }, emptyText));
    thread.forEach((n, i) => { const e = noteEl(n, n.from === mineFrom); if (i < old) e.style.animation = 'none'; box.append(e); });
    box.dataset.n = thread.length; return prev;
  };
  const wishList = (items, emptyText) => items.length ? el('ul', { class: 'wish' }, items.map((w) => el('li', null, w))) : el('p', { class: 'muted' }, emptyText);

  function renderAll() {
    clear(app);
    app.append(el('h1', null, me.event.name), el('div', { class: 'hero-sub' }, el('span', { class: 'pill gold' }, `Budget ${money(me.event.budget)}`), me.event.date && el('span', { class: 'pill' }, niceDate(me.event.date))),
      el('p', { class: 'tag' }, `Hi ${me.name}! 👋 This page is just for you. Keep your link secret!`));

    if (!me.giving) {
      app.append(el('div', { class: 'card dark stage' }, el('div', { style: 'font-size:70px;animation:wiggle 2.4s infinite' }, '🎁'), el('h2', null, 'Not drawn yet…'), el('p', null, 'Your host has not run the draw. This page will show your match as soon as it is done. Meanwhile, add your wishlist below!')));
    } else {
      // gift box
      const seen = store.get(seenKey) === '1';
      const gname = el('div', { class: 'gname' + (seen ? ' show' : '') }, me.giving.to.name);
      const gbox = el('div', { class: 'gbox' + (seen ? ' open' : ''), role: 'button', tabindex: 0, 'aria-label': 'Open your gift box' }, el('div', { class: 'glid' }), el('div', { class: 'gbody' }));
      const hint = el('p', { class: 'tapme' }, seen ? '' : 'Tap the box to open it 🎁');
      const open = () => {
        if (gbox.classList.contains('open')) return;
        gbox.classList.add('open'); store.set(seenKey, '1'); hint.textContent = '';
        for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283, d = 90 + Math.random() * 80; gbox.append(el('span', { class: 'spark', style: `--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d - 40}px` }, ['✨', '⭐', '🎉', '❄️'][i % 4])); }
        setTimeout(() => gname.classList.add('show'), 650);
      };
      gbox.addEventListener('click', open); gbox.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(); });
      matchWish = el('div');
      ideasBox = el('div');
      const ideasBtn = el('button', { class: 'btn green', onclick: async () => {
        ideasBtn.disabled = true; ideasBtn.textContent = 'Asking the elves… 🧝';
        try { const r = await api('POST', `${base}/ai/ideas`, {});
          clear(ideasBox).append(r.ideas.map((i) => el('div', { class: 'idea' }, el('b', null, i.idea), i.why)), !r.ai && el('p', { class: 'muted' }, 'The AI elves are napping, so these are simple ideas.'));
        } catch (e) { toast(e.message); }
        ideasBtn.disabled = false; ideasBtn.textContent = 'Gift ideas ✨';
      } }, 'Gift ideas ✨');
      app.append(el('div', { class: 'card stage' }, el('h3', null, 'You are the Secret Santa for…'), gbox, hint, gname,
        el('p', { class: 'muted', style: 'margin-top:14px' }, `Spend up to ${money(me.event.budget)}`)),
        el('div', { class: 'card' }, el('h3', null, 'Their wishlist'), matchWish, ideasBtn, ideasBox));
      // sending hints
      giveNotes = el('div', { class: 'notes' });
      const hintTa = el('textarea', { placeholder: 'A clue or a question for your match…', maxlength: 300, style: 'min-height:90px' });
      const wordBtn = el('button', { class: 'btn ghost', onclick: async () => {
        if (!hintTa.value.trim()) return toast('Type a hint first ✍️');
        wordBtn.disabled = true; wordBtn.textContent = 'Thinking cryptically… 🔮';
        try { const r = await api('POST', `${base}/ai/word`, { text: hintTa.value }); hintTa.value = r.text; toast(r.ai ? 'Funnier and cryptic! Edit it if you like.' : 'AI is napping, added a little festive flair.'); }
        catch (e) { toast(e.message); }
        wordBtn.disabled = false; wordBtn.textContent = 'Help me word this 🪄';
      } }, 'Help me word this 🪄');
      const sendBtn = el('button', { class: 'btn red', onclick: async () => {
        if (!hintTa.value.trim()) return toast('Write something first ✍️');
        sendBtn.disabled = true;
        try { const r = await api('POST', `${base}/hint`, { text: hintTa.value }); hintTa.value = ''; me.giving.thread = r.thread; updateThreads(); toast('Slipped under their door 🚪'); }
        catch (e) { toast(e.message); }
        sendBtn.disabled = false;
      } }, 'Slip it under the door 🤫');
      app.append(el('div', { class: 'card' }, el('h3', null, 'Whisper to your match'), el('p', { class: 'muted' }, 'They will only see “Your Secret Santa says…”. They will never know it is you.'),
        el('div', { class: 'door' }), giveNotes, hintTa, wordBtn, sendBtn));
      // receiving hints
      getNotes = el('div', { class: 'notes' });
      const replyTa = el('textarea', { placeholder: 'Reply to your Secret Santa…', maxlength: 300, style: 'min-height:80px' });
      const replyBtn = el('button', { class: 'btn green', onclick: async () => {
        if (!replyTa.value.trim()) return toast('Write a reply first ✍️');
        replyBtn.disabled = true;
        try { const r = await api('POST', `${base}/reply`, { text: replyTa.value }); replyTa.value = ''; me.receiving.thread = r.thread; updateThreads(); toast('Reply sent 💌'); }
        catch (e) { toast(e.message); }
        replyBtn.disabled = false;
      } }, 'Reply 💌');
      app.append(el('div', { class: 'card dark' }, el('h3', null, 'Your Secret Santa says…'), el('div', { class: 'door' }), getNotes, replyTa, replyBtn));
      updateThreads();
    }

    // own wishlist
    wishInputs = [0, 1, 2].map((i) => el('input', { value: me.wishlist[i] || '', placeholder: ['A cosy blanket', 'A good book', 'Chocolates'][i], maxlength: 80, style: 'margin-bottom:10px' }));
    const saveBtn = el('button', { class: 'btn', onclick: async () => {
      saveBtn.disabled = true;
      try { const r = await api('POST', `${base}/wishlist`, { items: wishInputs.map((i) => i.value) }); me.wishlist = r.wishlist; toast('Wishlist saved 🎄'); }
      catch (e) { toast(e.message); }
      saveBtn.disabled = false;
    } }, 'Save my wishlist');
    app.append(el('div', { class: 'card' }, el('h3', null, 'My wishlist'), el('p', { class: 'muted' }, 'Up to three things. Your Secret Santa will see these.'), wishInputs, saveBtn));
    app.append(el('p', { class: 'foot' }, 'Shhh. Do not share this page. 🤐'));
    updateThreads();
  }

  function updateThreads() {
    if (!me.giving) return;
    fillNotes(giveNotes, me.giving.thread, 'giver', 'No notes yet. Slip a clue under their door below!');
    fillNotes(getNotes, me.receiving.thread, 'match', 'Nothing yet. Your Secret Santa may slip a note any moment… 👀');
    clear(matchWish).append(wishList(me.giving.to.wishlist, 'They have not added a wishlist yet. Drop a hint to nudge them!'));
  }

  renderAll();
  // gentle polling for new notes / wishlist changes / the draw happening
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const fresh = await api('GET', base);
      const drawnChanged = !!fresh.giving !== !!me.giving;
      const sig = JSON.stringify([fresh.giving, fresh.receiving]);
      const mine = me.wishlist; me = fresh;
      if (drawnChanged) { const keep = wishInputs.map((i) => i.value); renderAll(); wishInputs.forEach((i, k) => (i.value = keep[k])); }
      else if (sig !== lastSig) { lastSig = sig; updateThreads(); }
      me.wishlist = mine.length || !fresh.wishlist.length ? fresh.wishlist : fresh.wishlist;
    } catch { /* offline: try again next tick */ }
  }, 12000);
}
