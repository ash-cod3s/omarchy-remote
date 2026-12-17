import { run } from '../utils.js';
import { detectLanIp } from './lan.js';

export async function getNetworkInfo() {
  // Use nmcli for friendly info; fall back to ip.
  const [active, dev] = await Promise.all([
    run('nmcli', ['-t', '-f', 'NAME,TYPE,DEVICE,STATE', 'connection', 'show', '--active']),
    run('ip', ['-4', '-o', 'addr', 'show']),
  ]);

  let wifiName = null;
  let wifiDevice = null;
  for (const line of active.stdout.split('\n')) {
    const [name, type, device, state] = line.split(':');
    if (type === '802-11-wireless' && state === 'activated') {
      wifiName = name; wifiDevice = device; break;
    }
  }

  let ip = null;
  for (const line of dev.stdout.split('\n')) {
    // "<ifindex>: <iface>    inet <ip>/<prefix> ..."
    const m = line.match(/^\d+:\s+(\S+)\s+inet\s+(\d+\.\d+\.\d+\.\d+)\//);
    if (m && wifiDevice && m[1] === wifiDevice) { ip = m[2]; break; }
  }

  // Fallback to shared LAN detector (skips virtual/tailscale/loopback/link-local/NAS-reserved guard).
  if (!ip) {
    const lan = await detectLanIp().catch(() => null);
    if (lan?.ip) { ip = lan.ip; if (!wifiDevice && lan.interface) wifiDevice = lan.interface; }
  }

  let gateway = null;
  const route = await run('ip', ['route', 'show', 'default']);
  const gm = route.stdout.match(/default via (\d+\.\d+\.\d+\.\d+)/);
  if (gm) gateway = gm[1];

  let signal = null;
  if (wifiDevice) {
    const sig = await run('nmcli', ['-t', '-f', 'IN-USE,SIGNAL,SSID', 'dev', 'wifi', 'list', 'ifname', wifiDevice]);
    for (const line of sig.stdout.split('\n')) {
      if (line.startsWith('*:')) {
        const parts = line.split(':');
        signal = Number(parts[1]);
        break;
      }
    }
  }

  return {
    connected: !!ip,
    interface: wifiDevice || null,
    ssid: wifiName,
    ip: ip || null,
    gateway,
    signal: Number.isFinite(signal) ? signal : null,
  };
}
