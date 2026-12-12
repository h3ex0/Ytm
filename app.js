/* Obsidian Tunes — client-side audio streaming client (Piped / Invidious).
 * Vanilla ES modules, no build step, no direct youtube.com / ytimg.com requests. */

import { DRIVE_SCRIPT_URL } from './config.js';

const APP_VERSION = 'v13';

/* =====================================================================
 * 0. Helpers
 * ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const fmt = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
const ico = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;
const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1c1c24"/><path fill="#DC143C" opacity=".8" d="M34 16v21.1A8 8 0 1038 44V24h8v-8z"/></svg>`);
const VIDEO_ID_RE = /^[\w-]{11}$/;

/* =====================================================================
 * 1. Persistent store (localStorage)
 * ===================================================================== */
const Store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('ot.' + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('ot.' + key, JSON.stringify(value)); }
    catch (e) { toast('Could not save data (storage full or blocked).', 'error'); }
  },
  wipe() { Object.keys(localStorage).filter((k) => k.startsWith('ot.')).forEach((k) => localStorage.removeItem(k)); },
};

const state = {
  settings: Object.assign({ active: 'piped-kavin', custom: [], discovered: [], discoveredAt: 0, libraries: [], drive: { key: '', folders: [], script: '' }, quality: 'best' }, Store.get('settings', {})),
  favorites: Store.get('favorites', []),
  playlists: Store.get('playlists', []),
  queue: Store.get('queue', { items: [], index: -1 }),
  prefs: Object.assign({ volume: 1, muted: false, loop: 'off', shuffle: false, source: 'audius' }, Store.get('prefs', {})),
  results: [],
  view: 'search',
  openPlaylist: null,
};
const save = {
  settings: () => Store.set('settings', state.settings),
  favorites: () => Store.set('favorites', state.favorites),
  playlists: () => Store.set('playlists', state.playlists),
  queue: () => Store.set('queue', state.queue),
  prefs: () => Store.set('prefs', state.prefs),
};

/** Normalised track = { id, title, artist, duration, thumb } */
const sanitizeTrack = (t) => ({
  id: String(t.id), title: String(t.title || 'Unknown title'), artist: String(t.artist || ''),
  duration: Number(t.duration) > 0 ? Number(t.duration) : 0, thumb: String(t.thumb || ''),
});

/* =====================================================================
 * 2. Toasts
 * ===================================================================== */
function toast(msg, kind = 'info', ms = 3200) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'error' ? ' error' : '');
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), ms);
}

/* =====================================================================
 * 3. Multi-instance API engine (Piped primary, Invidious fallback)
 * ===================================================================== */
// Invidious list mirrors the instances the live ytify client uses for streams (CORS-friendly), then Piped.
const DEFAULT_INSTANCES = [
  { id: 'inv-schenkel', type: 'invidious', name: 'Invidious · schenkel.eti.br', url: 'https://invidious.schenkel.eti.br' },
  { id: 'inv-kemonomimi', type: 'invidious', name: 'Invidious · kemonomimi.nl', url: 'https://invidious.kemonomimi.nl' },
  { id: 'inv-echostreamz', type: 'invidious', name: 'Invidious · echostreamz.com', url: 'https://echostreamz.com' },
  { id: 'inv-chocolatemoo', type: 'invidious', name: 'Invidious · chocolatemoo53.com', url: 'https://yt.chocolatemoo53.com' },
  { id: 'inv-chocolatemoo-eu', type: 'invidious', name: 'Invidious · eu.chocolatemoo53.com', url: 'https://eu.yt.chocolatemoo53.com' },
  { id: 'inv-omada', type: 'invidious', name: 'Invidious · omada.cafe', url: 'https://yt.omada.cafe' },
  { id: 'inv-melmac', type: 'invidious', name: 'Invidious · melmac.space', url: 'https://iv.melmac.space' },
  { id: 'inv-materialio', type: 'invidious', name: 'Invidious · materialio.us', url: 'https://invidious.materialio.us' },
  { id: 'inv-thepixora', type: 'invidious', name: 'Invidious · thepixora.com', url: 'https://inv.thepixora.com' },
  { id: 'inv-darkness', type: 'invidious', name: 'Invidious · darkness.services', url: 'https://invidious.darkness.services' },
  { id: 'inv-nadeko', type: 'invidious', name: 'Invidious · nadeko.net', url: 'https://inv.nadeko.net' },
  { id: 'inv-nerdvpn', type: 'invidious', name: 'Invidious · nerdvpn.de', url: 'https://invidious.nerdvpn.de' },
  { id: 'inv-tiekoetter', type: 'invidious', name: 'Invidious · tiekoetter.com', url: 'https://invidious.tiekoetter.com' },
  { id: 'inv-yewtu', type: 'invidious', name: 'Invidious · yewtu.be', url: 'https://yewtu.be' },
  { id: 'piped-kavin', type: 'piped', name: 'Piped · kavin.rocks', url: 'https://pipedapi.kavin.rocks' },
  { id: 'piped-kavin-libre', type: 'piped', name: 'Piped · kavin.rocks libre', url: 'https://pipedapi-libre.kavin.rocks' },
  { id: 'piped-leptons', type: 'piped', name: 'Piped · leptons.xyz', url: 'https://pipedapi.leptons.xyz' },
  { id: 'piped-nosebs', type: 'piped', name: 'Piped · nosebs.ru', url: 'https://pipedapi.nosebs.ru' },
  { id: 'piped-privacy', type: 'piped', name: 'Piped · privacy.com.de', url: 'https://piped-api.privacy.com.de' },
  { id: 'piped-adminforge', type: 'piped', name: 'Piped · adminforge.de', url: 'https://pipedapi.adminforge.de' },
  { id: 'piped-pipedyt', type: 'piped', name: 'Piped · piped.yt', url: 'https://api.piped.yt' },
  { id: 'piped-drgns', type: 'piped', name: 'Piped · drgns.space', url: 'https://pipedapi.drgns.space' },
  { id: 'piped-owo', type: 'piped', name: 'Piped · owo.si', url: 'https://pipedapi.owo.si' },
  { id: 'piped-ducks', type: 'piped', name: 'Piped · ducks.party', url: 'https://pipedapi.ducks.party' },
  { id: 'piped-codespace', type: 'piped', name: 'Piped · codespace.cz', url: 'https://piped-api.codespace.cz' },
  { id: 'piped-reallyaweso', type: 'piped', name: 'Piped · reallyaweso.me', url: 'https://pipedapi.reallyaweso.me' },
  { id: 'piped-privatecoffee', type: 'piped', name: 'Piped · private.coffee', url: 'https://api.piped.private.coffee' },
  { id: 'piped-darkness', type: 'piped', name: 'Piped · darkness.services', url: 'https://pipedapi.darkness.services' },
  { id: 'piped-orangenet', type: 'piped', name: 'Piped · orangenet.cc', url: 'https://pipedapi.orangenet.cc' },
];

/* Instance lists are also discovered at runtime from the projects' public docs on raw.githubusercontent.com
 * (useful when individual instance domains are blocked, but GitHub is reachable). */
const DISCOVERY = {
  piped: 'https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md',
  invidious: 'https://raw.githubusercontent.com/iv-org/documentation/master/docs/instances.md',
};
async function fetchText(url, ms = 10000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal, credentials: 'omit' }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
  finally { clearTimeout(t); }
}
async function discoverInstances() {
  const found = [];
  const [pm, im] = await Promise.allSettled([fetchText(DISCOVERY.piped), fetchText(DISCOVERY.invidious)]);
  if (pm.status === 'fulfilled') {
    pm.value.split('\n').forEach((line) => {
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      const k = cells.findIndex((c) => /^https:\/\/[\w.-]+\/?$/.test(c));
      const url = k > 0 ? cells[k] : null;
      if (url) found.push({ type: 'piped', url: url.replace(/\/$/, ''), name: cells[k - 1] });
    });
  }
  if (im.status === 'fulfilled') {
    const sect = im.value.split(/^###/m)[0];
    for (const m of sect.matchAll(/^\*\s*\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/gm)) {
      if (/\.(onion|i2p|ygg)\b/.test(m[2])) continue;
      found.push({ type: 'invidious', url: m[2].replace(/\/$/, ''), name: m[1] });
    }
  }
  if (!found.length) throw new Error('could not fetch instance lists from GitHub');
  const known = new Set(DEFAULT_INSTANCES.map((i) => i.url));
  const seen = new Set();
  state.settings.discovered = found.filter((f) => !known.has(f.url) && !seen.has(f.url) && seen.add(f.url))
    .map((f) => ({ id: 'd-' + hostOf(f.url), type: f.type, url: f.url, name: `${f.type === 'piped' ? 'Piped' : 'Invidious'} · ${f.name} (auto)` }));
  state.settings.discoveredAt = Date.now();
  save.settings();
  return state.settings.discovered.length;
}

async function fetchJson(url, ms = 7500) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'timed out' : (e.message || 'network error'));
  } finally { clearTimeout(timer); }
}

const absUrl = (u, base) => {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('//')) return 'https:' + u;
  return base.replace(/\/+$/, '') + (u.startsWith('/') ? u : '/' + u);
};
const idFromPath = (u) => { const m = /[?&]v=([\w-]{11})/.exec(u || '') || /\/(?:watch|shorts|embed)\/([\w-]{11})/.exec(u || ''); return m ? m[1] : null; };

