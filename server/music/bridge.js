import { randomToken, nowIso } from '../utils.js';
import { config } from '../config.js';
import fs from 'node:fs';
import path from 'node:path';

const tokenFile = path.join(config.dataDir, 'extension-token.txt');
let cachedToken = null;

export function getExtensionToken() {
  if (cachedToken) return cachedToken;
  try { if (fs.existsSync(tokenFile)) { cachedToken = fs.readFileSync(tokenFile, 'utf8').trim(); return cachedToken; } } catch {}
  const t = randomToken(24);
  try { fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 }); fs.writeFileSync(tokenFile, t, { mode: 0o600 }); } catch {}
  cachedToken = t;
  return cachedToken;
}

export const bridgeState = {
  connected: false, lastSeenAt: null, browser: null, tabTitle: null, source: null,
  nowPlaying: null, queue: [], playlists: [], supported: { queue: false, selectTrack: false, addToPlaylist: false, removeFromPlaylist: false, search: false }
};
const pendingCommands = [];
let nextCmdId = 1;

export function isBridgeEnabled() {
  return config.enableBridge === true;
}

export function updateBridgeState(payload = {}) {
  if (!isBridgeEnabled()) return { ok: false, error: 'bridge_disabled' };
  bridgeState.connected = true;
  bridgeState.lastSeenAt = nowIso();
  bridgeState.browser = payload.browser || bridgeState.browser || 'Brave';
  bridgeState.tabTitle = payload.tabTitle || null;
  bridgeState.source = payload.source || null;
  bridgeState.nowPlaying = payload.nowPlaying || null;
  bridgeState.queue = Array.isArray(payload.queue) ? payload.queue.slice(0, 200) : [];
  bridgeState.playlists = Array.isArray(payload.playlists) ? payload.playlists.slice(0, 50) : [];
  bridgeState.supported = { ...bridgeState.supported, ...(payload.supported || {}) };
  return { ok: true, commands: drainCommands(), tokenAccepted: true };
}
export function markStaleIfNeeded() {
  if (!bridgeState.lastSeenAt) return;
  const age = Date.now() - new Date(bridgeState.lastSeenAt).getTime();
  if (age > 20000) bridgeState.connected = false;
}
export function getBridgeState() {
  markStaleIfNeeded();
  return { enabled: isBridgeEnabled(), ...bridgeState, pendingCommands: pendingCommands.length };
}
export function enqueueCommand(cmd) {
  if (!isBridgeEnabled()) return null;
  const item = { id: nextCmdId++, ts: nowIso(), ...cmd };
  pendingCommands.push(item);
  if (pendingCommands.length > 100) pendingCommands.splice(0, pendingCommands.length - 100);
  return item;
}
export function drainCommands() { return pendingCommands.splice(0, pendingCommands.length); }
