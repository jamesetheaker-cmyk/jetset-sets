// Ranks sets for the home screen. Pure function: no network, no page, so it can be tested.
//
// 1. Quality, all on a 0–1 scale, led by popularity:
//      heat    views per day since it went up, ranked within its platform
//              (a YouTube view and a Mixcloud play aren't comparable)
//      size    total views, ranked the same way
//      artist  how this DJ's other sets have done (track record)
//      fresh   how new it is
// 2. Taste: what this listener follows and how long they listen, by DJ, genre and channel.
//    It starts at zero and grows with every follow and every listen, so a new listener sees
//    popularity, and a regular sees their own taste. Sets they've already heard drop down.
// 3. Variety: each visit draws a fresh order. Strong sets still lead, but neighbours swap,
//    sets shown on recent visits step back, and every fifth slot goes to something from a
//    genre or channel not yet on screen.
// 4. Spread: one DJ or one channel can't fill the top of the list.

const DAY = 864e5;

function ranker(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return (x) => {
    if (!Number.isFinite(x) || !v.length) return null;
    let lo = 0, hi = v.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x) lo = m + 1; else hi = m; }
    return v.length === 1 ? 0.5 : lo / (v.length - 1);
  };
}

// Small seeded random number generator, so one visit's order is stable while browsing.
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gumbel = (r) => -Math.log(-Math.log(Math.min(1 - 1e-12, Math.max(1e-12, r()))));
const squash = (x, k) => Math.tanh(Math.max(0, x) / k); // 0 → 0, grows and levels off

// How much one listen says about taste: a long listen counts fully, a quick skip counts against.
function listenWeight(h, now) {
  const secs = h.secs;
  const w = secs == null ? 0.3 : secs >= 600 ? 1 : secs >= 120 ? 0.5 : secs < 45 ? -0.5 : 0.1;
  return w * Math.pow(0.5, (now - (h.t || now)) / (30 * DAY)); // a month-old listen counts half
}

export function buildTaste({ follows = new Set(), history = [], djGenre = new Map(), now = Date.now() } = {}) {
  const dj = new Map(), genre = new Map(), src = new Map(), heard = new Map();
  const add = (m, k, w) => k && m.set(k, (m.get(k) || 0) + w);
  for (const d of follows) { add(dj, d, 2); add(genre, djGenre.get(d), 1); }
  let events = 0;
  for (const h of history) {
    const w = listenWeight(h, now);
    events++;
    for (const d of h.djIds || []) { add(dj, d, w); add(genre, djGenre.get(d), w * 0.6); }
    add(src, h.source, w * 0.5);
    add(heard, h.hid, h.secs || 60);
  }
  // 0 with no signals; 1 after about ten listens or five follows.
  const confidence = Math.min(1, (events + 2 * follows.size) / 10);
  return { dj, genre, src, heard, confidence, follows };
}

