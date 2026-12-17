import { config } from './config.js';
import { readJson, writeJson, nowIso } from './utils.js';
import path from 'node:path';

const runtimeFile = path.join(config.dataDir, 'runtime.json');

export async function writeRuntime(data) {
  await writeJson(runtimeFile, { updatedAt: nowIso(), ...data });
}
export async function readRuntime() {
  return readJson(runtimeFile, null);
}
export function runtimePath() { return runtimeFile; }
