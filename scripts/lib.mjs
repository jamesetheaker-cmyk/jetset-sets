// Parsers and matching for the jetset.dj Sets catalogue. No dependencies.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
export function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENT[e] ?? m;
    })
    .trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
}
function attr(xml, name, a) {
  const m = xml.match(new RegExp(`<${name}\\s[^>]*${a}="([^"]*)"`, 'i'));
  return m ? decode(m[1]) : '';
}
function blocks(xml, name) {
  return [...xml.matchAll(new RegExp(`<${name}[\\s>][\\s\\S]*?</${name}>`, 'gi'))].map((m) => m[0]);
}

// "1:02:03" | "62:03" | "3723" -> seconds
export function toSeconds(s) {
  if (s == null || s === '') return null;
  if (/^\d+$/.test(String(s))) return Number(s);
  const p = String(s).split(':').map(Number);
  if (p.some(isNaN)) return null;
  return p.reduce((a, b) => a * 60 + b, 0);
}

// ISO 8601 duration from the YouTube Data API: PT1H2M3S
export function isoDuration(s = '') {
  const m = s.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return null;
  const [, d, h, mi, se] = m.map((x) => Number(x || 0));
  return d * 86400 + h * 3600 + mi * 60 + se;
}

// Lines like "12:34 Artist - Title" or "1:02:03 - Artist – Title" from a description.
export function parseTracklist(text = '') {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^\(?\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\)?\s*[-–—.:|]?\s*(.+)$/);
    if (!m) continue;
    const t = toSeconds(m[1]);
    const text = m[2].trim();
    if (t == null || !text || text.length > 160) continue;
    out.push({ t, text });
  }
  out.sort((a, b) => a.t - b.t);
  // A real tracklist has at least 3 cues and starts near the beginning.
  return out.length >= 3 && out[0].t < 900 ? out : [];
}

export function parseYouTubeFeed(xml, source) {
  return blocks(xml, 'entry').map((e) => {
    const id = tag(e, 'yt:videoId');
    const desc = tag(e, 'media:description');
    return {
      id: 'yt:' + id,
      platform: 'youtube',
      embed: id,
      url: 'https://www.youtube.com/watch?v=' + id,
      title: tag(e, 'title'),
      published: tag(e, 'published'),
      duration: null,
      thumb: attr(e, 'media:thumbnail', 'url') || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      source: source.name,
      sourceKind: source.kind || 'channel',
      description: desc
    };
  }).filter((s) => s.embed && !/#shorts?\b/i.test(s.title + ' ' + s.description));
}

export function parseMixcloud(json, source) {
  return (json.data || []).map((c) => ({
    id: 'mc:' + c.key,
    platform: 'mixcloud',
    embed: c.key,
    url: c.url,
    title: decode(c.name || ''),
    published: c.created_time,
    duration: c.audio_length ?? null,
    views: c.play_count ?? null,
    likes: c.favorite_count ?? null,
    thumb: c.pictures?.large || c.pictures?.medium || '',
    source: source.name,
    sourceKind: source.kind || 'channel',
    tags: (c.tags || []).map((t) => t.name),
    description: ''
  }));
}

export function parseSoundCloudRss(xml, source) {
  return blocks(xml, 'item').map((it) => {
    const link = tag(it, 'link');
    const desc = tag(it, 'description') || tag(it, 'itunes:summary');
    return {
      id: 'sc:' + (tag(it, 'guid') || link),
      platform: 'soundcloud',
      embed: link,
      url: link,
      title: tag(it, 'title'),
      published: new Date(tag(it, 'pubDate')).toISOString(),
      duration: toSeconds(tag(it, 'itunes:duration')),
      thumb: attr(it, 'itunes:image', 'href'),
      source: source.name,
      sourceKind: source.kind || 'channel',
      description: desc
    };
  }).filter((s) => s.url);
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Which known DJs appear in a title. Whole-word match on name or alias.
export function matchDjs(title, djs) {
  const t = ' ' + norm(title) + ' ';
  const hits = [];
  for (const d of djs) {
    const names = [d.name, ...(d.aliases || [])].map(norm).filter((n) => n.length >= 3);
    const pos = Math.min(...names.map((n) => { const i = t.indexOf(' ' + n + ' '); return i < 0 ? Infinity : i; }));
    if (pos < Infinity) hits.push([pos, d.id]);
  }
  return hits.sort((a, b) => a[0] - b[0]).map((h) => h[1]); // in the order the title names them
}

// Split a set title into who and where. Covers the uploader patterns seen in the feeds:
// "Peggy Gou | Boiler Room Seoul", "Ben Böhmer live above Cappadocia in Turkey for Cercle",
// "Solomun @ Pacha Ibiza", "Séance Centre - Swoon Songs w/ Moon Hymns - 4th November 2026",
// "Gilles Peterson // 24-12-26", "Tangents in Jazz: John Coltrane Edition // 30-12-26".
const DATE_TAIL = /\s*(?:\/\/|[-–—|])\s*(?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}[-./]\d{1,2}[-./]\d{2,4}|\d{4}[-./]\d{2}[-./]\d{2})\s*$/;
export function splitTitle(title) {
  let t = title.replace(/\s+/g, ' ').trim().replace(DATE_TAIL, '').replace(/\s*\/\/\s*$/, '').trim();
  let m;
  if ((m = t.match(/^(.+?)\s*\|\s*(.+)$/))) return { who: m[1], where: m[2] };
  if ((m = t.match(/^(.+?)\s+@\s+(.+)$/))) return { who: m[1], where: m[2] };
  if ((m = t.match(/^(.+?)\s+(?:live|dj set)\s+(?:at|from|in|above|on|for)\s+(.+?)(?:\s+for\s+.+)?$/i))) return { who: m[1], where: m[2] };
  if ((m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/))) return { who: m[1], where: m[2] };
  if ((m = t.match(/^(.+?):\s+(.+)$/)) && m[1].length <= 40) return { who: m[1], where: m[2] };
  return { who: t, where: '' };
}