const Adapters = {
  piped: {
    async search(inst, q) {
      const base = inst.url;
      const pull = async (filter) => {
        const data = await fetchJson(`${base}/search?q=${encodeURIComponent(q)}&filter=${filter}`);
        return (data.items || [])
          .filter((i) => (i.type ? i.type === 'stream' : true) && idFromPath(i.url) && i.duration !== -1)
          .map((i) => sanitizeTrack({
            id: idFromPath(i.url), title: i.title, artist: (i.uploaderName || '').replace(/ - Topic$/, ''),
            duration: i.duration, thumb: absUrl(i.thumbnail, base),
          }));
      };
      let out = await pull('music_songs');
      if (!out.length) out = await pull('videos');
      return out;
    },
    async stream(inst, id) {
      const base = inst.url;
      const d = await fetchJson(`${base}/streams/${id}`, 10000);
      if (d.error) throw new Error(String(d.message || d.error).slice(0, 80));
      let streams = (d.audioStreams || []).filter((s) => s && s.url);
      const orig = streams.filter((s) => !s.audioTrackType || String(s.audioTrackType).toUpperCase() === 'ORIGINAL');
      if (orig.length) streams = orig;
      if (!streams.length) throw new Error('no audio streams');
      return {
        candidates: streams.map((s) => ({
          url: absUrl(s.url, base), mime: s.mimeType || (s.format === 'M4A' ? 'audio/mp4' : 'audio/webm'),
          bitrate: Number(s.bitrate) || 0, label: s.quality || '',
        })),
        meta: sanitizeTrack({ id, title: d.title, artist: (d.uploader || '').replace(/ - Topic$/, ''), duration: d.duration, thumb: absUrl(d.thumbnailUrl, base) }),
      };
    },
    ping: (inst) => fetchJson(`${inst.url}/search?q=test&filter=music_songs`, 8000),
  },
  invidious: {
    thumb(list, base) {
      if (!Array.isArray(list) || !list.length) return '';
      const pick = list.find((t) => t.quality === 'medium') || list.find((t) => t.quality === 'high') || list[0];
      return absUrl(pick.url, base);
    },
    async search(inst, q) {
      const base = inst.url;
      const data = await fetchJson(`${base}/api/v1/search?q=${encodeURIComponent(q)}&type=video`);
      if (!Array.isArray(data)) throw new Error('bad response');
      return data.filter((v) => v.videoId && !v.liveNow).map((v) => sanitizeTrack({
        id: v.videoId, title: v.title, artist: (v.author || '').replace(/ - Topic$/, ''), duration: v.lengthSeconds,
        thumb: Adapters.invidious.thumb(v.videoThumbnails, base),
      }));
    },
    async stream(inst, id) {
      const base = inst.url;
      const d = await fetchJson(`${base}/api/v1/videos/${id}`, 10000);
      if (d.error) throw new Error(String(d.error).slice(0, 80));
      const fmts = (d.adaptiveFormats || []).filter((f) => f.url && String(f.type || '').startsWith('audio/'));
      if (!fmts.length) throw new Error('no audio streams');
      return {
        candidates: fmts.map((f) => ({ url: absUrl(f.url, base), mime: f.type, bitrate: Number(f.bitrate) || 0, label: f.audioQuality || '', proxyBase: base })),
        meta: sanitizeTrack({ id, title: d.title, artist: (d.author || '').replace(/ - Topic$/, ''), duration: d.lengthSeconds, thumb: Adapters.invidious.thumb(d.videoThumbnails, base) }),
      };
    },
    ping: (inst) => fetchJson(`${inst.url}/api/v1/stats`, 8000),
  },
};

/* =====================================================================
 * 3b. Audius — independent, CORS-enabled catalogue with full-length direct MP3 streams.
 * No YouTube involved, so it keeps working when every Piped/Invidious instance is down.
 * ===================================================================== */
const Audius = {
  APP: 'ObsidianTunes',
  hosts: ['https://api.audius.co'],
  discovered: false,
  prefix: 'au_',
  is: (id) => String(id).startsWith('au_'),
  async discover() {
    if (this.discovered) return;
    this.discovered = true;
    try { const d = await fetchJson('https://api.audius.co', 6000); if (Array.isArray(d.data)) this.hosts.push(...d.data.filter((h) => /^https:\/\//.test(h) && !this.hosts.includes(h))); } catch { /* optional */ }
  },
  async api(path) {
    const errors = [];
    for (const host of this.hosts.slice(0, 5)) {
      try { return await fetchJson(`${host}${path}${path.includes('?') ? '&' : '?'}app_name=${this.APP}`, 8000); }
      catch (e) { errors.push(`${host}: ${e.message}`); if (!this.discovered) await this.discover(); }
    }
    const err = new Error('Audius unreachable'); err.details = errors; throw err;
  },
  map(t, host) {
    const art = t.artwork || {};
    return sanitizeTrack({ id: this.prefix + t.id, title: t.title, artist: t.user && t.user.name, duration: t.duration, thumb: art['480x480'] || art['150x150'] || art['1000x1000'] || '' });
  },
  async search(q) {
    const d = await this.api(`/v1/tracks/search?query=${encodeURIComponent(q)}&limit=25`);
    return (d.data || []).filter((t) => t.is_streamable !== false).map((t) => this.map(t));
  },
  async stream(id) {
    const raw = id.slice(this.prefix.length);
    const url = `${this.hosts[0]}/v1/tracks/${encodeURIComponent(raw)}/stream?app_name=${this.APP}`;
    let meta = sanitizeTrack({ id, title: 'Audius track' });
    try { const d = await this.api(`/v1/tracks/${encodeURIComponent(raw)}`); if (d.data) meta = this.map(d.data); } catch { /* metadata optional */ }
    return { url, mime: 'audio/mpeg', bitrate: 320000, meta };
  },
};

/* Internet Archive audio (public domain / free-licensed music, live concerts). CORS-enabled. */
const Archive = {
  prefix: 'ia_',
  is: (id) => String(id).startsWith('ia_'),
  async search(q) {
    const query = `(${q.replace(/[()"\\]/g, ' ')}) AND mediatype:(audio)`;
    const d = await fetchJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=creator&rows=25&sort%5B%5D=downloads+desc&output=json`, 9000);
    return ((d.response && d.response.docs) || []).map((x) => sanitizeTrack({
      id: this.prefix + x.identifier, title: Array.isArray(x.title) ? x.title[0] : x.title,
      artist: Array.isArray(x.creator) ? x.creator.join(', ') : x.creator, duration: 0,
      thumb: `https://archive.org/services/img/${encodeURIComponent(x.identifier)}`,
    }));
  },
  async stream(id) {
    const ident = id.slice(this.prefix.length);
    const d = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(ident)}`, 9000);
    const files = (d.files || []).filter((f) => /\.(mp3|m4a|ogg|opus|flac|wav)$/i.test(f.name) && f.source !== 'metadata');
    if (!files.length) throw new Error('no playable audio in this item');
    const rank = (f) => (/\.mp3$/i.test(f.name) ? 0 : /\.(m4a|ogg|opus)$/i.test(f.name) ? 1 : 2);
    files.sort((a, b) => rank(a) - rank(b) || (Number(b.size) || 0) - (Number(a.size) || 0));
    const f = files[0];
    const mime = /\.mp3$/i.test(f.name) ? 'audio/mpeg' : /\.m4a$/i.test(f.name) ? 'audio/mp4' : /\.(ogg|opus)$/i.test(f.name) ? 'audio/ogg' : /\.flac$/i.test(f.name) ? 'audio/flac' : 'audio/wav';
    const meta = sanitizeTrack({ id, title: (d.metadata && (Array.isArray(d.metadata.title) ? d.metadata.title[0] : d.metadata.title)) || ident, artist: d.metadata && d.metadata.creator, duration: Number(f.length) || 0, thumb: `https://archive.org/services/img/${encodeURIComponent(ident)}` });
    return { url: `https://archive.org/download/${encodeURIComponent(ident)}/${encodeURIComponent(f.name)}`, mime, bitrate: 0, meta };
  },
};

/* Your own music stored in public GitHub repos (mp3/m4a/ogg/flac…). Files are listed through api.github.com
 * and streamed from raw.githubusercontent.com (jsDelivr as fallback) — hosts that are rarely blocked. */
const GitHub = {
  prefix: 'gh_',
  cache: new Map(),
  EXT: /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i,
  is: (id) => String(id).startsWith('gh_'),
  parseRepo(input) {
    const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(input).trim());
    return m ? `${m[1]}/${m[2]}` : null;
  },
  encPath: (p) => p.split('/').map(encodeURIComponent).join('/'),
  async files(repo) {
    if (this.cache.has(repo)) return this.cache.get(repo);
    let d;
    try { d = await fetchJson(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, 12000); }
    catch (e) { throw new Error(e.message === 'HTTP 403' ? `${repo}: GitHub API rate limit reached (60/hour) — try again later` : e.message === 'HTTP 404' ? `${repo}: repo not found or private` : `${repo}: ${e.message}`); }
    const list = (d.tree || []).filter((n) => n.type === 'blob' && this.EXT.test(n.path)).map((n) => {
      const parts = n.path.split('/'); const file = parts.pop();
      const title = file.replace(this.EXT, '').replace(/^\d{1,3}[\s._-]+/, '').replace(/[_]+/g, ' ').trim() || file;
      return sanitizeTrack({ id: this.prefix + repo + '|' + n.path, title, artist: parts.length ? parts[parts.length - 1] : repo.split('/')[1], duration: 0 });
    });
    this.cache.set(repo, list);
    return list;
  },
  async search(q) {
    const libs = state.settings.libraries;
    if (!libs.length) throw new Error('No GitHub libraries yet — add one in Settings (owner/repo with music files).');
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = []; const errors = [];
    for (const repo of libs) {
      try { (await this.files(repo)).forEach((t) => { const hay = (t.id.split('|')[1] + ' ' + t.title + ' ' + t.artist).toLowerCase(); if (words.every((w) => hay.includes(w))) out.push(t); }); }
      catch (e) { errors.push(e.message); }
    }
    if (!out.length && errors.length) { const err = new Error(errors[0]); err.details = errors; throw err; }
    return out.slice(0, 200);
  },
  async stream(id, attempt = 0) {
    const [repo, path] = id.slice(this.prefix.length).split('|');
    const enc = this.encPath(path);
    const url = attempt % 2 === 1 ? `https://cdn.jsdelivr.net/gh/${repo}/${enc}` : `https://raw.githubusercontent.com/${repo}/HEAD/${enc}`;
    const ext = (/\.(\w+)$/.exec(path) || [])[1] || 'mp3';
    const mime = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav' }[ext.toLowerCase()] || 'audio/mpeg';
    const t = (this.cache.get(repo) || []).find((x) => x.id === id);
    return { url, mime, bitrate: 0, meta: t || sanitizeTrack({ id, title: path.split('/').pop(), artist: repo }) };
  },
};

/* Google Drive library: mp3s you upload to a folder shared as "Anyone with the link".
 * Listing/streaming uses the Drive v3 API with YOUR OWN API key, which is stored only in this browser. */
