// Polls every source in data/sources.json and updates data/sets.json.
// Run: node scripts/fetch.mjs   (Node 20+). Optional env: YOUTUBE_API_KEY.
import { readFile, writeFile } from 'node:fs/promises';
import { parseYouTubeFeed, parseMixcloud, parseSoundCloudRss, enrich, isLongForm, merge, isoDuration, pairTwins, isSet } from './lib.mjs';

const root = process.env.DATA_DIR ? new URL('file://' + process.env.DATA_DIR.replace(/\/?$/, '/')) : new URL('../data/', import.meta.url);
const read = async (f, d) => { try { return JSON.parse(await readFile(new URL(f, root), 'utf8')); } catch { return d; } };
const KEY = process.env.YOUTUBE_API_KEY || '';
const FIX = process.env.FIXTURES; // test mode: a folder of saved responses

async function get(url, type = 'text') {
  if (FIX) {
    const name = url.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 120);
    const body = await readFile(new URL(name + (type === 'json' ? '.json' : '.xml'), FIX), 'utf8');
    return type === 'json' ? JSON.parse(body) : body;
  }
  const r = await fetch(url, { headers: { 'user-agent': 'jetset.dj-sets/0.1 (+https://jetset.dj)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return type === 'json' ? r.json() : r.text();
}

async function resolveHandle_unused(handle) {
  if (!KEY) throw new Error('needs YOUTUBE_API_KEY to look up a @handle; or give channelId');
  const j = await get(`https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${encodeURIComponent(handle)}&key=${KEY}`, 'json');
  const id = j.items?.[0]?.id;
  if (!id) throw new Error('handle not found');
  return id;
}

// Latest uploads through the YouTube Data API: about 2 quota units per channel per run.
// A channel given only by name is looked up once (100 quota units) and remembered in data/resolved.json.
const resolved = await read('resolved.json', {});
async function channelIdFor(src) {
  if (src.channelId) return src.channelId;
  if (!src.search) return null;
  if (resolved[src.search]) return resolved[src.search];
  const j = await get(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&maxResults=1&q=${encodeURIComponent(src.search)}&key=${KEY}`, 'json');
  const id = j.items?.[0]?.snippet?.channelId || j.items?.[0]?.id?.channelId;
  if (!id) throw new Error('channel not found by search');
  resolved[src.search] = id;
  await writeFile(new URL('resolved.json', root), JSON.stringify(resolved, null, 1));
  return id;
}

// SoundCloud's public feed needs the account's number. Read it once from the profile page and remember it.
async function soundcloudUserId(src) {
  if (src.userId) return src.userId;
  const k = 'sc:' + src.user;
  if (resolved[k]) return resolved[k];
  const html = await get(`https://soundcloud.com/${encodeURIComponent(src.user)}`);
  const m = html.match(/soundcloud:users:(\d+)/) || html.match(/"id":(\d+),"kind":"user"/);
  if (!m) throw new Error('SoundCloud account number not found');
  resolved[k] = m[1];
  await writeFile(new URL('resolved.json', root), JSON.stringify(resolved, null, 1));
  return m[1];
}

async function youtubeViaApi(src) {
  const cid = await channelIdFor(src);
  const q = cid ? `id=${cid}` : `forHandle=${encodeURIComponent(src.handle)}`;
  const ch = await get(`https://www.googleapis.com/youtube/v3/channels?part=contentDetails&${q}&key=${KEY}`, 'json');
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error('channel not found');
  const pl = await get(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=${src.limit || 30}&playlistId=${uploads}&key=${KEY}`, 'json');
  return (pl.items || []).map((it) => {
    const sn = it.snippet, id = sn.resourceId?.videoId;
    return {
      id: 'yt:' + id, platform: 'youtube', embed: id, url: 'https://www.youtube.com/watch?v=' + id,
      title: sn.title, published: sn.publishedAt, duration: null,
      thumb: sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      source: src.name, sourceKind: src.kind || 'channel', description: sn.description || ''
    };
  }).filter((s) => s.embed && s.title !== 'Private video' && s.title !== 'Deleted video' && !/#shorts?\b/i.test(s.title + ' ' + s.description));
}

const setStats = (s, v) => {
  if (!v.statistics) return;
  s.views = Number(v.statistics.viewCount ?? 0);
  s.likes = v.statistics.likeCount != null ? Number(v.statistics.likeCount) : null;
  s.statsAt = new Date().toISOString();
};

// View counts move fastest in a set's first weeks: refresh the last 60 days of YouTube sets every run (1 unit per 50).
async function refreshYouTubeStats(sets) {
  if (!KEY) return;
  const cutoff = Date.now() - 60 * 864e5;
  const recent = sets.filter((s) => s.platform === 'youtube' && new Date(s.published) > cutoff);
  for (let i = 0; i < recent.length; i += 50) {
    const batch = recent.slice(i, i + 50);
    const j = await get(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${batch.map((s) => s.embed).join(',')}&key=${KEY}`, 'json');
    for (const v of j.items || []) { const s = batch.find((x) => x.embed === v.id); if (s) setStats(s, v); }
  }
}

// Lengths, plus whether a video is actually watchable now (not a premiere or live stream yet to start).
const notLive = new Set();
async function youtubeDurations(sets) {
  if (!KEY) return;
  const ids = sets.filter((s) => s.platform === 'youtube').map((s) => s.embed);
  for (let i = 0; i < ids.length; i += 50) {
    const j = await get(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet,statistics&id=${ids.slice(i, i + 50).join(',')}&key=${KEY}`, 'json');
    for (const v of j.items || []) {
      const s = sets.find((x) => x.embed === v.id);
      if (!s) continue;
      s.duration = isoDuration(v.contentDetails?.duration || '');
      setStats(s, v);
      const state = v.snippet?.liveBroadcastContent;
      if (state === 'upcoming' || state === 'live' || !s.duration) notLive.add(s.id);
    }
  }
}

async function fromSource(src) {
  if (src.platform === 'youtube') {
    if (KEY) return youtubeViaApi(src);  // reliable; the public feed often refuses cloud servers
    if (!src.channelId) throw new Error('needs YOUTUBE_API_KEY');
    return parseYouTubeFeed(await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${src.channelId}`), src);
  }
  if (src.platform === 'mixcloud') {
    return parseMixcloud(await get(`https://api.mixcloud.com/${encodeURIComponent(src.user)}/cloudcasts/?limit=${src.limit || 30}`, 'json'), src);
  }
  if (src.platform === 'soundcloud') {
    const uid = await soundcloudUserId(src);
    return parseSoundCloudRss(await get(`https://feeds.soundcloud.com/users/soundcloud:users:${uid}/sounds.rss`), src);
  }
  throw new Error('unknown platform ' + src.platform);
}

const sources = await read('sources.json', []);
const djs = await read('djs.json', []);
const existing = await read('sets.json', []);
const exclude = await read('exclude.json', []); // set ids removed by hand
const status = { lastRun: new Date().toISOString(), youtubeKey: !!KEY, sources: [] };
let incoming = [];

for (const src of sources) {
  try {
    let got = await fromSource(src);
    if (src.dj) got = got.map((s) => ({ ...s, djIds: [src.dj] }));
    // Audio-only back catalogues run to hundreds of old shows: keep the recent ones.
    const maxAge = src.maxAgeDays ?? (src.platform === 'soundcloud' ? 120 : null);
    if (maxAge) got = got.filter((s) => Date.now() - new Date(s.published) < maxAge * 864e5);
    incoming.push(...got);
    status.sources.push({ name: src.name, platform: src.platform, ok: true, items: got.length });
  } catch (e) {
    status.sources.push({ name: src.name, platform: src.platform, ok: false, error: String(e.message || e) });
  }
}

try { await youtubeDurations(incoming); } catch (e) { status.durationError = String(e.message || e); }

incoming = incoming
  .filter((s) => !notLive.has(s.id))
  .filter((s) => isLongForm(s, 20))
  .filter((s) => isSet(s, exclude))
  .map((s) => enrich(s, djs));

// Re-label older sets too, so new DJs on the list pick up their back catalogue.
const scCutoff = Date.now() - 120 * 864e5;
let sets = merge(existing.map((s) => enrich(s, djs)), incoming).filter((s) => !notLive.has(s.id))
  .filter((s) => s.platform !== 'soundcloud' || new Date(s.published) >= scCutoff)
  .filter((s) => isSet(s, exclude));
sets = pairTwins(sets);
status.twins = sets.filter((s) => s.audio).length;
try { await refreshYouTubeStats(sets); } catch (e) { status.statsError = String(e.message || e); }
await writeFile(new URL('sets.json', root), JSON.stringify(sets));
await writeFile(new URL('status.json', root), JSON.stringify(status, null, 2));

for (const s of status.sources) console.log(s.ok ? `ok   ${s.platform.padEnd(10)} ${s.name}: ${s.items}` : `FAIL ${s.platform.padEnd(10)} ${s.name}: ${s.error}`);
console.log(`catalogue: ${sets.length} sets (${incoming.length} seen this run); ${status.twins} YouTube sets paired with an audio copy`);
