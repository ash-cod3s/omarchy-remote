import { run } from '../utils.js';

const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const OBJECT_PATH = '/org/mpris/MediaPlayer2';
const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';

function parseString(raw) {
  const m = raw.match(/^s\s+"(.*)"$/s);
  if (m) return m[1].replace(/\\"/g, '"');
  const m2 = raw.match(/^s\s+(.*)$/s);
  if (m2) return m2[1].replace(/^"|"$/g, '');
  return '';
}
function parseBool(raw) { return /\btrue\b/.test(raw); }
function parseInt64(raw) { const m = raw.match(/-?\d+/); return m ? Number(m[0]) : 0; }
function parseDouble(raw) { const m = raw.match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : 0; }

function parseMetadata(raw) {
  const meta = {};
  const trackId = raw.match(/"mpris:trackid"\s+o\s+"([^"]*)"/);
  if (trackId) meta.trackid = trackId[1];
  const art = raw.match(/"mpris:artUrl"\s+s\s+"([^"]*)"/);
  if (art) meta.artUrl = art[1];
  const length = raw.match(/"mpris:length"\s+(?:x|t|u|i|d)\s+(-?\d+)/);
  if (length) meta.lengthUs = Number(length[1]);
  const title = raw.match(/"xesam:title"\s+s\s+"((?:[^"\\]|\\.)*)"/);
  if (title) meta.title = title[1].replace(/\\"/g, '"');
  const album = raw.match(/"xesam:album"\s+s\s+"((?:[^"\\]|\\.)*)"/);
  if (album) meta.album = album[1].replace(/\\"/g, '"');
  const url = raw.match(/"xesam:url"\s+s\s+"((?:[^"\\]|\\.)*)"/);
  if (url) meta.url = url[1].replace(/\\"/g, '"');
  const artistBlock = raw.match(/"xesam:artist"\s+as\s+\d+\s+(.*?)(?=\s+"xesam:|$)/s);
  if (artistBlock) {
    const artists = [];
    const re = /"((?:[^"\\]|\\.)*)"/g;
    let mm;
    while ((mm = re.exec(artistBlock[1])) !== null) artists.push(mm[1].replace(/\\"/g, '"'));
    meta.artist = artists.join(', ');
  } else {
    meta.artist = '';
  }
  return meta;
}

function pickArtUrl(meta) {
  const url = meta.artUrl;
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  if (url.startsWith('file://')) return `/api/media/art?src=${encodeURIComponent(url)}`;
  return null;
}

function normalizePlayer(busName, props, meta) {
  const identity = busName.slice(MPRIS_PREFIX.length);
  let app = identity;
  if (identity.startsWith('brave.')) app = 'Brave';
  else if (identity.startsWith('vlc')) app = 'VLC';
  else if (identity.startsWith('chromium.')) app = 'Chromium';
  else if (identity.startsWith('firefox.')) app = 'Firefox';
  else app = identity.split('.')[0] || identity;

  return {
    busName,
    app,
    identity,
    status: props.PlaybackStatus || 'Stopped',
    playbackStatus: props.PlaybackStatus || 'Stopped',
    title: meta.title || '',
    artist: meta.artist || '',
    album: meta.album || '',
    url: meta.url || '',
    artUrl: pickArtUrl(meta),
    artSource: meta.artUrl || null,
    lengthUs: Number(meta.lengthUs || 0),
    positionUs: Number(props.Position || 0),
    volume: Number(props.Volume ?? 1),
    canPlay: !!props.CanPlay,
    canPause: !!props.CanPause,
    canGoNext: !!props.CanGoNext,
    canGoPrevious: !!props.CanGoPrevious,
    canControl: !!props.CanControl,
    canSeek: !!props.CanSeek,
  };
}

async function busctlGet(busName, property) {
  const r = await run('busctl', ['--user', 'get-property', busName, OBJECT_PATH, PLAYER_IFACE, property], { timeout: 2000 });
  if (r.code !== 0) return null;
  return r.stdout.trim();
}
async function busctlCall(busName, method, args = []) {
  const r = await run('busctl', ['--user', 'call', busName, OBJECT_PATH, PLAYER_IFACE, method, ...args], { timeout: 2000 });
  if (r.code !== 0) return { ok: false, error: r.stderr || r.stdout || 'busctl failed' };
  return { ok: true };
}

export class MprisManager {
  constructor() {
    this.players = new Map();
    this.activeBus = null;
    this.onChange = null;
    this._pollTimer = null;
  }

  async init() { await this.refreshPlayers(); this._startPolling(); }
  _startPolling() { if (this._pollTimer) clearInterval(this._pollTimer); this._pollTimer = setInterval(() => { this.refreshPlayers().catch(() => {}); }, 2000); }

  async listPlayerNames() {
    const r = await run('busctl', ['--user', 'list', '--no-pager'], { timeout: 2000 });
    if (r.code !== 0) return [];
    const names = [];
    for (const line of r.stdout.split('\n')) {
      const first = line.trim().split(/\s+/)[0];
      if (first && first.startsWith(MPRIS_PREFIX)) names.push(first);
    }
    return names;
  }

  async _readPlayer(busName) {
    const [playback, position, canPlay, canPause, canGoNext, canGoPrevious, canControl, canSeek, volume, metadataRaw] = await Promise.all([
      busctlGet(busName, 'PlaybackStatus'),
      busctlGet(busName, 'Position'),
      busctlGet(busName, 'CanPlay'),
      busctlGet(busName, 'CanPause'),
      busctlGet(busName, 'CanGoNext'),
      busctlGet(busName, 'CanGoPrevious'),
      busctlGet(busName, 'CanControl'),
      busctlGet(busName, 'CanSeek'),
      busctlGet(busName, 'Volume'),
      busctlGet(busName, 'Metadata'),
    ]);
    if (!playback) throw new Error('no playback status');
    const props = {
      PlaybackStatus: parseString(playback),
      Position: position ? parseInt64(position) : 0,
      CanPlay: canPlay ? parseBool(canPlay) : false,
      CanPause: canPause ? parseBool(canPause) : false,
      CanGoNext: canGoNext ? parseBool(canGoNext) : false,
      CanGoPrevious: canGoPrevious ? parseBool(canGoPrevious) : false,
      CanControl: canControl ? parseBool(canControl) : false,
      CanSeek: canSeek ? parseBool(canSeek) : false,
      Volume: volume ? parseDouble(volume) : 1,
    };
    const meta = metadataRaw ? parseMetadata(metadataRaw) : {};
    return normalizePlayer(busName, props, meta);
  }

  _pickActive(names, prevActive) {
    const states = names.map(n => this.players.get(n)).filter(Boolean);
    const playing = states.find(p => p.status === 'Playing');
    if (playing) return playing.busName;
    if (prevActive && names.includes(prevActive)) return prevActive;
    const brave = names.find(n => n.includes('brave'));
    if (brave) return brave;
    return names[0] || null;
  }

  async refreshPlayers() {
    const names = await this.listPlayerNames();
    const next = new Map();
    for (const name of names) { try { next.set(name, await this._readPlayer(name)); } catch { /* gone */ } }
    this.players = next;
    this.activeBus = this._pickActive(names, this.activeBus);
    this._emit();
  }

  getState() {
    const list = Array.from(this.players.values()).sort((a, b) => {
      if (a.busName === this.activeBus) return -1;
      if (b.busName === this.activeBus) return 1;
      return a.app.localeCompare(b.app);
    });
    return { active: this.activeBus, players: list, activePlayer: this.activeBus ? this.players.get(this.activeBus) || null : null };
  }

  _emit() { if (this.onChange) { try { this.onChange(this.getState()); } catch {} } }

  async _call(method, busName, args = []) {
    const target = busName || this.activeBus;
    if (!target) return { ok: false, error: 'no_active_player' };
    const r = await busctlCall(target, method, args);
    if (r.ok) setTimeout(() => this.refreshPlayers().catch(() => {}), 250);
    return r;
  }

  async playPause(busName) { return this._call('PlayPause', busName); }
  async play(busName) { return this._call('Play', busName); }
  async pause(busName) { return this._call('Pause', busName); }
  async next(busName) { return this._call('Next', busName); }
  async previous(busName) { return this._call('Previous', busName); }
  async seek(offsetUs, busName) {
    // MPRIS Seek takes microseconds (x)
    const v = Math.trunc(Number(offsetUs) || 0);
    return this._call('Seek', busName, ['x', String(v)]);
  }
  async setPosition(trackId, positionUs, busName) {
    const target = busName || this.activeBus;
    if (!target) return { ok: false, error: 'no_active_player' };
    const player = this.players.get(target);
    const tid = trackId || player?.identity && null;
    // Need track id from metadata; easier to use seek relative for now
    return { ok: false, error: 'set_position_not_implemented' };
  }

  async setActive(busName) {
    if (busName && this.players.has(busName)) { this.activeBus = busName; this._emit(); return { ok: true }; }
    return { ok: false, error: 'unknown_player' };
  }

  async getArtFile(artSource) {
    if (!artSource || typeof artSource !== 'string') return null;
    if (!artSource.startsWith('file://')) return null;
    const filePath = decodeURIComponent(artSource.slice('file://'.length));
    const allowedPrefixes = ['/tmp/', `/home/${process.env.USER || ''}/.cache/`];
    if (!allowedPrefixes.some(p => filePath.startsWith(p))) return null;
    return filePath;
  }

  close() { if (this._pollTimer) clearInterval(this._pollTimer); }
}
