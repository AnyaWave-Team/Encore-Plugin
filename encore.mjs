#!/usr/bin/env node
// encore - AnyaWave remote plugin (aw-plugin/1). Node 20+, no dependencies.
//
//   events   remembers what every guild plays (counts, listening time, failures)
//   sources  encore:top  encore:recent  encore:shuffle   (add ":<guildId>" for one guild)
//   rest     GET  /v4/plugins/encore/stats | report | tracks     (?guild=<id>&hours=24)
//            DELETE /v4/plugins/encore/guild?guild=<id>          (forget one guild)
//
// Only guild ids and track details are stored; no user ids, no messages.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const HOUR = 3_600_000;
const MAX_BODY = 1_000_000;
const MAX_TRACKS = 500;       // per guild; the least played, oldest ones go first
const MAX_ERRORS = 20;
const KEEP_HOURS = 24 * 30;
const MAX_LIST = 100;         // the protocol uses at most 100 tracks
const COUNTERS = ['starts', 'finished', 'failed', 'stuck', 'voiceClosed', 'ms'];

const isGuild = (g) => typeof g === 'string' && /^\d{1,20}$/.test(g);
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const isHttp = (u) => /^https?:\/\//.test(u);
const newGuild = () => ({ tracks: {}, hours: {}, errors: [] });

// A track replayed through encore keeps its first key, so it is counted together with the original.
export function trackKey(info) {
  const id = text(info.identifier, 500);
  return info.sourceName === 'encore' ? id : `${text(info.sourceName, 40) || 'unknown'}|${id}`;
}

export class Store {
  constructor(file = null) {
    this.file = file;
    this.guilds = {};
    this.playing = new Map();  // "guild key" -> { at, length }
    this.dirty = false;
    if (!file) return;
    try {
      this.guilds = JSON.parse(readFileSync(file, 'utf8')).guilds ?? {};
    } catch (e) {
      // A damaged file must stop the start: carrying on would overwrite the history with nothing.
      if (e.code !== 'ENOENT') throw new Error(`cannot read ${file}: ${e.message}`);
    }
  }

