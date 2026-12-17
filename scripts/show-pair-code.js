#!/usr/bin/env node
// Fetch a pairing code from the running local server and print it.
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function detectHost() {
  try {
    const runtime = path.resolve(__dirname, '..', 'data', 'runtime.json');
    const j = JSON.parse(fs.readFileSync(runtime, 'utf8'));
    if (j.host) return j.host;
  } catch {}
  return process.env.OMARCHY_REMOTE_HOST || '127.0.0.1';
}

function detectPort() {
  try {
    const runtime = path.resolve(__dirname, '..', 'data', 'runtime.json');
    const j = JSON.parse(fs.readFileSync(runtime, 'utf8'));
    if (j.port) return String(j.port);
  } catch {}
  return process.env.OMARCHY_REMOTE_PORT || '5000';
}

const HOST = detectHost();
const PORT = detectPort();

const opts = {
  hostname: HOST,
  port: PORT,
  path: '/api/auth/pairing-code/local',
  method: 'GET',
  rejectUnauthorized: false, // local self-signed cert
};

const req = https.request(opts, (res) => {
  let data = '';
  res.on('data', (d) => data += d);
  res.on('end', () => {
    try {
      const j = JSON.parse(data);
      if (j.ok) {
        console.log('\nOmarchy Remote pairing code: ' + j.code);
        console.log('Expires: ' + j.expiresAt);
        console.log(`Open https://${HOST}:${PORT} on your phone and enter this code.\n`);
      } else {
        console.error('Error:', data);
        process.exit(1);
      }
    } catch (e) {
      console.error('Unexpected response:', data);
      process.exit(1);
    }
  });
});
req.on('error', (e) => { console.error('Failed to contact server:', e.message); process.exit(1); });
req.end();
