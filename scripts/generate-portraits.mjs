// One-time, before the event: node scripts/generate-portraits.mjs [id ...] [--force]
// Generates one permanent portrait per fighter into public/portraits/<id>.jpg. Never run during a live debate.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const l of existsSync(path.join(ROOT, '.env')) ? readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n') : []) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
if (!process.env.XAI_API_KEY) { console.error('Add XAI_API_KEY to .env first.'); process.exit(1); }
const { image } = await import('../server/xai.mjs');
const { CHARACTERS } = await import('../public/characters.js');
const args = process.argv.slice(2); const force = args.includes('--force'); const only = args.filter((a) => !a.startsWith('--'));
const STYLE = 'Cinematic fighting-game character select portrait, chest-up, three-quarter view, looking at the viewer. Painterly semi-realistic digital illustration, dramatic rim lighting, deep graphite and black background with subtle retro sci-fi HUD lines, a single strong accent glow in the color ACCENT. An original fictional character, not resembling any real or famous person. No text, no letters, no logos, no watermark, no frame.';
for (const c of CHARACTERS) {
  if (only.length && !only.includes(c.id)) continue;
  const out = path.join(ROOT, 'public/portraits', `${c.id}.jpg`);
  if (existsSync(out) && !force) { console.log('keep', c.id); continue; }
  try {
    const buf = await image(`${STYLE.replace('ACCENT', c.accent)} Subject: ${c.portrait}.`, '3:4');
    writeFileSync(out, buf); console.log('made', c.id, buf.length);
  } catch (e) { console.error('FAILED', c.id, e.message); process.exitCode = 1; }
}
