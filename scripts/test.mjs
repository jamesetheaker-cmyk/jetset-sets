// node scripts/test.mjs — checks the parsers and runs one fetch against saved sample feeds.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTracklist, splitTitle, matchDjs, toSeconds, isoDuration, leadName } from './lib.mjs';

const djs = JSON.parse(readFileSync(new URL('../data/djs.json', import.meta.url)));

assert.equal(toSeconds('1:02:03'), 3723);
assert.equal(isoDuration('PT1H12M9S'), 4329);
assert.deepEqual(splitTitle('Peggy Gou | Boiler Room Seoul'), { who: 'Peggy Gou', where: 'Boiler Room Seoul' });
assert.equal(splitTitle('Solomun @ Pacha Ibiza').where, 'Pacha Ibiza');
assert.equal(splitTitle('Ben Böhmer live above Cappadocia in Turkey for Cercle').who, 'Ben Böhmer');
assert.deepEqual(splitTitle('Gilles Peterson // 24-12-26'), { who: 'Gilles Peterson', where: '' });
assert.deepEqual(splitTitle('Tangents in Jazz: John Coltrane Edition // 30-12-26'), { who: 'Tangents in Jazz', where: 'John Coltrane Edition' });
assert.deepEqual(splitTitle('Séance Centre - Swoon Songs w/ Moon Hymns - 4th November 2026'), { who: 'Séance Centre', where: 'Swoon Songs w/ Moon Hymns' });
assert.equal(splitTitle('Mil Townley - 4th November 2026').who, 'Mil Townley');
assert.equal(leadName('Chico Blanco INVITES LAFRANCESSSA'), 'Chico Blanco');
assert.equal(leadName('HIGH JAZZ* w/ ill Dubio'), 'HIGH JAZZ');
assert.equal(leadName(splitTitle('Max Styler House & Techno DJ Set Live From DJ Mag HQ').who), 'Max Styler');
assert.equal(leadName(splitTitle('JAEL Energetic UKG, Dubstep & Bass Set Live From DJ Mag HQ').who), 'JAEL');
assert.equal(leadName('Hania Rani'), 'Hania Rani');
assert.deepEqual(matchDjs('Black Coffee & Solomun b2b | Boiler Room x Hï Ibiza', djs), ['black-coffee', 'solomun']);
assert.deepEqual(matchDjs('Ben Bohmer live', djs), ['ben-bohmer']);
assert.deepEqual(matchDjs('Fred again.. | Boiler Room London', djs), ['fred-again']);
assert.deepEqual(matchDjs('Dixonville radio', djs), []);
assert.equal(parseTracklist('00:00 Intro\n06:20 ID - ID\n13:05 A - B').length, 3);
assert.equal(parseTracklist('Follow us at 12:00 tomorrow').length, 0);

const dir = mkdtempSync(join(tmpdir(), 'sets-'));
cpSync(new URL('../data/', import.meta.url), dir, { recursive: true });
writeFileSync(join(dir, 'sets.json'), '[]');
writeFileSync(join(dir, 'sources.json'), JSON.stringify([
  { name: 'Boiler Room', platform: 'youtube', kind: 'channel', channelId: 'UCGBpxWJr9FNOcFYA5GkKrMg' },
  { name: 'Cercle', platform: 'youtube', kind: 'channel', channelId: 'UCPKT_csvP72boVX0XrMtagQ' },
  { name: 'Mixmag', platform: 'youtube', kind: 'channel', handle: '@Mixmag' },
  { name: 'NTS Radio', platform: 'mixcloud', kind: 'radio', user: 'NTSRadio', limit: 40 },
  { name: 'Worldwide FM', platform: 'mixcloud', kind: 'radio', user: 'worldwidefm', limit: 30 }
]));
const log = execFileSync('node', [new URL('./fetch.mjs', import.meta.url).pathname], {
  env: { ...process.env, DATA_DIR: dir, FIXTURES: new URL('./fixtures/', import.meta.url).href }
}).toString();
console.log(log.trim());
const sets = JSON.parse(readFileSync(join(dir, 'sets.json')));
const ids = sets.map((s) => s.id);
assert.ok(ids.includes('yt:AAAAAAAAAA1'), 'known DJ on a collector channel is kept');
const unk = sets.find((s) => s.id === 'yt:AAAAAAAAAA2');
assert.ok(unk && unk.auto && unk.djIds[0] === 'a-unknown-local-dj' && unk.who === 'Unknown Local DJ', 'unknown DJ gets a profile from the title');
assert.ok(!ids.includes('yt:AAAAAAAAAA3'), '#shorts dropped');
assert.ok(ids.includes('mc:/NTSRadio/floating-points-29th-december-2026/'), 'radio show kept');
assert.deepEqual(sets.find((s) => s.id.includes('floating-points')).djIds, ['floating-points'], 'radio host on the list is matched');
assert.ok(!ids.some((i) => i.includes('short-jingle')), 'sub-20-minute upload dropped');
const nts = sets.find((s) => s.id.includes('floating-points'));
assert.equal(nts.views, 1234, 'Mixcloud play count kept');
const peggy = sets.find((s) => s.id === 'yt:AAAAAAAAAA1');
assert.equal(peggy.who, 'Peggy Gou');
assert.equal(peggy.where, 'Boiler Room Seoul');
assert.equal(peggy.tracklist.length, 4);
const b2b = sets.find((s) => s.id === 'yt:AAAAAAAAAA4');
assert.deepEqual(b2b.djIds, ['black-coffee', 'solomun']);
const status = JSON.parse(readFileSync(join(dir, 'status.json')));
assert.ok(status.sources.some((s) => !s.ok), 'a missing source is reported, not fatal');
// YouTube through the API (when a key is set): durations filter out short clips.
const dir2 = mkdtempSync(join(tmpdir(), 'sets-'));
cpSync(new URL('../data/', import.meta.url), dir2, { recursive: true });
writeFileSync(join(dir2, 'sets.json'), '[]');
writeFileSync(join(dir2, 'sources.json'), JSON.stringify([{ name: 'Cercle', platform: 'youtube', kind: 'channel', handle: '@Cercle' }]));
execFileSync('node', [new URL('./fetch.mjs', import.meta.url).pathname], { env: { ...process.env, DATA_DIR: dir2, YOUTUBE_API_KEY: 'TESTKEY', FIXTURES: new URL('./fixtures/', import.meta.url).href } });
const yt = JSON.parse(readFileSync(join(dir2, 'sets.json')));
assert.equal(yt.length, 1, 'the 4-minute clip and the upcoming premiere are dropped');
assert.equal(yt[0].duration, 5462);
assert.deepEqual(yt[0].djIds, ['anyma']);
assert.equal(yt[0].tracklist.length, 3);
assert.equal(yt[0].views, 260000, 'recent YouTube stats are refreshed');
console.log(`\nall checks passed · ${sets.length} sets from samples`);