const Drive = {
  prefix: 'gd_',
  cache: new Map(),   // folderId -> tracks
  names: new Map(),   // fileId -> track
  scriptCache: null,
  EXT: /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i,
  is: (id) => String(id).startsWith('gd_'),
  parseId(input) {
    const v = String(input).trim();
    const m = /\/folders\/([\w-]{10,})/.exec(v) || /\/d\/([\w-]{10,})/.exec(v) || /[?&]id=([\w-]{10,})/.exec(v);
    if (m) return m[1];
    return /^[\w-]{10,}$/.test(v) ? v : null;
  },
  async api(path) {
    const key = state.settings.drive.key;
    if (!key) throw new Error('Add your Google Drive API key in Settings first.');
    try { return await fetchJson(`https://www.googleapis.com/drive/v3/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`, 12000); }
    catch (e) {
      throw new Error(e.message === 'HTTP 403' ? 'Drive refused the request: check the API key, that the Drive API is enabled, and that the folder is shared as "Anyone with the link".'
        : e.message === 'HTTP 404' ? 'Drive folder not found (is it shared with "Anyone with the link"?)' : e.message === 'HTTP 400' ? 'Drive rejected the API key.' : 'Drive: ' + e.message);
    }
  },
  async list(folderId, folderName = '', depth = 0) {
    const out = [];
    let token = '';
    do {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
      const d = await this.api(`files?q=${q}&pageSize=1000&fields=nextPageToken,files(id,name,mimeType)${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
      for (const f of d.files || []) {
        if (f.mimeType === 'application/vnd.google-apps.folder') { if (depth < 3) out.push(...await this.list(f.id, f.name, depth + 1)); }
        else if (String(f.mimeType).startsWith('audio/') || this.EXT.test(f.name)) {
          const t = sanitizeTrack({ id: this.prefix + f.id, title: f.name.replace(this.EXT, '').replace(/^\d{1,3}[\s._-]+/, '').replace(/_/g, ' ').trim() || f.name, artist: folderName, duration: 0 });
          t.mime = f.mimeType; this.names.set(f.id, t); out.push(t);
        }
      }
      token = d.nextPageToken || '';
    } while (token);
    return out;
  },
  async folder(id) {
    if (!this.cache.has(id)) {
      let name = '';
      try { name = (await this.api(`files/${id}?fields=name`)).name || ''; } catch (e) { throw e; }
      this.cache.set(id, await this.list(id, name));
    }
    return this.cache.get(id);
  },
  async search(q) {
    const cfg = state.settings.drive;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (cfg.script) {
      if (!this.scriptCache) {
        let d;
        try { d = await fetchJson(cfg.script, 20000); } catch (e) { throw new Error('Apps Script: ' + e.message + ' (check the web-app URL and that access is set to "Anyone")'); }
        if (!Array.isArray(d)) throw new Error('Apps Script: ' + ((d && d.error) || 'unexpected response'));
        this.scriptCache = d.map((f) => { const t = sanitizeTrack({ id: this.prefix + f.id, title: String(f.name).replace(this.EXT, '').replace(/^\d{1,3}[\s._-]+/, '').replace(/_/g, ' ').trim() || f.name, artist: f.artist || '', duration: 0 }); this.names.set(f.id, t); return t; });
      }
      return this.scriptCache.filter((t) => words.every((w) => (t.title + ' ' + t.artist).toLowerCase().includes(w))).slice(0, 500);
    }
    if (!cfg.key || !cfg.folders.length) throw new Error('Set up Google Drive in Settings: an Apps Script URL, or an API key + a shared folder link.');
    const out = [], errors = [];
    for (const id of cfg.folders) {
      try { (await this.folder(id)).forEach((t) => { if (words.every((w) => (t.title + ' ' + t.artist).toLowerCase().includes(w))) out.push(t); }); }
      catch (e) { errors.push(e.message); }
    }
    if (!out.length && errors.length) { const err = new Error(errors[0]); err.details = errors; throw err; }
    return out.slice(0, 300);
  },
  blobs: new Map(),   // fileId -> blob URL (small LRU)
  lastError: '',
  async viaScript(fid) {
    if (this.blobs.has(fid)) return this.blobs.get(fid);
    const base = state.settings.drive.script;
    const d = await fetchJson(`${base}${base.includes('?') ? '&' : '?'}id=${encodeURIComponent(fid)}`, 120000);
    if (!d || !d.data) throw new Error((d && d.error) || 'script has no file endpoint — update Code.gs and redeploy');
    const bin = atob(d.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: d.mime || 'audio/mpeg' }));
    this.blobs.set(fid, url);
    while (this.blobs.size > 3) { const k = this.blobs.keys().next().value; URL.revokeObjectURL(this.blobs.get(k)); this.blobs.delete(k); }
    return url;
  },
  async stream(id, attempt = 0) {
    const fid = id.slice(this.prefix.length);
    const key = state.settings.drive.key;
    const e = encodeURIComponent(fid);
    const t = this.names.get(fid) || sanitizeTrack({ id, title: 'Drive track' });
    const ext = ((/\.(\w+)$/.exec(t.title) || [])[1] || '');
    let url;
    if (state.settings.drive.script) {
      // 0: bytes through the Apps Script (most reliable). 1+: direct Drive links.
      if (attempt === 0) {
        try { url = await this.viaScript(fid); this.lastError = ''; } catch (err) { this.lastError = 'Drive script: ' + err.message; toast(this.lastError, 'error', 6000); attempt = 1; }
      }
      if (!url) url = (attempt % 2 === 1) ? `https://drive.usercontent.google.com/download?id=${e}&export=download&confirm=t` : `https://drive.google.com/uc?export=download&id=${e}`;
    } else {
      url = attempt % 2 === 0 && key
        ? `https://www.googleapis.com/drive/v3/files/${e}?alt=media&key=${encodeURIComponent(key)}`
        : `https://drive.google.com/uc?export=download&id=${e}`;
    }
    return { url, mime: '', bitrate: 0, meta: t };
  },
};

const Engine = {
  health: new Map(),          // id -> { latency, failedAt, ok }
  sticky: null,               // last instance that worked this session
  listeners: new Set(),

  all() { return [...DEFAULT_INSTANCES, ...(state.settings.discovered || []), ...state.settings.custom]; },

  failedRecently(inst) {
    const h = this.health.get(inst.id);
    return !!(h && h.failedAt && Date.now() - h.failedAt < 60000);
  },

  /** Active instance first (unless it just failed), then last-working, then by latency. */
  order() {
    const score = (i) => { const h = this.health.get(i.id); return h && h.latency != null ? h.latency : 4000; };
    const rank = (i) => (this.failedRecently(i) ? 3 : i.id === state.settings.active ? 0 : i.id === this.sticky ? 1 : 2);
    return this.all().slice().sort((a, b) => rank(a) - rank(b) || score(a) - score(b));
  },

  mark(inst, ok, latency) {
    const h = this.health.get(inst.id) || {};
    if (ok) { h.ok = true; h.failedAt = 0; if (latency != null) h.latency = latency; this.sticky = inst.id; }
    else { h.ok = false; h.failedAt = Date.now(); }
    this.health.set(inst.id, h);
    this.listeners.forEach((fn) => fn());
  },

  /** Run op(inst) over instances in parallel batches of 4; the first success wins. */
  async run(op, maxAttempts = 16, batch = 4) {
    const errors = [];
    const list = this.order().slice(0, maxAttempts);
    for (let i = 0; i < list.length; i += batch) {
      const group = list.slice(i, i + batch);
      const attempts = group.map(async (inst) => {
        const t0 = performance.now();
        try {
          const result = await op(inst);
          return { result, inst, ms: Math.round(performance.now() - t0) };
        } catch (e) {
          this.mark(inst, false);
          errors.push(`${inst.name}: ${e.message}`);
          throw e;
        }
      });
      try {
        const win = await Promise.any(attempts);
        this.mark(win.inst, true, win.ms);
        return { result: win.result, inst: win.inst };
      } catch { /* whole batch failed, next batch */ }
    }
    const err = new Error('All API instances failed. Open Settings to test, update the list or add an instance.');
    err.details = errors;
    throw err;
  },

  async search(q) {
    const { result } = await this.run((inst) => Adapters[inst.type].search(inst, q));
    return result;
  },

  rank(candidates) {
    const probe = document.createElement('audio');
    let list = candidates.filter((c) => !c.mime || probe.canPlayType(c.mime) !== '');
    if (!list.length) list = candidates.slice();
    const low = state.settings.quality === 'low';
    return list.sort((a, b) => (low ? a.bitrate - b.bitrate : b.bitrate - a.bitrate));
  },

  /** Fetch a fresh direct audio URL. `attempt` rotates through ranked formats on repeated failures. */
  async stream(id, attempt = 0) {
    if (Audius.is(id)) return Audius.stream(id);
    if (Archive.is(id)) return Archive.stream(id);
    if (GitHub.is(id)) return GitHub.stream(id, attempt);
    if (Drive.is(id)) return Drive.stream(id, attempt);
    const { result } = await this.run((inst) => Adapters[inst.type].stream(inst, id));
    const ranked = this.rank(result.candidates);
    // Like ytify: first try the direct stream host; on retries route the same URL through the
    // Invidious instance (swap origin) in case the direct host rejects this client.
    const pick = ranked[Math.floor(attempt / 2) % ranked.length];
    let url = pick.url;
    if (attempt % 2 === 1 && pick.proxyBase) {
      try { url = url.replace(new URL(url).origin, pick.proxyBase); } catch { /* keep */ }
    }
    return { url, mime: pick.mime, bitrate: pick.bitrate, meta: result.meta };
  },

  async test(inst) {
    const t0 = performance.now();
    try {
      await Adapters[inst.type].ping(inst);
      const ms = Math.round(performance.now() - t0);
      this.mark(inst, true, ms);
      return ms;
    } catch (e) { this.mark(inst, false); this.health.get(inst.id).error = e.message; return null; }
  },
};

/* =====================================================================
 * 4. Library: favorites & playlists
 * ===================================================================== */
const Library = {
  isFav: (id) => state.favorites.some((t) => t.id === id),
  toggleFav(t) {
    if (this.isFav(t.id)) { state.favorites = state.favorites.filter((x) => x.id !== t.id); toast('Removed from favorites'); }
    else { state.favorites.unshift(sanitizeTrack(t)); toast('Saved to favorites'); }
    save.favorites(); UI.renderAll();
  },
  createPlaylist(name, tracks = []) {
    const pl = { id: uid(), name: name.trim() || 'Untitled', tracks: tracks.map(sanitizeTrack) };
    state.playlists.push(pl); save.playlists(); return pl;
  },
  addToPlaylist(plId, t) {
    const pl = state.playlists.find((p) => p.id === plId);
    if (!pl) return false;
    if (pl.tracks.some((x) => x.id === t.id)) return false;
    pl.tracks.push(sanitizeTrack(t)); save.playlists(); return true;
  },
  removeFromPlaylist(plId, trackId) {
    const pl = state.playlists.find((p) => p.id === plId);
    if (pl) { pl.tracks = pl.tracks.filter((t) => t.id !== trackId); save.playlists(); }
  },
  exportData() {
    const payload = {
      app: 'obsidian-tunes', version: 1, exportedAt: new Date().toISOString(),
      favorites: state.favorites, playlists: state.playlists, customInstances: state.settings.custom,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `obsidian-tunes-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Backup exported');
  },
  async importFile(file) {
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== 'object' || (!data.favorites && !data.playlists)) throw new Error('Not a backup file');
      let favAdded = 0, plAdded = 0, trAdded = 0;
      (Array.isArray(data.favorites) ? data.favorites : []).forEach((t) => {
        if (t && t.id && !this.isFav(String(t.id))) { state.favorites.push(sanitizeTrack(t)); favAdded++; }
      });
      (Array.isArray(data.playlists) ? data.playlists : []).forEach((p) => {
        if (!p || !Array.isArray(p.tracks)) return;
        let target = state.playlists.find((x) => x.id === p.id) || state.playlists.find((x) => x.name === p.name);
        if (!target) { target = { id: String(p.id || uid()), name: String(p.name || 'Imported'), tracks: [] }; state.playlists.push(target); plAdded++; }
        p.tracks.forEach((t) => { if (t && t.id && !target.tracks.some((x) => x.id === String(t.id))) { target.tracks.push(sanitizeTrack(t)); trAdded++; } });
      });
      (Array.isArray(data.customInstances) ? data.customInstances : []).forEach((i) => {
        const url = normalizeUrl(i && i.url);
        if (url && (i.type === 'piped' || i.type === 'invidious') && !Engine.all().some((x) => x.url === url)) {
          state.settings.custom.push({ id: 'c-' + uid(), type: i.type, name: String(i.name || hostOf(url)), url });
        }
      });
      save.favorites(); save.playlists(); save.settings();
      UI.renderAll(); Settings.render();
      toast(`Imported ${favAdded} favorites, ${plAdded} playlists, ${trAdded} playlist tracks`);
    } catch (e) { toast('Import failed: ' + e.message, 'error'); }
  },
};

function normalizeUrl(u) {
  try {
    const url = new URL(String(u).trim());
    if (!/^https?:$/.test(url.protocol)) return null;
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch { return null; }
}
const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };

/* =====================================================================
 * 5. Queue
 * ===================================================================== */
const Queue = {
  get items() { return state.queue.items; },
  get index() { return state.queue.index; },
  set index(v) { state.queue.index = v; },
  get current() { return this.items[this.index] || null; },
  commit() { save.queue(); UI.renderQueue(); UI.syncActive(); },

  add(t, { next = false } = {}) {
    const track = sanitizeTrack(t);
    if (next && this.index >= 0) this.items.splice(this.index + 1, 0, track);
    else this.items.push(track);
    this.commit();
    return next && this.index >= 0 ? this.index + 1 : this.items.length - 1;
  },
  addMany(list) { list.forEach((t) => this.items.push(sanitizeTrack(t))); this.commit(); },
  replace(list, startAt = 0) { state.queue.items = list.map(sanitizeTrack); this.index = startAt; this.commit(); },
  move(from, to) {
    if (to < 0 || to >= this.items.length || from === to) return;
    const [it] = this.items.splice(from, 1);
    this.items.splice(to, 0, it);
    if (this.index === from) this.index = to;
    else if (from < this.index && to >= this.index) this.index--;
    else if (from > this.index && to <= this.index) this.index++;
    this.commit();
  },
  remove(i) {
    if (i < 0 || i >= this.items.length) return;
    const wasCurrent = i === this.index;
    this.items.splice(i, 1);
    if (i < this.index) this.index--;
    this.commit();
    if (wasCurrent) {
      if (this.items.length) { this.index = Math.min(i, this.items.length - 1); Player.playIndex(this.index, { autoplay: !Player.audio.paused }); }
      else { this.index = -1; Player.stop(); }
    }
  },
  clear() { state.queue = { items: [], index: -1 }; Player.stop(); this.commit(); },
};

/* =====================================================================
 * 6. Player (HTML5 <audio> + MediaSession + auto stream refresh)
 * ===================================================================== */
const Player = {
  audio: null,
  loadSeq: 0,
  userPaused: true,
  refreshes: 0,
  recovering: false,
  lastRefreshAt: 0,
  history: [],      // shuffle history stack
  seeking: false,
  loadedId: null,

  init() {
    const a = (this.audio = $('#audio'));
    a.volume = state.prefs.volume;
    a.muted = state.prefs.muted;
    a.loop = state.prefs.loop === 'one';

    a.addEventListener('play', () => { this.userPaused = false; this.sync(); });
    a.addEventListener('pause', () => { this.sync(); });
    a.addEventListener('playing', () => { clearTimeout(this.watchdog); this.setBusy(false); this.sync(); });
    a.addEventListener('waiting', () => this.setBusy(true));
    a.addEventListener('canplay', () => this.setBusy(false));
    a.addEventListener('loadedmetadata', () => { this.updateTime(); this.updateMediaMeta(); });
    a.addEventListener('durationchange', () => this.updateTime());
    a.addEventListener('timeupdate', () => {
      this.updateTime();
      if (this.refreshes && a.currentTime > this.lastRefreshAt + 8) this.refreshes = 0; // stable again
    });
    a.addEventListener('ended', () => this.onEnded());
    a.addEventListener('error', () => this.recover());
    a.addEventListener('volumechange', () => this.syncVolume());

    this.bindControls();
    this.bindMediaSession();
    this.syncVolume(); this.syncModes(); this.sync(); this.updateNowPlaying();
  },

  bindControls() {
    $('#btn-play').addEventListener('click', () => this.toggle());
    $('#btn-next').addEventListener('click', () => this.next());
    $('#btn-prev').addEventListener('click', () => this.prev());
    $('#btn-shuffle').addEventListener('click', () => {
      state.prefs.shuffle = !state.prefs.shuffle; this.history = []; save.prefs(); this.syncModes();
      toast('Shuffle ' + (state.prefs.shuffle ? 'on' : 'off'));
    });
    $('#btn-loop').addEventListener('click', () => {
      const order = ['off', 'all', 'one'];
      state.prefs.loop = order[(order.indexOf(state.prefs.loop) + 1) % 3];
      this.audio.loop = state.prefs.loop === 'one';
      save.prefs(); this.syncModes();
      toast('Loop: ' + { off: 'off', all: 'all tracks', one: 'current track' }[state.prefs.loop]);
    });
    $('#btn-mute').addEventListener('click', () => {
      state.prefs.muted = !state.prefs.muted; this.audio.muted = state.prefs.muted; save.prefs();
    });
    const vol = $('#volume');
    vol.addEventListener('input', () => {
      const v = Number(vol.value);
      this.audio.volume = v; state.prefs.volume = v;
      if (v > 0 && state.prefs.muted) { state.prefs.muted = false; this.audio.muted = false; }
      save.prefs();
    });
    const seek = $('#seek');
    seek.addEventListener('pointerdown', () => { this.seeking = true; });
    seek.addEventListener('input', () => {
      const d = this.audio.duration;
      $('#t-cur').textContent = fmt((seek.value / 1000) * (d || 0));
      setPct(seek);
    });
    const commitSeek = () => {
      const d = this.audio.duration;
      if (Number.isFinite(d) && d > 0) this.audio.currentTime = (seek.value / 1000) * d;
      this.seeking = false;
    };
    seek.addEventListener('change', commitSeek);
    seek.addEventListener('pointerup', () => { this.seeking = false; });

    $('#np-fav').addEventListener('click', () => { const c = Queue.current; if (c) Library.toggleFav(c); });

    document.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space') { e.preventDefault(); this.toggle(); }
      else if (e.key === 'ArrowRight') this.seekBy(5);
      else if (e.key === 'ArrowLeft') this.seekBy(-5);
      else if (e.key.toLowerCase() === 'n') this.next();
      else if (e.key.toLowerCase() === 'p') this.prev();
      else if (e.key.toLowerCase() === 'm') $('#btn-mute').click();
    });
  },

  seekBy(delta) {
    const a = this.audio;
    if (!a.src || !Number.isFinite(a.duration)) return;
    a.currentTime = Math.max(0, Math.min(a.duration, a.currentTime + delta));
  },

  /* ---- transport ---- */
  async toggle() {
    const a = this.audio;
    if (!Queue.current) { toast('Queue is empty — search for a song first'); return; }
    if (!a.src || this.loadedId !== Queue.current.id) { await this.playIndex(Queue.index); return; }
    if (a.paused) { this.userPaused = false; try { await a.play(); } catch (e) { if (e.name !== 'AbortError') this.recover(); } }
    else { this.userPaused = true; a.pause(); }
  },
  pause() { this.userPaused = true; this.audio.pause(); },
  play() { if (this.audio.paused) this.toggle(); },

  stop() {
    this.loadSeq++;
    const a = this.audio;
    a.pause(); a.removeAttribute('src'); a.load();
    this.loadedId = null; this.userPaused = true; this.setBusy(false);
    this.sync(); this.updateNowPlaying(); this.updateTime();
    if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; }
  },

  /** Play a track immediately: inserts after the current one (or reuses it if already queued next). */
  playNow(t) {
    const idx = Queue.add(t, { next: true });
    this.playIndex(idx);
  },

  async playIndex(i, opts = {}) {
    if (i < 0 || i >= Queue.items.length) return;
    if (opts.pushHistory !== false && state.prefs.shuffle && Queue.index >= 0 && Queue.index !== i) this.history.push(Queue.index);
    Queue.index = i;
    save.queue(); UI.syncActive(); this.updateNowPlaying();
    this.refreshes = 0;
    await this.load(Queue.current, { autoplay: opts.autoplay !== false });
  },

  async load(track, { resumeAt = 0, autoplay = true, attempt = 0 } = {}) {
    const my = ++this.loadSeq;
    const a = this.audio;
    this.setBusy(true);
    if (autoplay) this.userPaused = false;
    let info;
    try { info = await Engine.stream(track.id, attempt); }
    catch (e) {
      if (my !== this.loadSeq) return;
      this.setBusy(false);
      toast(e.message || 'Could not load stream', 'error', 5000);
      this.sync();
      return;
    }
    if (my !== this.loadSeq) return;

    // Fill in any metadata the track was missing (e.g. direct-link plays).
    const cur = Queue.current;
    if (cur && cur.id === track.id) {
      if (!cur.thumb && info.meta.thumb) cur.thumb = info.meta.thumb;
      if (!cur.duration && info.meta.duration) cur.duration = info.meta.duration;
      if ((!cur.title || cur.title === 'Unknown title') && info.meta.title) cur.title = info.meta.title;
      if (!cur.artist && info.meta.artist) cur.artist = info.meta.artist;
      save.queue();
    }

    this.loadedId = track.id;
    clearTimeout(this.watchdog);
    if (autoplay) this.watchdog = setTimeout(() => { if (my === this.loadSeq && a.paused && !this.userPaused) this.recover(); }, 30000);
    a.src = info.url;
    a.loop = state.prefs.loop === 'one';
    if (resumeAt > 1) a.addEventListener('loadedmetadata', () => { try { a.currentTime = resumeAt; } catch {} }, { once: true });
    this.updateNowPlaying();
    if (autoplay) {
      try { await a.play(); }
      catch (e) {
        if (e.name === 'NotAllowedError') { this.userPaused = true; this.setBusy(false); toast('Press play to start playback'); }
        else if (e.name !== 'AbortError') { /* real failures arrive via the 'error' event */ }
      }
    } else { this.setBusy(false); }
    this.sync();
  },

  /** Expired / broken stream URL: fetch a fresh one for the same track and resume at the same position. */
  async recover() {
    const track = Queue.current;
    if (!track || this.recovering || !this.audio.getAttribute('src')) return;
    if (this.refreshes >= 4) {
      this.setBusy(false); this.userPaused = true; this.sync();
      toast(Drive.is(track.id) ? `Can't play this Drive track. ${Drive.lastError || 'Google returned something that is not audio.'} Use Settings → Test Google Drive.` : 'Playback failed repeatedly. Try another instance in Settings.', 'error', 8000);
      return;
    }
    this.recovering = true;
    const at = this.audio.currentTime || 0;
    const resume = !this.userPaused;
    this.lastRefreshAt = at;
    this.refreshes++;
    toast('Refreshing stream…');
    try { await this.load(track, { resumeAt: at, autoplay: resume, attempt: Drive.is(track.id) ? this.refreshes : this.refreshes - 1 }); }
    finally {
      this.recovering = false;
      // An error that arrived while we were reloading was ignored; handle it now (bounded by `refreshes`).
      if (this.audio.error && this.audio.getAttribute('src')) setTimeout(() => this.recover(), 0);
    }
  },

  /* ---- navigation ---- */
  nextIndex() {
    const n = Queue.items.length;
    if (!n) return -1;
    if (state.prefs.shuffle && n > 1) {
      let r; do { r = Math.floor(Math.random() * n); } while (r === Queue.index);
      return r;
    }
    const i = Queue.index + 1;
    if (i < n) return i;
    return state.prefs.loop === 'all' ? 0 : -1;
  },
  next() {
    const i = this.nextIndex();
    if (i < 0) { if (Queue.items.length) toast('End of queue'); return false; }
    this.playIndex(i);
    return true;
  },
  prev() {
    const a = this.audio;
    if (a.currentTime > 3) { a.currentTime = 0; return; }
    const n = Queue.items.length;
    if (!n) return;
    if (state.prefs.shuffle && this.history.length) { this.playIndex(this.history.pop(), { pushHistory: false }); return; }
    let i = Queue.index - 1;
    if (i < 0) i = state.prefs.loop === 'all' ? n - 1 : 0;
    this.playIndex(i, { pushHistory: false });
  },
  onEnded() {
    // loop === 'one' is handled natively by audio.loop
    if (!this.next()) { this.userPaused = true; this.sync(); }
  },

  /* ---- UI sync ---- */
  setBusy(b) { $('#player').classList.toggle('loading', !!b); },
  sync() {
    const playing = !this.audio.paused && !this.audio.ended;
    $('#btn-play use').setAttribute('href', playing ? '#i-pause' : '#i-play');
    $('#btn-play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    document.body.classList.toggle('is-playing', playing);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = Queue.current ? (playing ? 'playing' : 'paused') : 'none';
  },
  syncVolume() {
    const a = this.audio;
    const muted = a.muted || a.volume === 0;
    $('#btn-mute use').setAttribute('href', muted ? '#i-mute' : '#i-volume');
    const vol = $('#volume'); vol.value = a.muted ? 0 : a.volume; setPct(vol);
  },
  syncModes() {
    const sh = $('#btn-shuffle');
    sh.setAttribute('aria-pressed', String(state.prefs.shuffle));
    const lp = $('#btn-loop'), mode = state.prefs.loop;
    lp.setAttribute('aria-pressed', String(mode !== 'off'));
    lp.title = 'Loop: ' + mode; lp.setAttribute('aria-label', 'Loop ' + mode);
    $('use', lp).setAttribute('href', mode === 'one' ? '#i-repeat-one' : '#i-repeat');
  },
  updateTime() {
    const a = this.audio, d = a.duration, seek = $('#seek');
    const valid = Number.isFinite(d) && d > 0;
    seek.disabled = !valid;
    $('#t-cur').textContent = fmt(a.currentTime);
    $('#t-dur').textContent = valid ? fmt(d) : fmt(Queue.current ? Queue.current.duration : 0);
    if (!this.seeking) { seek.value = valid ? Math.round((a.currentTime / d) * 1000) : 0; setPct(seek); }
    this.updatePosition();
  },
  updateNowPlaying() {
    const t = Queue.current;
    $('#np-title').textContent = t ? t.title : 'Nothing playing';
    $('#np-artist').textContent = t ? (t.artist || 'Unknown artist') : 'Search for a song to begin';
    const img = $('#np-thumb');
    img.src = t && t.thumb ? t.thumb : PLACEHOLDER;
    const fav = $('#np-fav');
    const on = !!t && Library.isFav(t.id);
    fav.classList.toggle('fav-on', on);
    $('use', fav).setAttribute('href', on ? '#i-heart-fill' : '#i-heart');
    fav.disabled = !t;
    document.title = t ? `${t.title} · Obsidian Tunes` : 'Obsidian Tunes';
    this.updateMediaMeta();
  },

  /* ---- Media Session (lock screen / media keys) ---- */
  bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* unsupported */ } };
    set('play', () => { this.userPaused = false; if (this.audio.src && this.loadedId === (Queue.current && Queue.current.id)) this.audio.play().catch(() => {}); else this.toggle(); });
    set('pause', () => this.pause());
    set('previoustrack', () => this.prev());
    set('nexttrack', () => this.next());
    set('stop', () => this.stop());
    set('seekto', (d) => {
      if (d.fastSeek && 'fastSeek' in this.audio) this.audio.fastSeek(d.seekTime); else this.audio.currentTime = d.seekTime;
      this.updatePosition();
    });
    set('seekbackward', (d) => this.seekBy(-(d.seekOffset || 10)));
    set('seekforward', (d) => this.seekBy(d.seekOffset || 10));
  },
  updateMediaMeta() {
    if (!('mediaSession' in navigator)) return;
    const t = Queue.current;
    if (!t) return;
    const art = t.thumb ? ['96x96', '192x192', '384x384', '512x512'].map((sizes) => ({ src: t.thumb, sizes })) : [];
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: 'Obsidian Tunes', artwork: art }); } catch { /* ignore */ }
  },
  _posAt: 0,
  updatePosition() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const a = this.audio, now = Date.now();
    if (now - this._posAt < 1000) return;
    this._posAt = now;
    if (!Number.isFinite(a.duration) || a.duration <= 0) return;
    try { navigator.mediaSession.setPositionState({ duration: a.duration, playbackRate: a.playbackRate || 1, position: Math.min(a.currentTime, a.duration) }); } catch { /* ignore */ }
  },
};

