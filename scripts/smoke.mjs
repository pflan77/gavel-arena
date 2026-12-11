// End-to-end loop test against a running server: node scripts/smoke.mjs [baseUrl]
const base = process.argv[2] || 'http://127.0.0.1:4747';
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json(); if (!r.ok) throw new Error(`${p} ${r.status} ${j.error}`); return j; };
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const lines = process.env.SMOKE_LINES ? JSON.parse(process.env.SMOKE_LINES) : [
  'AI is good because it helps small businesses do work they could never afford to hire for.',
  'That is fair, but a checker is cheaper than a whole team, so the math still works.',
  'what do you mean?', 'I am not sure about that one.', 'Because the alternative is nothing at all for those people, which means zero help.',
  'ok', 'You are right about oversight, I have changed my mind on that because unchecked errors compound.', 'Still, access matters since most towns have no specialist.', 'My closing: imperfect help beats no help, because people can verify it.',
];
let m = await post('/api/match', { stance: 'AI is mostly good and people worry too much', difficulty: 'contender', mode: 'standard' });
let sid = m.state.sessionId;
assert(m.state.character.id && m.state.topic, `matched ${m.state.character.name} on "${m.state.topic}"`);
const first = m.state.character.id;
m = await post('/api/rechoose', { sessionId: sid, characterId: 'random' });
assert(m.state.character.id !== first, 'random rechoose changed fighter');
const st = await post('/api/start', { sessionId: sid });
assert(st.line.text.length > 10, 'opening line: ' + st.line.text.slice(0, 80));
let n = 0, final = null, prev = { human: 0, ai: 0 };
const moves = { 1: 'objection', 3: 'witness', 4: 'switch' };
while (!final && n < 12) {
  const t = await post('/api/turn', { sessionId: sid, text: lines[n % lines.length], move: moves[n] });
  if (moves[n] === 'witness') assert(t.witness && t.witness.text, 'witness spoke: ' + t.witness.speaker);
  const [j, j2] = await Promise.all([post('/api/judge', { sessionId: sid, exchangeId: t.exchangeId }), post('/api/judge', { sessionId: sid, exchangeId: t.exchangeId })]);
  assert(JSON.stringify(j.state.scores) === JSON.stringify(j2.state.scores), `exchange ${n + 1} scored once (${j.state.scores.human}-${j.state.scores.ai}) awards=${j.awards.map((a) => a.side + ':' + a.type).join(',') || 'none'}`);
  assert(j.state.scores.human >= prev.human && j.state.scores.ai >= prev.ai, 'totals never decrease');
  prev = j.state.scores;
  if (process.env.SMOKE_VERBOSE) console.log(`   YOU: ${lines[n % lines.length]}\n   ${t.state.character.short}: ${t.reply.text}`);
  if (j.roundEnd) { assert(j.roundEnd.points.human <= 8 && j.roundEnd.points.ai <= 8, `round ${j.roundEnd.round} closed, winner ${j.roundEnd.winner}: ${j.roundEnd.summary}`); if (j.nextOpening && process.env.SMOKE_VERBOSE) console.log('   NEXT: ' + j.nextOpening.text); }
  final = j.final || null; n++;
}
assert(final && n === 9, `match finished after ${n} exchanges: ${final?.winner}, "${final?.archetype}"`);
if (final) console.log('    verdict:', final.line, '\n    strongest:', final.strongest, '\n    weakness:', final.weakness);
// early exit
m = await post('/api/match', { stance: 'AI will take all the jobs', mode: 'lightning', characterId: 'rhea' });
assert(m.state.character.id === 'rhea' && m.state.totalRounds === 1, 'explicit fighter + lightning mode');
sid = m.state.sessionId; await post('/api/start', { sessionId: sid });
await post('/api/turn', { sessionId: sid, text: 'Jobs vanish because firms cut costs first.' });
const f = await post('/api/finish', { sessionId: sid });
assert(f.final.early === true && f.state.status === 'done', 'early stop gives a final result');
const again = await fetch(base + '/api/turn', { method: 'POST', body: JSON.stringify({ sessionId: sid, text: 'hello' }) });
assert(again.status === 409, 'turn after stop is refused');
const bad = await fetch(base + '/api/turn', { method: 'POST', body: JSON.stringify({ sessionId: 'nope', text: 'x' }) });
assert(bad.status === 410, 'unknown session handled');