  save() {
    if (!this.file || !this.dirty) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, guilds: this.guilds }));
    renameSync(tmp, this.file);   // a crash half way never leaves a broken file
    this.dirty = false;
  }

  hour(g, now) {
    const h = Math.floor(now / HOUR);
    if (!g.hours[h]) {
      g.hours[h] = Object.fromEntries(COUNTERS.map((c) => [c, 0]));
      for (const old of Object.keys(g.hours)) if (Number(old) <= h - KEEP_HOURS) delete g.hours[old];
    }
    return g.hours[h];
  }

  event(ev, now) {
    const gid = ev?.guildId;
    if (!isGuild(gid)) return false;
    const info = ev.track?.info;
    const key = info ? trackKey(info) : null;
    const slot = `${gid} ${key}`;
    const g = (this.guilds[gid] ??= newGuild());
    const hour = this.hour(g, now);

    switch (ev.type) {
      case 'TrackStartEvent': {
        if (!info) return false;
        hour.starts++;
        const t = (g.tracks[key] ??= {
          title: text(info.title, 300), author: text(info.author, 200), uri: text(info.uri, 1000),
          artwork: text(info.artworkUrl, 1000), isrc: text(info.isrc, 20),
          source: key.split('|')[0], stream: info.isStream === true,
          length: info.isStream ? 0 : Math.max(0, Number(info.length) || 0), plays: 0, ms: 0,
        });
        t.plays++;
        t.last = now;
        this.playing.set(slot, { at: now, length: t.length });
        this.trim(g, key);
        break;
      }
      case 'TrackEndEvent': {
        const p = this.playing.get(slot);
        this.playing.delete(slot);
        if (ev.reason === 'finished') hour.finished++;
        if (ev.reason === 'loadFailed') {
          // the server announces a start before it opens the audio: take that play back
          const t = g.tracks[key];
          if (p && t && --t.plays <= 0) delete g.tracks[key];
        } else if (p) {
          // wall clock, so pauses count too; never longer than the track itself
          const ms = Math.max(0, p.length ? Math.min(now - p.at, p.length) : now - p.at);
          hour.ms += ms;
          if (g.tracks[key]) g.tracks[key].ms += ms;
        }
        break;
      }
      case 'TrackExceptionEvent':
        hour.failed++;
        g.errors = [{ at: now, title: text(info?.title, 300), message: text(ev.exception?.message, 300) }, ...g.errors].slice(0, MAX_ERRORS);
        break;
      case 'TrackStuckEvent': hour.stuck++; break;
      case 'WebSocketClosedEvent': hour.voiceClosed++; break;
      default: return false;
    }
    this.dirty = true;
    return true;
  }

  trim(g, keep) {
    const keys = Object.keys(g.tracks);
    if (keys.length <= MAX_TRACKS) return;
    const worst = keys.filter((k) => k !== keep)
      .reduce((a, b) => (g.tracks[a].plays - g.tracks[b].plays || g.tracks[a].last - g.tracks[b].last) <= 0 ? a : b);
    delete g.tracks[worst];
  }

  // Tracks of one guild, or of all guilds merged, as [key, track].
  tracks(gid = null) {
    const all = new Map();
    for (const g of gid ? [this.guilds[gid]] : Object.values(this.guilds)) {
      for (const [k, t] of Object.entries(g?.tracks ?? {})) {
        const m = all.get(k);
        if (!m) all.set(k, { ...t });
        else { m.plays += t.plays; m.ms += t.ms; m.last = Math.max(m.last, t.last); }
      }
    }
    return [...all];
  }

  top(gid) { return this.tracks(gid).sort(([, a], [, b]) => b.plays - a.plays || b.ms - a.ms || b.last - a.last); }
  recent(gid) { return this.tracks(gid).sort(([, a], [, b]) => b.last - a.last); }

  stats(gid, hours, now) {
    const from = Math.floor(now / HOUR) - hours + 1;
    const out = { guild: gid ?? 'all', hours, guilds: 0, ...Object.fromEntries(COUNTERS.map((c) => [c, 0])) };
    const errors = [];
    for (const g of gid ? [this.guilds[gid]] : Object.values(this.guilds)) {
      let active = false;
      for (const [h, c] of Object.entries(g?.hours ?? {})) {
        if (Number(h) < from) continue;
        for (const n of COUNTERS) { out[n] += c[n]; active ||= c[n] > 0; }
      }
      if (active) out.guilds++;
      errors.push(...(g?.errors ?? []).filter((e) => Math.floor(e.at / HOUR) >= from));
    }
    out.playingNow = [...this.playing.keys()].filter((k) => !gid || k.startsWith(`${gid} `)).length;
    out.errors = errors.sort((a, b) => b.at - a.at).slice(0, MAX_ERRORS);
    return out;
  }

  forget(gid) {
    const had = Object.hasOwn(this.guilds, gid);
    delete this.guilds[gid];
    for (const k of this.playing.keys()) if (k.startsWith(`${gid} `)) this.playing.delete(k);
    this.dirty ||= had;
    return had;
  }
}

const toTrack = ([key, t]) => ({
  title: t.title, author: t.author || 'Unknown', lengthMs: t.length, identifier: key,
  ...(t.uri && { uri: t.uri }), ...(t.artwork && { artworkUrl: t.artwork }), ...(t.isrc && { isrc: t.isrc }),
  // plain links can be opened again; for everything else the server finds the audio by title
  ...(t.source === 'http' && isHttp(t.uri) && { audioUrl: t.uri }),
});

const LISTS = {
  top: ['Encore: most played', (s, g) => s.top(g)],
  recent: ['Encore: recently played', (s, g) => s.recent(g)],
  shuffle: ['Encore: shuffle', (s, g) => {
    const a = s.top(g);
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }],
};

export function load(store, identifier) {
  const m = /^encore:([a-z]+)(?::(\d{1,20}))?$/.exec(String(identifier).trim());
  if (!m || !Object.hasOwn(LISTS, m[1])) {
    return { type: 'error', message: 'use encore:top, encore:recent or encore:shuffle, optionally with :<guildId>' };
  }
  const [name, pick] = LISTS[m[1]];
  // live streams have no end and no title to match audio by
  const tracks = pick(store, m[2] ?? null).filter(([, t]) => !t.stream && t.title).slice(0, MAX_LIST).map(toTrack);
  return tracks.length ? { type: 'playlist', name, tracks } : { type: 'empty' };
}

