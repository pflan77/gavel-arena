// node scripts/verify-live.mjs  -> checks key, models, STT, TTS, judging and latency. Never prints the key.
import { readFileSync } from 'node:fs';
for (const l of readFileSync('.env', 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const x = await import('../server/xai.mjs');
const P = await import('../server/prompts.mjs');
const E = await import('../server/engine.mjs');
const t = async (name, fn) => { const t0 = performance.now(); try { const r = await fn(); console.log(`PASS ${name} (${Math.round(performance.now() - t0)} ms)`, r ?? ''); return r; } catch (e) { console.log(`FAIL ${name}: ${String(e.message).slice(0, 260)}`); process.exitCode = 1; } };
const s = E.createSession({ stance: 'AI is mostly good and people worry too much about it', topic: 'AI is mostly good; the worry is overblown', difficulty: 'contender', mode: 'standard', characterId: 'tad' }); s.status = 'live';
for (const model of [x.cfg.fastModel(), x.cfg.judgeModel()]) await t(`model ${model}`, async () => (await rawModel(model)));
async function rawModel(model) { const r = await fetch('https://api.x.ai/v1/responses', { method: 'POST', headers: { Authorization: `Bearer ${process.env.XAI_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, input: [{ role: 'user', content: 'Say "ready" and nothing else.' }], max_output_tokens: 20, store: false }) }); const j = await r.json(); if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j).slice(0, 200)}`); return `status ${r.status}, model reported: ${j.model}`; }
const opening = await t('character reply (opening)', async () => x.respond({ messages: P.openingMessages(s), maxTokens: 260 }));
const voices = await t('voice list', async () => (await x.listVoices()).map((v) => v.voice_id).join(','));
const audio = await t('text-to-speech', async () => { const a = await x.speak('Progress sends the bill to someone. I just want to know who.', 'atlas'); globalThis.clip = a; return `${a.buffer.length} bytes ${a.type}`; });
await t('speech-to-text (round trip of the TTS clip)', async () => x.transcribe(globalThis.clip.buffer, 'audio/mpeg'));
const human = E.addLine(s, 'human', 'You', 'AI helps small businesses because a two-person shop can now do bookkeeping and marketing it could never afford to hire for.');
E.beginExchange(s, null);
const t0 = performance.now();
const reply = await t('character reply (turn)', async () => x.respond({ messages: P.turnMessages(s, null), maxTokens: 260 }));
const tReply = performance.now() - t0;
const ai = E.addLine(s, 'ai', 'Tad', reply || 'x');
const first = (reply || '').match(/^(.{20,}?[.!?])\s/)?.[1] || reply;
const t1 = performance.now(); await t('TTS first sentence', async () => `${(await x.speak(first, 'atlas')).buffer.length} bytes`); const tTts = performance.now() - t1;
console.log(`LATENCY (server side, excluding STT): reply ${Math.round(tReply)} ms + first-sentence TTS ${Math.round(tTts)} ms = ${Math.round(tReply + tTts)} ms`);
const j = await t('independent judge (structured)', async () => { const r = await x.respond({ messages: P.judgeMessages(s, human, ai), model: x.cfg.judgeModel(), schema: P.JUDGE_SCHEMA, schemaName: 'exchange_score', maxTokens: 500, timeoutMs: 30000 }); const a = E.applyJudgement(s, human.id, r); return JSON.stringify({ proposed: r, applied: a.awards.map((w) => `${w.side}+${w.points} ${w.type}`), scores: s.scores }); });
await t('matchmaking (structured)', async () => JSON.stringify(await x.respond({ messages: P.matchMessages('honestly i think ai is overhyped and most of it is a bubble'), schema: P.MATCH_SCHEMA, schemaName: 'matchmaking', maxTokens: 200 })));
