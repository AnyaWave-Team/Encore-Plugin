import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, createServer, load, report } from './encore.mjs';

const T0 = 1_800_000_000_000;
const track = (id, x = {}) => ({ info: { identifier: id, title: `Song ${id}`, author: 'A', length: 200_000, isStream: false, uri: `https://e.com/${id}`, sourceName: 'spotify', ...x } });
const ev = (type, id, x = {}, guildId = '1') => ({ op: 'event', type, guildId, track: typeof id === 'string' ? track(id) : id, ...x });
const play = (s, id, at, ms = 200_000, g = '1') => {
  s.event(ev('TrackStartEvent', id, {}, g), at);
  s.event(ev('TrackEndEvent', id, { reason: 'finished' }, g), at + ms);
};

test('counts plays and listening time, capped at the track length', () => {
  const s = new Store();
  play(s, 'a', T0); play(s, 'a', T0, 999_000); play(s, 'b', T0, 50_000);
  const st = s.stats(null, 24, T0 + 1000);
  assert.deepEqual([st.starts, st.finished, st.ms, st.playingNow], [3, 3, 450_000, 0]);
  assert.deepEqual(s.top().map(([k, t]) => [k, t.plays]), [['spotify|a', 2], ['spotify|b', 1]]);
});

test('crossfade: the next track may start before the last one ends', () => {
  const s = new Store();
  s.event(ev('TrackStartEvent', 'a'), T0);
  s.event(ev('TrackStartEvent', 'b'), T0 + 100_000);
  s.event(ev('TrackEndEvent', 'a', { reason: 'finished' }), T0 + 105_000);
  assert.equal(s.guilds[1].tracks['spotify|a'].ms, 105_000);
  assert.equal(s.stats('1', 1, T0).playingNow, 1);
});

test('failures, stuck tracks and closed voice are counted', () => {
  const s = new Store();
  s.event(ev('TrackStartEvent', 'x'), T0);   // the server sends the start first, even when the audio cannot be opened
  s.event(ev('TrackExceptionEvent', 'x', { exception: { message: 'no match' } }), T0);
  s.event(ev('TrackEndEvent', 'x', { reason: 'loadFailed' }), T0);
  s.event(ev('TrackStuckEvent', 'x'), T0);
  s.event({ type: 'WebSocketClosedEvent', guildId: '1', code: 4014 }, T0);
  const st = s.stats(null, 1, T0);
  assert.deepEqual([st.failed, st.stuck, st.voiceClosed, st.finished], [1, 1, 1, 0]);
  assert.deepEqual(s.top(), [], 'a failed track is not a hit');
  assert.match(report(s, null, 1, T0), /100\.0%[\s\S]*no match/);
});

test('old hours leave the window', () => {
  const s = new Store();
  play(s, 'a', T0);
  assert.equal(s.stats(null, 24, T0 + 25 * 3_600_000).starts, 0);
});

test('load: top, recent, one guild, empty and wrong names', () => {
  const s = new Store();
  assert.deepEqual(load(s, 'encore:top'), { type: 'empty' });
  play(s, 'a', T0); play(s, 'a', T0 + 1); play(s, 'b', T0 + 2); play(s, 'c', T0 + 3, 1, '2');
  assert.equal(load(s, 'encore:top').tracks[0].title, 'Song a');
  assert.equal(load(s, 'encore:recent').tracks[0].title, 'Song c');
  assert.deepEqual(load(s, 'encore:top:2').tracks.map((t) => t.title), ['Song c']);
  assert.equal(load(s, 'encore:shuffle').tracks.length, 3);
  for (const bad of ['encore:', 'encore:constructor', 'encore:top:abc', undefined]) assert.equal(load(s, bad).type, 'error');
});

test('a replay through encore counts for the original track', () => {
  const s = new Store();
  play(s, 'a', T0);
  const [t] = load(s, 'encore:top').tracks;
  s.event(ev('TrackStartEvent', { info: { ...t, length: t.lengthMs, sourceName: 'encore' } }), T0 + 9);
  assert.deepEqual(s.top().map(([k, x]) => [k, x.plays]), [['spotify|a', 2]]);
});

test('direct links keep their audio; live streams are not replayed', () => {
  const s = new Store();
  s.event(ev('TrackStartEvent', track('m', { sourceName: 'http' })), T0);
  s.event(ev('TrackStartEvent', track('r', { sourceName: 'radio', isStream: true })), T0);
  const { tracks } = load(s, 'encore:top');
  assert.deepEqual(tracks.map((t) => t.audioUrl), ['https://e.com/m']);
});

test('at most 500 tracks are kept per guild, favourites stay', () => {
  const s = new Store();
  play(s, 'fav', T0); play(s, 'fav', T0);
  for (let i = 0; i < 600; i++) play(s, `n${i}`, T0 + i + 1);
  assert.equal(s.tracks('1').length, 500);
  assert.equal(s.top('1')[0][0], 'spotify|fav');
});

test('data survives a restart; a damaged file is not overwritten', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'encore-')), 'd', 'e.json');
  const s = new Store(file);
  play(s, 'a', T0); s.save();
  assert.equal(new Store(file).top()[0][1].plays, 1);
  writeFileSync(file, '{broken');
  assert.throws(() => new Store(file), /cannot read/);
});

test('http: token, routes and bad input', async (t) => {
  const s = new Store();
  const server = createServer(s, 'secret', () => T0);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const call = (path, o = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers: { Authorization: 'secret' }, ...o });
  assert.equal((await call('/rest/stats', { headers: {} })).status, 401);
  assert.equal((await call('/events', { method: 'POST', body: JSON.stringify({ time: T0, event: ev('TrackStartEvent', 'a') }) })).status, 204);
  assert.equal((await (await call('/rest/stats')).json()).starts, 1);
  assert.match(await (await call('/rest/report?hours=1')).text(), /Song a/);
  assert.equal((await call('/rest/stats?hours=0')).status, 400);
  assert.equal((await call('/rest/stats?guild=__proto__')).status, 400);
  assert.equal((await call('/load', { method: 'POST', body: '{' })).status, 400);
  assert.equal((await call('/events', { method: 'POST', body: 'x'.repeat(1_000_001) })).status, 413);
  assert.equal((await call('/events', { method: 'POST', body: 'null' })).status, 204);
  assert.equal((await call('/rest/guild?guild=1', { method: 'DELETE' })).status, 204);
  assert.equal((await call('/rest/guild?guild=1', { method: 'DELETE' })).status, 404);
});