const duration = (ms) => {
  const m = Math.floor(ms / 60_000);
  return `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
};

export function report(store, gid, hours, now) {
  const s = store.stats(gid, hours, now);
  const line = (e) => `- ${new Date(e.at).toISOString().slice(5, 16).replace('T', ' ')} UTC ${e.title || '?'}: ${e.message}`;
  return [
    `สรุป AnyaWave ${hours} ชั่วโมงล่าสุด (${gid ? `เซิร์ฟเวอร์ ${gid}` : `${s.guilds} เซิร์ฟเวอร์`})`,
    `สั่งเล่น: ${s.starts} ครั้ง (เล่นจนจบ ${s.finished})`,
    `เวลาเล่นรวม: ${duration(s.ms)}`,
    `เล่นไม่สำเร็จ: ${s.failed} ครั้ง${s.starts ? ` (${Math.min(100, 100 * s.failed / s.starts).toFixed(1)}%)` : ''}`,
    `เสียงค้าง: ${s.stuck} ครั้ง / ห้องเสียงหลุด: ${s.voiceClosed} ครั้ง`,
    `กำลังเล่นอยู่: ${s.playingNow} ห้อง`,
    '', 'เพลงฮิตตลอดกาล:',
    ...(store.top(gid).slice(0, 5).map(([, t], i) => `${i + 1}. ${t.title} - ${t.author} (${t.plays} ครั้ง)`)),
    ...(s.errors.length ? ['', 'ข้อผิดพลาดล่าสุด:', ...s.errors.slice(0, 5).map(line)] : []),
  ].join('\n') + '\n';
}

export function createServer(store, token, clock = Date.now) {
  if (!token) throw new Error('a token is required');
  const digest = (s) => createHash('sha256').update(s).digest();
  const want = digest(token);

  const read = (req) => new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= MAX_BODY) parts.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) return reject(Object.assign(new Error('body too large'), { status: 413 }));
      try { resolve(JSON.parse(Buffer.concat(parts).toString() || '{}')); }
      catch { reject(Object.assign(new Error('body is not JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });

  async function handle(req) {
    if (!timingSafeEqual(digest(req.headers.authorization ?? ''), want)) return [401, { error: 'bad token' }];
    const url = new URL(req.url, 'http://plugin');
    const route = `${req.method} ${url.pathname}`;

    if (route === 'POST /load') return [200, load(store, (await read(req))?.identifier)];
    if (route === 'POST /events') {
      const b = await read(req);
      store.event(b?.event, Number.isFinite(b?.time) ? b.time : clock());
      return [204];
    }

    const gid = url.searchParams.get('guild');
    if (gid !== null && !isGuild(gid)) return [400, { error: 'guild must be a guild id' }];
    const hours = Number(url.searchParams.get('hours') ?? 24);
    if (!Number.isInteger(hours) || hours < 1 || hours > KEEP_HOURS) return [400, { error: `hours must be 1-${KEEP_HOURS}` }];

    switch (route) {
      case 'GET /rest/stats': return [200, store.stats(gid, hours, clock())];
      case 'GET /rest/report': return [200, report(store, gid, hours, clock())];
      case 'GET /rest/tracks':
        return [200, store.top(gid).slice(0, MAX_LIST).map(([id, t]) => ({ id, ...t }))];
      case 'DELETE /rest/guild':
        if (!gid) return [400, { error: 'guild is required' }];
        return store.forget(gid) ? [204] : [404, { error: 'nothing stored for this guild' }];
      default: return [404, { error: 'not found' }];
    }
  }

  return http.createServer(async (req, res) => {
    let status, body;
    try { [status, body] = await handle(req); }
    catch (e) {
      status = e.status ?? 500;
      body = { error: e.status ? e.message : 'internal error' };
      if (!e.status) console.error('encore:', e);
    }
    if (body === undefined) return res.writeHead(status).end();
    const plain = typeof body === 'string';
    res.writeHead(status, { 'Content-Type': plain ? 'text/plain; charset=utf-8' : 'application/json' });
    res.end(plain ? body : JSON.stringify(body));
  });
}

function main() {
  const { ENCORE_TOKEN: token, ENCORE_HOST: host = '127.0.0.1', ENCORE_PORT: port = '9110', ENCORE_FILE: file = 'data/encore.json' } = process.env;
  if (!token) {
    console.error('encore: set ENCORE_TOKEN (the same value as "token" in plugins.d/encore.json)');
    process.exit(1);
  }
  const store = new Store(file);
  const save = () => { try { store.save(); } catch (e) { console.error('encore: cannot save:', e.message); } };
  setInterval(save, 10_000).unref();
  const server = createServer(store, token);
  server.listen(Number(port), host, () => console.log(`encore: listening on ${host}:${port}, data in ${file}`));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { save(); process.exit(0); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