// The lead artist or show name, for a DJ profile made from a title.
const GENRE = '(?:house|techno|ukg|garage|dnb|d&b|drum|and|&|bass|jungle|trance|acid|disco|afro|melodic|hard|tech|progressive|minimal|dubstep|breaks|amapiano|latin|multi|genre|energetic|pumping|high|energy|fast-paced|deep|groovy|vinyl|hybrid|uk|bassline|electro|psytrance|hardgroove|,)';
const DJSET_TAIL = new RegExp(`(?:\\s+${GENRE},?)*\\s+(?:dj|vinyl|hybrid|live)?\\s*set$`, 'i');
export function leadName(who) {
  return who.replace(DJSET_TAIL, '').split(/\s+(?:w\/|with|invites|presents|b2b|b3b|vs\.?|x|&|and|feat\.?|ft\.?)\s+/i)[0]
    .replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/[*]+/g, '').trim();
}
export const slug = (s) => norm(s).replace(/ /g, '-').slice(0, 60);

export function enrich(set, djs) {
  const found = matchDjs(set.title, djs);
  const djIds = [...new Set([...(set.djIds || []).filter((d) => !d.startsWith('a-')), ...found])];
  let { who, where } = splitTitle(set.title);
  // "Show name | Kiosk Radio 27.12.2026": the right side is only the station and a date, so the show is on the left.
  const rest2 = norm(where.replace(DATE_TAIL, '').replace(/\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/g, '')).replace(norm(set.source || '~'), '').trim();
  if (where && !rest2) ({ who, where } = splitTitle(who));
  const tracklist = set.description != null ? parseTracklist(set.description) : (set.tracklist || []);
  const { description, ...rest } = set;
  let name = djIds.length ? djs.find((d) => d.id === djIds[0])?.name || who : who;
  let auto = null;
  if (!djIds.length) {
    // No DJ from the list: make a followable profile from the title's lead name.
    const lead = leadName(who);
    if (lead && lead.length >= 2 && lead.length <= 48) { auto = 'a-' + slug(lead); djIds.push(auto); name = lead; }
  }
  const label = set.title.replace(/\s+/g, ' ').trim().replace(DATE_TAIL, '').replace(/\s*\/\/\s*$/, '').trim();
  return { ...rest, djIds, auto: !!auto, who: name, label, where: where.replace(/\s*\(.*?(full|official).*?\)\s*/gi, '').trim(), tracklist };
}

// Keep long-form only. Unknown durations stay in (YouTube without an API key).
export function isLongForm(s, minMinutes = 20) {
  return s.duration == null || s.duration >= minMinutes * 60;
}

export function merge(existing, incoming, cap = 3000) {
  const byId = new Map(existing.map((s) => [s.id, s]));
  for (const s of incoming) byId.set(s.id, { ...byId.get(s.id), ...s, firstSeen: byId.get(s.id)?.firstSeen || new Date().toISOString() });
  return [...byId.values()].sort((a, b) => (b.published || '').localeCompare(a.published || '')).slice(0, cap);
}