export function rankSets(sets, {
  now = Date.now(), follows = new Set(), history = [], curated = new Set(), djGenre = new Map(),
  seed = 1, temperature = 0.03, seen = {}, maxAgeDays = 30, limit = 80, exploreEvery = 5
} = {}) {
  const age = (s) => Math.max(0.5, (now - new Date(s.published)) / DAY);
  const hasViews = (s) => Number.isFinite(s.views) && s.views > 0;

  const byPlat = {};
  for (const s of sets) if (hasViews(s)) (byPlat[s.platform] ||= []).push(s);
  const sizeR = {}, heatR = {};
  for (const [p, list] of Object.entries(byPlat)) {
    sizeR[p] = ranker(list.map((s) => Math.log10(1 + s.views)));
    heatR[p] = ranker(list.map((s) => Math.log10(1 + s.views / age(s))));
  }
  const size = (s) => (hasViews(s) ? sizeR[s.platform]?.(Math.log10(1 + s.views)) : null);

  const rec = new Map();
  for (const s of sets) {
    const z = size(s);
    if (z == null) continue;
    for (const d of s.djIds || []) { const r = rec.get(d) || [0, 0]; r[0] += z; r[1]++; rec.set(d, r); }
  }
  const artist = (s) => {
    const vals = (s.djIds || []).map((d) => rec.get(d)).filter((r) => r && r[1] >= 2).map((r) => r[0] / r[1]);
    let a = vals.length ? Math.max(...vals) : 0.4;
    if ((s.djIds || []).some((d) => curated.has(d))) a = Math.min(1, a + 0.1);
    return a;
  };

  const taste = buildTaste({ follows, history, djGenre, now });
  const genreOf = (s) => djGenre.get((s.djIds || [])[0]) || s.source;

  const scored = sets.filter((s) => age(s) <= maxAgeDays).map((s) => {
    const a = age(s);
    const heat = hasViews(s) ? heatR[s.platform]?.(Math.log10(1 + s.views / a)) ?? 0.45 : 0.45;
    const sz = size(s) ?? 0.45;
    const art = artist(s);
    const fresh = Math.exp(-a / 7);
    const quality = 0.4 * heat + 0.15 * sz + 0.2 * art + 0.25 * fresh;

    const followed = (s.djIds || []).some((d) => follows.has(d));
    const djAff = Math.max(0, ...(s.djIds || []).map((d) => squash(taste.dj.get(d) || 0, 2)));
    const genreAff = squash(taste.genre.get(djGenre.get((s.djIds || [])[0])) || 0, 3);
    const srcAff = squash(taste.src.get(s.source) || 0, 2);
    const forYou = 0.3 * djAff + 0.12 * genreAff + 0.08 * srcAff;
    const personal = taste.confidence * forYou + (followed ? 0.15 : 0);

    // Already heard most of it: step back so Home stays about new sets.
    const heardSecs = taste.heard.get(s.hid) || 0;
    const heard = heardSecs >= 600 || (s.duration && heardSecs >= 0.6 * s.duration) ? 0.3 : 0;
    // Shown near the top on recent visits: step back a little each time, for two days.
    const v = seen[s.hid];
    const shown = v && now - v.t < 2 * DAY ? 0.05 * Math.min(4, v.n) : 0;

    const score = quality + personal - heard - shown;
    const why = followed ? 'You follow'
      : taste.confidence > 0.3 && forYou >= 0.18 ? 'For you'
      : heat >= 0.85 && hasViews(s) ? 'Trending'
      : a < 1.5 ? 'Just in'
      : art >= 0.8 ? 'Big name' : '';
    return { s, score, fresh, why, genre: genreOf(s) };
  });

  // A fresh draw each visit: score plus random noise, scaled by temperature (0 = fixed order).
  const r = rng(seed);
  for (const x of scored) x.key = temperature > 0 ? x.score / temperature + gumbel(r) : x.score;
  const unit = temperature > 0 ? 1 / temperature : 1;

  const out = [], perDj = new Map(), perSrc = new Map();
  const pool = scored.sort((x, y) => y.key - x.key);
  while (pool.length && out.length < limit) {
    const explore = exploreEvery && out.length >= 3 && (out.length + 1) % exploreEvery === 0;
    const recent = new Set(out.slice(-6).flatMap((o) => [o.genre, o.s.source]));
    let best = -1, bestVal = -Infinity;
    for (let i = 0; i < Math.min(pool.length, 80); i++) {
      const x = pool[i];
      if (explore && (recent.has(x.genre) || recent.has(x.s.source))) continue;
      const dj = Math.max(0, ...(x.s.djIds || []).map((d) => perDj.get(d) || 0));
      const val = x.key - unit * (0.15 * dj + 0.04 * (perSrc.get(x.s.source) || 0)) + (explore ? unit * 0.1 * x.fresh : 0);
      if (val > bestVal) { bestVal = val; best = i; }
    }
    if (best < 0) best = 0; // nothing different left: take the next best
    const [pick] = pool.splice(best, 1);
    if (explore && !pick.why) pick.why = 'Discover';
    for (const d of pick.s.djIds || []) perDj.set(d, (perDj.get(d) || 0) + 1);
    perSrc.set(pick.s.source, (perSrc.get(pick.s.source) || 0) + 1);
    out.push(pick);
  }
  return out.map(({ s, score, why }) => ({ s, score, why }));
}
