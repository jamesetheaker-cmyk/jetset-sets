import { createPlayer } from './player.js';

const $ = (s) => document.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('jetset:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('jetset:' + k, JSON.stringify(v)); } catch {} }
};

const S = {
  djs: [], sets: [], djById: new Map(), setByHid: new Map(), status: null,
  follows: new Set(store.get('follows', [])),
  saved: new Set(store.get('saved', [])),
  lastVisit: store.get('lastVisit', null),
  platform: 'all', length: 'any', query: '', picking: new Set(),
  queue: [], timer: null
};
const PLAT = { mixcloud: 'Mixcloud', soundcloud: 'SoundCloud', youtube: 'YouTube' };

// Short, hash-safe id for each set.
const hid = (id) => { let h = 5381; for (const c of id) h = ((h << 5) + h + c.charCodeAt(0)) | 0; return 's' + (h >>> 0).toString(36); };
const initials = (n) => n.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 3).map((w) => w[0]).join('').toUpperCase() || '♪';
const dur = (s) => { if (!s) return ''; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h}:${String(m).padStart(2, '0')}` : `${m} min`; };
const clock = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
function ago(iso) {
  const d = (Date.now() - new Date(iso)) / 1000;
  if (d < 3600) return Math.max(1, Math.round(d / 60)) + 'm ago';
  if (d < 86400) return Math.round(d / 3600) + 'h ago';
  if (d < 172800) return 'Yesterday';
  if (d < 604800) return Math.round(d / 86400) + ' days ago';
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const player = createPlayer($('#stage'), {
  onEnded: () => next(),
  onChange: (set) => {
    $('#dock').hidden = !set;
    document.body.style.setProperty('--dock', set ? $('#dock').offsetHeight + 'px' : '0px');
    requestAnimationFrame(() => document.body.style.setProperty('--dock', set ? $('#dock').offsetHeight + 'px' : '0px'));
    if (set) { $('#dockTitle').textContent = `${set.who} — ${set.where || set.title}`; $('#dockTitle').href = '#' + set.hid; }
  }
});
$('#dockClose').onclick = () => player.stop();
$('#dockNext').onclick = () => next();

function next() {
  const cur = player.current;
  const i = cur ? S.queue.indexOf(cur.hid) : -1;
  const n = S.queue[i + 1] && S.setByHid.get(S.queue[i + 1]);
  if (n) { player.play(n); if (location.hash.startsWith('#s')) location.hash = n.hid; }
  else player.stop();
}

// ---------- rows ----------
function row(s, list) {
  const isNew = S.lastVisit && s.published > S.lastVisit;
  const art = s.thumb
    ? `<span class="art pic"><img src="${esc(s.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.remove('pic');this.replaceWith(document.createTextNode('${esc(initials(s.who)).replace(/'/g, '')}'))"></span>`
    : `<span class="art">${esc(initials(s.who))}</span>`;
  const dj = s.djIds?.[0];
  return `<div class="row">
    <a href="#${s.hid}" data-q="${list}" aria-label="Open ${esc(s.title)}">${art}</a>
    <div class="meta">
      ${dj ? `<a class="who" href="#dj-${dj}">${esc(s.who)}</a>` : `<span class="who">${esc(s.who)}</span>`}
      <a class="ttl" href="#${s.hid}" data-q="${list}">${esc(s.where || s.title)}</a>
      <span class="line"><span class="tag">${PLAT[s.platform]}</span>${s.duration ? `<span>${dur(s.duration)}</span>` : ''}<span>${ago(s.published)}</span><span>· ${esc(s.source)}</span></span>
    </div>${isNew ? '<span class="dot" title="New since your last visit"></span>' : ''}</div>`;
}
let lists = {};
function listHtml(name, sets, empty) {
  lists[name] = sets.map((s) => s.hid);
  return sets.length ? sets.map((s) => row(s, name)).join('') : `<p class="empty">${empty}</p>`;
}
view.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-q]');
  if (a) S.queue = lists[a.dataset.q] || [];
});

const chips = (items, cur, attr) => `<div class="chips" role="group">${items.map(([k, l]) => `<button class="chip" data-${attr}="${k}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
const platChips = () => chips([['all', 'All'], ['mixcloud', 'Mixcloud'], ['soundcloud', 'SoundCloud'], ['youtube', 'YouTube']], S.platform, 'plat');
const byPlat = (s) => S.platform === 'all' || s.platform === S.platform;

// ---------- views ----------
function home() {
  if (!S.follows.size) return onboarding();
  const mine = S.sets.filter((s) => s.djIds?.some((d) => S.follows.has(d)));
  const fresh = S.lastVisit ? mine.filter((s) => s.published > S.lastVisit).length : 0;
  return `<div class="top"><span class="brand"><b>jetset</b>.dj</span><a class="btn" href="#following">Edit follows</a></div>
    <h1>New sets</h1>
    <p class="sub">${fresh ? `${fresh} new since your last visit · ` : ''}${nSets(mine.length)} from ${S.follows.size} DJ${S.follows.size === 1 ? '' : 's'} you follow</p>
    ${platChips()}
    ${listHtml('home', mine.filter(byPlat).slice(0, 150), S.sets.length ? 'Nothing from the DJs you follow on this platform yet.' : catalogueEmpty())}`;
}

function onboarding() {
  const genres = [...new Set(S.djs.map((d) => d.genre))];
  return `<div class="top"><span class="brand"><b>jetset</b>.dj</span></div>
    <h1>Pick your DJs</h1>
    <p class="sub">Follow a few and every new set they post on Mixcloud, SoundCloud or YouTube lands on your home screen.</p>
    ${genres.map((g) => `<h2>${esc(g.toUpperCase())}</h2><div class="grid">${S.djs.filter((d) => d.genre === g).map((d) => `<button class="pick" data-pick="${d.id}" aria-pressed="${S.picking.has(d.id)}"><b>${esc(d.name)}</b><span>${count(d.id) ? nSets(count(d.id)) : esc(d.genre)}</span></button>`).join('')}</div>`).join('')}
    <div class="btns"><button class="btn lime" id="startBtn">${S.picking.size ? `Follow ${S.picking.size} and start` : 'Pick at least one'}</button></div>`;
}
const count = (id) => S.sets.filter((s) => s.djIds?.includes(id)).length;
const nSets = (n) => n === 1 ? '1 set' : n + ' sets';
const catalogueEmpty = () => `The catalogue is filling up. The first update runs a few minutes after setup and then every 30 minutes.`;

function search() {
  const q = S.query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (s) => [s.who, s.title, s.where, s.source, ...(s.djIds || []).map((d) => S.djById.get(d)?.genre || '')].join(' ').toLowerCase();
  const minLen = { any: 0, h1: 3600, h2: 7200 }[S.length];
  const hits = S.sets.filter((s) => byPlat(s) && (!minLen || (s.duration || 0) >= minLen) && q.every((w) => hay(s).includes(w)));
  return `<h1>Search</h1>
    <label class="search"><svg class="i" viewBox="0 0 24 24" style="color:var(--lime)"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input id="q" type="search" value="${esc(S.query)}" placeholder="DJ, venue, festival, radio show" autocomplete="off" aria-label="Search sets"></label>
    ${platChips()}
    ${chips([['any', 'Any length'], ['h1', '1h+'], ['h2', '2h+']], S.length, 'len')}
    <p class="sub" id="count" style="margin-top:12px">${nSets(hits.length)} · newest first</p>
    <div id="results">${listHtml('search', hits.slice(0, 120), S.sets.length ? 'No sets match. Try a DJ name, a city or a club.' : catalogueEmpty())}</div>`;
}

function following() {
  const st = S.status;
  const okN = st?.sources?.filter((x) => x.ok).length ?? 0;
  return `<h1>Following</h1>
    <p class="sub">${S.follows.size} of ${S.djs.length} DJs. Tap to follow or unfollow.</p>
    <div class="grid">${S.djs.map((d) => `<button class="pick" data-toggle="${d.id}" aria-pressed="${S.follows.has(d.id)}"><b>${esc(d.name)}</b><span>${esc(d.genre)} · ${nSets(count(d.id))}</span></button>`).join('')}</div>
    <h2>INSTALL</h2>
    <p class="note">On iPhone: open this page in Safari, tap Share, then Add to Home Screen. It opens full screen like an app.</p>
    <h2>CATALOGUE</h2>
    <p class="note">${st?.lastRun ? `Updated ${ago(st.lastRun)} from ${okN} of ${st.sources.length} sources. ` : ''}${S.sets.length} sets indexed. No audio is stored here: every set plays in its platform's own player.</p>`;
}

function saved() {
  const list = S.sets.filter((s) => S.saved.has(s.hid));
  return `<h1>Saved</h1><p class="sub">${nSets(list.length)} saved</p>${listHtml('saved', list, 'Tap Save on any set to keep it here.')}`;
}

function dj(id) {
  const d = S.djById.get(id);
  if (!d) return `<p class="empty">DJ not found. <a href="#home">Back home</a></p>`;
  const list = S.sets.filter((s) => s.djIds?.includes(id) && byPlat(s));
  const srcs = [...new Set(S.sets.filter((s) => s.djIds?.includes(id)).map((s) => s.source))];
  const f = S.follows.has(id);
  return `<div class="top"><a class="btn" href="javascript:history.back()" aria-label="Back">←</a></div>
    <div class="djhead"><div class="avatar">${esc(initials(d.name))}</div><div><h1 style="margin:0">${esc(d.name)}</h1><p class="sub">${esc(d.genre)}</p></div></div>
    <div class="btns"><button class="btn ${f ? 'ghost-lime' : 'lime'}" data-toggle="${id}">${f ? 'Following ✓' : 'Follow'}</button></div>
    ${srcs.length ? `<p class="note">Found on: ${srcs.map(esc).join(' · ')}</p>` : ''}
    ${platChips()}
    <h2>SETS <small>${list.length}</small></h2>
    ${listHtml('dj', list, 'No sets indexed for this DJ yet.')}`;
}

function setPage(s) {
  const playing = player.current?.hid === s.hid;
  const sv = S.saved.has(s.hid);
  const djLinks = (s.djIds || []).map((d) => S.djById.get(d)).filter(Boolean).map((d) => `<a href="#dj-${d.id}" style="color:var(--lime);font-weight:700">${esc(d.name)}</a>`).join(' · ') || `<span style="color:var(--lime);font-weight:700">${esc(s.who)}</span>`;
  if (!S.queue.includes(s.hid)) S.queue = [s.hid];
  const qi = S.queue.indexOf(s.hid);
  const upNext = S.queue.slice(qi + 1, qi + 4).map((h) => S.setByHid.get(h)).filter(Boolean);
  return `<div class="top"><a class="btn" href="javascript:history.back()" aria-label="Back">←</a><span class="tag">${PLAT[s.platform]}</span></div>
    <p style="margin:10px 0 4px;font-size:12px">${djLinks}</p>
    <h1 style="margin-top:0;font-size:24px">${esc(s.where || s.title)}</h1>
    <p class="sub">${esc(s.title)}</p>
    <p class="sub" style="margin-top:4px">${esc(s.source)} · ${ago(s.published)}${s.duration ? ' · ' + dur(s.duration) : ''}</p>
    <div class="btns">
      <button class="btn lime" id="playBtn">${playing ? 'Playing ▮▮' : 'Play ▶'}</button>
      <button class="btn" id="saveBtn" aria-pressed="${sv}">${sv ? 'Saved ✓' : 'Save'}</button>
    </div>
    <div class="btns"><a class="btn" id="handoff" href="${esc(s.url)}" target="_blank" rel="noopener">${s.platform === 'youtube' ? 'Keep listening in YouTube ↗' : 'Open in ' + PLAT[s.platform] + ' ↗'}</a></div>
    ${s.platform === 'youtube' ? `<p class="note">YouTube sets play as video and pause when your phone locks. Hand off to the YouTube app to keep listening; it picks up where you are.</p>` : ''}
    <h2>TRACKLIST <small>${s.tracklist?.length ? s.tracklist.length + ' cues · tap to jump' : 'none published yet'}</small></h2>
    <div id="trks">${(s.tracklist || []).map((t, i) => `<button class="trk" data-t="${t.t}" data-i="${i}"><time>${clock(t.t)}</time><span>${esc(t.text)}</span></button>`).join('') || `<p class="note">The uploader hasn't posted timestamps for this set.</p>`}</div>
    ${upNext.length ? `<h2>UP NEXT</h2>${upNext.map((n) => row(n, 'queue')).join('')}` : ''}`;
}

// ---------- routing ----------
function render() {
  clearInterval(S.timer);
  const h = location.hash.slice(1) || 'home';
  const tab = h.startsWith('dj-') ? 'following' : h.startsWith('s') && S.setByHid.has(h) ? '' : h;
  document.querySelectorAll('nav.tabs a').forEach((a) => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  lists.queue = S.queue;
  let html;
  if (h === 'home') html = home();
  else if (h === 'search') html = search();
  else if (h === 'following') html = following();
  else if (h === 'saved') html = saved();
  else if (h.startsWith('dj-')) html = dj(h.slice(3));
  else if (S.setByHid.has(h)) html = setPage(S.setByHid.get(h));
  else html = home();
  view.innerHTML = html;
  bind(h);
  if (!h.startsWith('s') || !S.setByHid.has(h)) window.scrollTo(0, 0);
}

function bind(h) {
  view.querySelectorAll('[data-plat]').forEach((b) => b.onclick = () => { S.platform = b.dataset.plat; render(); });
  view.querySelectorAll('[data-len]').forEach((b) => b.onclick = () => { S.length = b.dataset.len; render(); });
  view.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = () => {
    const id = b.dataset.toggle;
    S.follows.has(id) ? S.follows.delete(id) : S.follows.add(id);
    store.set('follows', [...S.follows]);
    render();
  });
  view.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => {
    const id = b.dataset.pick;
    S.picking.has(id) ? S.picking.delete(id) : S.picking.add(id);
    b.setAttribute('aria-pressed', S.picking.has(id));
    $('#startBtn').textContent = S.picking.size ? `Follow ${S.picking.size} and start` : 'Pick at least one';
  });
  const start = $('#startBtn');
  if (start) start.onclick = () => { if (!S.picking.size) return; S.follows = new Set(S.picking); store.set('follows', [...S.follows]); render(); };
  const q = $('#q');
  if (q) {
    q.oninput = () => {
      S.query = q.value;
      const tmp = document.createElement('div'); tmp.innerHTML = search();
      $('#results').replaceWith(tmp.querySelector('#results'));
      $('#count').replaceWith(tmp.querySelector('#count'));
    };
  }
  const s = S.setByHid.get(h);
  if (!s) return;
  $('#playBtn').onclick = () => { if (player.current?.hid !== s.hid) player.play(s); $('#playBtn').textContent = 'Playing ▮▮'; };
  $('#saveBtn').onclick = () => {
    S.saved.has(s.hid) ? S.saved.delete(s.hid) : S.saved.add(s.hid);
    store.set('saved', [...S.saved]);
    $('#saveBtn').textContent = S.saved.has(s.hid) ? 'Saved ✓' : 'Save';
  };
  view.querySelectorAll('.trk').forEach((b) => b.onclick = () => {
    const t = Number(b.dataset.t);
    if (player.current?.hid === s.hid) player.seek(t); else player.play(s, t);
    $('#playBtn').textContent = 'Playing ▮▮';
  });
  // Follow the playhead: highlight the current track and keep the hand-off link at the same moment.
  S.timer = setInterval(async () => {
    if (player.current?.hid !== s.hid) return;
    const t = await player.time();
    const cues = s.tracklist || [];
    let k = -1; cues.forEach((c, i) => { if (t >= c.t) k = i; });
    view.querySelectorAll('.trk').forEach((b) => b.classList.toggle('now', Number(b.dataset.i) === k));
    const a = $('#handoff');
    if (a && s.platform === 'youtube' && t > 5) a.href = `https://www.youtube.com/watch?v=${s.embed}&t=${Math.floor(t)}s`;
  }, 1000);
}

window.addEventListener('hashchange', render);

async function boot() {
  const j = (f) => fetch(f, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [djs, sets, status] = await Promise.all([j('data/djs.json'), j('data/sets.json'), j('data/status.json')]);
  S.djs = (djs || []).sort((a, b) => a.name.localeCompare(b.name));
  S.djById = new Map(S.djs.map((d) => [d.id, d]));
  S.sets = (sets || []).map((s) => ({ ...s, hid: hid(s.id) }));
  S.setByHid = new Map(S.sets.map((s) => [s.hid, s]));
  S.status = status;
  render();
  // The "new" dots compare against the previous visit, so record this one after a short delay.
  setTimeout(() => store.set('lastVisit', new Date().toISOString()), 4000);
}
boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
