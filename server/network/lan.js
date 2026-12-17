import { run } from '../utils.js';

const BAD_IFACE = /^(lo|docker|br-|veth|tailscale|tun|wg|virbr|vmnet)/i; // exclude non-LAN/virtual; tailscale excluded as non-LAN source

function parseIpv4FromIpAddr(stdout) {
  const candidates = [];
  for (const line of stdout.split('\n')) {
    // ip -o format: "<ifindex>: <iface>    inet <ipv4>/<prefix> ..."
    const m = line.match(/^\d+:\s+([^\s:@]+)\s+inet\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)/);
    if (m) {
      candidates.push({ iface: m[1], ip: m[2], prefix: Number(m[3]) });
    }
  }
  return candidates;
}

function isPrivateLan(ip) {
  if (!ip) return false;
  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('192.168.')) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) { const n = Number(m[1]); return n >= 16 && n <= 31; }
  return false;
}

export function isLoopback(ip) {
  return ip === '127.0.0.1' || ip === '::1' || (typeof ip === 'string' && ip.startsWith('127.'));
}
export function isTailscaleIp(ip) {
  if (!ip) return false;
  if (ip.startsWith('100.')) {
    const parts = ip.split('.').map(Number);
    if (parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  const low = String(ip).toLowerCase();
  if (low.startsWith('fd7a:115c:a1e0')) return true;
  return false;
}
export function isLinkLocal(ip) {
  return typeof ip === 'string' && (ip.startsWith('169.254.') || ip.toLowerCase().startsWith('fe80:'));
}

export async function detectLanIp() {
  let preferredIface = null;
  const route = await run('ip', ['-4', 'route', 'show', 'default']);
  const m = route.stdout.match(/default\s+via\s+\S+\s+dev\s+(\S+)/);
  if (m) preferredIface = m[1];

  const addr = await run('ip', ['-4', '-o', 'addr', 'show']);
  const candidates = parseIpv4FromIpAddr(addr.stdout)
    .filter(c => !BAD_IFACE.test(c.iface))
    .filter(c => !isLoopback(c.ip))
    .filter(c => !isLinkLocal(c.ip))
    .filter(c => !isTailscaleIp(c.ip))
    .filter(c => isPrivateLan(c.ip));

  const score = (c) => {
    let s = 0;
    if (preferredIface && c.iface === preferredIface) s += 100;
    if (/^(wl|wlan|wifi)/i.test(c.iface)) s += 20;
    if (/^(en|eth)/i.test(c.iface)) s += 10;
    return s;
  };
  candidates.sort((a,b) => score(b) - score(a));
  return candidates[0] || null;
}
