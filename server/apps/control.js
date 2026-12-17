import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { run } from '../utils.js';

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };

const APPS = {
  brave: {
    id: 'brave', name: 'Brave Browser', icon: 'browser', desktopId: 'brave-browser.desktop',
    check: ['sh', ['-c', "pgrep -fa brave | grep -v 'omarchy-remote' | grep -q ."]],
    launch: () => spawnDetached('gtk-launch', ['brave-browser']),
    available: () => exists('/usr/share/applications/brave-browser.desktop') || exists('/usr/bin/brave-browser') || exists('/usr/bin/brave'),
  },
  files: {
    id: 'files', name: 'File Manager', icon: 'files', desktopId: 'org.gnome.Nautilus.desktop',
    check: ['sh', ['-c', 'pgrep -x nautilus || pgrep -x thunar || pgrep -x dolphin || pgrep -x pcmanfm || pgrep -x nemo']],
    launch: async () => spawnDetached('xdg-open', [process.env.HOME || '/']),
    available: () => exists('/usr/bin/nautilus') || exists('/usr/bin/thunar') || exists('/usr/bin/dolphin') || exists('/usr/bin/pcmanfm') || exists('/usr/bin/nemo') || exists('/usr/bin/xdg-open'),
  },
  terminal: {
    id: 'terminal', name: 'Terminal', icon: 'terminal', desktopId: 'org.codeberg.dnkl.foot.desktop',
    check: ['sh', ['-c', 'pgrep -x foot || pgrep -x alacritty || pgrep -x kitty || pgrep -x ghostty || pgrep -x gnome-terminal']],
    launch: async () => {
      const candidates = [
        ['foot', []],
        ['alacritty', []],
        ['kitty', []],
        ['ghostty', []],
        ['gnome-terminal', []],
      ];
      for (const [cmd, args] of candidates) {
        if (exists(`/usr/bin/${cmd}`)) return spawnDetached(cmd, args);
      }
      return spawnDetached('gtk-launch', ['org.codeberg.dnkl.foot']);
    },
    available: () => exists('/usr/bin/foot') || exists('/usr/bin/alacritty') || exists('/usr/bin/kitty') || exists('/usr/bin/ghostty') || exists('/usr/bin/gnome-terminal'),
  },
  vlc: {
    id: 'vlc', name: 'VLC', icon: 'media', desktopId: 'vlc.desktop',
    check: ['pgrep', ['-x', 'vlc']],
    launch: () => spawnDetached('gtk-launch', ['vlc']),
    available: () => exists('/usr/share/applications/vlc.desktop') || exists('/usr/bin/vlc'),
  },
  youtube_music: {
    id: 'youtube_music',
    name: 'YouTube Music',
    icon: 'music',
    desktopId: 'brave-browser.desktop',
    // "Running" reflects Brave running (YouTube Music is a Brave web app tab).
    check: ['sh', ['-c', "pgrep -fa brave | grep -v 'omarchy-remote' | grep -q ."]],
    launch: () => {
      const braveCmd = exists('/usr/bin/brave-browser') ? '/usr/bin/brave-browser'
        : exists('/usr/bin/brave') ? '/usr/bin/brave'
        : 'brave-browser';
      // Opens in existing Brave session/profile when Brave is already running.
      return spawnDetached(braveCmd, ['https://music.youtube.com/']);
    },
    available: () => exists('/usr/share/applications/brave-browser.desktop') || exists('/usr/bin/brave-browser') || exists('/usr/bin/brave'),
  },
  telegram: {
    id: 'telegram', name: 'Telegram', icon: 'chat', desktopId: 'org.telegram.desktop.desktop',
    check: ['sh', ['-c', 'pgrep -fa Telegram | grep -v grep | grep -q . || pgrep -x telegram-desktop']],
    launch: () => {
      if (exists('/usr/share/applications/org.telegram.desktop.desktop')) return spawnDetached('gtk-launch', ['org.telegram.desktop']);
      if (exists('/usr/share/applications/telegram-desktop.desktop')) return spawnDetached('gtk-launch', ['telegram-desktop']);
      return spawnDetached('telegram-desktop', []);
    },
    available: () => exists('/usr/bin/telegram-desktop') || exists('/usr/bin/Telegram') || exists('/usr/share/applications/org.telegram.desktop.desktop'),
  },
  settings: {
    id: 'settings', name: 'Settings', icon: 'settings', desktopId: 'gnome-control-center.desktop',
    check: ['sh', ['-c', 'pgrep -x gnome-control-center || pgrep -x nm-connection-editor']],
    launch: () => {
      if (exists('/usr/bin/gnome-control-center')) return spawnDetached('gnome-control-center', []);
      if (exists('/usr/bin/nm-connection-editor')) return spawnDetached('nm-connection-editor', []);
      return { ok: false, error: 'no_settings_app_found' };
    },
    available: () => exists('/usr/bin/gnome-control-center') || exists('/usr/bin/nm-connection-editor'),
  },
};

function spawnDetached(cmd, args) {
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', env: process.env });
  child.unref();
  return { ok: true, pid: child.pid };
}

export function listAllowedApps() {
  return Object.values(APPS).filter(a => !a.available || a.available()).map(({ id, name, icon, desktopId }) => ({ id, name, icon, desktopId }));
}

export async function getAppsStatus() {
  const entries = await Promise.all(Object.values(APPS).filter(a => !a.available || a.available()).map(async (app) => {
    const r = await run(app.check[0], app.check[1], { timeout: 2000 });
    const running = r.code === 0 && r.stdout.length > 0;
    return { id: app.id, name: app.name, icon: app.icon, running };
  }));
  return entries;
}

export async function launchApp(id) {
  const app = APPS[id];
  if (!app) return { ok: false, error: 'unknown_app' };
  if (app.available && !app.available()) return { ok: false, error: 'app_not_installed' };
  try {
    const result = await app.launch();
    return { ok: true, app: { id: app.id, name: app.name }, ...result };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
}
