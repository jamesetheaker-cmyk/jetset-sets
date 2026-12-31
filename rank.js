// Ranks sets for the home screen. Pure function: no network, no page, so it can be tested.
//
// Each set scores on four things, all on a 0–1 scale:
//   heat      views per day since it went up, ranked against other sets on the same platform
//              (a YouTube view and a Mixcloud play aren't comparable, so each platform is ranked separately)
//   size      total views, ranked the same way
//   artist    how this DJ's other sets have done (their track record), ranked the same way
//   fresh     how new it is: halves about every 5 days
// plus a personal boost for DJs the listener follows or has played.
// A final pass stops one DJ or one channel filling the top of the list.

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

export function rankSets(sets, { now = Date.now(), follows = new Set(), history = [], curated = new Set(), maxAgeDays = 30, limit = 80 } = {}) {
  const age = (s) => Math.max(0.5, (now - new Date(s.published)) / DAY);
  const hasViews = (s) => Number.isFinite(s.views) && s.views > 0;

  // Per-platform rankers for size and heat.
  const byPlat = {};
  for (const s of sets) if (hasViews(s)) (byPlat[s.platform] ||= []).push(s);
  const sizeR = {}, heatR = {};
  for (const [p, list] of Object.entries(byPlat)) {
    sizeR[p] = ranker(list.map((s) => Math.log10(1 + s.views)));
    heatR[p] = ranker(list.map((s) => Math.log10(1 + s.views / age(s))));
  }
  const size = (s) => (hasViews(s) ? sizeR[s.platform]?.(Math.log10(1 + s.views)) : null);

  // Track record: average size rank of each DJ's sets in the catalogue.
  const rec = new Map();
  for (const s of sets) {
    const z = size(s);
    if (z == null) continue;
    for (const d of s.djIds || []) { const r = rec.get(d) || [0, 0]; r[0] += z; r[1]++; rec.set(d, r); }
  }
  const artist = (s) => {
    const vals = (s.djIds || []).map((d) => rec.get(d)).filter((r) => r && r[1] >= 2).map((r) => r[0] / r[1]);
    let a = vals.length ? Math.max(...vals) : 0.4;
    if ((s.djIds || []).some((d) => curated.has(d))) a = Math.min(1, a + 0.1); // names on the editorial list
    return a;
  };

  // What this listener has played: DJs and channels.
  const playedDj = new Map(), playedSrc = new Map();
  for (const h of history) {
    for (const d of h.djIds || []) playedDj.set(d, (playedDj.get(d) || 0) + 1);
    if (h.source) playedSrc.set(h.source, (playedSrc.get(h.source) || 0) + 1);
  }

  const scored = sets.filter((s) => age(s) <= maxAgeDays).map((s) => {
    const a = age(s);
    const heat = hasViews(s) ? heatR[s.platform]?.(Math.log10(1 + s.views / a)) ?? 0.45 : 0.45;
    const sz = size(s) ?? 0.45;
    const art = artist(s);
    const fresh = Math.exp(-a / 7);
    const followed = (s.djIds || []).some((d) => follows.has(d));
    const played = Math.min(3, Math.max(0, ...(s.djIds || []).map((d) => playedDj.get(d) || 0)));
    const personal = (followed ? 0.25 : 0) + 0.04 * played + (playedSrc.get(s.source) ? 0.03 : 0);
    const score = 0.35 * heat + 0.15 * sz + 0.2 * art + 0.3 * fresh + personal;
    const why = followed ? 'You follow' : heat >= 0.85 && hasViews(s) ? 'Trending' : a < 1.5 ? 'Just in' : art >= 0.8 ? 'Big name' : '';
    return { s, score, why };
  });

  // Diversity: each extra set from the same DJ or channel near the top costs a little.
  const out = [], perDj = new Map(), perSrc = new Map();
  const pool = scored.sort((x, y) => y.score - x.score);
  while (pool.length && out.length < limit) {
    let best = 0, bestVal = -Infinity;
    for (let i = 0; i < Math.min(pool.length, 60); i++) {
      const { s, score } = pool[i];
      const dj = Math.max(0, ...(s.djIds || []).map((d) => perDj.get(d) || 0));
      const val = score - 0.15 * dj - 0.04 * (perSrc.get(s.source) || 0);
      if (val > bestVal) { bestVal = val; best = i; }
    }
    const [pick] = pool.splice(best, 1);
    for (const d of pick.s.djIds || []) perDj.set(d, (perDj.get(d) || 0) + 1);
    perSrc.set(pick.s.source, (perSrc.get(pick.s.source) || 0) + 1);
    out.push(pick);
  }
  return out;
}
