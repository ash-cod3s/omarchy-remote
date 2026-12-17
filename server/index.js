import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { ensureDataDir, getClientIp, isAllowedClientIp, parseCookies, safeJson, audit, readJson, nowIso, run } from './utils.js';
import { createPairing, verifyAndConsumePairing, authenticateToken, listDevices, revokeDevice, revokeAll, getPairing, getPairedDeviceCount } from './auth/store.js';
import { requireAuth, cookieOptions, extractDevice } from './auth/middleware.js';
import { MprisManager } from './media/mpris.js';
import { getVolume, setVolume, setMute, toggleMute } from './volume/control.js';
import { getSystemInfo } from './system/info.js';
import { getNetworkInfo } from './network/info.js';
import { detectLanIp } from './network/lan.js';
import { getAppsStatus, launchApp } from './apps/control.js';
import { getLiveActivity } from './system/activity.js';
import { getBridgeState, updateBridgeState, enqueueCommand, getExtensionToken, isBridgeEnabled } from './music/bridge.js';
import { listPowerActions, executePowerAction, getPowerAction } from './power/control.js';
import { writeRuntime } from './runtime.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);
app.use(express.json({ limit: '16kb' }));

let currentHost = config.fallbackHost;
let currentLan = null;

function allowedRequestHosts() {
  const hosts = [currentHost, config.fallbackHost, 'localhost', '127.0.0.1', '::1'];
  // Also allow the currently detected LAN IP when available.
  if (currentLan?.ip) hosts.push(currentLan.ip);
  return hosts.filter(Boolean);
}

// --- security headers ---
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss: https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  next();
});

// --- access guard (private LAN / localhost only) ---
app.use((req, res, next) => {
  const ip = getClientIp(req);
  if (!isAllowedClientIp(ip)) return safeJson(res, 403, { error: 'forbidden', message: 'Private network access only' });
  next();
});

// --- Host/Origin validation (defense-in-depth; local-network-only) ---
function isAllowedRequestHost(host) {
  const h = String(host || '').toLowerCase();
  return allowedRequestHosts().map(x => String(x).toLowerCase()).includes(h);
}
function getRequestHost(req) {
  const raw = (req.headers.host || req.headers[':authority'] || '').toString().trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) { const end = raw.indexOf(']'); return end > -1 ? raw.slice(1, end) : raw; }
  const idx = raw.lastIndexOf(':');
  if (idx > -1 && raw.indexOf(':') === idx) return raw.slice(0, idx);
  if (raw.includes(':')) return raw; // unbracketed IPv6
  return raw;
}
function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return true; // non-browser / same-origin clients
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return isAllowedRequestHost(host);
  } catch { return false; }
}
app.use((req, res, next) => {
  const host = getRequestHost(req);
  if (!isAllowedRequestHost(host)) return safeJson(res, 400, { error: 'invalid_host' });
  if (!isAllowedOrigin(req)) return safeJson(res, 403, { error: 'invalid_origin' });
  // Extra CSRF defense for cookie-auth state-changing requests.
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers.origin && !isAllowedOrigin(req)) {
    return safeJson(res, 403, { error: 'invalid_origin' });
  }
  next();
});

// --- tiny rate limiter (in-memory) ---
const rateBuckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const b = rateBuckets.get(key) || { count: 0, reset: now + windowMs };
  if (now > b.reset) { b.count = 0; b.reset = now + windowMs; }
  b.count++;
  rateBuckets.set(key, b);
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), reset: b.reset };
}
function rateLimitMiddleware(name, limit, windowMs) {
  return (req, res, next) => {
    const ip = getClientIp(req);
    const r = rateLimit(`${name}:${ip}`, limit, windowMs);
    res.setHeader('X-RateLimit-Remaining', String(r.remaining));
    if (!r.ok) return safeJson(res, 429, { error: 'rate_limited', retryAfterMs: r.reset - Date.now() });
    next();
  };
}

app.use(express.static(config.publicDir, { extensions: ['html'] }));

// --- auth ---
app.get('/api/auth/status', async (req, res) => {
  const { device } = await extractDevice(req);
  const pairing = await getPairing();
  const pairedCount = await getPairedDeviceCount();
  res.json({
    authenticated: !!device,
    device: device || null,
    pairingActive: !!(pairing && new Date(pairing.expiresAt).getTime() > Date.now()),
    pairedDeviceCount: pairedCount,
  });
});