function setPct(range) {
  const min = Number(range.min) || 0, max = Number(range.max) || 100;
  range.style.setProperty('--pct', ((Number(range.value) - min) / (max - min)) * 100 + '%');
}

/* =====================================================================
 * 7. UI rendering
 * ===================================================================== */
const trackIndex = new Map(); // id -> track (any list), used by delegated handlers

const UI = {
  trackRow(t, ctx) {
    trackIndex.set(t.id, t);
    const fav = Library.isFav(t.id);
    const isCur = Queue.current && Queue.current.id === t.id;
    const inPl = ctx === 'pl';
    return `<li class="track${isCur ? ' active' : ''}" data-id="${esc(t.id)}" data-ctx="${ctx}">
      <button class="cover" data-act="play" aria-label="Play ${esc(t.title)}">
        <img class="thumb" src="${esc(t.thumb || PLACEHOLDER)}" alt="" loading="lazy" referrerpolicy="no-referrer">
        <span class="eq"><i></i><i></i><i></i></span>
      </button>
      <div class="meta"><div class="t-title" title="${esc(t.title)}">${esc(t.title)}</div>
        <div class="t-sub">${esc(t.artist || 'Unknown artist')}${t.duration ? ` · ${fmt(t.duration)}` : ''}</div></div>
      <div class="acts">
        <button class="ic only-wide" data-act="play" title="Play now" aria-label="Play now">${ico('play')}</button>
        <button class="ic" data-act="queue" title="Add to queue" aria-label="Add to queue">${ico('queue-add')}</button>
        <button class="ic${fav ? ' fav-on' : ''}" data-act="fav" title="${fav ? 'Remove from favorites' : 'Save to favorites'}" aria-label="Toggle favorite">${ico(fav ? 'heart-fill' : 'heart')}</button>
        <button class="ic only-wide" data-act="addpl" title="Add to playlist" aria-label="Add to playlist">${ico('playlist-add')}</button>
        ${inPl ? `<button class="ic danger" data-act="rmpl" title="Remove from playlist" aria-label="Remove from playlist">${ico('trash')}</button>` : ''}
      </div></li>`;
  },

  renderResults() {
    const ul = $('#results');
    ul.innerHTML = state.results.map((t) => this.trackRow(t, 'search')).join('');
    $('#btn-play-all-results').hidden = !state.results.length;
  },
  renderFavs() {
    $('#count-fav').textContent = state.favorites.length || '';
    $('#fav-list').innerHTML = state.favorites.length
      ? state.favorites.map((t) => this.trackRow(t, 'fav')).join('')
      : `<li class="empty">No favorites yet. Tap the ${ico('heart')} on any track to save it.</li>`;
    $('#btn-fav-play').disabled = $('#btn-fav-queue').disabled = !state.favorites.length;
  },
  renderPlaylists() {
    $('#count-pl').textContent = state.playlists.length || '';
    const pl = state.openPlaylist && state.playlists.find((p) => p.id === state.openPlaylist);
    if (state.openPlaylist && !pl) state.openPlaylist = null;
    $('#pl-index').hidden = !!pl;
    $('#pl-detail').hidden = !pl;
    if (pl) {
      $('#pl-name').textContent = pl.name;
      $('#pl-tracks').innerHTML = pl.tracks.length
        ? pl.tracks.map((t) => this.trackRow(t, 'pl')).join('')
        : `<li class="empty">This playlist is empty. Use ${ico('playlist-add')} on a track to add it.</li>`;
      $('#btn-pl-play').disabled = $('#btn-pl-queue').disabled = !pl.tracks.length;
      return;
    }
    $('#pl-list').innerHTML = state.playlists.length
      ? state.playlists.map((p) => {
        const thumbs = p.tracks.filter((t) => t.thumb).slice(0, 4);
        const art = thumbs.length >= 4 ? thumbs : thumbs.slice(0, 1);
        const mosaic = art.length
          ? `<div class="mosaic${art.length === 1 ? ' one' : ''}">${art.map((t) => `<img class="thumb" src="${esc(t.thumb)}" alt="" loading="lazy">`).join('')}</div>`
          : `<div class="mosaic one"><div class="blank">${ico('note')}</div></div>`;
        return `<li><button class="plcard" data-pl="${esc(p.id)}">${mosaic}<div class="pl-name">${esc(p.name)}</div><div class="pl-sub">${p.tracks.length} track${p.tracks.length === 1 ? '' : 's'}</div></button></li>`;
      }).join('')
      : `<li class="empty" style="grid-column:1/-1">No playlists yet. Create one to organise your music.</li>`;
  },
  renderQueue() {
    const ul = $('#queue-list');
    const items = Queue.items;
    $('#queue-badge').hidden = !items.length;
    $('#queue-badge').textContent = items.length > 99 ? '99+' : items.length;
    ul.innerHTML = items.length ? items.map((t, i) => {
      trackIndex.set(t.id, t);
      const cur = i === Queue.index;
      return `<li class="track${cur ? ' active' : ''}" data-i="${i}" data-id="${esc(t.id)}" data-ctx="queue" draggable="true">
        <span class="drag" title="Drag to reorder" aria-hidden="true">${ico('drag')}</span>
        <button class="cover" data-act="qplay" aria-label="Play ${esc(t.title)}">
          <img class="thumb" src="${esc(t.thumb || PLACEHOLDER)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="eq"><i></i><i></i><i></i></span>
        </button>
        <div class="meta"><div class="t-title" title="${esc(t.title)}">${esc(t.title)}</div><div class="t-sub">${esc(t.artist || 'Unknown artist')}${t.duration ? ` · ${fmt(t.duration)}` : ''}</div></div>
        <div class="acts">
          <button class="ic" data-act="qup" title="Move up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${ico('up')}</button>
          <button class="ic" data-act="qdown" title="Move down" aria-label="Move down" ${i === items.length - 1 ? 'disabled' : ''}>${ico('down')}</button>
          <button class="ic danger" data-act="qremove" title="Remove" aria-label="Remove from queue">${ico('close')}</button>
        </div></li>`;
    }).join('') : `<li class="empty">The queue is empty.<br>Add tracks with ${ico('queue-add')}.</li>`;
  },
  renderAll() {
    this.renderResults(); this.renderFavs(); this.renderPlaylists(); this.renderQueue(); Player.updateNowPlaying();
  },
  /** Cheap highlight update without re-rendering lists. */
  syncActive() {
    const cur = Queue.current;
    $$('#results .track, #fav-list .track, #pl-tracks .track').forEach((li) => li.classList.toggle('active', !!cur && li.dataset.id === cur.id));
    $$('#queue-list .track').forEach((li) => li.classList.toggle('active', Number(li.dataset.i) === Queue.index));
  },

  showView(name) {
    state.view = name;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    $$('.tab').forEach((t) => { const on = t.dataset.view === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
    $('#content').scrollTop = 0;
  },
  setQueueOpen(open) {
    const q = $('#queue');
    q.classList.toggle('open', open);
    q.setAttribute('aria-hidden', String(!open));
    $('#scrim').classList.toggle('show', open);
    $('.app').classList.toggle('queue-open', open);
    $('#btn-queue').classList.toggle('on', open);
  },
};

/* =====================================================================
 * 8. Search
 * ===================================================================== */
const Search = {
  seq: 0,
  parseVideoId(q) {
    q = q.trim();
    if (VIDEO_ID_RE.test(q) && (/[\d_-]/.test(q) || (/[a-z]/.test(q.slice(1)) && /[A-Z]/.test(q.slice(1))))) return q;
    try {
      const u = new URL(/^https?:\/\//i.test(q) ? q : 'https://' + q);
      const h = u.hostname.replace(/^www\.|^m\.|^music\./, '');
      if (h === 'youtu.be') { const id = u.pathname.slice(1, 12); return VIDEO_ID_RE.test(id) ? id : null; }
      if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
        const v = u.searchParams.get('v');
        if (v && VIDEO_ID_RE.test(v)) return v;
        const m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname);
        if (m) return m[1];
      }
    } catch { /* not a URL */ }
    return null;
  },
  async run(q) {
    q = q.trim();
    if (!q && !['github', 'drive'].includes(state.prefs.source)) return;
    const my = ++this.seq;
    const status = $('#search-status');
    UI.showView('search');
    $('#search-title').textContent = 'Results';
    status.className = 'status';
    status.innerHTML = '<span class="spinner-inline"></span>Searching…';
    state.results = []; UI.renderResults();
    try {
      const vid = this.parseVideoId(q);
      let results, via = '';
      const src = state.prefs.source;
      if (vid) {
        const info = await Engine.stream(vid);
        results = [info.meta];
      } else if (src === 'audius') {
        results = await Audius.search(q); via = ' · via Audius';
      } else if (src === 'archive') {
        results = await Archive.search(q); via = ' · via Internet Archive';
      } else if (src === 'github') {
        results = await GitHub.search(q); via = ' · from your GitHub libraries';
      } else if (src === 'drive') {
        results = await Drive.search(q); via = ' · from your Google Drive';
      } else if (src === 'youtube') {
        results = await Engine.search(q);
        via = Engine.sticky ? ' · via ' + (Engine.all().find((i) => i.id === Engine.sticky) || {}).name : '';
      } else { // all: Audius → Internet Archive → YouTube instances
        const tries = [...((state.settings.drive.script || (state.settings.drive.key && state.settings.drive.folders.length)) ? [['Google Drive', () => Drive.search(q)]] : []), ...(state.settings.libraries.length ? [['GitHub', () => GitHub.search(q)]] : []), ['Audius', () => Audius.search(q)], ['Internet Archive', () => Archive.search(q)], ['YouTube', () => Engine.search(q)]];
        const failures = [];
        for (const [name, fn] of tries) {
          try { const r = await fn(); results = r; if (r.length) { via = ' · via ' + name; break; } } catch (e) { failures.push(name + ': ' + (e.message || e) + (e.details ? ' [' + e.details.join('; ') + ']' : '')); }
        }
        if (!results) { const err = new Error('No source could be reached. Check your connection or try another source.'); err.details = failures; throw err; }
      }
      if (my !== this.seq) return;
      state.results = results;
      status.textContent = results.length ? `${results.length} result${results.length === 1 ? '' : 's'}${via}` : 'No results found.';
      UI.renderResults();
    } catch (e) {
      if (my !== this.seq) return;
      status.className = 'status error';
      status.textContent = e.message;
      if (e.details && !e.details.length) e.details = null;
      if (e.details && e.details.length) {
        const d = document.createElement('details');
        const sm = document.createElement('summary'); sm.textContent = 'Show per-instance errors';
        const pre = document.createElement('pre'); pre.className = 'errlog'; pre.textContent = e.details.join('\n');
        d.append(sm, pre); status.append(d);
      }
      console.warn('Search failed', e.details || e);
    }
  },
};

/* =====================================================================
 * 9. Settings (instances, latency test, custom URL)
 * ===================================================================== */
const Settings = {
  render() {
    const ul = $('#inst-list');
    ul.innerHTML = Engine.all().map((i) => {
      const h = Engine.health.get(i.id) || {};
      let lat = '—', cls = '';
      if (h.latency != null && h.ok !== false) { lat = h.latency + ' ms'; cls = h.latency < 800 ? 'good' : h.latency < 2000 ? 'mid' : 'bad'; }
      if (h.ok === false) { lat = h.error ? 'failed' : 'down'; cls = 'bad'; }
      const custom = i.id.startsWith('c-');
      return `<li class="inst${i.id === state.settings.active ? ' active' : ''}" data-inst="${esc(i.id)}">
        <span class="radio" aria-hidden="true"></span>
        <div class="info" data-act="use" role="button" tabindex="0" title="${esc(h.error || 'Use this instance')}">
          <div class="name">${esc(i.name)}</div><div class="url">${esc(i.url)}</div></div>
        <span class="type">${esc(i.type)}</span>
        <span class="lat ${cls}">${lat}</span>
        ${custom ? `<button class="ic danger" data-act="rm" aria-label="Remove instance">${ico('trash')}</button>` : ''}
      </li>`;
    }).join('');
    $('#set-quality').value = state.settings.quality;
    $('#drive-key').value = state.settings.drive.key;
    $('#drive-script').value = state.settings.drive.script || '';
    $('#drive-list').innerHTML = state.settings.drive.folders.length
      ? state.settings.drive.folders.map((f) => `<li class="inst" data-drive="${esc(f)}" style="grid-template-columns:1fr auto"><div class="info"><div class="name">Folder</div><div class="url">${esc(f)}</div></div><button class="ic danger" data-act="rmdrive" aria-label="Remove folder">${ico('trash')}</button></li>`).join('')
      : '<li class="hint">No folders yet.</li>';
    $('#lib-list').innerHTML = state.settings.libraries.length
      ? state.settings.libraries.map((r) => `<li class="inst" data-lib="${esc(r)}" style="grid-template-columns:1fr auto"><div class="info"><div class="name">${esc(r)}</div></div><button class="ic danger" data-act="rmlib" aria-label="Remove library">${ico('trash')}</button></li>`).join('')
      : '<li class="hint">No libraries yet.</li>';
  },
  async testAll() {
    const btn = $('#btn-test-all');
    btn.disabled = true; btn.textContent = 'Testing…';
    $$('#inst-list .lat').forEach((el) => { el.textContent = '…'; el.className = 'lat'; });
    await Promise.all(Engine.all().map((i) => Engine.test(i).then(() => this.render())));
    btn.disabled = false; btn.textContent = 'Test latency';
    const best = Engine.all().filter((i) => (Engine.health.get(i.id) || {}).ok).sort((a, b) => Engine.health.get(a.id).latency - Engine.health.get(b.id).latency)[0];
    toast(best ? `Fastest: ${best.name} (${Engine.health.get(best.id).latency} ms)` : 'No instance responded', best ? 'info' : 'error');
  },
  async add(type, rawUrl) {
    const url = normalizeUrl(rawUrl);
    if (!url) { toast('Enter a valid http(s) URL', 'error'); return; }
    if (Engine.all().some((i) => i.url === url)) { toast('That instance is already listed', 'error'); return; }
    const inst = { id: 'c-' + uid(), type, name: `${type === 'piped' ? 'Piped' : 'Invidious'} · ${hostOf(url)} (custom)`, url };
    state.settings.custom.push(inst);
    state.settings.active = inst.id;
    save.settings(); this.render();
    toast('Testing instance…');
    const ms = await Engine.test(inst);
    this.render();
    toast(ms != null ? `Added — responded in ${ms} ms` : 'Added, but it did not respond (CORS blocked, wrong type, or offline)', ms != null ? 'info' : 'error', 5000);
  },
};

/* =====================================================================
 * 10. Dialogs & event wiring
 * ===================================================================== */
function openDialog(d) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
function closeDialog(d) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }

function askName(title, initial = '') {
  return new Promise((resolve) => {
    const dlg = $('#dlg-name'), input = $('#name-input'), form = $('#name-form');
    $('#name-title').textContent = title; input.value = initial;
    let done = false;
    const finish = (v) => { if (done) return; done = true; form.removeEventListener('submit', onSubmit); dlg.removeEventListener('close', onClose); if (dlg.open) closeDialog(dlg); resolve(v); };
    const onSubmit = (e) => { e.preventDefault(); const v = input.value.trim(); finish(v || null); };
    const onClose = () => finish(null);
    form.addEventListener('submit', onSubmit); dlg.addEventListener('close', onClose);
    openDialog(dlg); input.focus(); input.select();
  });
}

const Picker = {
  track: null,
  open(t) { this.track = t; this.render(); openDialog($('#dlg-playlist')); },
  render() {
    const t = this.track; if (!t) return;
    $('#pick-title').textContent = `“${t.title}”`;
    $('#pick-list').innerHTML = state.playlists.length
      ? state.playlists.map((p) => `<li><button data-pl="${esc(p.id)}"><span>${esc(p.name)} <small class="hint">(${p.tracks.length})</small></span>${p.tracks.some((x) => x.id === t.id) ? `<span class="done">${ico('check')}</span>` : ''}</button></li>`).join('')
      : '<li class="hint">No playlists yet — create one below.</li>';
  },
};

