#!/usr/bin/env node
// Revoke paired devices by editing the local data file directly (run on the laptop).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '..', 'data', 'devices.json');
const id = process.argv[2];

if (!fs.existsSync(file)) { console.log('No devices file found.'); process.exit(0); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!data.devices || data.devices.length === 0) { console.log('No paired devices.'); process.exit(0); }

if (!id || id === '--all') {
  let n = 0;
  for (const d of data.devices) { if (!d.revokedAt) { d.revokedAt = new Date().toISOString(); n++; } }
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  console.log(`Revoked ${n} device(s).`);
  process.exit(0);
}

const d = data.devices.find(x => x.id === id && !x.revokedAt);
if (!d) { console.log('Device not found or already revoked:', id); process.exit(1); }
d.revokedAt = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(data, null, 2));
console.log('Revoked device:', id, d.name);
