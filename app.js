import { createPlayer } from './player.js';
import { rankSets } from './rank.js';
import * as auth from './auth.js';

const $ = (s) => document.querySelector(s);
const view = $('#view');
const BRAND = document.querySelector('meta[name=application-name]')?.content || 'Sets';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('jetset:' + k)) ?? d; } catch { return d; } },
  set(k, v) {
    try { localStorage.setItem('jetset:' + k, JSON.stringify(v)); } catch {}
    if ((k === 'follows' || k === 'saved' || k === 'history') && auth.currentUser()) auth.save(snapshot());
    if ((k === 'follows' || k === 'saved') && !auth.currentUser()) askToSignIn();
  }
};
const snapshot = () => ({ follows: [...S.follows], saved: [...S.saved], history: S.history });

const S = {
  djs: [], sets: [], djById: new Map(), setByHid: new Map(), counts: new Map(), status: null,
  follows: new Set(store.get('follows', [])),
  saved: new Set(store.get('saved', [])),
  history: store.get('history', []), logged: new Set(),
  lastVisit: store.get('lastVisit', null),
  platform: 'all', length: 'any', locked: store.get('locked', false), query: '', djQuery: '', picking: new Set(),
  queue: [], timer: null, video: new Set(), premium: store.get('premium', false),
  seed: (Math.random() * 2 ** 31) | 0, // a new home order each time the app opens
  seen: store.get('seen', {}), visit: Date.now()
};
const PLAT = { mixcloud: 'Mixcloud', soundcloud: 'SoundCloud', youtube: 'YouTube' };
// What actually plays: the audio copy of a YouTube set when there is one, unless the listener chose the video.
const playable = (s) => (s.audio && !S.video.has(s.hid) ? { ...s, platform: s.audio.platform, embed: s.audio.embed, url: s.audio.url, viaAudio: true } : s);
const isVideo = (s) => playable(s).platform === 'youtube';
const handoff = (s) => S.premium && isVideo(s); // YouTube Premium: play in the YouTube app, which keeps going when locked
const platLabel = (s) => (s.audio ? `${PLAT[s.audio.platform]} · video too` : PLAT[s.platform] + (s.platform === 'youtube' ? ' · video' : ''));
const brandBar = (right = '') => `<div class="top"><a class="brand" href="#home" aria-label="${esc(BRAND)} home">${esc(BRAND).replace(/^Q/, '<b>Q</b>')}</a><span class="topr">${right}</span></div>`;
const backBtn = () => `<a class="btn" href="javascript:history.back()" aria-label="Back">←</a>`;

