import { config } from '../config.js';
import { readJson, writeJson, randomToken, randomCode, sha256, nowIso, audit } from '../utils.js';

export async function getDevices() {
  return readJson(config.devicesFile, { devices: [] });
}

export async function saveDevices(data) {
  await writeJson(config.devicesFile, data);
}

export async function listDevices() {
  const data = await getDevices();
  return data.devices.map(d => ({
    id: d.id,
    name: d.name,
    createdAt: d.createdAt,
    lastSeenAt: d.lastSeenAt,
    lastIp: d.lastIp,
    revokedAt: d.revokedAt || null,
  }));
}

export async function getPairedDeviceCount() {
  const data = await getDevices();
  return data.devices.filter(d => !d.revokedAt).length;
}

export async function getActivePairedDevice() {
  const data = await getDevices();
  // master-phone model: return most recently seen active device
  const active = data.devices.filter(d => !d.revokedAt).sort((a,b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''));
  return active[0] || null;
}

export async function createPairing() {
  const code = randomCode();
  const record = {
    codeHash: sha256(code),
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + config.pairingCodeTtlMs).toISOString(),
    attempts: 0,
    blockedUntil: null,
  };
  await writeJson(config.pairingFile, record);
  await audit('pairing_code_created');
  return { code, expiresAt: record.expiresAt };
}

export async function getPairing() {
  return readJson(config.pairingFile, null);
}

export async function clearPairing() {
  await writeJson(config.pairingFile, null);
}

export async function verifyAndConsumePairing(code, deviceName, ip) {
  const rec = await getPairing();
  if (!rec) return { ok: false, reason: 'no_active_pairing' };
  const now = Date.now();
  if (rec.blockedUntil && new Date(rec.blockedUntil).getTime() > now) {
    return { ok: false, reason: 'blocked', blockedUntil: rec.blockedUntil };
  }
  if (new Date(rec.expiresAt).getTime() < now) {
    await clearPairing();
    return { ok: false, reason: 'expired' };
  }
  const match = sha256(String(code || '').trim()) === rec.codeHash;
  if (!match) {
    rec.attempts = (rec.attempts || 0) + 1;
    if (rec.attempts >= config.pairingMaxAttempts) {
      rec.blockedUntil = new Date(now + config.pairingBlockMs).toISOString();
      await writeJson(config.pairingFile, rec);
      await audit('pairing_blocked', { ip, attempts: rec.attempts });
      return { ok: false, reason: 'blocked', blockedUntil: rec.blockedUntil };
    }
    await writeJson(config.pairingFile, rec);
    await audit('pairing_failed', { ip, attempts: rec.attempts });
    return { ok: false, reason: 'invalid_code', attemptsRemaining: config.pairingMaxAttempts - rec.attempts };
  }

  const token = randomToken(32);
  const tokenHash = sha256(token);
  const data = await getDevices();
  const device = {
    id: randomToken(12),
    name: (deviceName || 'Android Phone').toString().slice(0, 60),
    tokenHash,
    createdAt: nowIso(),
    lastSeenAt: nowIso(),
    lastIp: ip,
    revokedAt: null,
  };
  data.devices.push(device);
  await saveDevices(data);
  await clearPairing();
  await audit('device_paired', { deviceId: device.id, name: device.name, ip });
  return { ok: true, token, device: { id: device.id, name: device.name, createdAt: device.createdAt } };
}

export async function authenticateToken(token, ip) {
  if (!token || typeof token !== 'string') return null;
  const tokenHash = sha256(token);
  const data = await getDevices();
  const device = data.devices.find(d => d.tokenHash === tokenHash && !d.revokedAt);
  if (!device) return null;
  device.lastSeenAt = nowIso();
  device.lastIp = ip;
  await saveDevices(data);
  return { id: device.id, name: device.name, createdAt: device.createdAt, lastSeenAt: device.lastSeenAt };
}

export async function revokeDevice(id) {
  const data = await getDevices();
  const d = data.devices.find(x => x.id === id && !x.revokedAt);
  if (!d) return false;
  d.revokedAt = nowIso();
  await saveDevices(data);
  await audit('device_revoked', { deviceId: id, name: d.name });
  return true;
}

export async function revokeAll() {
  const data = await getDevices();
  let count = 0;
  for (const d of data.devices) { if (!d.revokedAt) { d.revokedAt = nowIso(); count++; } }
  await saveDevices(data);
  await audit('devices_revoked_all', { count });
  return count;
}
