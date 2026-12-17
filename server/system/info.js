import fs from 'node:fs/promises';
import os from 'node:os';
import { run } from '../utils.js';

let prevCpu = null;

async function readCpuUsage() {
  try {
    const stat = await fs.readFile('/proc/stat', 'utf8');
    const line = stat.split('\n').find(l => l.startsWith('cpu '));
    if (!line) return null;
    const parts = line.trim().split(/\s+/).slice(1).map(Number);
    const [user, nice, system, idle, iowait, irq, softirq, steal] = parts;
    const total = user + nice + system + idle + iowait + irq + softirq + (steal || 0);
    const idleAll = idle + iowait;
    if (prevCpu) {
      const totald = total - prevCpu.total;
      const idled = idleAll - prevCpu.idleAll;
      const usage = totald > 0 ? ((totald - idled) / totald) * 100 : 0;
      prevCpu = { total, idleAll };
      return Math.round(usage * 10) / 10;
    }
    prevCpu = { total, idleAll };
    return 0;
  } catch { return null; }
}

async function readMem() {
  try {
    const meminfo = await fs.readFile('/proc/meminfo', 'utf8');
    const get = (key) => {
      const m = meminfo.match(new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, 'm'));
      return m ? Number(m[1]) * 1024 : null;
    };
    const total = get('MemTotal');
    const available = get('MemAvailable');
    const used = total && available ? total - available : null;
    return { total, used, available, percent: total ? Math.round((used / total) * 1000) / 10 : null };
  } catch { return { total: null, used: null, available: null, percent: null }; }
}

async function readBattery() {
  const base = '/sys/class/power_supply';
  try {
    const entries = await fs.readdir(base);
    const bat = entries.find(e => e.startsWith('BAT'));
    if (!bat) return { present: false };
    const dir = `${base}/${bat}`;
    const read = async (n) => (await fs.readFile(`${dir}/${n}`, 'utf8').catch(() => '')).trim();
    const capacity = Number(await read('capacity'));
    const status = (await read('status')) || 'Unknown';
    return {
      present: true,
      percent: Number.isFinite(capacity) ? capacity : null,
      status,
      charging: status === 'Charging',
      discharging: status === 'Discharging',
      full: status === 'Full',
    };
  } catch { return { present: false }; }
}

async function readUptime() {
  try {
    const up = await fs.readFile('/proc/uptime', 'utf8');
    return Math.floor(Number(up.split(' ')[0]));
  } catch { return null; }
}

export async function getSystemInfo() {
  const [cpuPercent, mem, battery, uptime] = await Promise.all([
    readCpuUsage(),
    readMem(),
    readBattery(),
    readUptime(),
  ]);
  const load = os.loadavg();
  return {
    hostname: os.hostname(),
    platform: 'Omarchy Linux',
    cpuPercent,
    load1: Math.round(load[0] * 100) / 100,
    mem,
    battery,
    uptime,
  };
}
