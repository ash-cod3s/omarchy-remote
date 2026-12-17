import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const envBool = (name, def = false) => {
  const v = process.env[name];
  if (v == null || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
};

export const config = {
  port: Number(process.env.OMARCHY_REMOTE_PORT || 5000),
  // Host is resolved dynamically at startup (detectLanIp). Fallback is only used if detection fails.
  // Set OMARCHY_REMOTE_HOST to override bind/advertised host explicitly.
  fallbackHost: process.env.OMARCHY_REMOTE_HOST || '127.0.0.1',
  root: ROOT,
  dataDir: path.join(ROOT, 'data'),
  certDir: path.join(ROOT, 'certs'),
  certFile: path.join(ROOT, 'certs', 'server.crt'),
  keyFile: path.join(ROOT, 'certs', 'server.key'),
  publicDir: path.join(ROOT, 'public'),
  devicesFile: path.join(ROOT, 'data', 'devices.json'),
  pairingFile: path.join(ROOT, 'data', 'pairing.json'),
  auditFile: path.join(ROOT, 'data', 'audit.log'),
  tokenCookie: 'omr_token',
  tokenTtlDays: Number(process.env.OMARCHY_REMOTE_TOKEN_TTL_DAYS || 90),
  pairingCodeTtlMs: 10 * 60 * 1000,
  pairingMaxAttempts: 5,
  pairingBlockMs: 15 * 60 * 1000,
  // Optional local browser-extension bridge (disabled by default; experimental).
  enableBridge: envBool('OMARCHY_REMOTE_ENABLE_BRIDGE', false),
  allowedApps: ['brave', 'youtube_music', 'vlc', 'terminal', 'files', 'telegram', 'settings'],
  user: os.userInfo().username,
};