const hid = (id) => { let h = 5381; for (const c of id) h = ((h << 5) + h + c.charCodeAt(0)) | 0; return 's' + (h >>> 0).toString(36); };
const initials = (n) => n.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 3).map((w) => w[0]).join('').toUpperCase() || '♪';
const dur = (s) => { if (!s) return ''; const t = Math.round(s / 60), h = Math.floor(t / 60), m = t % 60; return h ? `${h}:${String(m).padStart(2, '0')}` : `${m} min`; };
const label = (s) => s.where || s.label || s.title;
const clock = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const views = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n));
const nSets = (n) => (n === 1 ? '1 set' : n + ' sets');
const count = (id) => S.counts.get(id) || 0;
function ago(iso) {
  const d = (Date.now() - new Date(iso)) / 1000;
  if (d < 3600) return Math.max(1, Math.round(d / 60)) + 'm ago';
  if (d < 86400) return Math.round(d / 3600) + 'h ago';
  if (d < 172800) return 'Yesterday';
  if (d < 604800) return Math.round(d / 86400) + ' days ago';
  const dt = new Date(iso);
  return dt.toLocaleDateString(undefined, dt.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------- player ----------
const player = createPlayer($('#stage'), $('#yt'), {
  onEnded: () => next(),
  onVideo: () => layout(),
  onStall: (set, why) => {
    console.warn('YouTube playback problem:', why, set.embed);
    S.stalled = { hid: set.hid, why };
    const n = $('#stallNote');
    if (n && location.hash.slice(1) === set.hid) n.hidden = false;
  },
  onChange: (set) => {
    $('#dock').hidden = !set;
    $('#dockHint').hidden = true;
    if (set) {
      $('#dockTitle').textContent = label(set);
      $('#dockLink').href = '#' + set.hid;
      $('#dockArt').innerHTML = set.thumb ? `<img src="${esc(set.thumb)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
    }
    dockState();
    dockFollow();
    layout();
  },
  onState: (on) => {
    if (on) $('#dockHint').hidden = true;
    const cur = player.current;
    if (on && cur && !S.logged.has(cur.hid)) {
      // Kept on this phone only: the starting point for recommendations tuned to the listener.
      S.logged.add(cur.hid);
      S.history = [{ hid: cur.hid, djIds: cur.djIds, source: cur.source, platform: cur.platform, t: Date.now(), secs: 0 }, ...S.history.filter((x) => x.hid !== cur.hid)].slice(0, 300);
      store.set('history', S.history);
    }
    dockState();
    const b = $('#playBtn');
    if (b && player.current?.hid === b.dataset.hid) b.textContent = on ? 'Pause ▮▮' : 'Play ▶';
    layout();
  }
});

// YouTube's player is one element for the whole visit (#yt). On a YouTube set's page it sits over
// the page's video slot, full width, like cover art, also while it is only cued for a one-tap start.
// Anywhere else, while a YouTube set plays, it shrinks to a 200 x 200 px tile inside the player bar:
// YouTube's rules allow a smaller player but never one under 200 x 200 px, covered or hidden.
// It is never moved in the page (that would restart it), only placed over other elements.
function layout() {
  requestAnimationFrame(() => {
    const cur = player.current, slot = $('#heroSlot'), dock = $('#dock'), box = $('#yt');
    const hero = !!(slot && player.ytVideo && slot.dataset.embed === player.ytVideo);
    const mini = !hero && cur?.platform === 'youtube';
    document.body.classList.toggle('hero', hero);
    document.body.classList.toggle('ytmini', mini);
    dockState();
    document.body.style.setProperty('--dock', cur ? dock.offsetHeight + 'px' : '0px');
    if (hero) {
      const r = slot.getBoundingClientRect();
      Object.assign(box.style, { position: 'absolute', left: r.left + window.scrollX + 'px', top: r.top + window.scrollY + 'px', width: r.width + 'px', height: r.height + 'px' });
    } else if (mini) {
      const r = dock.getBoundingClientRect();
      Object.assign(box.style, { position: 'fixed', left: r.left + 1.5 + 'px', top: r.bottom - 201.5 + 'px', width: '200px', height: '200px' });
    } else {
      Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0px', width: '200px', height: '200px' });
    }
  });
}
document.fonts?.ready.then(() => layout());
window.addEventListener('load', () => layout());
window.addEventListener('resize', layout);
window.qPlayer = player; // for diagnostics
$('#dockClose').onclick = () => player.stop();
setInterval(() => {
  const cur = player.current;
  if (!player.playing || !cur) return;
  const h = S.history.find((x) => x.hid === cur.hid);
  if (h) { h.secs = (h.secs || 0) + 10; h.t = Date.now(); store.set('history', S.history); }
}, 10000);
function dockState() {
  const cur = player.current;
  if (!cur) return;
  $('#dockSub').textContent = `${cur.who} · ${PLAT[cur.platform]}`;
  $('#dockPlay').textContent = player.playing ? '❚❚' : '▶';
  $('#dockPlay').setAttribute('aria-label', player.playing ? 'Pause' : 'Play');
  $('#dock').classList.toggle('on', player.playing);
}
$('#dockPlay').onclick = () => {
  const cur = player.current;
  if (!cur) return;
  if (player.playing) player.pause(); else start(S.setByHid.get(cur.hid) || cur);
};
function dockFollow() {
  const b = $('#dockFollow'), d = player.current?.djIds?.[0];
  b.hidden = !d;
  if (!d) return;
  const on = S.follows.has(d);
  b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', (on ? 'Unfollow ' : 'Follow ') + (S.djById.get(d)?.name || player.current.who));
  b.textContent = on ? '✓' : '+';
}
$('#dockFollow').onclick = () => { const d = player.current?.djIds?.[0]; if (d) { toggleFollow(d); dockFollow(); if (location.hash.slice(1) === player.current.hid) render(); } };
function toggleFollow(id) { S.follows.has(id) ? S.follows.delete(id) : S.follows.add(id); store.set('follows', [...S.follows]); }
$('#dockNext').onclick = () => next();

async function start(set, t) {
  const ok = await player.play(playable(set), t);
  if (!ok && player.current?.id === set.id && !document.body.classList.contains('hero')) {
    // iPhone blocked starting sound from our button: point at the platform's own play button.
    $('#dockHint').hidden = false;
    layout();
  }
}
function next() {
  const cur = player.current;
  const i = cur ? S.queue.indexOf(cur.hid) : -1;
  const n = S.queue[i + 1] && S.setByHid.get(S.queue[i + 1]);
  if (n) { start(n); if (location.hash.startsWith('#s')) location.hash = n.hid; }
  else player.stop();
}

// ---------- rows ----------
function row(s, list, why = '') {
  const isNew = S.lastVisit && s.published > S.lastVisit;
  const ini = esc(initials(s.who)).replace(/'/g, '');
  const art = s.thumb
    ? `<span class="art pic"><img src="${esc(s.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.remove('pic');this.replaceWith('${ini}')"></span>`
    : `<span class="art">${ini}</span>`;
  const dj = s.djIds?.[0];
  return `<div class="row" data-hid="${s.hid}" data-q="${list}">
    <a href="#${s.hid}" data-q="${list}" aria-label="Open ${esc(s.title)}">${art}</a>
    <div class="meta">
      <span class="who">${esc(s.who)}</span>
      <a class="ttl" href="#${s.hid}" data-q="${list}">${esc(label(s))}</a>
      <span class="line">${why ? `<span class="why">${why}</span>` : ''}${s.views ? `<span>${views(s.views)} ${s.platform === 'youtube' ? 'views' : 'plays'}</span>` : ''}${s.duration ? `<span>${dur(s.duration)}</span>` : ''}</span>
      <span class="line2"><span class="src">${ago(s.published)} · ${esc(s.source)} ·</span><span class="tag">${PLAT[s.audio?.platform || s.platform]}</span></span>
    </div>${dj ? `<button class="fol" data-toggle="${dj}" aria-pressed="${S.follows.has(dj)}" aria-label="${S.follows.has(dj) ? 'Unfollow' : 'Follow'} ${esc(s.who)}">${S.follows.has(dj) ? '✓' : '+'}</button>` : ''}</div>`;
}
const lists = {};
function listHtml(name, sets, empty) {
  lists[name] = sets.map((s) => s.hid);
  return sets.length ? sets.map((s) => row(s, name)).join('') : `<p class="empty">${empty}</p>`;
}
view.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-q]');
  if (a) { S.queue = lists[a.dataset.q] || []; return; }
  // Tapping anywhere on a set row opens that set (the + button keeps its own job).
  const r = e.target.closest('.row[data-hid]');
  if (r && !e.target.closest('button,a')) { S.queue = lists[r.dataset.q] || []; location.hash = r.dataset.hid; }
});

const chips = (items, cur, attr) => `<div class="chips" role="group">${items.map(([k, l]) => `<button class="chip" data-${attr}="${k}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
const platChips = () => chips([['all', 'All'], ['mixcloud', 'Mixcloud'], ['soundcloud', 'SoundCloud'], ['youtube', 'YouTube']], S.platform, 'plat');
const byPlat = (s) => !s.twinOf && (S.platform === 'all' || s.platform === S.platform || s.audio?.platform === S.platform) && !(S.locked && !S.premium && s.platform === 'youtube' && !s.audio);
const lockChip = () => `<div class="chips"><button class="chip" id="lockChip" aria-pressed="${S.locked}">${S.locked ? '✓ ' : ''}Plays with screen locked</button></div>`;
const catalogueEmpty = () => 'The catalogue is filling up. It updates every 30 minutes.';

// ---------- DJ pickers ----------
function djButton(d, attr, on) {
  const n = count(d.id);
  return `<button class="pick${n ? '' : ' quiet'}" data-${attr}="${d.id}" aria-pressed="${on}"><b>${esc(d.name)}</b><span>${n ? nSets(n) : esc(d.genre)}${d.auto && n ? ' · ' + esc(d.genre) : ''}</span></button>`;
}
function djSections(attr, isOn) {
  const q = S.djQuery.trim().toLowerCase();
  if (q) {
    const hits = S.djs.filter((d) => d.name.toLowerCase().includes(q)).sort((a, b) => count(b.id) - count(a.id)).slice(0, 60);
    return hits.length ? `<div class="grid">${hits.map((d) => djButton(d, attr, isOn(d.id))).join('')}</div>` : '<p class="empty">No DJ by that name yet.</p>';
  }
  const active = S.djs.filter((d) => count(d.id) > 0).sort((a, b) => count(b.id) - count(a.id));
  const genres = [...new Set(S.djs.filter((d) => !d.auto).map((d) => d.genre))];
  return `<h2>MOST SETS RIGHT NOW</h2><div class="grid">${active.slice(0, 12).map((d) => djButton(d, attr, isOn(d.id))).join('')}</div>
    ${genres.map((g) => `<h2>${esc(g.toUpperCase())}</h2><div class="grid">${S.djs.filter((d) => !d.auto && d.genre === g)
      .sort((a, b) => count(b.id) - count(a.id) || a.name.localeCompare(b.name)).map((d) => djButton(d, attr, isOn(d.id))).join('')}</div>`).join('')}
    <h2>RADIO SHOWS &amp; HOSTS <small>${S.djs.filter((d) => d.auto).length}</small></h2>
    <div class="grid">${S.djs.filter((d) => d.auto).sort((a, b) => count(b.id) - count(a.id)).slice(0, 30).map((d) => djButton(d, attr, isOn(d.id))).join('')}</div>
    <p class="note">Search above to find any of the ${S.djs.length} DJs and shows.</p>`;
}
const djSearch = () => `<label class="search"><svg class="i" viewBox="0 0 24 24" style="color:var(--lime)"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
  <input id="djq" type="search" value="${esc(S.djQuery)}" placeholder="Find a DJ or radio show" autocomplete="off" aria-label="Find a DJ"></label>`;

// ---------- views ----------
function card(s) {
  const ini = esc(initials(s.who)).replace(/'/g, '');
  return `<a class="card" href="#${s.hid}" data-q="follow-strip">
    <span class="cart${s.thumb ? ' pic' : ''}">${s.thumb ? `<img src="${esc(s.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.remove('pic');this.replaceWith('${ini}')">` : ini}</span>
    <span class="who">${esc(s.who)}</span><span class="ttl">${esc(label(s))}</span></a>`;
}
function remember(hids) {
  const now = Date.now();
  let changed = false;
  for (const h of hids) {
    const v = S.seen[h];
    if (v && v.t >= S.visit) continue; // already counted this visit
    S.seen[h] = { n: v && now - v.t < 2 * 864e5 ? v.n + 1 : 1, t: now }; changed = true;
  }
  for (const [h, v] of Object.entries(S.seen)) if (now - v.t > 3 * 864e5) { delete S.seen[h]; changed = true; }
  if (changed) store.set('seen', S.seen);
}
function home() {
  const curated = new Set(S.djs.filter((d) => !d.auto).map((d) => d.id));
  const pool = S.sets.filter(byPlat);
  const djGenre = new Map(S.djs.filter((d) => !d.auto).map((d) => [d.id, d.genre]));
  // What earlier visits showed near the top (not this visit's, or a re-render would push them down).
  const seen = Object.fromEntries(Object.entries(S.seen).filter(([, v]) => v.t < S.visit));
  const ranked = rankSets(pool, { follows: S.follows, history: S.history, curated, djGenre, seed: S.seed, seen, limit: 80 });
  remember(ranked.slice(0, 12).map((r) => r.s.hid));
  const mine = S.follows.size ? pool.filter((s) => s.djIds?.some((d) => S.follows.has(d))).slice(0, 10) : [];
  lists['follow-strip'] = mine.map((s) => s.hid);
  lists.home = ranked.map((r) => r.s.hid);
  return `${brandBar('<a class="btn" href="#search" aria-label="Search">Search</a>')}
    ${mine.length ? `<h2>FROM DJS YOU FOLLOW <small><a href="#following">${S.follows.size} followed</a></small></h2><div class="strip">${mine.map(card).join('')}</div>` : ''}
    <div class="h1row"><h1 style="font-size:26px;margin-top:18px">${S.follows.size || S.history.length ? 'For you' : 'Top new sets'}</h1><button class="chip" id="mixBtn" aria-label="Show a new mix">↻ New mix</button></div>
    <p class="sub">${S.follows.size || S.history.length ? 'Popular new sets, tuned to the DJs you follow and what you listen to. A fresh mix each visit.' : 'Popular new sets from the last 30 days, in a fresh mix each visit. The more you listen and follow, the more it learns your taste.'}</p>
    ${platChips()}${lockChip()}
    ${ranked.length ? ranked.map((r) => row(r.s, 'home', r.why)).join('') : `<p class="empty">${S.sets.length ? 'Nothing new on this platform in the last 30 days.' : catalogueEmpty()}</p>`}`;
}
const G_LOGO = `<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.5 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.2z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.2-8.4 2.2-6.3 0-11.6-4.2-13.5-9.9l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg>`;
const googleBtn = (id = 'gBtn') => `<button class="gbtn" id="${id}">${G_LOGO}<span>Continue with Google</span></button>`;
function account() {
  if (!auth.enabled) return '';
  const u = auth.currentUser();
  return `<h2>ACCOUNT</h2>${u
    ? `<p class="note">Signed in as <b>${esc(u.email)}</b>. Your follows, saved sets and listening history are kept on every device you sign in on.</p>
       <div class="btns"><button class="btn" id="outBtn">Sign out</button><button class="btn" id="delBtn">Delete account</button></div>`
    : `<p class="note">Optional. Keeps your follows, saved sets and listening history on every device. Listening never needs an account.</p>${googleBtn()}`}
    <p class="note"><a class="lnk" href="#privacy">Privacy</a></p>`;
}
function askToSignIn() {
  if (!auth.enabled || auth.currentUser()) return;
  const last = store.get('signinAsked', 0);
  if (Date.now() - last < 7 * 864e5 || $('#toast')) return;
  store.set('signinAsked', Date.now());
  const t = document.createElement('div');
  t.id = 'toast'; t.className = 'toast';
  t.innerHTML = `<p>Keep your follows and saved sets on every device.</p>${googleBtn('gToast')}<button class="lnk" id="toastNo">Not now</button>`;
  document.body.appendChild(t);
  $('#gToast').onclick = () => auth.signIn();
  $('#toastNo').onclick = () => t.remove();
  setTimeout(() => t.remove(), 15000);
}
function privacy() {
  return `${brandBar(backBtn())}<h1>Privacy</h1>
    <p class="note">Q.aggregator is run by Maplesun Limited, the data controller for the account feature. Contact: <b>[PRIVACY CONTACT EMAIL]</b>.</p>
    <h2>WITHOUT AN ACCOUNT</h2>
    <p class="note">Follows, saved sets and listening history stay in this browser on this device. Nothing about you is sent to us.</p>
    <h2>WITH AN ACCOUNT</h2>
    <p class="note">If you choose "Continue with Google", we receive your Google email address and keep it with your follows, saved sets and listening history (which sets you played and for how long), so they work on every device and, later, to recommend sets. We do not sell it or use it for advertising.</p>
    <p class="note">Basis: providing the service you asked for (contract). Stored with Supabase (our database provider) in the EU region; sign-in by Google. Kept until you delete your account.</p>
    <p class="note">Delete your account at any time from the DJs tab: the login and everything stored with it are erased at once. You can also ask us for a copy or correction, and complain to your data protection authority.</p>
    <h2>THE PLAYERS</h2>
    <p class="note">Sets play in YouTube's, Mixcloud's and SoundCloud's own players, which are governed by those companies' privacy policies.</p>`;
}
async function admin() {
  const st = await auth.adminStats();
  const box = $('#adminStats');
  if (!box) return;
  if (!st) { box.innerHTML = '<p class="note">Sign in with the admin Google account first.</p>'; return; }
  if (st.error) { box.innerHTML = `<p class="note">${esc(st.error)}</p>`; return; }
  const rows = [['Accounts', st.accounts], ['New in 7 days', st.new_7d], ['Signed in, 7 days', st.signed_in_7d], ['Signed in, 30 days', st.signed_in_30d], ['Listening, 7 days', st.active_7d], ['Follows', st.follows], ['Saved sets', st.saved]];
  box.innerHTML = `<div class="grid">${rows.map(([k, v]) => `<div class="pick"><b>${v}</b><span>${k}</span></div>`).join('')}</div>`;
}

function following() {
  const st = S.status;
  const okN = st?.sources?.filter((x) => x.ok).length ?? 0;
  const mine = S.djs.filter((d) => S.follows.has(d.id));
  return `${brandBar()}<h1>DJs</h1>
    <p class="sub">${S.follows.size} followed. Tap to follow or unfollow. New sets from DJs you follow show at the top of Home.</p>
    ${mine.length ? `<div class="grid" style="margin-top:12px">${mine.map((d) => djButton(d, 'toggle', true)).join('')}</div>` : ''}
    ${djSearch()}<div id="djlist">${djSections('toggle', (id) => S.follows.has(id))}</div>
    ${account()}
    <h2>YOUTUBE PREMIUM</h2>
    <div class="chips"><button class="chip" id="premChip" aria-pressed="${S.premium}">${S.premium ? '✓ ' : ''}I have YouTube Premium</button></div>
    <p class="note">On: video-only sets open in the YouTube app (tracklist taps jump to that track), where Premium keeps them playing with the screen locked. Sets with an audio copy still play here.</p>
    <h2>INSTALL</h2>
    <p class="note">On iPhone: open this page in Safari, tap Share, then Add to Home Screen.</p>
    <h2>CATALOGUE</h2>
    <p class="note">${st?.lastRun ? `Updated ${ago(st.lastRun)} from ${okN} of ${st.sources.length} sources. ` : ''}${S.sets.length} sets indexed. No audio is stored here: every set plays in its platform's own player.</p>`;
}
function search() {
  const q = S.query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (s) => [s.who, s.title, s.where, s.source, ...(s.djIds || []).map((d) => S.djById.get(d)?.genre || '')].join(' ').toLowerCase();
  const minLen = { any: 0, h1: 3600, h2: 7200 }[S.length];
  const hits = S.sets.filter((s) => byPlat(s) && (!minLen || (s.duration || 0) >= minLen) && q.every((w) => hay(s).includes(w)));
  const djHits = q.length ? S.djs.filter((d) => q.every((w) => d.name.toLowerCase().includes(w))).sort((a, b) => count(b.id) - count(a.id)).slice(0, 6) : [];
  return `${brandBar()}<h1>Search</h1>
    <label class="search"><svg class="i" viewBox="0 0 24 24" style="color:var(--lime)"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input id="q" type="search" value="${esc(S.query)}" placeholder="DJ, venue, festival, radio show" autocomplete="off" aria-label="Search sets"></label>
    ${platChips()}${lockChip()}
    ${chips([['any', 'Any length'], ['h1', '1h+'], ['h2', '2h+']], S.length, 'len')}
    <div id="results">
      ${djHits.length ? `<h2>DJS &amp; SHOWS</h2><div class="grid">${djHits.map((d) => `<a class="pick" href="#dj-${d.id}"><b>${esc(d.name)}</b><span>${nSets(count(d.id))}</span></a>`).join('')}</div><h2>SETS</h2>` : ''}
      <p class="sub" style="margin-top:12px">${nSets(hits.length)} · newest first</p>
      ${listHtml('search', hits.slice(0, 120), S.sets.length ? 'No sets match. Try a DJ name, a city or a club.' : catalogueEmpty())}
    </div>`;
}
function saved() {
  const list = S.sets.filter((s) => S.saved.has(s.hid));
  return `${brandBar()}<h1>Saved</h1><p class="sub">${nSets(list.length)} saved</p>${listHtml('saved', list, 'Tap Save on any set to keep it here.')}`;
}
function dj(id) {
  const d = S.djById.get(id);
  if (!d) return `${brandBar()}<p class="empty">Not found. <a href="#home">Back home</a></p>`;
  const list = S.sets.filter((s) => s.djIds?.includes(id) && byPlat(s));
  const srcs = [...new Set(S.sets.filter((s) => s.djIds?.includes(id)).map((s) => s.source))];
  const f = S.follows.has(id);
  return `${brandBar(backBtn())}
    <div class="djhead"><div class="avatar">${esc(initials(d.name))}</div><div><h1 style="margin:0">${esc(d.name)}</h1><p class="sub">${esc(d.auto ? 'On ' + d.genre : d.genre)}</p></div></div>
    <div class="btns"><button class="btn ${f ? 'ghost-lime' : 'lime'}" data-toggle="${id}">${f ? 'Following ✓' : 'Follow'}</button></div>
    ${srcs.length ? `<p class="note">Found on: ${srcs.map(esc).join(' · ')}</p>` : ''}
    ${platChips()}${lockChip()}
    <h2>SETS <small>${list.length}</small></h2>
    ${listHtml('dj', list, 'No sets indexed yet. New ones appear here as they are posted.')}`;
}
function setPage(s) {
  const mine = player.current?.hid === s.hid;
  const sv = S.saved.has(s.hid);
  const djs = (s.djIds || []).map((d) => S.djById.get(d)).filter(Boolean);
  if (!S.queue.includes(s.hid)) S.queue = [s.hid];
  const qi = S.queue.indexOf(s.hid);
  const upNext = S.queue.slice(qi + 1, qi + 4).map((h) => S.setByHid.get(h)).filter(Boolean);
  const vid = isVideo(s);
  const art = s.thumb ? `<div class="cover"><img src="${esc(s.thumb)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>` : '';
  const pl = playable(s);
  return `${brandBar(backBtn())}
    ${vid && !handoff(s) ? `<div id="heroSlot" class="heroslot" data-hid="${s.hid}" data-embed="${esc(pl.embed)}"${s.thumb ? ` style="background-image:url('${esc(s.thumb)}')"` : ''}></div>` : art}
    <p class="kicker">${esc(djs.map((d) => d.name).join(' · ') || s.who)}</p>
    <h1 style="margin-top:0;font-size:24px">${esc(label(s))}</h1>
    <p class="sub">${esc(s.source)} · ${ago(s.published)}${s.duration ? ' · ' + dur(s.duration) : ''} · <span class="tag">${PLAT[pl.platform]}${vid ? ' · video' : ''}</span></p>
    <div class="btns">
      ${handoff(s) ? `<a class="btn lime" id="ytOpen" href="https://www.youtube.com/watch?v=${esc(pl.embed)}" target="_blank" rel="noopener">Play in YouTube ▶</a>` : `<button class="btn lime" id="playBtn" data-hid="${s.hid}">${mine && player.playing ? 'Pause ▮▮' : 'Play ▶'}</button>`}
      <button class="btn" id="saveBtn" aria-pressed="${sv}">${sv ? 'Saved ✓' : 'Save'}</button>
    </div>
    ${s.audio ? `<div class="btns"><button class="btn" id="vidBtn">${vid ? 'Audio only · plays with screen locked' : 'Watch the video instead'}</button></div>` : ''}
    <p class="note stall" id="stallNote" ${S.stalled?.hid === s.hid ? '' : 'hidden'}>YouTube won't stream this here: it keeps restarting${S.stalled?.why?.startsWith('error') ? ' (' + esc(S.stalled.why) + ')' : ''}. YouTube has flagged this connection. Turning your VPN on or off, or changing network, usually fixes it; then tap Play again${s.audio ? ', or use the audio copy' : ''}. <a class="lnk" href="${esc(s.url)}" target="_blank" rel="noopener">Open in YouTube ↗</a></p>
    <p class="note">${s.audio ? (vid ? 'Video from YouTube. YouTube stops when the phone locks; switch to audio to keep listening.' : `Audio from ${esc(s.audio.source)} on ${PLAT[s.audio.platform]}: keeps playing with the screen locked.`)
      : handoff(s) ? 'Opens in the YouTube app. With YouTube Premium it keeps playing when the phone locks.'
      : vid ? 'Video from YouTube. YouTube stops when the phone locks. No audio copy of this set has been found yet; it is checked every 30 minutes.' : 'Keeps playing with the screen locked.'}</p>
    <h2>TRACKLIST <small>${s.tracklist?.length ? s.tracklist.length + ' cues · tap to jump' : 'none published'}</small></h2>
    <div id="trks">${(s.tracklist || []).map((t, i) => `<button class="trk" data-t="${t.t}" data-i="${i}"><time>${clock(t.t)}</time><span>${esc(t.text)}</span></button>`).join('') || `<p class="note">The uploader hasn't posted timestamps for this set.</p>`}</div>
    ${djs.length ? `<h2>THE DJ${djs.length > 1 ? 'S' : ''}</h2>${djs.slice(0, 3).map((d) => `<p class="djname">${esc(d.name)}</p><div class="btns" style="margin-top:6px"><button class="btn ${S.follows.has(d.id) ? 'ghost-lime' : ''}" data-toggle="${d.id}">${S.follows.has(d.id) ? 'Following ✓' : '＋ Follow'}</button><a class="btn" href="#dj-${d.id}">All their sets →</a></div>`).join('')}` : ''}
    ${upNext.length ? `<h2>UP NEXT</h2>${listHtml('queue-view', upNext, '')}` : ''}
    <p class="note"><a class="lnk" id="handoff" href="${esc(pl.url)}" target="_blank" rel="noopener">Open on ${PLAT[pl.platform]} ↗</a></p>`;
}

// ---------- routing ----------
function render() {
  clearInterval(S.timer);
  const h = location.hash.slice(1) || 'home';
  const isSet = S.setByHid.has(h);
  const tab = h.startsWith('dj-') ? 'following' : isSet ? '' : h;
  document.querySelectorAll('nav.tabs a').forEach((a) => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  lists['queue-view'] = S.queue;
  const html = h === 'privacy' ? privacy() : h === 'admin' ? `${brandBar(backBtn())}<h1>Users</h1><div id="adminStats"><p class="note">Loading…</p></div>`
    : h === 'home' ? home() : h === 'search' ? search() : h === 'following' ? following() : h === 'saved' ? saved()
    : h.startsWith('dj-') ? dj(h.slice(3)) : isSet ? setPage(S.setByHid.get(h)) : home();
  view.innerHTML = html;
  bind(h);
  layout();
  window.scrollTo(0, 0);
}

function bind(h) {
  view.querySelectorAll('[data-plat]').forEach((b) => b.onclick = () => { S.platform = b.dataset.plat; render(); });
  const mb = $('#mixBtn'); if (mb) mb.onclick = () => { S.seed = (Math.random() * 2 ** 31) | 0; S.visit = Date.now(); render(); };
  if (h === 'admin') admin();
  const gb = $('#gBtn'); if (gb) gb.onclick = () => auth.signIn();
  const ob = $('#outBtn'); if (ob) ob.onclick = async () => { await auth.signOut(); render(); };
  const db = $('#delBtn'); if (db) db.onclick = async () => {
    if (!confirm('Delete your Q account and everything stored with it? This cannot be undone. Follows and saved sets stay on this phone.')) return;
    try { await auth.deleteAccount(); render(); } catch (e) { alert('Could not delete the account: ' + e.message); }
  };
  const pc = $('#premChip'); if (pc) pc.onclick = () => { S.premium = !S.premium; store.set('premium', S.premium); render(); };
  const lc = $('#lockChip'); if (lc) lc.onclick = () => { S.locked = !S.locked; store.set('locked', S.locked); render(); };
  view.querySelectorAll('[data-len]').forEach((b) => b.onclick = () => { S.length = b.dataset.len; render(); });
  const startBtn = $('#startBtn');
  if (startBtn) startBtn.onclick = () => { if (!S.picking.size) return; S.follows = new Set(S.picking); store.set('follows', [...S.follows]); render(); };
  const djq = $('#djq');
  if (djq) djq.oninput = () => {
    S.djQuery = djq.value;
    const attr = h === 'following' ? 'toggle' : 'pick';
    $('#djlist').innerHTML = djSections(attr, (id) => (attr === 'pick' ? S.picking : S.follows).has(id));
  };
  const q = $('#q');
  if (q) q.oninput = () => {
    S.query = q.value;
    const tmp = document.createElement('div'); tmp.innerHTML = search();
    $('#results').replaceWith(tmp.querySelector('#results'));
  };

  const s = S.setByHid.get(h);
  if (!s) return;
  // Put the platform's player on screen straight away, so the first tap can start it.
  if (handoff(s)) { if (player.current?.id === s.id) player.stop(); }
  else if (!player.current || (!player.playing && player.current.id !== s.id)) player.load(playable(s));
  // Something else is playing: cue this page's video anyway, so one tap switches to it.
  else if (player.current.id !== s.id && isVideo(s)) player.preview(playable(s));
  else if (player.current.id === s.id && player.current.platform !== playable(s).platform && !player.playing) player.load(playable(s));
  layout();
  const vb = $('#vidBtn');
  if (vb) vb.onclick = async () => {
    const same = player.current?.id === s.id, was = same && player.playing;
    const t = same ? await player.time() : 0;
    S.video.has(s.hid) ? S.video.delete(s.hid) : S.video.add(s.hid);
    if (same) player.load(playable(s), { start: t });
    render();
    if (was) start(s, t);
  };

  if ($('#playBtn')) $('#playBtn').onclick = () => {
    if (player.current?.id === s.id && player.playing) return player.toggle();
    start(s);
  };
  $('#saveBtn').onclick = () => {
    S.saved.has(s.hid) ? S.saved.delete(s.hid) : S.saved.add(s.hid);
    store.set('saved', [...S.saved]);
    $('#saveBtn').textContent = S.saved.has(s.hid) ? 'Saved ✓' : 'Save';
  };
  view.querySelectorAll('.trk').forEach((b) => b.onclick = () => handoff(s)
    ? window.open(`https://www.youtube.com/watch?v=${playable(s).embed}&t=${Number(b.dataset.t)}s`, '_blank', 'noopener')
    : start(s, Number(b.dataset.t)));
  S.timer = setInterval(async () => {
    if (player.current?.hid !== s.hid) return;
    const t = await player.time();
    const cues = s.tracklist || [];
    let k = -1; cues.forEach((c, i) => { if (t >= c.t) k = i; });
    view.querySelectorAll('.trk').forEach((b) => b.classList.toggle('now', Number(b.dataset.i) === k));
    const a = $('#handoff');
    if (a && isVideo(s) && t > 5) a.href = `https://www.youtube.com/watch?v=${s.embed}&t=${Math.floor(t)}s`;
  }, 1000);
}

// One delegated handler for follow / pick buttons, including ones redrawn by the DJ search.
function onPick(e) {
  const t = e.target.closest('[data-toggle],[data-pick]');
  if (!t || !view.contains(t)) return;
  if (t.dataset.toggle) {
    const id = t.dataset.toggle;
    toggleFollow(id);
    dockFollow();
    const h = location.hash.slice(1);
    if (h.startsWith('dj-') || S.setByHid.has(h)) return render();
    view.querySelectorAll(`[data-toggle="${CSS.escape(id)}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', S.follows.has(id));
      if (b.classList.contains('fol')) b.textContent = S.follows.has(id) ? '✓' : '+';
    });
  } else {
    const id = t.dataset.pick;
    S.picking.has(id) ? S.picking.delete(id) : S.picking.add(id);
    t.setAttribute('aria-pressed', S.picking.has(id));
    $('#startBtn').textContent = S.picking.size ? `Follow ${S.picking.size} and start` : 'Pick at least one';
  }
}
view.addEventListener('click', onPick);

window.addEventListener('hashchange', render);

async function boot() {
  document.title = BRAND;
  const j = (f) => fetch(f, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [djs, sets, status] = await Promise.all([j('data/djs.json'), j('data/sets.json'), j('data/status.json')]);
  S.sets = (sets || []).map((s) => ({ ...s, hid: hid(s.id) }));
  S.setByHid = new Map(S.sets.map((s) => [s.hid, s]));
  for (const s of S.sets) if (!s.twinOf) for (const d of s.djIds || []) S.counts.set(d, (S.counts.get(d) || 0) + 1);
  // Profiles made from set titles (radio shows, DJs not on the list yet).
  const auto = new Map();
  for (const s of S.sets) if (s.auto && s.djIds?.[0] && !auto.has(s.djIds[0])) auto.set(s.djIds[0], { id: s.djIds[0], name: s.who, genre: s.source, auto: true });
  S.djs = [...(djs || []), ...auto.values()].sort((a, b) => a.name.localeCompare(b.name));
  S.djById = new Map(S.djs.map((d) => [d.id, d]));
  S.status = status;
  render();
  setTimeout(() => store.set('lastVisit', new Date().toISOString()), 4000);
  let synced = null;
  auth.onUser(async (u) => {
    if (!u || synced === u.id) { if (!u) synced = null; return; }
    synced = u.id;
    const remote = await auth.load();
    const m = auth.merge(snapshot(), remote);
    S.follows = new Set(m.follows); S.saved = new Set(m.saved); S.history = m.history;
    for (const [k, v] of Object.entries(m)) { try { localStorage.setItem('jetset:' + k, JSON.stringify(v)); } catch {} }
    auth.save(m);
    $('#toast')?.remove();
    render();
  });
  auth.start();
}
boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