// ---------- ranking ----------
const { rankSets } = await import('../rank.js');
const now = Date.parse('2026-12-31T12:00:00Z');
const mk = (id, platform, views, daysAgo, dj, source = 'X') => ({ id, platform, views, djIds: [dj], source, published: new Date(now - daysAgo * 864e5).toISOString() });
const pool = [
  mk('hot', 'youtube', 400000, 2, 'a'), mk('stale', 'youtube', 400000, 25, 'b'), mk('small', 'youtube', 2000, 2, 'c'),
  mk('mcHot', 'mixcloud', 9000, 2, 'd'), mk('mcSmall', 'mixcloud', 50, 2, 'e'), mk('old', 'youtube', 9e6, 60, 'f'),
  mk('a2', 'youtube', 380000, 3, 'a'), mk('a3', 'youtube', 370000, 3, 'a')
];
const fixed = { now, temperature: 0, exploreEvery: 0 };
const order = rankSets(pool, fixed).map((r) => r.s.id);
assert.ok(!order.includes('old'), 'older than 30 days is left out');
assert.ok(order.indexOf('hot') < order.indexOf('stale'), 'same views, newer wins');
assert.ok(order.indexOf('hot') < order.indexOf('small'), 'more views per day wins');
assert.ok(order.indexOf('mcHot') < order.indexOf('small'), 'a hot Mixcloud set beats a weak YouTube one (ranked within platform)');
assert.ok(order.slice(0, 3).filter((id) => id.startsWith('a') || id === 'hot').length <= 2, 'one DJ cannot take the whole top 3');
const personal = rankSets(pool, { ...fixed, follows: new Set(['e']) }).map((r) => r.s.id);
assert.ok(personal.indexOf('mcSmall') < order.indexOf('mcSmall'), 'following a DJ lifts their sets');
const { enrich } = await import('./lib.mjs');
const k = enrich({ title: 'Outsiders: Rush Hour - End Of The Year Special | Kiosk Radio 27.12.2026', source: 'Kiosk Radio', description: '' }, djs);
assert.equal(k.who, 'Outsiders: Rush Hour'); assert.equal(k.where, 'End Of The Year Special');
const br = enrich({ title: 'Unknown DJ | Boiler Room Seoul', source: 'Boiler Room', description: '' }, djs);
assert.equal(br.where, 'Boiler Room Seoul');
console.log('ranking checks passed');