app.post('/api/auth/pair', rateLimitMiddleware('pair', 10, 10 * 60 * 1000), async (req, res) => {
  const { code, deviceName } = req.body || {};
  if (!code || typeof code !== 'string') return safeJson(res, 400, { error: 'code_required' });
  const ip = getClientIp(req);
  const result = await verifyAndConsumePairing(code, deviceName, ip);
  if (!result.ok) {
    const status = result.reason === 'blocked' ? 429 : 401;
    return safeJson(res, status, result);
  }
  res.cookie(config.tokenCookie, result.token, cookieOptions(req));
  res.json({ ok: true, device: result.device });
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  res.clearCookie(config.tokenCookie, { path: '/' });
  res.json({ ok: true });
});

app.get('/api/auth/devices', requireAuth, async (req, res) => {
  res.json({ devices: await listDevices() });
});

app.post('/api/auth/revoke', requireAuth, async (req, res) => {
  const { id, all } = req.body || {};
  if (all === true) {
    const count = await revokeAll();
    res.clearCookie(config.tokenCookie, { path: '/' });
    return res.json({ ok: true, revoked: count });
  }
  if (!id || typeof id !== 'string') return safeJson(res, 400, { error: 'id_required' });
  const ok = await revokeDevice(id);
  res.json({ ok });
});

// --- pairing code (local only) ---
function isLocalRequest(req) {
  const ip = getClientIp(req);
  return ip === '127.0.0.1' || ip === '::1' || ip === currentHost;
}

app.post('/api/auth/pairing-code', async (req, res) => {
  if (!isLocalRequest(req)) return safeJson(res, 403, { error: 'local_only' });
  const { code, expiresAt } = await createPairing();
  console.log('\n' + '='.repeat(48));
  console.log('  OMARCHY REMOTE — PAIRING CODE');
  console.log('  Code:    ' + code);
  console.log('  Expires: ' + expiresAt);
  console.log('  Enter this code on your phone to pair.');
  console.log('='.repeat(48) + '\n');
  await audit('pairing_code_displayed_local');
  res.json({ ok: true, expiresAt });
});

app.get('/api/auth/pairing-code/local', async (req, res) => {
  if (!isLocalRequest(req)) return safeJson(res, 403, { error: 'local_only' });
  const { code, expiresAt } = await createPairing();
  console.log('\n' + '='.repeat(48));
  console.log('  OMARCHY REMOTE — PAIRING CODE');
  console.log('  Code:    ' + code);
  console.log('  Expires: ' + expiresAt);
  console.log('='.repeat(48) + '\n');
  res.json({ ok: true, code, expiresAt });
});

async function buildStatus() {
  const [system, network, volume, apps, pairedCount] = await Promise.all([
    getSystemInfo(),
    getNetworkInfo(),
    getVolume(),
    getAppsStatus(),
    getPairedDeviceCount(),
  ]);
  const media = mpris.getState();
  const activity = await getLiveActivity(media).catch(() => ({ items: [], topCpu: [], network: null }));
  const lanIp = currentHost;
  return {
    ts: nowIso(),
    server: { name: 'Omarchy Remote', version: '1.3.0', host: lanIp, port: config.port, localUrl: `https://${lanIp}:${config.port}` },
    system,
    network,
    volume,
    media,
    apps,
    activity,
    pairing: { pairedDeviceCount: pairedCount },
  };
}

app.get('/api/status', requireAuth, async (req, res) => {
  res.json(await buildStatus());
});

// --- local-only status for CLI (no auth, local only) ---
app.get('/api/local/status', async (req, res) => {
  if (!isLocalRequest(req)) return safeJson(res, 403, { error: 'local_only' });
  const [system, network, pairedCount, pairing] = await Promise.all([
    getSystemInfo(),
    getNetworkInfo(),
    getPairedDeviceCount(),
    getPairing(),
  ]);
  res.json({
    ok: true,
    ts: nowIso(),
    server: { running: true, host: currentHost, port: config.port, localUrl: `https://${currentHost}:${config.port}` },
    system: { hostname: system.hostname, uptime: system.uptime },
    network,
    pairing: {
      pairedDeviceCount: pairedCount,
      pairingActive: !!(pairing && new Date(pairing.expiresAt).getTime() > Date.now()),
      pairingExpiresAt: pairing?.expiresAt || null,
    },
  });
});