function bindEvents() {
  // Tabs
  $$('.tab').forEach((t) => t.addEventListener('click', () => UI.showView(t.dataset.view)));

  // Search form
  const srcSel = $('#search-source'); srcSel.value = state.prefs.source;
  srcSel.addEventListener('change', () => { state.prefs.source = srcSel.value; save.prefs(); const q = $('#search-input').value.trim(); if (q) Search.run(q); });
  $('#search-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#search-input').value; $('#search-input').blur(); Search.run(v); });
  $('#btn-play-all-results').addEventListener('click', () => { if (state.results.length) { Queue.replace(state.results, 0); Player.playIndex(0); } });

  // Favorites
  $('#btn-fav-play').addEventListener('click', () => { if (state.favorites.length) { Queue.replace(state.favorites, 0); Player.playIndex(0); } });
  $('#btn-fav-queue').addEventListener('click', () => { Queue.addMany(state.favorites); toast(`Added ${state.favorites.length} tracks to queue`); });

  // Playlists
  $('#btn-new-playlist').addEventListener('click', async () => {
    const name = await askName('New playlist'); if (!name) return;
    const pl = Library.createPlaylist(name); state.openPlaylist = pl.id; UI.renderPlaylists();
  });
  $('#pl-list').addEventListener('click', (e) => { const b = e.target.closest('[data-pl]'); if (b) { state.openPlaylist = b.dataset.pl; UI.renderPlaylists(); $('#content').scrollTop = 0; } });
  $('#btn-pl-back').addEventListener('click', () => { state.openPlaylist = null; UI.renderPlaylists(); });
  const curPl = () => state.playlists.find((p) => p.id === state.openPlaylist);
  $('#btn-pl-play').addEventListener('click', () => { const p = curPl(); if (p && p.tracks.length) { Queue.replace(p.tracks, 0); Player.playIndex(0); } });
  $('#btn-pl-queue').addEventListener('click', () => { const p = curPl(); if (p) { Queue.addMany(p.tracks); toast(`Added ${p.tracks.length} tracks to queue`); } });
  $('#btn-pl-rename').addEventListener('click', async () => { const p = curPl(); if (!p) return; const n = await askName('Rename playlist', p.name); if (n) { p.name = n; save.playlists(); UI.renderPlaylists(); } });
  $('#btn-pl-delete').addEventListener('click', () => {
    const p = curPl(); if (!p || !confirm(`Delete playlist “${p.name}”?`)) return;
    state.playlists = state.playlists.filter((x) => x !== p); state.openPlaylist = null; save.playlists(); UI.renderPlaylists();
  });

  // Queue drawer
  $('#btn-queue').addEventListener('click', () => UI.setQueueOpen(!$('#queue').classList.contains('open')));
  $('#btn-queue-close').addEventListener('click', () => UI.setQueueOpen(false));
  $('#scrim').addEventListener('click', () => UI.setQueueOpen(false));
  $('#btn-queue-clear').addEventListener('click', () => { if (Queue.items.length && confirm('Clear the whole queue?')) Queue.clear(); });
  $('#btn-queue-save').addEventListener('click', async () => {
    if (!Queue.items.length) { toast('Queue is empty'); return; }
    const name = await askName('Save queue as playlist', 'My queue'); if (!name) return;
    Library.createPlaylist(name, Queue.items); UI.renderPlaylists(); toast('Playlist saved');
  });

  // Global delegated actions for track rows + backup buttons
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'export') { Library.exportData(); return; }
    if (act === 'import') { $('#import-file').click(); return; }
    const li = btn.closest('li.track');
    if (!li) return;
    const t = trackIndex.get(li.dataset.id);
    const ctx = li.dataset.ctx;
    if (ctx === 'queue') {
      const i = Number(li.dataset.i);
      if (act === 'qplay') Player.playIndex(i);
      else if (act === 'qup') Queue.move(i, i - 1);
      else if (act === 'qdown') Queue.move(i, i + 1);
      else if (act === 'qremove') Queue.remove(i);
      return;
    }
    if (!t) return;
    if (act === 'play') {
      if (ctx === 'search') {
        // Play now; keep the remaining results available as upcoming tracks if queue is empty.
        if (!Queue.items.length) {
          const start = state.results.findIndex((r) => r.id === t.id);
          Queue.replace(state.results.slice(Math.max(0, start)), 0); Player.playIndex(0);
        } else Player.playNow(t);
      } else if (ctx === 'fav' || ctx === 'pl') {
        const list = ctx === 'fav' ? state.favorites : (state.playlists.find((p) => p.id === state.openPlaylist) || { tracks: [] }).tracks;
        const start = list.findIndex((r) => r.id === t.id);
        Queue.replace(list.slice(Math.max(0, start)), 0); Player.playIndex(0);
      }
    } else if (act === 'queue') { Queue.add(t); toast('Added to queue'); }
    else if (act === 'fav') Library.toggleFav(t);
    else if (act === 'addpl') Picker.open(t);
    else if (act === 'rmpl') { Library.removeFromPlaylist(state.openPlaylist, t.id); UI.renderPlaylists(); }
  });

  // Queue drag & drop reorder (desktop; touch uses the move buttons)
  const ql = $('#queue-list');
  let dragFrom = null;
  const clearMarks = () => $$('#queue-list .drop-before, #queue-list .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
  ql.addEventListener('dragstart', (e) => {
    const li = e.target.closest('li.track'); if (!li) return;
    dragFrom = Number(li.dataset.i); li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragFrom));
  });
  ql.addEventListener('dragover', (e) => {
    const li = e.target.closest('li.track'); if (!li || dragFrom == null) return;
    e.preventDefault(); clearMarks();
    const r = li.getBoundingClientRect();
    li.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
  });
  ql.addEventListener('dragleave', (e) => { if (!ql.contains(e.relatedTarget)) clearMarks(); });
  ql.addEventListener('drop', (e) => {
    const li = e.target.closest('li.track'); if (!li || dragFrom == null) return;
    e.preventDefault();
    const r = li.getBoundingClientRect();
    let to = Number(li.dataset.i) + (e.clientY < r.top + r.height / 2 ? 0 : 1);
    if (dragFrom < to) to--;
    clearMarks(); const from = dragFrom; dragFrom = null; Queue.move(from, to);
  });
  ql.addEventListener('dragend', () => { dragFrom = null; clearMarks(); $$('#queue-list .dragging').forEach((n) => n.classList.remove('dragging')); });

  // Playlist picker
  $('#pick-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pl]'); if (!b || !Picker.track) return;
    const ok = Library.addToPlaylist(b.dataset.pl, Picker.track);
    toast(ok ? 'Added to playlist' : 'Already in that playlist');
    Picker.render(); UI.renderPlaylists();
  });
  $('#pick-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#pick-new').value.trim(); if (!name || !Picker.track) return;
    const pl = Library.createPlaylist(name); Library.addToPlaylist(pl.id, Picker.track);
    $('#pick-new').value = ''; Picker.render(); UI.renderPlaylists(); toast(`Added to “${pl.name}”`);
  });

  // Import
  $('#import-file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) await Library.importFile(f); e.target.value = ''; });

  // Settings
  $('#btn-settings').addEventListener('click', () => { Settings.render(); openDialog($('#dlg-settings')); });
  $('#btn-test-all').addEventListener('click', () => Settings.testAll());
  $('#btn-discover').addEventListener('click', async () => {
    const b = $('#btn-discover'); b.disabled = true; b.textContent = 'Fetching…';
    try { const n = await discoverInstances(); Settings.render(); toast(`Instance list updated from GitHub (+${n} new)`); }
    catch (e) { toast(e.message, 'error'); }
    b.disabled = false; b.textContent = 'Update list from GitHub';
  });
  $('#btn-reset-health').addEventListener('click', () => { Engine.health.clear(); Engine.sticky = null; Settings.render(); });
  $('#inst-form').addEventListener('submit', (e) => { e.preventDefault(); Settings.add($('#inst-type').value, $('#inst-url').value); $('#inst-url').value = ''; });
  $('#inst-list').addEventListener('click', (e) => {
    const li = e.target.closest('[data-inst]'); if (!li) return;
    const act = e.target.closest('[data-act]'); if (!act) return;
    const id = li.dataset.inst;
    if (act.dataset.act === 'use') { state.settings.active = id; Engine.sticky = null; save.settings(); Settings.render(); toast('Active instance updated'); }
    else if (act.dataset.act === 'rm') {
      state.settings.custom = state.settings.custom.filter((i) => i.id !== id);
      if (state.settings.active === id) state.settings.active = DEFAULT_INSTANCES[0].id;
      Engine.health.delete(id); save.settings(); Settings.render();
    }
  });
  $('#inst-list').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-act="use"]')) { e.preventDefault(); e.target.click(); } });
  $('#drive-script').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.test(v)) { toast('That should be the web-app URL ending in /exec', 'error'); return; }
    state.settings.drive.script = v; Drive.scriptCache = null; save.settings();
    if (v) { state.prefs.source = 'drive'; save.prefs(); $('#search-source').value = 'drive'; }
    toast(v ? 'Apps Script connected — close Settings and press Enter in the search box' : 'Apps Script removed');
  });
  $('#btn-drive-test').addEventListener('click', async (e) => { e.target.disabled = true; try { await testDrive(); } finally { e.target.disabled = false; } });
  $('#drive-key').addEventListener('change', (e) => { state.settings.drive.key = e.target.value.trim(); Drive.cache.clear(); Drive.scriptCache = null; save.settings(); toast('Drive API key saved in this browser'); });
  $('#drive-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = Drive.parseId($('#drive-input').value);
    if (!id) { toast('Paste the folder share link', 'error'); return; }
    if (!state.settings.drive.folders.includes(id)) state.settings.drive.folders.push(id);
    Drive.cache.delete(id); save.settings(); $('#drive-input').value = ''; Settings.render();
    state.prefs.source = 'drive'; save.prefs(); $('#search-source').value = 'drive';
    toast('Folder added — close Settings and press Enter in the search box to list tracks');
  });
  $('#drive-list').addEventListener('click', (e) => {
    const li = e.target.closest('[data-drive]'); if (!li || !e.target.closest('[data-act="rmdrive"]')) return;
    state.settings.drive.folders = state.settings.drive.folders.filter((f) => f !== li.dataset.drive); Drive.cache.delete(li.dataset.drive); save.settings(); Settings.render();
  });
  $('#lib-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const repo = GitHub.parseRepo($('#lib-input').value);
    if (!repo) { toast('Use the form owner/repo', 'error'); return; }
    if (!state.settings.libraries.includes(repo)) state.settings.libraries.push(repo);
    GitHub.cache.delete(repo); save.settings(); $('#lib-input').value = ''; Settings.render();
    state.prefs.source = 'github'; save.prefs(); $('#search-source').value = 'github';
    toast('Library added — search with an empty term or a word to list tracks');
  });
  $('#lib-list').addEventListener('click', (e) => {
    const li = e.target.closest('[data-lib]'); if (!li || !e.target.closest('[data-act="rmlib"]')) return;
    state.settings.libraries = state.settings.libraries.filter((r) => r !== li.dataset.lib); save.settings(); Settings.render();
  });
  $('#set-quality').addEventListener('change', (e) => { state.settings.quality = e.target.value; save.settings(); toast('Quality applies to the next track'); });
  $('#btn-clear-cache').addEventListener('click', async () => {
    if (!confirm('Erase favorites, playlists, queue and settings from this browser?')) return;
    Store.wipe();
    if ('caches' in window) { try { for (const k of await caches.keys()) await caches.delete(k); } catch { /* ignore */ } }
    location.reload();
  });
  Engine.listeners.add(() => { if ($('#dlg-settings').open) Settings.render(); });

  // Dialog close buttons + backdrop click
  $$('dialog').forEach((d) => {
    d.addEventListener('click', (e) => {
      if (e.target === d || e.target.closest('[data-close]')) closeDialog(d);
    });
  });

  // Image fallbacks (error doesn't bubble → capture)
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (el && el.tagName === 'IMG' && el.src !== PLACEHOLDER && !el.dataset.fb) { el.dataset.fb = '1'; el.src = PLACEHOLDER; }
  }, true);

  // Esc closes the queue on desktop
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#queue').classList.contains('open') && !document.querySelector('dialog[open]')) UI.setQueueOpen(false); });
}