// ---------- audio twins ----------
{
  const { pairTwins } = await import('./lib.mjs');
  const base = { published: '2026-12-10T10:00:00Z' };
  const sets = [
    { ...base, id: 'yt:1', platform: 'youtube', title: 'Kowton | Boiler Room London', source: 'Boiler Room', duration: 3560, djIds: ['a-kowton'] },
    { ...base, id: 'sc:1', platform: 'soundcloud', title: 'Kowton Boiler Room London DJ Set', source: 'Boiler Room (SoundCloud)', duration: 3567, embed: 'https://soundcloud.com/platform/kowton', url: 'https://soundcloud.com/platform/kowton', djIds: ['a-kowton'] },
    { ...base, id: 'yt:2', platform: 'youtube', title: 'Peggy Gou | Boiler Room Seoul', source: 'Boiler Room', duration: 5400, djIds: ['peggy-gou'] },
    { ...base, id: 'sc:2', platform: 'soundcloud', title: 'Peggy Gou Boiler Room Seoul DJ Set', source: 'Boiler Room (SoundCloud)', duration: 3600, djIds: ['peggy-gou'] }, // 30 min shorter: a different recording
    { ...base, id: 'mc:3', platform: 'mixcloud', title: 'Satoshi Tomiie @ The Lot Radio 12-23-2026', source: 'The Lot Radio (Mixcloud)', duration: 3570, djIds: ['satoshi-tomiie'] },
    { ...base, id: 'yt:3', platform: 'youtube', title: 'Satoshi Tomiie @TheLotRadio 12-23-2026', source: 'The Lot Radio', duration: 3565, djIds: ['satoshi-tomiie'] },
    { ...base, id: 'yt:4', platform: 'youtube', title: 'Nick León @TheLotRadio 12-18-2026', source: 'The Lot Radio', duration: 3513, djIds: ['a-nick-leon'] }
  ];
  const out = pairTwins(sets);
  const by = Object.fromEntries(out.map((s) => [s.id, s]));
  assert(by['yt:1'].audio?.id === 'sc:1' && by['sc:1'].twinOf === 'yt:1', 'Boiler Room video pairs with its SoundCloud audio');
  assert(!by['yt:2'].audio, 'a recording of a different length is not paired');
  assert(by['yt:3'].audio?.platform === 'mixcloud', 'Lot Radio video pairs with its Mixcloud show');
  assert(!by['yt:4'].audio, 'no audio copy, no pair');
  assert(pairTwins(out).filter((s) => s.audio).length === 2, 're-pairing is stable');
  console.log('twin checks passed');
}

{
  const { isSet } = await import('./lib.mjs');
  assert(!isSet({ title: 'Max Styler Makes A Tech-House Track From Scratch' }), 'production tutorial is not a set');
  assert(isSet({ title: 'Max Styler | Boiler Room Miami' }), 'a set is a set');
  assert(isSet({ title: 'Peggy Gou DJ set' }) && !isSet({ id: 'yt:x', title: 'Peggy Gou DJ set' }, ['yt:x']), 'manual exclude list works');
  console.log('not-a-set checks passed');
}

// ---------- variety and taste ----------
{
  const { rankSets: rank } = await import('../rank.js');
  const now = Date.parse('2026-12-31T12:00:00Z');
  const genres = ['Techno', 'House', 'Afro house', 'Electronic & bass'];
  const big = Array.from({ length: 60 }, (_, i) => ({
    id: 'x' + i, hid: 'h' + i, platform: i % 3 ? 'youtube' : 'mixcloud', views: Math.round(5e5 / (1 + i) ** 1.2) + 50,
    djIds: ['dj' + i], source: 'S' + (i % 7), published: new Date(now - ((i * 7) % 20 + 0.6) * 864e5).toISOString()
  }));
  const djGenre = new Map(big.map((s, i) => [s.djIds[0], genres[i % 4]]));
  const top = (seed, o = {}) => rank(big, { now, seed, djGenre, ...o }).slice(0, 10).map((r) => r.s.id);
  assert.deepEqual(top(7), top(7), 'same visit, same order');
  const a = top(1), b = top(2);
  assert.notDeepEqual(a, b, 'a new visit gives a new order');
  const overlap = a.filter((x) => b.includes(x)).length;
  assert.ok(overlap >= 4, `popular sets still lead (top-10 overlap ${overlap})`);
  const best = rank(big, { now, temperature: 0, exploreEvery: 0, djGenre })[0].s.id;
  const hits = Array.from({ length: 40 }, (_, k) => top(100 + k).includes(best)).filter(Boolean).length;
  assert.ok(hits >= 30, `the strongest set is in the top 10 on most visits (${hits}/40)`);
  const seen = Object.fromEntries(a.map((id) => ['h' + id.slice(1), { n: 3, t: now - 3600e3 }]));
  const after = top(1, { seen });
  assert.ok(after.filter((x) => a.includes(x)).length < 10, 'sets shown on recent visits step back');
  // Taste: long listens to house DJs lift house; a quick skip lowers that DJ.
  const history = big.filter((s, i) => genres[i % 4] === 'House').slice(0, 6).map((s) => ({ hid: 'zz', djIds: s.djIds, source: s.source, t: now - 864e5, secs: 1800 }));
  const houseShare = (o) => rank(big, { now, seed: 5, djGenre, ...o }).slice(0, 10).filter((r) => djGenre.get(r.s.djIds[0]) === 'House').length;
  assert.ok(houseShare({ history }) > houseShare({}), 'listening to house brings more house');
  const heard = rank(big, { now, seed: 5, djGenre, temperature: 0, history: [{ hid: 'h0', djIds: ['dj0'], source: 'S0', t: now, secs: 3600 }] }).findIndex((r) => r.s.id === 'x0');
  assert.ok(heard > 0, 'a set already heard steps back');
  console.log('variety and taste checks passed');
}