// --- media ---
async function mediaActionAndState(actionFn) {
  const result = await actionFn();
  // Give the player a moment to update MPRIS properties, then refresh.
  await new Promise(r => setTimeout(r, 200));
  await mpris.refreshPlayers().catch(() => {});
  return { ...result, state: mpris.getState() };
}

app.get('/api/media', requireAuth, async (req, res) => { await mpris.refreshPlayers().catch(()=>{}); res.json(mpris.getState()); });
app.post('/api/media/play-pause', requireAuth, async (req, res) => res.json(await mediaActionAndState(() => mpris.playPause(req.body?.busName))));
app.post('/api/media/play', requireAuth, async (req, res) => res.json(await mediaActionAndState(() => mpris.play(req.body?.busName))));
app.post('/api/media/pause', requireAuth, async (req, res) => res.json(await mediaActionAndState(() => mpris.pause(req.body?.busName))));
app.post('/api/media/next', requireAuth, async (req, res) => res.json(await mediaActionAndState(() => mpris.next(req.body?.busName))));
app.post('/api/media/previous', requireAuth, async (req, res) => res.json(await mediaActionAndState(() => mpris.previous(req.body?.busName))));
app.post('/api/media/seek', requireAuth, async (req, res) => {
  const offsetUs = Number(req.body?.offsetUs);
  if (!Number.isFinite(offsetUs) || Math.abs(offsetUs) > 300_000_000) return safeJson(res, 400, { error: 'invalid_offset' });
  res.json(await mediaActionAndState(() => mpris.seek(offsetUs, req.body?.busName)));
});
app.post('/api/media/select', requireAuth, async (req, res) => {
  const r = await mpris.setActive(req.body?.busName);
  await mpris.refreshPlayers().catch(()=>{});
  res.json({ ...r, state: mpris.getState() });
});

// --- music bridge (optional Brave extension; disabled by default) ---
function requireBridgeEnabled(req, res, next) {
  if (!isBridgeEnabled()) return safeJson(res, 404, { error: 'bridge_disabled' });
  next();
}
function requireExtensionAuth(req, res, next) {
  if (!isBridgeEnabled()) return safeJson(res, 404, { error: 'bridge_disabled' });
  const token = req.headers['x-omr-extension-token'];
  const expected = getExtensionToken();
  if (!token || !expected || token !== expected) return safeJson(res, 401, { error: 'unauthorized_extension' });
  next();
}
app.get('/api/music', requireAuth, async (req, res) => {
  // Keep MPRIS state available; bridge state reports enabled/disabled.
  res.json({ mpris: mpris.getState(), bridge: getBridgeState() });
});
app.post('/api/music/command', requireAuth, requireBridgeEnabled, rateLimitMiddleware('musiccmd', 60, 60 * 1000), async (req, res) => {
  const { action, payload } = req.body || {};
  const allowed = new Set(['play','pause','playPause','next','previous','seek','playQueueIndex','openUrl','search','refresh']);
  if (!allowed.has(action)) return safeJson(res, 400, { error: 'unsupported_action' });
  // For safe navigation actions, only allow youtube music/youtube URLs
  if (action === 'openUrl') {
    const url = String(payload?.url || '');
    if (!/^https:\/\/(music\.)?youtube\.com\//.test(url)) return safeJson(res, 400, { error: 'url_not_allowed' });
  }
  const cmd = enqueueCommand({ action, payload: payload || {} });
  res.json({ ok: true, queued: true, command: cmd, bridge: getBridgeState() });
});
app.get('/api/bridge/token', requireBridgeEnabled, async (req, res) => {
  if (!isLocalRequest(req)) return safeJson(res, 403, { error: 'local_only' });
  res.json({ ok: true, token: getExtensionToken() });
});
app.post('/api/bridge/heartbeat', requireExtensionAuth, async (req, res) => {
  const result = updateBridgeState(req.body || {});
  if (!result.ok && result.error === 'bridge_disabled') return safeJson(res, 404, result);
  res.json(result);
});

app.get('/api/media/art', requireAuth, async (req, res) => {
  const src = req.query.src;
  if (typeof src !== 'string') return safeJson(res, 400, { error: 'src_required' });
  const filePath = await mpris.getArtFile(src);
  if (!filePath) return safeJson(res, 403, { error: 'forbidden' });
  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
    const ext = path.extname(filePath).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'private, max-age=60');
    fs.createReadStream(filePath).pipe(res);
  } catch { safeJson(res, 404, { error: 'not_found' }); }
});