/* Google Drive diagnostics (Settings → Test Google Drive) */
async function testDrive() {
  const out = $('#drive-diag');
  const lines = [`App version: ${APP_VERSION}`];
  const show = () => { out.hidden = false; out.textContent = lines.join('\n'); };
  const cfg = state.settings.drive;
  if (!cfg.script) { lines.push('No Apps Script URL set.'); show(); return; }
  lines.push('Script URL: ' + cfg.script.replace(/\/s\/(.{6}).*?\/exec/, '/s/$1…/exec'));
  lines.push('1) Listing files…'); show();
  let list;
  try {
    const t0 = performance.now();
    list = await fetchJson(cfg.script, 30000);
    if (!Array.isArray(list)) { lines.push('   ✗ Script answered but not with a list: ' + JSON.stringify(list).slice(0, 200)); show(); return; }
    lines.push(`   ✓ ${list.length} audio file(s) in ${Math.round(performance.now() - t0)} ms` + (list[0] ? ` — first: ${list[0].name}` : '')); show();
  } catch (e) {
    lines.push('   ✗ ' + e.message + '  → check the URL ends in /exec and access is "Anyone"'); show(); return;
  }
  if (!list.length) { lines.push('   No audio files found: check FOLDER_ID and that files are mp3/m4a/ogg/flac/wav.'); show(); return; }
  lines.push('2) Downloading first file through the script…'); show();
  try {
    const t0 = performance.now();
    const base = cfg.script;
    const d = await fetchJson(`${base}${base.includes('?') ? '&' : '?'}id=${encodeURIComponent(list[0].id)}`, 120000);
    if (Array.isArray(d)) { lines.push('   ✗ Script returned the file list instead of the file → paste the new Code.gs and deploy a NEW VERSION (Deploy → Manage deployments → Edit → New version).'); show(); return; }
    if (!d.data) { lines.push('   ✗ Script error: ' + (d.error || 'no data')); show(); return; }
    const size = Math.round(d.data.length * 0.75 / 1024);
    lines.push(`   ✓ ${size} KB, type ${d.mime} in ${Math.round(performance.now() - t0)} ms`);
    const can = document.createElement('audio').canPlayType(d.mime || 'audio/mpeg');
    lines.push('3) Browser can play this type: ' + (can ? 'yes (' + can + ')' : 'NO — convert the file to mp3'));
    lines.push('All good — choose Source "My Google Drive" and tap a track.');
  } catch (e) {
    lines.push('   ✗ ' + e.message + (e.message === 'timed out' ? ' (file too big/slow — try a smaller mp3)' : ''));
  }
  show();
}

