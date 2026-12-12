// Starts the server in mock mode on a spare port, runs the smoke test against it, then stops it.
// Used by GitHub Actions to check a fresh copy works on macOS, Windows and Linux. Needs no API key.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.CI_PORT || '4791';
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: port, GAVEL_MOCK: '1' };
const server = spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], { env, stdio: 'inherit' });
const stop = (code) => { server.kill(); process.exit(code); };

let up = false;
for (let i = 0; i < 40 && !up; i++) {
  await new Promise((r) => setTimeout(r, 250));
  try { up = (await fetch(base + '/')).ok; } catch {}
}
if (!up) { console.error('FAIL server did not start'); stop(1); }

for (const p of ['/', '/app.js', '/styles.css', '/api/config', '/portraits/tad.jpg', '/take-home/gavel-mobile.md', '/take-home/gavel-home.md']) {
  const r = await fetch(base + p);
  console.log(r.ok ? 'ok  ' : 'FAIL', p, r.status);
  if (!r.ok) stop(1);
}
const cfg = await (await fetch(base + '/api/config')).json();
if (cfg.mock !== true || cfg.characters?.length !== 10) { console.error('FAIL config', cfg.mock, cfg.characters?.length); stop(1); }

const smoke = spawn(process.execPath, [path.join(root, 'scripts', 'smoke.mjs'), base], { stdio: 'inherit' });
smoke.on('exit', (code) => stop(code ?? 1));