// --- volume ---
app.get('/api/volume', requireAuth, async (req, res) => res.json(await getVolume()));
app.post('/api/volume', requireAuth, rateLimitMiddleware('volume', 60, 10 * 1000), async (req, res) => {
  const { volume, mute, toggle } = req.body || {};
  let result;
  if (toggle === true) result = await toggleMute();
  else if (typeof mute === 'boolean') result = await setMute(mute);
  else if (volume !== undefined) result = await setVolume(volume);
  else return safeJson(res, 400, { error: 'missing_action' });
  res.json(result);
  broadcast({ type: 'volume', data: result });
});

// --- apps ---
app.get('/api/apps', requireAuth, async (req, res) => res.json({ apps: await getAppsStatus() }));
app.post('/api/apps/launch', requireAuth, rateLimitMiddleware('launch', 20, 60 * 1000), async (req, res) => {
  const { id } = req.body || {};
  if (!id || typeof id !== 'string') return safeJson(res, 400, { error: 'id_required' });
  const result = await launchApp(id);
  await audit('app_launch', { id, ok: result.ok, by: req.device.name, ip: req.clientIp });
  res.status(result.ok ? 200 : 400).json(result);
});

// --- network/system read-only ---
app.get('/api/network', requireAuth, async (req, res) => res.json(await getNetworkInfo()));
app.get('/api/system', requireAuth, async (req, res) => res.json(await getSystemInfo()));

// --- power ---
app.get('/api/power/actions', requireAuth, async (req, res) => res.json({ actions: listPowerActions() }));
app.post('/api/power', requireAuth, rateLimitMiddleware('power', 5, 60 * 1000), async (req, res) => {
  const { action, confirmation } = req.body || {};
  if (!action || typeof action !== 'string') return safeJson(res, 400, { error: 'action_required' });
  const def = getPowerAction(action);
  if (!def) return safeJson(res, 400, { error: 'unknown_action' });
  await audit('power_requested', { action, by: req.device.name, ip: req.clientIp });
  if (def.confirmRequired && confirmation !== action) {
    return safeJson(res, 400, { error: 'confirmation_required', message: `Type/confirm "${action}" to proceed.`, action: def.id });
  }
  res.json({ ok: true, action, message: `Executing ${action}...` });
  setTimeout(async () => {
    const result = await executePowerAction(action, confirmation);
    await audit('power_result', { action, ...result, by: req.device?.name });
  }, 500);
});

app.get('/api/health', (req, res) => res.json({ ok: true, ts: nowIso() }));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return safeJson(res, 404, { error: 'not_found' });
  res.sendFile(path.join(config.publicDir, 'index.html'));
});

// --- server boot ---
const mpris = new MprisManager();
let wss;
const wsClients = new Set();

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of wsClients) { if (ws.readyState === 1) ws.send(data); }
}

async function authenticateWs(req) {
  const fakeReq = { headers: req.headers, socket: req.socket };
  const cookies = parseCookies(fakeReq);
  const token = cookies[config.tokenCookie];
  const ip = getClientIp(fakeReq);
  if (!isAllowedClientIp(ip)) return { ok: false, ip };
  if (!token) return { ok: false, ip };
  const device = await authenticateToken(token, ip);
  return { ok: !!device, device, ip };
}

function startStatusBroadcast() {
  setInterval(async () => {
    if (wsClients.size === 0) return;
    try {
      const status = await buildStatus();
      const payload = JSON.stringify({ type: 'status', data: status });
      for (const ws of wsClients) if (ws.readyState === 1) ws.send(payload);
    } catch {}
  }, 2500);
}

