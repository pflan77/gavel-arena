// Gavel Arena server. Zero dependencies: `node server/index.mjs`.
// Keeps the xAI key server-side, owns match state, and never writes conversations to disk.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(path.join(ROOT, '.env'));

const xai = await import('./xai.mjs');
const E = await import('./engine.mjs');
const P = await import('./prompts.mjs');
const { CHARACTERS, byId } = await import('../public/characters.js');
const mock = await import('./mock.mjs');

const PORT = Number(process.env.PORT || 4747);
// Listens on the local network so phones in the room can fetch the take-home file,
// but anything that is not this Mac is only ever served /take-home/ and the logo (see the guard below).
const HOST = process.env.HOST || '0.0.0.0';
const isLocal = (req) => /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '');
function lanIp() {
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list || []).filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, ip: i.address })));
  return (all.find((i) => /^en\d/.test(i.name)) || all[0])?.ip || null;
}
const phoneUrl = () => { if (/^https?:\/\//.test(process.env.GAVEL_PHONE_URL || '')) return process.env.GAVEL_PHONE_URL; const ip = lanIp(); return ip ? `http://${ip}:${PORT}/take-home/` : ''; };
const takeHomeUrl = () => { if (/^https?:\/\//.test(process.env.GAVEL_FILE_URL || '')) return process.env.GAVEL_FILE_URL; const ip = lanIp(); return ip ? `http://${ip}:${PORT}/take-home/` : ''; };
const PUBLIC = path.join(ROOT, 'public');

// One xAI voice per fighter. Override with GAVEL_VOICES='{"tad":"atlas",...}' after listening (npm run voices).
const VOICES = {
  host: 'eve', dev: 'leo', rhea: 'ara', moe: 'iris', ingrid: 'celeste', tad: 'atlas',
  noor: 'carina', calvin: 'orion', amara: 'luna', ezra: 'sal', lou: 'rex',
  ...safeJson(process.env.GAVEL_VOICES),
};

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
function safeJson(v) { try { return v ? JSON.parse(v) : {}; } catch { return {}; } }

const MIME = { '.md': 'text/markdown; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json' };

function send(res, code, body, type = 'application/json') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
  res.end(buf);
}
async function readBody(req, limit = 12 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('too large'), { code: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
function need(id) { const s = E.getSession(id); if (!s) throw bad('That match has expired. Start a new one.', 410); return s; }

// ---------- model calls with safe fallbacks ----------
const tidy = (t) => String(t).replace(/\*+|^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim();

async function say(messages, fallback, model) {
  if (xai.cfg.mock()) return mock.line(messages);
  try { return tidy(await xai.respond({ messages, model, maxTokens: 170, timeoutMs: 12000 })); }
  catch (e) { console.error('[reply]', e.message); return fallback; }
}

async function judge(s, human, ai, witness) {
  if (xai.cfg.mock()) return mock.judge(human, ai);
  try { return await xai.respond({ messages: P.judgeMessages(s, human, ai, witness), model: xai.cfg.judgeModel(), schema: P.JUDGE_SCHEMA, schemaName: 'exchange_score', maxTokens: 600, timeoutMs: 12000 }); }
  catch (e) { console.error('[judge]', e.message); return null; } // unscored exchange: nobody gains or loses
}

async function verdict(s, winner) {
  if (xai.cfg.mock()) return mock.verdict(s, winner);
  const call = (model, effort, timeoutMs) => xai.respond({ messages: P.verdictMessages(s, winner), model, effort, schema: P.VERDICT_SCHEMA, schemaName: 'match_verdict', maxTokens: 700, timeoutMs });
  try { return await call(xai.cfg.verdictModel(), /4\.[5-9]/.test(xai.cfg.verdictModel()) ? 'low' : undefined, 14000); }
  catch (e) {
    console.error('[verdict]', e.message);
    try { return await call(xai.cfg.fastModel(), undefined, 12000); } catch (e2) { console.error('[verdict fallback]', e2.message); return {}; }
  }
}

// Score one exchange, and if it closed a round, prepare what comes next. Runs once per exchange.
async function settle(s, pending) {
  const proposal = await judge(s, pending.human, pending.ai, pending.witness);
  // Nothing to counter when the player only asked for clarity or said they were unsure: the opponent cannot score off it.
  if (proposal && P.looksUnsure(pending.human.text) && pending.human.text.trim().split(/\s+/).length <= 8) { proposal.ai_awards = []; proposal.human_awards = []; proposal.human_changed_mind = false; proposal.human_core_claim_broken = false; }
  const result = E.applyJudgement(s, pending.id, proposal || {});
  const out = { exchangeId: pending.id, scored: !!proposal, awards: result.awards, critical: result.critical || null };
  if (pending.last) {
    out.roundEnd = E.closeRound(s, proposal?.round_summary || '');
    if (s.status === 'done') out.final = await finish(s);
    else {
      const text = await say(P.nextRoundMessages(s), `Round ${s.round}. Let's go back to the part of your case you haven't defended yet.`);
      out.nextOpening = E.addLine(s, 'ai', byId[s.characterId].short, text);
    }
  }
  out.state = E.publicState(s);
  return out;
}

async function finish(s) {
  if (s.verdict) return s.verdict;
  const { human, ai } = s.scores;
  const winner = human > ai ? 'human' : ai > human ? 'ai' : 'draw';
  const v = E.finalize(s, await verdict(s, winner));
  s.transcript = []; // nothing is kept once the match is over
  return v;
}

// ---------- routes ----------
const routes = {
  'GET /api/config': async () => ({
    mock: xai.cfg.mock(), templateUrl: process.env.GAVEL_TEMPLATE_URL || '', takeHomeUrl: takeHomeUrl(), phoneUrl: phoneUrl(), prompt1Url: process.env.GAVEL_PROMPT1_URL || '', prompt2Url: process.env.GAVEL_PROMPT2_URL || '',
    characters: CHARACTERS.map((c) => c.id),
  }),

  'POST /api/match': async (b) => {
    const stance = E.clip(b.stance, 600);
    if (stance.length < 3) throw bad('Say or type where you stand first.');
    let pick;
    if (b.characterId && byId[b.characterId]) pick = { character_id: b.characterId, topic: '', reveal_line: '' };
    if (xai.cfg.mock()) pick = { ...mock.match(stance), ...(pick ? { character_id: pick.character_id } : {}) };
    else {
      try {
        const m = await xai.respond({ messages: P.matchMessages(stance), model: xai.cfg.fastModel(), schema: P.MATCH_SCHEMA, schemaName: 'matchmaking', maxTokens: 200 });
        pick = { ...m, ...(pick ? { character_id: pick.character_id } : {}) };
      } catch (e) {
        console.error('[match]', e.message);
        pick = { character_id: pick?.character_id || CHARACTERS[Math.floor(Math.random() * 10)].id, topic: stance.slice(0, 90), reveal_line: '' };
      }
    }
    if (b.characterId === 'random') pick.character_id = CHARACTERS[Math.floor(Math.random() * 10)].id;
    const s = E.createSession({ stance, topic: pick.topic || stance.slice(0, 90), difficulty: b.difficulty, mode: b.mode, characterId: pick.character_id });
    return { state: E.publicState(s), revealLine: E.clip(pick.reveal_line, 200), tooVague: !!pick.too_vague };
  },

  'POST /api/rechoose': async (b) => {
    const s = need(b.sessionId);
    E.setCharacter(s, b.characterId);
    return { state: E.publicState(s) };
  },

  'POST /api/start': async (b) => {
    const s = need(b.sessionId);
    if (s.status !== 'reveal') throw bad('Match already started.');
    s.status = 'live';
    const text = await say(P.openingMessages(s), `So that's your position. I think it falls apart the moment it meets a real person. Tell me why I'm wrong.`);
    const line = E.addLine(s, 'ai', byId[s.characterId].short, text);
    return { line, state: E.publicState(s) };
  },

  'POST /api/turn': async (b) => {
    const s = need(b.sessionId);
    if (s.busy) throw bad('Still working on the last turn.', 409);
    s.busy = true;
    try {
      if (s.settling) await s.settling.catch(() => {});
      if (s.status !== 'live') throw bad('This match is over.', 409);
      const moveAsked = typeof b.move === 'string' ? b.move : null;
      const defaults = { objection: 'Objection. Back that up.', finish: 'Finish me. Give me your best shot.', switch: 'Switch sides.', witness: 'I call a witness.', myturn: 'My turn. I ask the questions now.' };
      const text = E.clip(b.text, 1000) || defaults[moveAsked] || '';
      if (!text) throw bad('Nothing heard. Try again.');
      const move = E.beginExchange(s, moveAsked);
      const c = byId[s.characterId];
      const human = E.addLine(s, 'human', 'You', text);
      let witness = null;
      if (move === 'witness') {
        const w = P.pickWitness(s);
        const wt = await say(P.witnessMessages(s, w, b.text ? text : ''), `I'll say this much: you're both arguing about the wrong half of the problem.`);
        witness = { ...E.addLine(s, 'witness', w.short, wt), characterId: w.id };
      }
      const msgs = P.turnMessages(s, move);
      let reply = await say(msgs, `Say that again, I lost the thread for a second. Give me the short version.`);
      const dup = !xai.cfg.mock() && P.repeated(s, reply);
      if (dup) { // the fast model sometimes loops; one corrective retry
        msgs[msgs.length - 1].content += ` IMPORTANT: your draft repeated a sentence you already said ("${dup}"). write a completely different reply with new wording and a new point.`;
        reply = await say(msgs, reply);
      }
      const ai = E.addLine(s, 'ai', c.short, reply);
      const pending = { id: human.id, human, ai, witness, last: E.isLastExchange(s) };
      E.endExchangeBookkeeping(s);
      s.settling = settle(s, pending);
      s.settled = { id: pending.id, promise: s.settling };
      return { exchangeId: pending.id, move, human, witness, reply: ai, last: pending.last, state: E.publicState(s) };
    } finally { s.busy = false; }
  },

  // Returns the validated score event for an exchange. Idempotent: asking twice returns the same result.
  'POST /api/judge': async (b) => {
    const s = need(b.sessionId);
    if (!s.settled || s.settled.id !== b.exchangeId) throw bad('Unknown exchange.', 404);
    return await s.settled.promise;
  },

  'POST /api/finish': async (b) => {
    const s = need(b.sessionId);
    if (s.settling) await s.settling.catch(() => {});
    const final = await finish(s);
    return { final, state: E.publicState(s) };
  },

  'POST /api/end': async (b) => { E.dropSession(b.sessionId); return { ok: true }; },
  // Diagnostics only: which screen, which button, which error. Never what anyone said.
  'POST /api/trace': async (b) => { console.log('[client]', String(b.ev || '').replace(/[^\x20-\x7e]/g, ' ').slice(0, 300)); return { ok: true }; },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!isLocal(req) && !(req.method === 'GET' && /^\/(take-home\/(index\.html|gavel(-mobile|-home)?\.md)?|brand\/(forge-wordmark-reversed|superdebate-logo)\.png)$/.test(url.pathname))) return send(res, 403, { error: 'forbidden' });
  try {
    if (req.method === 'POST' && url.pathname === '/api/stt') {
      const audio = await readBody(req);
      if (xai.cfg.mock()) throw bad('Voice transcription needs an xAI key. Type instead.', 503);
      if (audio.length < 1500) return send(res, 200, { text: '' });
      const text = await xai.transcribe(audio, req.headers['content-type'] || 'audio/webm');
      return send(res, 200, { text });
    }
    if (req.method === 'POST' && url.pathname === '/api/tts') {
      const b = JSON.parse((await readBody(req, 64 * 1024)).toString() || '{}');
      if (xai.cfg.mock()) throw bad('no key', 503);
      const text = E.clip(b.text, 900);
      if (!text) throw bad('no text');
      const { buffer, type } = await xai.speak(text, VOICES[b.speaker] || VOICES.host);
      return send(res, 200, buffer, type);
    }
    if (req.method === 'GET' && url.pathname === '/api/qr.svg') {
      const which = url.searchParams.get('which');
      const target = which === 'p1' ? process.env.GAVEL_PROMPT1_URL || '' : which === 'p2' ? process.env.GAVEL_PROMPT2_URL || '' : which === 'file' ? takeHomeUrl() : which === 'phone' ? phoneUrl() : process.env.GAVEL_TEMPLATE_URL || '';
      if (!/^https?:\/\//.test(target)) return send(res, 404, { error: 'link is not set' });
      return execFile('qrencode', ['-t', 'SVG', '-l', 'M', '-m', '2', '-o', '-', target], (err, out) => (err ? send(res, 500, { error: 'qr failed' }) : send(res, 200, out, 'image/svg+xml')));
    }
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) {
      const body = req.method === 'POST' ? JSON.parse((await readBody(req, 64 * 1024)).toString() || '{}') : {};
      return send(res, 200, await route(body));
    }
    if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
    let file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname.endsWith('/') ? decodeURIComponent(url.pathname) + 'index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
    const data = await readFile(file).catch(() => null);
    if (!data) return send(res, 404, { error: 'not found' });
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': /\.(png|jpg|webp)$/.test(ext) ? 'public, max-age=3600' : 'no-cache' });
    res.end(data);
  } catch (e) {
    const code = e.code && Number.isInteger(e.code) ? e.code : e.status === 429 ? 429 : 500;
    if (code >= 500) console.error('[server]', e.message);
    send(res, code, { error: code >= 500 && !e.code ? 'Something went wrong. Try that again.' : e.message });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`Port ${PORT} is already in use. Gavel Arena may already be running in another window. Otherwise set PORT to another number (for example 4800) in .env and start again.`); process.exit(1); }
  throw e;
});
server.listen(PORT, HOST, () => {
  console.log(`Gavel Arena on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  ${xai.cfg.mock() ? '(MOCK MODE: no XAI_API_KEY in .env)' : `(reply: ${xai.cfg.fastModel()}, judge: ${xai.cfg.judgeModel()})`}`);
});
