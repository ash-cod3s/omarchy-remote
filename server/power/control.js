import { run } from '../utils.js';

const ACTIONS = {
  suspend: {
    id: 'suspend',
    label: 'Suspend',
    description: 'Put the laptop to sleep. You can wake it by pressing the power button or opening the lid (depending on your laptop settings).',
    command: ['systemctl', ['suspend']],
    confirmRequired: true,
    severity: 'medium',
  },
  restart: {
    id: 'restart',
    label: 'Restart',
    description: 'Restart the laptop. This will close running apps. The remote will be unavailable until the laptop boots and reconnects to Wi-Fi.',
    command: ['systemctl', ['reboot']],
    confirmRequired: true,
    severity: 'high',
  },
  shutdown: {
    id: 'shutdown',
    label: 'Shutdown',
    description: 'Shut the laptop down completely. Important: an ordinary software command cannot power a fully shut-down laptop back on. Wake-on-LAN can only work in specific hardware/network setups and is not a reliable phone "power on" button for this laptop.',
    command: ['systemctl', ['poweroff']],
    confirmRequired: true,
    severity: 'high',
  },
};

export function listPowerActions() {
  return Object.values(ACTIONS).map(({ command, ...rest }) => rest);
}

export function getPowerAction(id) {
  return ACTIONS[id] || null;
}

export async function executePowerAction(id, confirmation) {
  const action = ACTIONS[id];
  if (!action) return { ok: false, error: 'unknown_action' };
  if (action.confirmRequired) {
    if (!confirmation || confirmation !== action.id) {
      return { ok: false, error: 'confirmation_required', expected: action.id };
    }
  }
  // Execute the command. For suspend, this will return after system resumes.
  const [cmd, args] = action.command;
  const r = await run(cmd, args, { timeout: 10000 });
  if (r.code !== 0) {
    return { ok: false, error: r.stderr || r.stdout || 'command_failed', code: r.code };
  }
  return { ok: true, action: action.id };
}