async function watchLanIp() {
  // If the LAN IP changes, exit so systemd restarts us and we rebind safely.
  setInterval(async () => {
    try {
      const lan = await detectLanIp();
      if (lan && lan.ip && lan.ip !== currentHost) {
        console.warn(`[omarchy-remote] LAN IP changed ${currentHost} -> ${lan.ip}; exiting for rebind`);
        await audit('lan_ip_changed', { from: currentHost, to: lan.ip });
        process.exit(75); // EX_TEMPFAIL-like; systemd Restart=on-failure will restart
      }
    } catch {}
  }, 30000);
}

async function main() {
  await ensureDataDir();
  const lan = await detectLanIp();
  if (lan?.ip) {
    currentHost = lan.ip;
    currentLan = lan;
  } else {
    console.warn(`[omarchy-remote] Could not detect LAN IP, falling back to ${currentHost}`);
  }

  await mpris.init();
  mpris.onChange = (state) => broadcast({ type: 'media', data: state });

  const haveCert = fs.existsSync(config.certFile) && fs.existsSync(config.keyFile);
  if (!haveCert) {
    console.error('\n[omarchy-remote] TLS certificate not found.');
    console.error('  Run:  bash scripts/gen-cert.sh');
    console.error('  Then: node server/index.js');
    console.error('\nRefusing to start without HTTPS.');
    process.exit(1);
  }

  const server = https.createServer({ key: fs.readFileSync(config.keyFile), cert: fs.readFileSync(config.certFile) }, app);
  wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', async (req, socket, head) => {
    const ip = getClientIp(req);
    if (!isAllowedClientIp(ip)) { socket.destroy(); return; }
    // Defense-in-depth: validate Host/Origin on WS upgrade too.
    const host = getRequestHost(req);
    if (!isAllowedRequestHost(host) || !isAllowedOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
    }
    const auth = await authenticateWs(req);
    if (!auth.ok) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => { ws.device = auth.device; ws.clientIp = auth.ip; wss.emit('connection', ws, req); });
  });

  wss.on('connection', async (ws) => {
    wsClients.add(ws);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.send(JSON.stringify({ type: 'hello', data: { ok: true, device: ws.device } }));
    try { ws.send(JSON.stringify({ type: 'status', data: await buildStatus() })); } catch {}
    ws.on('message', async (raw) => {
      let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg.type !== 'string') return;
      try {
        switch (msg.type) {
          case 'ping': ws.send(JSON.stringify({ type: 'pong', ts: Date.now() })); break;
          case 'media.playPause': await mpris.playPause(msg.busName); break;
          case 'media.next': await mpris.next(msg.busName); break;
          case 'media.previous': await mpris.previous(msg.busName); break;
          case 'volume.set': { const r = await setVolume(msg.volume); broadcast({ type: 'volume', data: r }); break; }
          case 'volume.mute': { const r = typeof msg.muted === 'boolean' ? await setMute(msg.muted) : await toggleMute(); broadcast({ type: 'volume', data: r }); break; }
          case 'refresh': ws.send(JSON.stringify({ type: 'status', data: await buildStatus() })); break;
          default: break;
        }
      } catch (e) { ws.send(JSON.stringify({ type: 'error', error: e.message })); }
    });
    ws.on('close', () => wsClients.delete(ws));
    ws.on('error', () => wsClients.delete(ws));
  });

  setInterval(() => {
    for (const ws of wsClients) {
      if (!ws.isAlive) { ws.terminate(); wsClients.delete(ws); continue; }
      ws.isAlive = false; try { ws.ping(); } catch {}
    }
  }, 30000);

  startStatusBroadcast();
  watchLanIp();

  server.listen(config.port, currentHost, async () => {
    console.log(`[omarchy-remote] listening on https://${currentHost}:${config.port}`);
    console.log(`[omarchy-remote] user: ${config.user}`);
    console.log(`[omarchy-remote] data: ${config.dataDir}`);
    console.log(`[omarchy-remote] mpris players: ${mpris.getState().players.length}`);
    await writeRuntime({ host: currentHost, port: config.port, localUrl: `https://${currentHost}:${config.port}`, pid: process.pid, startedAt: nowIso() });
  });
}

main().catch((e) => { console.error('[omarchy-remote] fatal:', e); process.exit(1); });
