import { run, clampInt } from '../utils.js';

function parseVolume(out) {
  // "Volume: 0.80" or "Volume: 0.80 [MUTED]"
  const m = out.match(/Volume:\s+([0-9.]+)/);
  const vol = m ? Math.round(parseFloat(m[1]) * 100) : null;
  const muted = /\[MUTED\]/i.test(out);
  return { volume: vol, muted };
}

export async function getVolume() {
  const r = await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']);
  if (r.code !== 0) return { volume: null, muted: null, error: r.stderr || 'wpctl failed' };
  return parseVolume(r.stdout);
}

export async function setVolume(percent) {
  const p = clampInt(percent, 0, 100, null);
  if (p === null) return { error: 'invalid_volume' };
  // wpctl expects 0.0-1.0 (or 0% - 100%)
  const r = await run('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${p}%`]);
  if (r.code !== 0) return { error: r.stderr || 'wpctl failed' };
  return getVolume();
}

export async function setMute(muted) {
  const arg = muted ? '1' : '0';
  const r = await run('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', arg]);
  if (r.code !== 0) return { error: r.stderr || 'wpctl failed' };
  return getVolume();
}

export async function toggleMute() {
  const r = await run('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']);
  if (r.code !== 0) return { error: r.stderr || 'wpctl failed' };
  return getVolume();
}
