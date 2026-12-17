import fs from 'node:fs/promises';
import { run } from '../utils.js';

let prevNet = null;
let prevNetAt = 0;

async function readNetBytes() {
  try {
    const txt = await fs.readFile('/proc/net/dev', 'utf8');
    let rx = 0, tx = 0;
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([^:]+):\s*(.*)$/);
      if (!m) continue;
      const iface = m[1].trim();
      if (iface === 'lo' || iface.startsWith('tailscale') || iface.startsWith('docker') || iface.startsWith('veth')) continue;
      const parts = m[2].trim().split(/\s+/).map(Number);
      if (parts.length >= 16) { rx += parts[0] || 0; tx += parts[8] || 0; }
    }
    return { rx, tx };
  } catch { return null; }
}

function fmtRate(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let v = bytesPerSec, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

async function getNetworkActivity() {
  const now = Date.now();
  const cur = await readNetBytes();
  if (!cur) return { rxPerSec: 0, txPerSec: 0, label: '—' };
  let rxPerSec = 0, txPerSec = 0;
  if (prevNet && prevNetAt) {
    const dt = Math.max(0.5, (now - prevNetAt) / 1000);
    rxPerSec = Math.max(0, (cur.rx - prevNet.rx) / dt);
    txPerSec = Math.max(0, (cur.tx - prevNet.tx) / dt);
  }
  prevNet = cur; prevNetAt = now;
  return {
    rxPerSec,
    txPerSec,
    down: fmtRate(rxPerSec),
    up: fmtRate(txPerSec),
    label: `↓ ${fmtRate(rxPerSec)}  ↑ ${fmtRate(txPerSec)}`,
  };
}

const KNOWN_APPS = [
  { id: 'opencode', name: 'OpenCode', match: (c) => /\bopencode\b/i.test(c) && !/omarchy-remote/.test(c) },
  { id: 'brave', name: 'Brave', match: (c, comm) => comm === 'brave' || /\/brave\b/i.test(c) },
  { id: 'vlc', name: 'VLC', match: (c, comm) => comm === 'vlc' || /\bvlc\b/i.test(c) },
  { id: 'telegram', name: 'Telegram', match: (c, comm) => /telegram/i.test(comm) || /telegram/i.test(c) },
  { id: 'foot', name: 'Foot terminal', match: (c, comm) => comm === 'foot' },
  { id: 'nautilus', name: 'Files', match: (c, comm) => comm === 'nautilus' || comm === 'thunar' || comm === 'dolphin' || comm === 'pcmanfm' },

  { id: 'discord', name: 'Discord', match: (c, comm) => /discord/i.test(comm) || /discord/i.test(c) },
  { id: 'code', name: 'VS Code', match: (c, comm) => /code/i.test(comm) || /visual studio code/i.test(c) },
  { id: 'steam', name: 'Steam', match: (c, comm) => /\bsteam\b/i.test(comm) || /\bsteam\b/i.test(c) },
];

function cleanCmd(cmd) {
  return String(cmd || '').replace(/\0/g, ' ').trim();
}

export async function getLiveActivity(mediaState) {
  // Get top processes by CPU and known app presence.
  const ps = await run('ps', ['-eo', 'pid,comm,pcpu,pmem,args', '--sort=-pcpu'], { timeout: 2000 });
  const lines = ps.code === 0 ? ps.stdout.split('\n').slice(1) : [];
  const top = [];
  const seenApps = new Set();
  const items = [];

  for (const line of lines) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    const comm = m[2];
    const cpu = Number(m[3]);
    const mem = Number(m[4]);
    const args = cleanCmd(m[5] || comm);
    if (!Number.isFinite(pid) || pid === process.pid) continue;
    // skip kernel-ish/noise
    if (['ps', 'bash', 'sh'].includes(comm) && cpu < 0.5) continue;

    // Track known apps
    for (const app of KNOWN_APPS) {
      if (seenApps.has(app.id)) continue;
      if (app.match(args, comm)) {
        seenApps.add(app.id);
        let detail = 'Running';
        if (app.id === 'brave') {
          const mp = mediaState?.activePlayer;
          if (mp && mp.app === 'Brave' && mp.status === 'Playing') detail = 'Playing media';
          else if (mp && mp.app === 'Brave' && mp.status === 'Paused') detail = 'Media paused';
          else detail = 'Running';
        } else if (app.id === 'vlc') {
          const mp = (mediaState?.players || []).find(p => p.app === 'VLC') || (mediaState?.activePlayer?.app === 'VLC' ? mediaState.activePlayer : null);
          if (mp?.status === 'Playing') detail = 'Playing media';
          else if (mp?.status === 'Paused') detail = 'Paused';
          else detail = 'Running';
        } else if (app.id === 'opencode') {
          detail = cpu > 10 ? `Active (${cpu.toFixed(0)}% CPU)` : 'Running';
        } else if (app.id === 'telegram') {
          detail = 'Active';
        }
        items.push({ name: app.name, detail, kind: app.id, cpu, mem });
      }
    }

    if (top.length < 5 && cpu >= 0.1) {
      top.push({ pid, comm, cpu, mem, cmd: args.slice(0, 80) });
    }
  }

  // If Brave is playing but wasn't detected via process match for some reason, still show it.
  if (!seenApps.has('brave') && mediaState?.activePlayer?.app === 'Brave') {
    items.unshift({ name: 'Brave', detail: mediaState.activePlayer.status === 'Playing' ? 'Playing media' : 'Open', kind: 'brave', cpu: 0, mem: 0 });
  }

  // Add a notable CPU process if it's not already represented and is significant
  const topCpu = top.find(p => p.cpu >= 8 && !items.some(i => i.name.toLowerCase().includes(p.comm.toLowerCase())));
  if (topCpu) {
    items.push({ name: topCpu.comm, detail: `Using CPU (${topCpu.cpu.toFixed(0)}%)`, kind: 'process', cpu: topCpu.cpu, mem: topCpu.mem });
  }

  const net = await getNetworkActivity();

  // Prioritize interesting items, limit for compact UI
  const priority = { opencode: 0, brave: 1, vlc: 2, telegram: 3, files: 4, foot: 5, process: 9 };
  items.sort((a, b) => (priority[a.kind] ?? 8) - (priority[b.kind] ?? 8) || b.cpu - a.cpu);
  const compact = items.slice(0, 5);

  return {
    items: compact,
    topCpu: top.slice(0, 3).map(p => ({ name: p.comm, cpu: p.cpu, mem: p.mem })),
    network: net,
  };
}
