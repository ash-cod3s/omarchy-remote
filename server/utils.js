import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { config } from './config.js';

export async function ensureDataDir() {
  await fs.mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  await fs.mkdir(config.certDir, { recursive: true, mode: 0o700 });
  for (const f of [config.devicesFile]) {
    if (!fsSync.existsSync(f)) await fs.writeFile(f, JSON.stringify({ devices: [] }, null, 2), { mode: 0o600 });
  }
}

export function nowIso() { return new Date().toISOString(); }

export function randomToken(bytes = 32) { return crypto.randomBytes(bytes).toString('base64url'); }
export function randomCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }
export function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

export async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}
export async function writeJson(file, data) {
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fs.rename(tmp, file);
}

export async function audit(event, detail = {}) {
  const line = JSON.stringify({ ts: nowIso(), event, ...detail }) + '\n';
  await fs.appendFile(config.auditFile, line, { mode: 0o600 }).catch(() => {});
}

export function getClientIp(req) {
  const raw = req.socket?.remoteAddress || req.ip || '';
  return normalizeIp(raw);
}

export function normalizeIp(raw) {
  if (!raw) return '';
  let ip = raw;
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  // IPv6 zone id
  const pct = ip.indexOf('%');
  if (pct > -1) ip = ip.slice(0, pct);
  return ip;
}

export function isPrivateLanIp(ip) {
  // RFC1918 private IPv4 ranges only (no localhost here).
  if (!ip || typeof ip !== 'string') return false;
  if (ip.startsWith('127.')) return false;
  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('192.168.')) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) { const n = Number(m[1]); return n >= 16 && n <= 31; }
  return false;
}

export function isTailscaleIp(ip) {
  // Detector only: Tailscale CGNAT/ULA are NOT allowed (local-network-only policy).
  if (!ip || typeof ip !== 'string') return false;
  if (ip.includes(':')) {
    const low = ip.toLowerCase();
    return low.startsWith('fd7a:115c:a1e0');
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) return false;
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export function isAllowedClientIp(ip) {
  // Local/private network only. Reject public clients and Tailscale IPs.
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (isTailscaleIp(ip)) return false;
  return isPrivateLanIp(ip);
}

export function getRequestHost(req) {
  const raw = (req.headers.host || req.headers[':authority'] || '').toString().trim().toLowerCase();
  if (!raw) return '';
  // IPv6 [::1]:5000
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end > -1 ? raw.slice(1, end) : raw;
  }
  // hostname:port
  const idx = raw.lastIndexOf(':');
  if (idx > -1 && raw.indexOf(':') === idx) return raw.slice(0, idx);
  // unbracketed IPv6 without port is rare; return as-is
  if (raw.includes(':')) return raw;
  return raw;
}

export function isAllowedRequestHost(host, allowedHosts = []) {
  if (!host) return false;
  const h = String(host).toLowerCase();
  const allow = new Set((allowedHosts || []).filter(Boolean).map(x => String(x).toLowerCase()));
  allow.add('localhost');
  allow.add('127.0.0.1');
  allow.add('::1');
  return allow.has(h);
}

export function getOriginHost(req) {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return null; // non-browser/curl or same-origin in some cases
  try {
    const u = new URL(origin);
    return (u.hostname || '').toLowerCase();
  } catch {
    return '';
  }
}

export function isAllowedOrigin(req, allowedHosts = []) {
  const originHost = getOriginHost(req);
  if (originHost === null) return true; // no Origin header
  if (!originHost) return false; // malformed Origin
  return isAllowedRequestHost(originHost, allowedHosts);
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx > -1) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

export function run(cmd, args = [], opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: opts.timeout ?? 8000,
      env: opts.env ?? process.env,
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; if (stdout.length > 200000) stdout = stdout.slice(-200000); });
    child.stderr.on('data', d => { stderr += d; if (stderr.length > 200000) stderr = stderr.slice(-200000); });
    child.on('close', (code, signal) => resolve({ code, signal, stdout: stdout.trim(), stderr: stderr.trim() }));
    child.on('error', (err) => resolve({ code: -1, signal: null, stdout: '', stderr: err.message }));
  });
}

export function safeJson(res, status, body) {
  res.status(status).json(body);
}

export function clampInt(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function isValidHostname(name) {
  return typeof name === 'string' && /^[a-z0-9.-]+$/.test(name) && name.includes('.') && name.length < 255;
}
