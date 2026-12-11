// node scripts/list-voices.mjs  -> prints the voices your key can use, to tune GAVEL_VOICES in .env
import { readFileSync, existsSync } from 'node:fs';
for (const l of existsSync('.env') ? readFileSync('.env', 'utf8').split('\n') : []) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
const { listVoices } = await import('../server/xai.mjs');
for (const v of await listVoices()) console.log(v.voice_id, '|', v.name, '|', v.language || '', '|', v.description || v.gender || '');
