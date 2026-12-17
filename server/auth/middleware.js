import { config } from '../config.js';
import { parseCookies, getClientIp, isAllowedClientIp, safeJson } from '../utils.js';
import { authenticateToken } from './store.js';

export async function extractDevice(req) {
  const cookies = parseCookies(req);
  const token = cookies[config.tokenCookie];
  const ip = getClientIp(req);
  if (!token) return { device: null, ip };
  const device = await authenticateToken(token, ip);
  return { device, ip, token };
}

export function requirePrivateNetwork(req, res, next) {
  const ip = getClientIp(req);
  if (!isAllowedClientIp(ip)) {
    return safeJson(res, 403, { error: 'forbidden', message: 'Private network access only' });
  }
  next();
}

export async function requireAuth(req, res, next) {
  const { device, ip } = await extractDevice(req);
  if (!isAllowedClientIp(ip)) return safeJson(res, 403, { error: 'forbidden', message: 'Private network access only' });
  if (!device) return safeJson(res, 401, { error: 'unauthorized' });
  req.device = device;
  req.clientIp = ip;
  next();
}

export function cookieOptions(req) {
  // Always secure (we only serve HTTPS).
  return {
    httpOnly: true,
    sameSite: 'Lax', // Lax is safer for top-level navigation on phone browsers; still protects from most CSRF. API also checks same-origin use.
    secure: true,
    path: '/',
    maxAge: config.tokenTtlDays * 24 * 60 * 60 * 1000,
  };
}