/* Keep fixed elements (queue drawer / toasts) aligned above the player whatever its height. */
function trackPlayerHeight() {
  const p = $('#player');
  const set = () => document.documentElement.style.setProperty('--player-real-h', p.offsetHeight + 'px');
  set();
  if ('ResizeObserver' in window) new ResizeObserver(set).observe(p); else addEventListener('resize', set);
}

/* =====================================================================
 * 11. Boot
 * ===================================================================== */
function boot() {
  // Validate persisted state
  if (!Array.isArray(state.favorites)) state.favorites = [];
  if (!Array.isArray(state.playlists)) state.playlists = [];
  if (!Array.isArray(state.settings.custom)) state.settings.custom = [];
  if (!state.queue || !Array.isArray(state.queue.items)) state.queue = { items: [], index: -1 };
  if (state.queue.index >= state.queue.items.length) state.queue.index = state.queue.items.length - 1;
  if (!Array.isArray(state.settings.discovered)) state.settings.discovered = [];
  if (!Array.isArray(state.settings.libraries)) state.settings.libraries = [];
  if (!state.settings.drive || !Array.isArray(state.settings.drive.folders)) state.settings.drive = { key: '', folders: [], script: '' };
  if ((state.settings.v || 0) < 4) { state.prefs.source = 'audius'; save.prefs(); state.settings.v = 4; save.settings(); }
  if (!state.settings.migrated3) { state.settings.migrated3 = true; state.settings.active = DEFAULT_INSTANCES[0].id; state.settings.discovered = []; state.settings.discoveredAt = 0; save.settings(); }
  if (!Engine.all().some((i) => i.id === state.settings.active)) state.settings.active = DEFAULT_INSTANCES[0].id;
  if (Date.now() - (state.settings.discoveredAt || 0) > 12 * 3600e3) discoverInstances().then(() => Settings.render()).catch(() => {});

  // First visit: seed the Google Drive library from config.js and make it the default source.
  if (DRIVE_SCRIPT_URL && !state.settings.seededDrive) {
    state.settings.seededDrive = true;
    if (!state.settings.drive.script) state.settings.drive.script = DRIVE_SCRIPT_URL;
    state.prefs.source = 'drive'; save.prefs(); save.settings();
  }

  Player.init();
  bindEvents();
  $('#app-version').textContent = 'App version ' + APP_VERSION;
  // One-tap setup for a private instance without ever committing its URL: open  <app-url>#add=invidious,https://host/secret
  const m = /^#add=(piped|invidious),(https?:\/\/.+)$/.exec(decodeURIComponent(location.hash));
  if (m) { history.replaceState(null, '', location.pathname + location.search); Settings.add(m[1], m[2]); }
  trackPlayerHeight();
  UI.renderAll();
  UI.showView('search');
  $('#search-status').textContent = 'Search for a song, artist or paste a video link to start listening.';
  if (state.prefs.source === 'drive' && state.settings.drive.script) Search.run('');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
  }
}
boot();
